import type { CopilotClient, FusionTier } from "@microsoft/copilot-sdk";

export interface ModelInfo {
  id: string;
  name: string;
  /** Grund, warum das Konto dieses Modell nicht nutzen darf. */
  problem?: string;
}

/**
 * Copilot Fusion ist kein Modell der Liste, sondern eine Stufe der automatischen Auswahl bei GitHub.
 * Die Factory führt jede Stufe als eigenes Modell: „fusion“ (Standard), „fusion:high“ und „fusion:max“.
 */
export function fusionTier(model: string): FusionTier | undefined {
  return ({ fusion: "standard", "fusion:high": "high", "fusion:max": "max" } as const)[model];
}

/**
 * Ob GitHub die Antwort nach Schema erzwingen kann. Fusion High und Max lehnen ein Schema ab (SDK 2.0.16),
 * andere Modelle sagen nicht, ob sie es können. Dort steht das Schema im Auftrag.
 */
export function enforcesSchema(model: string): boolean {
  return /^(fusion$|claude-|gpt-)/.test(model);
}

/** Modelle des Copilot-Kontos samt Fusion. Gesperrte bleiben mit Grund in der Liste. */
export async function accountModels(client: { rpc: { models: Pick<CopilotClient["rpc"]["models"], "list"> } }): Promise<ModelInfo[]> {
  const { models, auto } = await client.rpc.models.list({});
  const fusion = (auto?.tiers ?? []).flatMap(({ fusionTier: tier, displayName, status }): ModelInfo[] => {
    if (tier !== "standard" && tier !== "high" && tier !== "max") return [];
    const problem = status.enabled ? undefined : status.reason === "user_not_eligible" ? "nicht im Copilot-Tarif enthalten" : (status.message ?? "für dieses Konto gesperrt");
    return [{ id: tier === "standard" ? "fusion" : `fusion:${tier}`, name: `Copilot Fusion ${displayName}`, ...(problem ? { problem } : {}) }];
  });
  return [...fusion, ...models.map(({ id, name, policy }) => ({ id, name, ...(policy?.state === "disabled" ? { problem: "in den Copilot-Einstellungen gesperrt" } : {}) }))];
}
