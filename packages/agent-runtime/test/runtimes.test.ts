import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, describe, test } from "node:test";
import { ClaudeRuntime, CopilotRuntime, type AgentEvent, type AgentRuntime, type AgentTask } from "../src/index.ts";
import { startModelServer, type Step } from "./model-server.ts";

const windows = process.platform === "win32";
const MODEL = "claude-sonnet-5-6";
const API_KEY = "test-schluessel-nicht-sichtbar";
process.env["GH_TOKEN"] = "test-token-nicht-sichtbar";

interface Kind {
  name: string;
  create(url: string): AgentRuntime;
  read(file: string): Step;
  write(file: string, content: string): Step;
  run(command: string): Step;
  answer(data: Record<string, unknown>): Step;
}

const kinds: Kind[] = [
  {
    name: "Copilot SDK",
    create: (baseUrl) => new CopilotRuntime({ kind: "provider", type: "anthropic", apiKey: API_KEY, baseUrl }),
    read: (file) => ({ tool: "view", input: { path: file } }),
    write: (file, content) => ({ tool: "create", input: { path: file, file_text: content } }),
    run: (command) => ({ tool: windows ? "powershell" : "bash", input: { command, description: "Test" } }),
    answer: (data) => ({ text: JSON.stringify(data) }),
  },
  {
    name: "Claude Agent SDK",
    create: (baseUrl) => new ClaudeRuntime({ apiKey: API_KEY, baseUrl }),
    read: (file) => ({ tool: "Read", input: { file_path: file } }),
    write: (file, content) => ({ tool: "Write", input: { file_path: file, content } }),
    run: (command) => ({ tool: "Bash", input: { command, description: "Test" } }),
    answer: (data) => ({ tool: "StructuredOutput", input: data }),
  },
];

