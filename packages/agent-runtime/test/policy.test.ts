import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { Phase } from "../src/contract.ts";
import { toAction } from "../src/claude.ts";
import { toAction as copilotAction } from "../src/copilot.ts";
import { Gate, isAmbiguousOnWindows } from "../src/policy.ts";

const base = mkdtempSync(path.join(tmpdir(), "factory-policy-"));
const worktree = path.join(base, "wt");
mkdirSync(path.join(base, "wt-nachbar"), { recursive: true });
mkdirSync(worktree);
symlinkSync(path.join(base, "wt-nachbar"), path.join(worktree, "link"), "junction");
after(() => rmSync(base, { recursive: true, force: true }));

const gate = (phase: Phase = "implementation") => new Gate({ phase, worktree, prompt: "", model: "" });

test("erkennt Pfade außerhalb des Worktrees", async () => {
  for (const file of ["../x", path.join(base, "wt-nachbar", "x"), "link/neu.txt", "a/../../x"]) {
    assert.ok(await gate().check({ kind: "write", paths: [file] }), file);
    assert.ok(await gate().check({ kind: "read", paths: [file] }), file);
  }
  for (const file of ["x", "..x", "a/b/neu.txt", "."]) assert.equal(await gate().check({ kind: "write", paths: [file] }), undefined, file);
});

test("lehnt Unbekanntes und Befehle ohne Sandbox ab", async () => {
  assert.ok(await gate().check({ kind: "other", name: "mcp" }));
  const open = new Gate({ phase: "implementation", worktree, prompt: "", model: "", approveShell: async () => true });
  assert.ok(await open.check({ kind: "shell", command: "ls", bypassSandbox: true }));
  assert.equal(await open.check({ kind: "shell", command: "ls" }), undefined);
});

test("eine fehlgeschlagene Rückfrage gilt als Ablehnung", async () => {
  const broken = new Gate({ phase: "implementation", worktree, prompt: "", model: "", approveShell: async () => { throw new Error("weg"); } });
  assert.match((await broken.check({ kind: "shell", command: "ls" }))!, /weg/);
});

test("Suchmuster dürfen den Worktree nicht verlassen", async () => {
  for (const pattern of ["../**", "src/../../*", "{a,../b}/*", path.join(base, "*")]) {
    assert.ok(await gate("review").check(toAction("Glob", { pattern })), pattern);
  }
  assert.equal(await gate("review").check(toAction("Glob", { pattern: "src/**/*.ts" })), undefined);
  assert.ok(await gate("review").check(toAction("Grep", { pattern: "x", path: ".." })));
});

test("Links ins Leere zählen mit ihrem Ziel", async () => {
  symlinkSync(path.join(base, "gibt-es-nicht"), path.join(worktree, "ins-leere"), "junction");
  assert.ok(await gate().check({ kind: "write", paths: ["ins-leere"] }));
  assert.ok(await gate().check({ kind: "write", paths: ["ins-leere/neu.txt"] }));
});

test("Git- und Agentenkonfiguration ist lesbar, aber nicht änderbar", async () => {
  for (const file of [".git", ".GIT/config", "sub/.git", ".claude/settings.json", ".mcp.json", ".vscode/tasks.json", ".github/hooks/x.json"]) {
    assert.ok(await gate().check({ kind: "write", paths: [file] }), file);
    assert.equal(await gate("review").check({ kind: "read", paths: [file] }), undefined, file);
  }
  for (const file of [".gitignore", ".github/workflows/ci.yml", ".claudette"]) assert.equal(await gate().check({ kind: "write", paths: [file] }), undefined, file);
});

test("Befehle mit unsichtbaren Zeichen werden nicht zur Bestätigung vorgelegt", async () => {
  let asked = 0;
  const open = new Gate({ phase: "implementation", worktree, prompt: "", model: "", approveShell: async () => (asked++, true) });
  for (const command of ["echo a\u202eb", "rm x\u001b[2K", "ls\u200b"]) assert.ok(await open.check({ kind: "shell", command }), JSON.stringify(command));
  assert.equal(asked, 0);
  assert.equal(await open.check({ kind: "shell", command: "echo ä\n\techo b" }), undefined);
});

test("Copilot: jede betroffene Datei zählt, gelockerte Sandbox wird abgelehnt", async () => {
  type Request = Parameters<typeof copilotAction>[0];
  const write = { kind: "write", fileName: "a", fileEdits: [{ after: { path: "../b", content: "" } }] } as unknown as Request;
  assert.ok(await gate().check(copilotAction(write)));
  for (const loosened of [{ requestSandboxBypass: true }, { requestSandboxPermissive: true }, { sandboxPathGrant: { path: "/", access: "read" } }]) {
    const open = new Gate({ phase: "implementation", worktree, prompt: "", model: "", approveShell: async () => true });
    assert.ok(await open.check(copilotAction({ kind: "shell", fullCommandText: "ls", ...loosened } as unknown as Request)));
    assert.ok(await open.check(copilotAction({ kind: "read", path: "a", ...loosened } as unknown as Request)));
  }
});

test("erkennt unter Windows mehrdeutige Pfade", () => {
  for (const file of ["\\\\?\\C:\\x", "//./C:/x", "C:x", "a.txt:strom", ".git.", ".git \\config", ".git::$DATA"]) assert.ok(isAmbiguousOnWindows(file), file);
  for (const file of ["C:\\a\\b.txt", "..\\a", "./a/b", "C:/a"]) assert.ok(!isAmbiguousOnWindows(file), file);
});
