import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { Phase } from "../src/contract.ts";
import { toAction } from "../src/claude.ts";
import { Gate } from "../src/policy.ts";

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
