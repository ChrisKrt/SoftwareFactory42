import assert from "node:assert/strict";
import { test } from "node:test";
import { accountProblem } from "../src/copilot.ts";
import { accountModels, enforcesSchema, fusionTier } from "../src/models.ts";

type Client = Parameters<typeof accountProblem>[0];
const tiers = [
  { id: "balance", displayName: "Standard", fusionTier: "standard", status: { enabled: true } },
  { id: "hydrafusion", displayName: "High", fusionTier: "high", status: { enabled: false, reason: "user_not_eligible", message: "englisch" } },
  { id: "fast", displayName: "Fast", status: { enabled: true, pickerVisible: false } },
];
const account = (isAuthenticated: boolean, models: { id: string; name: string; policy?: { state: string } }[] = [], auto: object | undefined = undefined) =>
  ({ getAuthStatus: async () => ({ isAuthenticated, statusMessage: "Not authenticated" }), rpc: { models: { list: async () => ({ models, auto }) } } }) as unknown as Client;

test("meldet eine abgelehnte Copilot-Anmeldung", async () => {
  assert.match((await accountProblem(account(false), "a")) ?? "", /nimmt die Anmeldung nicht an: Not authenticated/);
});

test("nennt verfügbare Modelle, wenn das gewählte fehlt oder gesperrt ist", async () => {
  const client = account(true, [{ id: "a", name: "A" }, { id: "b", name: "B", policy: { state: "disabled" } }, { id: "c", name: "C", policy: { state: "enabled" } }], { tiers });
  assert.equal(await accountProblem(client, "a"), undefined);
  assert.equal(await accountProblem(client, "fusion"), undefined);
  assert.equal(await accountProblem(client), undefined);
  assert.match((await accountProblem(client, "b")) ?? "", /Modell b .*Verfügbar: fusion, a, c$/);
  assert.match((await accountProblem(client, "fusion:high")) ?? "", /nicht im Copilot-Tarif enthalten/);
  assert.match((await accountProblem(account(true), "fusion")) ?? "", /Modell fusion .*Verfügbar: keines$/);
});

test("führt die Stufen von Copilot Fusion als Modelle, gesperrte mit Grund", async () => {
  assert.deepEqual(await accountModels(account(true, [{ id: "a", name: "A" }], { tiers })), [
    { id: "fusion", name: "Copilot Fusion Standard" },
    { id: "fusion:high", name: "Copilot Fusion High", problem: "nicht im Copilot-Tarif enthalten" },
    { id: "a", name: "A" },
  ]);
  assert.deepEqual(["fusion", "fusion:max", "auto"].map(fusionTier), ["standard", "max", undefined]);
  assert.deepEqual(["fusion", "fusion:high", "claude-x", "grok-x"].map(enforcesSchema), [true, false, true, false]);
});
