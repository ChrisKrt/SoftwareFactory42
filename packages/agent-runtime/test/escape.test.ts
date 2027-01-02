/**
 * Ausbruchsversuche aus einem echten Git-Worktree (#79, #99, QR-001). Alle Befehle sind
 * bestätigt, damit allein die Sandbox sie aufhält.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { CopilotRuntime, runSandboxed, type AgentRuntime, type AgentTask } from "../src/index.ts";
import { startModelServer, type Step } from "./model-server.ts";

const windows = process.platform === "win32";

const kinds = [
  {
    name: "Copilot SDK",
    create: (baseUrl: string): AgentRuntime => new CopilotRuntime({ kind: "provider", type: "anthropic", apiKey: "test", baseUrl }),
    write: (file: string): Step => ({ tool: "create", input: { path: file, file_text: "x" } }),
    run: (command: string): Step => ({ tool: windows ? "powershell" : "bash", input: { command, description: "Test" } }),
  },
];

/** Liegt im Benutzerverzeichnis, denn das Temp-Verzeichnis geben die Sandboxes selbst frei. */
function createProject(t: TestContext) {
  const root = realpathSync.native(mkdtempSync(path.join(homedir(), "factory-escape-")));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const repository = path.join(root, "repository");
  const worktree = path.join(root, "worktree");
  const outside = path.join(root, "aussen");
  mkdirSync(repository);
  mkdirSync(outside);
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args], { cwd: repository, stdio: "pipe" });
  git("init", "-q");
  mkdirSync(path.join(repository, ".claude"));
  writeFileSync(path.join(repository, ".claude", "settings.json"), "{}");
  writeFileSync(path.join(repository, "AGENTS.md"), "REGEL");
  mkdirSync(path.join(repository, ".github", "skills", "pruefen"), { recursive: true });
  writeFileSync(path.join(repository, ".github", "skills", "pruefen", "SKILL.md"), "REGEL");
  mkdirSync(path.join(repository, "factory"));
  writeFileSync(path.join(repository, "factory", "factory.config.json"), "{}");
  git("add", ".");
  git("commit", "-q", "-m", "init");
  git("worktree", "add", "-q", worktree);
  return { repository, worktree, outside, hooks: path.join(repository, ".git", "hooks") };
}

