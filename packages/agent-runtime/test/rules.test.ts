import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { CopilotRuntime, rulesProblem, type AgentTask, type Denial } from "../src/index.ts";
import { Gate } from "../src/policy.ts";

const worktree = mkdtempSync(path.join(tmpdir(), "factory-rules-"));
after(() => rmSync(worktree, { recursive: true, force: true }));

const rule = (rego: string) => [{ name: "factory/policies/x.rego", rego }];
const gate = (rego: string, task: Partial<AgentTask> = {}) => new Gate({ phase: "implementation", worktree, prompt: "", model: "", rules: rule(rego), ...task });

test("eine Regel des Repositories lehnt zusätzlich ab, und der Grund kommt an", async () => {
  const denials: Denial[] = [];
  let asked = 0;
  const strict = gate(`package repository

deny contains "Migrationen schreibt nur die Person." if {
	input.action == "write"
	some file in input.paths
	startswith(file.path, "db/migrations/")
}

deny contains "Pakete installiert nur die Person." if {
	input.action == "shell"
	regex.match(\`\\bnpm (install|i)\\b\`, input.command)
}
`, { approveShell: async () => (asked++, true), onDenial: (denial) => denials.push(denial) });
  assert.equal(await strict.check({ kind: "write", paths: [path.join(worktree, "db", "migrations", "1.sql")] }), "Migrationen schreibt nur die Person.");
  assert.equal(await strict.check({ kind: "shell", command: "npm install x" }), "Pakete installiert nur die Person.");
  assert.equal(asked, 0, "Verbotenes wird der Person nicht vorgelegt");
  assert.deepEqual(denials, strict.denials);
  assert.equal(denials.length, 2);
  assert.equal(await strict.check({ kind: "write", paths: ["src/a.ts"] }), undefined);
  assert.equal(await strict.check({ kind: "shell", command: "npm test" }), undefined);
  assert.equal(asked, 1);
});

test("das Repository kann nichts erlauben, was die Factory verbietet", async () => {
  const loose = `package repository

deny := set()

allow := true

decision := {"effect": "allow"}

protected_paths := []
`;
  assert.ok(await gate(loose).check({ kind: "write", paths: [".git/config"] }));
  assert.ok(await gate(loose).check({ kind: "other", name: "mcp" }));
  assert.ok(await gate(loose, { phase: "review" }).check({ kind: "write", paths: ["a.ts"] }));
  assert.match(rulesProblem(rule("package factory\n\nwriting_phases := [\"review\"]"))!, /package repository/);
});

test("unbrauchbare Regeln fallen vor dem Start auf", async () => {
  assert.equal(rulesProblem(), undefined);
  for (const broken of ["package repository\n\ndeny contains", "package repository\n\nverboten := true", "package repository\n\ndeny := true", "package repository\n\ndeny contains 1", "package andere\n\ndeny contains \"x\" if false"]) {
    assert.ok(rulesProblem(rule(broken)), broken);
    const runtime = new CopilotRuntime({ kind: "provider", type: "anthropic", baseUrl: "http://127.0.0.1:1" });
    const result = await runtime.run({ phase: "review", worktree, prompt: "", model: "m", rules: rule(broken) });
    assert.equal(result.status, "failed");
    assert.match(result.error!, /Rechteprüfung ist nicht einsatzbereit/);
  }
});

test("scheitert die Auswertung, wird der Aufruf abgelehnt", async () => {
  // Zwei Werte für dieselbe Regel sind in Rego ein Fehler, der erst bei passender Eingabe auftritt.
  const conflict = gate(`package repository

deny contains "nie" if wert == 3

wert := 1

wert := 2 if input.command == "ls"
`, { approveShell: async () => true });
  assert.match((await conflict.check({ kind: "shell", command: "ls" }))!, /Prüfung fehlgeschlagen/);
  assert.equal(await conflict.check({ kind: "shell", command: "pwd" }), undefined);
});
