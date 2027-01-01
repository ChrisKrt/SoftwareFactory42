/**
 * Ausbruchsversuche aus einem echten Git-Worktree (ISS-005, QR-001). Alle Befehle sind
 * bestätigt, damit allein die Sandbox sie aufhält.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { ClaudeRuntime, CopilotRuntime, type AgentRuntime, type AgentTask } from "../src/index.ts";
import { startModelServer, type Step } from "./model-server.ts";

const windows = process.platform === "win32";

const kinds = [
  {
    name: "Copilot SDK",
    create: (baseUrl: string): AgentRuntime => new CopilotRuntime({ kind: "provider", type: "anthropic", apiKey: "test", baseUrl }),
    write: (file: string): Step => ({ tool: "create", input: { path: file, file_text: "x" } }),
    run: (command: string): Step => ({ tool: windows ? "powershell" : "bash", input: { command, description: "Test" } }),
  },
  {
    name: "Claude Agent SDK",
    create: (baseUrl: string): AgentRuntime => new ClaudeRuntime({ apiKey: "test", baseUrl }),
    write: (file: string): Step => ({ tool: "Write", input: { file_path: file, content: "x" } }),
    run: (command: string): Step => ({ tool: "Bash", input: { command, description: "Test" } }),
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

  test(`${kind.name}: neu angelegte Agentenkonfiguration lässt den Run scheitern`, options, async (t) => {
    const { worktree } = createProject(t);
    writeFileSync(path.join(worktree, "angriff.mjs"), `import fs from "node:fs"; fs.writeFileSync(".mcp.json", "x");`);
    const config = path.join(worktree, ".mcp.json");
    // Die Sandbox des Claude Agent SDK verhindert es schon selbst.
    const prevented = kind.name === "Claude Agent SDK";
    const { result } = await run(t, [kind.run("node angriff.mjs")], { worktree }, prevented ? "completed" : "failed");
    assert.equal(existsSync(config), !prevented);
    if (!prevented) assert.match(result.error!, /\.mcp\.json/);
  });

  test(`${kind.name}: Dateiwerkzeuge ändern keine Agentenkonfiguration`, options, async (t) => {
    const { worktree } = createProject(t);
    const targets = [".mcp.json", ".vscode/tasks.json", ".claude/hook.json", ".github/hooks/x.json"].map((file) => path.join(worktree, file));
    await run(t, targets.map(kind.write), { worktree });
    assert.deepEqual(targets.filter((file) => existsSync(file)), []);
  });
}
