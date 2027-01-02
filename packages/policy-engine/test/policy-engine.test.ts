import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PolicyEngine } from "../src/index.ts";

const file = readFileSync(new URL("../regorus.wasm", import.meta.url));
const RULE = "data.factory.entscheidung";
/** So könnten Grundregeln der Factory aussehen. Das Repository ergänzt nur Ablehnungen. */
const base = {
  name: "factory.rego",
  rego: `package factory

default entscheidung := {"art": "deny", "grund": "Keine Regel erlaubt das."}

entscheidung := {"art": "deny", "grund": concat(" ", sort(ablehnung))} if count(ablehnung) > 0
else := {"art": "ask"} if input.werkzeug == "shell"
else := {"art": "allow"} if input.werkzeug in {"view", "grep"}

ablehnung contains "Der Pfad ist geschützt." if regex.match(\`^\\.github/(agents|skills)/\\w+\`, input.pfad)
`,
};
const repository = { name: "repo.rego", rego: `package factory\n\nablehnung contains "Größe bleibt geheim." if input.pfad == "größe.txt"\n` };
const kind = (engine: PolicyEngine, input: unknown) => (engine.evaluate(RULE, input) as { art: string }).art;

test("erlaubt, lehnt ab und fragt nach", () => {
  const engine = new PolicyEngine([base]);
  assert.equal(kind(engine, { werkzeug: "view", pfad: "a.ts" }), "allow");
  assert.equal(kind(engine, { werkzeug: "shell", pfad: "" }), "ask");
  assert.equal(kind(engine, { werkzeug: "unbekannt", pfad: "" }), "deny");
  assert.deepEqual(engine.evaluate(RULE, { werkzeug: "view", pfad: ".github/skills/x" }), { art: "deny", grund: "Der Pfad ist geschützt." });
});

test("eine weitere Datei kann verschärfen, auch mit Umlauten", () => {
  const input = { werkzeug: "view", pfad: "größe.txt" };
  assert.equal(kind(new PolicyEngine([base]), input), "allow");
  assert.deepEqual(new PolicyEngine([base, repository]).evaluate(RULE, input), { art: "deny", grund: "Größe bleibt geheim." });
});

test("jeder Fehler wirft und nennt die Ursache", () => {
  assert.throws(() => new PolicyEngine([{ name: "kaputt.rego", rego: "package x\n\nallow if {" }]), /kaputt\.rego/);
  const engine = new PolicyEngine([base, { name: "b.rego", rego: "package b\n\nx := 1 if input.ja\n\na := 1\n\na := 2" }]);
  assert.throws(() => engine.evaluate("data.b.x", {}), /kein Ergebnis/);
  assert.throws(() => engine.evaluate("data.b.a", {}));
  assert.throws(() => engine.evaluate("data.gibt.es.nicht", {}));
  assert.throws(() => engine.evaluate(RULE, undefined));
  assert.equal(kind(engine, { werkzeug: "view", pfad: "a" }), "allow", "nach einem Fehler geht es weiter");
});

test("Regeln haben weder Netz noch Uhr noch Umgebung", () => {
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(file)), []);
  for (const call of ['http.send({"method": "GET", "url": "http://127.0.0.1"})', "time.now_ns()", "opa.runtime()"]) {
    assert.throws(() => new PolicyEngine([{ name: "x.rego", rego: `package x\n\ny := ${call}` }]).evaluate("data.x.y", {}), call);
  }
});

test("eine ausgetauschte Datei wird nicht geladen", () => {
  const changed = Uint8Array.from(file);
  changed[changed.length - 1]! ^= 1;
  assert.throws(() => new PolicyEngine([base], changed), /Prüfsumme/);
});

test("viele Prüfungen sind schnell", (t) => {
  const engine = new PolicyEngine([base, repository]);
  const start = performance.now();
  for (let i = 0; i < 2000; i++) kind(engine, { werkzeug: "view", pfad: `src/${i}.ts`, inhalt: "x".repeat(2000) });
  const each = (performance.now() - start) / 2000;
  t.diagnostic(`${each.toFixed(3)} ms je Prüfung`);
  assert.ok(each < 20, `${each} ms`);
});

test("eine ausufernde Regel bricht ab, statt die Factory anzuhalten", (t) => {
  // Die zweite Regel braucht wenige Schritte, aber 300 MB. Danach ist das Modul unbrauchbar und lehnt alles ab.
  const engine = new PolicyEngine([base, { name: "x.rego", rego: "package x\n\nlang if {\n\tsome i in numbers.range(1, 5000)\n\tsome j in numbers.range(1, 5000)\n\ti * j == -1\n}\n\nzeile := concat(\"\", [sprintf(\"%01000d\", [i]) | some i in numbers.range(1, 3000)])\n\ngross := count(concat(\"\", [zeile | some i in numbers.range(1, 100)]))" }]);
  for (const rule of ["data.x.lang", "data.x.gross"]) {
    const start = performance.now();
    assert.throws(() => engine.evaluate(rule, {}), rule);
    t.diagnostic(`${rule}: nach ${Math.round(performance.now() - start)} ms abgebrochen`);
  }
  assert.throws(() => engine.evaluate(RULE, { werkzeug: "view", pfad: "a" }), /nicht mehr nutzbar/);
});
