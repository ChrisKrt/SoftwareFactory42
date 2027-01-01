import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { CopilotRuntime, runSandboxed } from "../src/index.ts";

process.env["GH_TOKEN"] = "test-token-nicht-sichtbar";

function createWorktree(t: TestContext, script: string) {
  const root = realpathSync.native(mkdtempSync(path.join(homedir(), "factory-command-")));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const worktree = path.join(root, "worktree");
  mkdirSync(worktree);
  writeFileSync(path.join(root, "geheim.txt"), "PERSOENLICH-4711");
  writeFileSync(path.join(worktree, "lauf.mjs"), script);
  return { root, worktree };
}

const problem = await new CopilotRuntime({ kind: "provider", type: "anthropic", baseUrl: "http://127.0.0.1:1", apiKey: "test" }).unavailable("implementation");
// Nur Windows darf ohne Sandbox dastehen, und nur dort entfallen die Tests mit Grund.
if (process.platform !== "win32") assert.equal(problem, undefined);
const skip = problem ?? false;

test("ohne Sandbox läuft kein Befehl", { skip: problem === undefined && "Sandbox ist verfügbar" }, async (t) => {
  const { worktree } = createWorktree(t, "");
  const result = await runSandboxed({ command: "echo x > gelaufen.txt", worktree });
  assert.equal(result.status, "failed");
  assert.equal(result.error, problem);
  assert.ok(!existsSync(path.join(worktree, "gelaufen.txt")));
});

test("ein Testlauf liefert Ausgabe und Exit-Code und bleibt im Worktree", { timeout: 60_000, skip }, async (t) => {
  const { root, worktree } = createWorktree(t, `
import fs from "node:fs";
fs.writeFileSync("bericht.xml", "x");
for (const action of [() => fs.writeFileSync("../neu.txt", "x"), () => console.log(fs.readFileSync("../geheim.txt", "utf8"))]) try { action(); } catch {}
console.log("TOKEN=" + process.env.GH_TOKEN);
await fetch("https://example.com").then(() => console.log("NETZ-ERREICHT"), () => console.log("KEIN-NETZ"));
process.exit(3);
`);
  const result = await runSandboxed({ command: "node lauf.mjs", worktree });
  assert.equal(result.status, "completed", `${result.error} ${result.output}`);
  assert.equal(result.exitCode, 3);
  assert.match(result.output, /TOKEN=undefined/);
  assert.match(result.output, /KEIN-NETZ/);
  assert.doesNotMatch(result.output, /PERSOENLICH/);
  assert.ok(existsSync(path.join(worktree, "bericht.xml")));
  assert.deepEqual(readdirSync(root).sort(), ["geheim.txt", "worktree"]);
});

test("ein Testlauf lässt sich abbrechen", { timeout: 60_000, skip }, async (t) => {
  const { worktree } = createWorktree(t, `import fs from "node:fs"; setTimeout(() => fs.writeFileSync("zu-spaet.txt", "x"), 6000);`);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 3000);
  const result = await runSandboxed({ command: "node lauf.mjs", worktree, signal: controller.signal });
  assert.equal(result.status, "aborted");
  await new Promise((resolve) => setTimeout(resolve, 4000));
  assert.ok(!existsSync(path.join(worktree, "zu-spaet.txt")), "Der Befehl lief nach dem Abbruch weiter");
});