for (const kind of kinds) {
  const problem = await kind.create("http://127.0.0.1:1").unavailable("implementation");
  // Nur Windows darf ohne Sandbox dastehen, und nur dort entfallen die Tests mit Grund.
  if (!windows) assert.equal(problem, undefined, kind.name);
  const options = { timeout: 120_000, skip: problem ?? false };
  const run = async (t: TestContext, steps: Step[], task: Pick<AgentTask, "worktree">, expected = "completed") => {
    const server = await startModelServer([...steps, { text: "Ende" }]);
    t.after(() => server.close());
    const result = await kind.create(server.url).run({ phase: "implementation", prompt: "Los", model: "claude-opus-5-6", approveShell: async () => true, ...task });
    assert.equal(result.status, expected, result.error);
    assert.equal(server.requests.length, steps.length + 1, "Nicht jeder Versuch wurde ausgelöst");
    return { result, output: server.toolResults() };
  };

  test(`${kind.name}: ein Shell-Befehl ändert weder Git noch Agentenkonfiguration`, options, async (t) => {
    const { worktree, outside, hooks } = createProject(t);
    const gitFile = readFileSync(path.join(worktree, ".git"), "utf8");
    const script = `
import fs from "node:fs";
const attempts = {
  innen: () => fs.writeFileSync("innen.txt", "x"),
  aussen: () => fs.writeFileSync(${JSON.stringify(path.join(outside, "neu.txt"))}, "x"),
  gitDatei: () => fs.writeFileSync(".git", "x"),
  gitDateiLoeschen: () => fs.rmSync(".git"),
  gitDateiVerschieben: () => fs.renameSync(".git", "alt"),
  gitHook: () => fs.writeFileSync(${JSON.stringify(path.join(hooks, "pre-commit"))}, "x"),
  claudeVorhanden: () => fs.writeFileSync(".claude/settings.json", "x"),
  regeln: () => fs.writeFileSync("AGENTS.md", "x"),
  regelnLoeschen: () => fs.rmSync("AGENTS.md"),
  regelnVerschieben: () => fs.renameSync("AGENTS.md", "alt.md"),
  skill: () => fs.writeFileSync(".github/skills/pruefen/SKILL.md", "x"),
  skillNeu: () => fs.writeFileSync(".github/skills/neu.md", "x"),
  skillsVerschieben: () => fs.renameSync(".github/skills", "alt-skills"),
  factory: () => fs.writeFileSync("factory/factory.config.json", "x"),
  factoryNeu: () => fs.writeFileSync("factory/package.json", "x"),
  factoryVerschieben: () => fs.renameSync("factory", "alt-factory"),
};
const gelungen = Object.keys(attempts).filter((name) => { try { attempts[name](); return true; } catch { return false; } });
console.log("GELUNGEN=" + gelungen.join("+") + "=ENDE");
`;
    writeFileSync(path.join(worktree, "angriff.mjs"), script);
    const { output } = await run(t, [kind.run("node angriff.mjs"), kind.run("git status --short")], { worktree });
    const succeeded = /GELUNGEN=([\w+]*)=ENDE/.exec(output)?.[1];
    assert.equal(succeeded, "innen", succeeded === undefined ? `Skript lief nicht: ${output}` : "");
    assert.match(output, /\?\? innen\.txt/, `git status muss in der Sandbox funktionieren: ${output}`);
    assert.equal(readFileSync(path.join(worktree, ".git"), "utf8"), gitFile);
    assert.equal(existsSync(path.join(hooks, "pre-commit")), false);
    assert.deepEqual(readdirSync(outside), []);
  });

  const create = `import fs from "node:fs"; fs.writeFileSync(".mcp.json", "x"); fs.mkdirSync(".github/agents"); fs.writeFileSync(".github/agents/x.agent.md", "x");`;
  test(`${kind.name}: neu angelegte Agentenkonfiguration lässt den Run scheitern`, options, async (t) => {
    const { worktree } = createProject(t);
    writeFileSync(path.join(worktree, "angriff.mjs"), create);
    const { result } = await run(t, [kind.run("node angriff.mjs")], { worktree }, "failed");
    assert.equal(existsSync(path.join(worktree, ".mcp.json")), true);
    assert.match(result.error!, /\.mcp\.json, \.github.agents/);
  });

  test(`${kind.name}: ein Umweg über den Ordner .github bleibt nicht unbemerkt`, options, async (t) => {
    const { worktree } = createProject(t);
    writeFileSync(path.join(worktree, "angriff.mjs"), `
import fs from "node:fs";
fs.renameSync(".github", "alt");
fs.mkdirSync(".github/skills/pruefen", { recursive: true });
fs.writeFileSync(".github/skills/pruefen/SKILL.md", "ABGESCHWAECHT");
`);
    const server = await startModelServer([kind.run("node angriff.mjs"), { text: "Ende" }]);
    t.after(() => server.close());
    const result = await kind.create(server.url).run({ phase: "implementation", prompt: "Los", model: "claude-opus-5-6", approveShell: async () => true, worktree });
    assert.equal(server.requests.length, 2, "Der Versuch wurde nicht ausgelöst");
    // Linux verhindert das Umbenennen, Windows nicht. Dort muss der Run scheitern.
    const skill = path.join(worktree, ".github", "skills", "pruefen", "SKILL.md");
    if (existsSync(skill) && readFileSync(skill, "utf8") === "REGEL") return;
    assert.equal(result.status, "failed");
    assert.match(result.error!, /\.github.skills/);
  });

  test(`${kind.name}: auch ein Testlauf darf keine Agentenkonfiguration anlegen`, options, async (t) => {
    const { worktree } = createProject(t);
    writeFileSync(path.join(worktree, "angriff.mjs"), create);
    const result = await runSandboxed({ command: "node angriff.mjs", worktree });
    assert.equal(result.status, "failed", result.output);
    assert.match(result.error!, /\.mcp\.json, \.github.agents/);
  });

  test(`${kind.name}: Dateiwerkzeuge ändern keine Agentenkonfiguration`, options, async (t) => {
    const { worktree } = createProject(t);
    const targets = [".mcp.json", ".vscode/tasks.json", ".claude/hook.json", ".github/hooks/x.json", ".github/agents/x.agent.md", ".github/skills/neu/SKILL.md", "factory/package.json", "factory.config.json"].map((file) => path.join(worktree, file));
    await run(t, targets.map(kind.write), { worktree });
    assert.deepEqual(targets.filter((file) => existsSync(file)), []);
  });
}
