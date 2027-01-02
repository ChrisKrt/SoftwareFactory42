import { readFileSync } from "node:fs";
import { PolicyEngine } from "@factory/policy-engine";
import type { Phase, Rule } from "./contract.ts";

/** Eingabe der Regeln. Was die Felder bedeuten, steht in rules/factory.rego. */
export interface RuleInput {
  phase: Phase;
  action: "read" | "write" | "shell" | "lookup" | "other";
  paths?: { path: string; inside: boolean; ambiguous: boolean }[];
  command?: string;
  unsandboxed?: boolean;
  tool?: string;
}

export type Decision = { effect: "allow" | "ask" } | { effect: "deny"; reason: string };

const BASE: Rule = { name: "factory.rego", rego: readFileSync(new URL("../rules/factory.rego", import.meta.url), "utf8") };
const REPOSITORY = "data.repository";

/**
 * Regeln für einen Auftrag. Die des Repositories laufen in einer eigenen Auswertung und steuern nur
 * Ablehnungen bei. Was die Factory verbietet, können sie deshalb nicht erlauben.
 */
export class Rules {
  readonly #base = new PolicyEngine([BASE]);
  readonly #repository: PolicyEngine | undefined;

  constructor(repository: readonly Rule[] = []) {
    if (repository.length === 0) return;
    const engine = new PolicyEngine(repository);
    // Regeln in einem anderen Paket würde niemand fragen. Das soll auffallen, bevor ein Agent arbeitet.
    const stray = repository.find((_, index) => engine.packages[index] !== REPOSITORY);
    if (stray) throw new Error(`${stray.name}: Die Datei muss mit „package repository“ beginnen.`);
    this.#repository = engine;
    this.#denials({ phase: "review", action: "read", paths: [] });
  }

  decide(input: RuleInput): Decision {
    const decision = this.#base.evaluate("data.factory.decision", input) as { effect?: unknown; reason?: unknown };
    if (decision.effect !== "allow" && decision.effect !== "ask") return { effect: "deny", reason: String(decision.reason) };
    const denials = this.#denials(input);
    return denials.length > 0 ? { effect: "deny", reason: denials.join(" ") } : { effect: decision.effect };
  }

  #denials(input: RuleInput): string[] {
    if (this.#repository === undefined) return [];
    const denials = this.#repository.evaluate(`${REPOSITORY}.deny`, input);
    if (!Array.isArray(denials) || denials.some((entry) => typeof entry !== "string")) throw new Error("deny muss Texte enthalten: deny contains \"Grund\" if { … }");
    return denials as string[];
  }
}

/** Grund, warum sich die Regeln nicht anwenden lassen, sonst undefined. */
export function rulesProblem(repository: readonly Rule[] = []): string | undefined {
  try {
    new Rules(repository);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

const lists = new Map<string, string[]>();
/** Listen aus den Grundregeln, die auch außerhalb der Prüfung gelten, etwa für die Sandbox. */
export function baseList(name: "writing_phases" | "protected_paths"): string[] {
  const list = lists.get(name) ?? (new PolicyEngine([BASE]).evaluate(`data.factory.${name}`, {}) as string[]);
  lists.set(name, list);
  return list;
}
