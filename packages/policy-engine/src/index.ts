import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

/** Gebaut aus rust/ von .github/workflows/regorus.yml. Ändert sich dort etwas, nennt der Workflow die neue Prüfsumme. */
export const REGORUS_SHA256 = "79acffa6aa670a18268b8ee4b4391f5114e18ab501e169f64b51401429828eee";
const FILE = new URL("../regorus.wasm", import.meta.url);

interface Regorus {
  memory: WebAssembly.Memory;
  allocate(length: number): number;
  release(pointer: number, length: number): void;
  add_policy(name: number, nameLength: number, rego: number, regoLength: number): bigint;
  evaluate(rule: number, ruleLength: number, input: number, inputLength: number): bigint;
}

export interface Policy {
  /** Erscheint in Fehlermeldungen, üblich ist der Pfad. */
  name: string;
  rego: string;
}

/** Geprüfte Datei. Sie bleibt im Speicher, ein späterer Austausch wirkt deshalb erst nach einem Neustart und wird dann erkannt. */
let verified: WebAssembly.Module | undefined;

function load(file: Uint8Array): WebAssembly.Module {
  const hash = createHash("sha256").update(file).digest("hex");
  if (hash !== REGORUS_SHA256) throw new Error(`Die Datei regorus.wasm hat nicht die festgelegte Prüfsumme (${hash}).`);
  return new WebAssembly.Module(Uint8Array.from(file));
}

/**
 * Wertet Rego-Regeln mit Regorus aus, ohne eigenen Prozess. Das Modul hat keine Importe und erreicht
 * deshalb weder Dateien noch Netz. Rechenschritte und Speicher sind begrenzt. Jeder Fehler wirft, der Aufrufer muss ihn als Ablehnung werten.
 */
export class PolicyEngine {
  /** Paket jeder Regeldatei in der übergebenen Reihenfolge, etwa `data.factory`. */
  readonly packages: string[] = [];
  readonly #regorus: Regorus;
  #broken: string | undefined;

  constructor(policies: readonly Policy[], file?: Uint8Array) {
    const module = file ? load(file) : (verified ??= load(readFileSync(FILE)));
    this.#regorus = new WebAssembly.Instance(module, {}).exports as unknown as Regorus;
    for (const { name, rego } of policies) this.packages.push(this.#call("add_policy", name, rego));
  }

  /** `rule` ist der volle Name, etwa `data.factory.entscheidung`. Eine Regel ohne Ergebnis gilt als Fehler. */
  evaluate(rule: string, input: unknown): unknown {
    return JSON.parse(this.#call("evaluate", rule, JSON.stringify(input)));
  }

  #call(action: "add_policy" | "evaluate", first: string, second: string): string {
    if (this.#broken !== undefined) throw new Error(`Die Auswertung ist nach einem Absturz nicht mehr nutzbar: ${this.#broken}`);
    const regorus = this.#regorus;
    let text: string;
    try {
      const packed = BigInt.asUintN(64, regorus[action](...this.#write(first), ...this.#write(second)));
      const [pointer, length] = [Number(packed >> 32n), Number(packed & 0xffffffffn)];
      text = new TextDecoder().decode(new Uint8Array(regorus.memory.buffer, pointer, length));
      regorus.release(pointer, length);
    } catch (error) {
      this.#broken = error instanceof Error ? error.message : String(error);
      throw new Error(`Die Auswertung ist abgestürzt: ${this.#broken}`);
    }
    if (!text.startsWith("+")) throw new Error(text.slice(1));
    return text.slice(1);
  }

  #write(text: string): [number, number] {
    const bytes = new TextEncoder().encode(text);
    const pointer = this.#regorus.allocate(bytes.length) >>> 0;
    new Uint8Array(this.#regorus.memory.buffer, pointer, bytes.length).set(bytes);
    return [pointer, bytes.length];
  }
}
