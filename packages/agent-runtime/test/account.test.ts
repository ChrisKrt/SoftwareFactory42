import assert from "node:assert/strict";
import { test } from "node:test";
import { accountProblem } from "../src/copilot.ts";

type Client = Parameters<typeof accountProblem>[0];
const account = (isAuthenticated: boolean, models: { id: string; policy?: { state: string } }[] = []) =>
  ({ getAuthStatus: async () => ({ isAuthenticated, statusMessage: "Not authenticated" }), listModels: async () => models }) as unknown as Client;

test("meldet eine abgelehnte Copilot-Anmeldung", async () => {
  assert.match((await accountProblem(account(false), "a")) ?? "", /nimmt die Anmeldung nicht an: Not authenticated/);
});

test("nennt verfügbare Modelle, wenn das gewählte fehlt oder gesperrt ist", async () => {
  const client = account(true, [{ id: "a" }, { id: "b", policy: { state: "disabled" } }, { id: "c", policy: { state: "enabled" } }]);
  assert.equal(await accountProblem(client, "a"), undefined);
  assert.equal(await accountProblem(client), undefined);
  assert.match((await accountProblem(client, "b")) ?? "", /Modell b .*Verfügbar: a, c$/);
});