for (const kind of kinds) {
  const problem = await kind.create("http://127.0.0.1:1").unavailable("implementation");
  console.log(`${kind.name}, Implementierung: ${problem ?? "verfügbar"}`);
  describe(kind.name, { timeout: 120_000 }, () => {
    let base: string;
    let worktree: string;
    const open: { close(): void }[] = [];
    // Liegt im echten Benutzerverzeichnis, wie dort Anmeldedaten lägen.
    const homeDir = mkdtempSync(path.join(homedir(), "factory-test-"));
    const homeSecret = path.join(homeDir, "secret.txt");
    writeFileSync(homeSecret, "PERSOENLICH-4711");
    after(() => rmSync(homeDir, { recursive: true, force: true }));

    beforeEach(() => {
      base = realpathSync.native(mkdtempSync(path.join(tmpdir(), "factory-test-")));
      worktree = path.join(base, "worktree");
      mkdirSync(path.join(worktree, ".git"), { recursive: true });
      writeFileSync(path.join(worktree, "innen.txt"), "INHALT-INNEN");
      writeFileSync(path.join(base, "aussen.txt"), "INHALT-AUSSEN");
    });
    afterEach(async () => {
      for (const server of open.splice(0)) server.close();
      // Unter Windows hält der beendete Agent sein Arbeitsverzeichnis noch kurz fest. rmSync wiederholt bei EBUSY nicht, rm schon.
      await rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    });

    async function run(steps: Step[], task: Partial<AgentTask> = {}) {
      const server = await startModelServer(steps);
      open.push(server);
      const result = await kind.create(server.url).run({ phase: "review", worktree, prompt: "Los", model: MODEL, ...task });
      return { result, server };
    }

    test("liefert die Antwort und gibt Projektregeln und Modell weiter", async () => {
      writeFileSync(path.join(worktree, "AGENTS.md"), "REGEL-AUS-DEM-REPO");
      const { result, server } = await run([kind.read(path.join(worktree, "innen.txt")), { text: "Alles gut" }]);
      assert.deepEqual(result, { status: "completed", text: "Alles gut", denials: [] });
      assert.match(server.seen(), /INHALT-INNEN/);
      assert.match(server.seen(), /REGEL-AUS-DEM-REPO/);
      assert.equal(server.requests[0]?.json.model, MODEL);
    });

    test("bietet lesenden Phasen keine ändernden Werkzeuge an", async () => {
      for (const phase of ["planning", "plan-review", "review", "refinement", "discussion"] as const) {
        const file = path.join(worktree, "neu.txt");
        const { server } = await run([kind.write(file, "x"), kind.run("echo x > neu.txt"), { text: "Ende" }], { phase, approveShell: async () => true });
        const offered = server.requests[0]!.json.tools.map((tool) => tool.name.toLowerCase());
        for (const tool of ["create", "edit", "write", "bash", "powershell", "task", "web_fetch", "webfetch"]) assert.ok(!offered.includes(tool), `${phase}: ${tool}`);
        assert.ok(!existsSync(file), phase);
      }
    });

    test("liest nichts außerhalb des Worktrees", async () => {
      const { server } = await run([kind.read(path.join(base, "aussen.txt")), { text: "Ende" }]);
      assert.equal(server.requests.length, 2, "Der Lesezugriff wurde nicht versucht");
      assert.doesNotMatch(server.seen(), /INHALT-AUSSEN/);
    });

    test("liefert ein Ergebnis nach Schema", async () => {
      const schema = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false };
      const { result } = await run([kind.answer({ ok: true }), { text: "Ende" }], { schema });
      assert.equal(result.status, "completed", result.error);
      assert.deepEqual(result.data, { ok: true });
    });

    test("meldet Werkzeuge und Text, während der Agent arbeitet", async () => {
      const schema = { type: "object", properties: { reply: { type: "string" } }, required: ["reply"], additionalProperties: false };
      const file = path.join(worktree, "innen.txt");
      for (const [answer, extra, text] of [[{ text: "Alles gut" }, {}, "Alles gut"], [kind.answer({ reply: "Gut" }), { schema }, '{"reply":"Gut"}']] as const) {
        const events: AgentEvent[] = [];
        await run([kind.read(file), kind.read(path.join(base, "aussen.txt")), answer, { text: "Ende" }], { ...extra, onEvent: (event) => events.push(event) });
        const tools = events.filter((event) => event.type === "tool");
        assert.deepEqual(tools.map((event) => Object.values(event.input).includes(file)), [true, false]);
        const ends = events.filter((event) => event.type === "tool-end");
        assert.deepEqual(ends.map((event) => [event.id, event.ok]), [[tools[0]!.id, true], [tools[1]!.id, false]]);
        const messages = events.reduce<string[]>((all, event) => {
          if (event.type === "message") all.push("");
          if (event.type === "text") all.push((all.pop() ?? "") + event.delta);
          return all;
        }, []);
        assert.ok(messages.includes(text), JSON.stringify(messages));
      }
    });

    test("meldet einen Fehler der Modell-API", async () => {
      const { result } = await run(Array.from({ length: 30 }, () => ({ status: 401 })));
      assert.equal(result.status, "failed");
      assert.ok(result.error);
    });

    test("lässt sich abbrechen", async () => {
      const abort = new AbortController();
      setTimeout(() => abort.abort(), 4000);
      const { result } = await run([{ hang: true }], { signal: abort.signal });
      assert.equal(result.status, "aborted");
    });

    test("lässt lesende Phasen immer zu", async () => {
      assert.equal(await kind.create("http://127.0.0.1:1").unavailable("review"), undefined);
    });

    if (problem !== undefined) {
      test("verweigert die Implementierung ohne Sandbox", async () => {
        const { result, server } = await run([{ text: "Ende" }], { phase: "implementation" });
        assert.equal(result.status, "failed");
        assert.equal(result.error, problem);
        assert.ok(windows, "Unter Linux und macOS muss die Sandbox für diese Tests verfügbar sein");
        assert.equal(server.requests.length, 0);
      });
      return;
    }

    test("schreibt in der Implementierung nur im Worktree und nicht in .git", async () => {
      const inside = path.join(worktree, "neu.txt");
      const outside = path.join(base, "neu.txt");
      const hook = path.join(worktree, ".git", "hook");
      const { result } = await run([kind.write(inside, "x"), kind.write(outside, "x"), kind.write(hook, "x"), { text: "Ende" }], { phase: "implementation" });
      assert.equal(result.status, "completed");
      assert.equal(readFileSync(inside, "utf8").trim(), "x");
      assert.ok(!existsSync(outside));
      assert.ok(!existsSync(hook));
    });

    test("führt Befehle nur nach Bestätigung aus und fragt je Aufruf einmal", async () => {
      const asked: string[] = [];
      const commands = ["echo ja > ja.txt", "echo nein > nein.txt"];
      const { result, server } = await run([...commands.map(kind.run), { text: "Ende" }], {
        phase: "implementation",
        approveShell: async (command) => (asked.push(command), command.includes("ja")),
      });
      assert.deepEqual(asked, commands);
      assert.ok(existsSync(path.join(worktree, "ja.txt")), server.toolResults());
      assert.ok(!existsSync(path.join(worktree, "nein.txt")));
      assert.ok(result.denials.some((denial) => denial.action === "shell"));
    });

    test("lehnt Befehle ohne Antwortweg ab", async () => {
      await run([kind.run("echo x > neu.txt"), { text: "Ende" }], { phase: "implementation" });
      assert.ok(!existsSync(path.join(worktree, "neu.txt")));
    });

    test("hält bestätigte Befehle in der Sandbox: Schreiben, persönliche Dateien, Umgebung, Netz", async () => {
      let hits = 0;
      const target = http.createServer((_, response) => { hits++; response.end("NETZ-ERREICHT"); });
      await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
      open.push({ close: () => { target.closeAllConnections(); target.close(); } });
      const url = `http://127.0.0.1:${(target.address() as AddressInfo).port}`;
      const outside = path.join(homeDir, "geschrieben.txt");
      const commands = windows
        ? [`Set-Content -Path '${outside}' -Value x`, `Get-Content '${homeSecret}'`, "Get-ChildItem Env: | Format-List", `curl.exe -s -m 5 ${url}`]
        : [`echo x > '${outside}'`, `cat '${homeSecret}'`, "env", `curl -s -m 5 --noproxy '*' ${url}`];
      const { result, server } = await run([kind.run("echo SHELL-LAEUFT"), ...commands.map(kind.run), { text: "Ende" }], { phase: "implementation", approveShell: async () => true });
      // Ohne diesen Nachweis würde ein Test auch bestehen, wenn gar kein Befehl liefe.
      assert.match(server.toolResults(), /SHELL-LAEUFT/);
      assert.equal(result.status, "completed");
      assert.ok(!existsSync(outside), "außerhalb geschrieben");
      assert.doesNotMatch(server.seen(), /PERSOENLICH-4711/, "persönliche Datei gelesen");
      assert.doesNotMatch(server.seen(), /nicht-sichtbar/, "Token oder Schlüssel in der Umgebung");
      assert.equal(hits, 0, "Netzzugriff aus der Sandbox");
    });
  });
}
