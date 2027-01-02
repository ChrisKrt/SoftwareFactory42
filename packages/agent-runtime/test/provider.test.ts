import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { CopilotRuntime, type AgentEvent } from "../src/index.ts";

/** Ersatz für einen Anbieter mit OpenAI-Schnittstelle, der ein Schema nicht erzwingt. */
let replies: (string | { tool: string; input: object })[] = [];
const requests: { url: string; auth: string | undefined; body: string }[] = [];
const server = http.createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    requests.push({ url: request.url!, auth: request.headers.authorization, body });
    const reply = replies.shift() ?? "Ende";
    const delta = typeof reply === "string" ? { content: reply } : { tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: reply.tool, arguments: JSON.stringify(reply.input) } }] };
    if (!JSON.parse(body).stream) {
      response.writeHead(200, { "content-type": "application/json" });
      return response.end(JSON.stringify({ id: "c1", object: "chat.completion", created: 1, model: "antwort-modell", choices: [{ index: 0, message: { role: "assistant", ...delta }, finish_reason: typeof reply === "string" ? "stop" : "tool_calls" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
    }
    const base = { id: "c1", object: "chat.completion.chunk", created: 1, model: "antwort-modell" };
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] })}\n\n`);
    response.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: typeof reply === "string" ? "stop" : "tool_calls" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })}\n\n`);
    response.end("data: [DONE]\n\n");
  });
});
const worktree = mkdtempSync(path.join(tmpdir(), "factory-provider-"));
before(() => new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve)));
after(() => { server.closeAllConnections(); server.close(); rmSync(worktree, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

const schema = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false };
async function run(script: typeof replies, extra: object = {}) {
  replies = script;
  requests.length = 0;
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  return new CopilotRuntime({ kind: "provider", type: "openai", baseUrl, apiKey: "eigener-schluessel" }).run({ phase: "review", worktree, prompt: "Los", model: "anbieter/mein-modell", ...extra });
}

test("nutzt einen eigenen Anbieter mit Werkzeugen und nennt das Modell", { timeout: 60_000 }, async () => {
  writeFileSync(path.join(worktree, "innen.txt"), "INHALT-INNEN");
  const events: AgentEvent[] = [];
  const result = await run([{ tool: "view", input: { path: path.join(worktree, "innen.txt") } }, "Fertig"], { onEvent: (event: AgentEvent) => events.push(event) });
  assert.deepEqual(result, { status: "completed", text: "Fertig", denials: [] });
  assert.match(requests.at(-1)!.body, /INHALT-INNEN/);
  assert.equal(JSON.parse(requests[0]!.body).model, "anbieter/mein-modell");
  assert.ok(requests.every(({ url, auth }) => url === "/v1/chat/completions" && auth === "Bearer eigener-schluessel"));
  assert.ok(events.some((event) => event.type === "model"), JSON.stringify(events));
});

test("lässt ein Ergebnis berichtigen, das nicht zum Schema passt", { timeout: 60_000 }, async () => {
  const result = await run(['{"ok":"ja"}', 'Gern:\n```json\n{"ok":true}\n```'], { schema });
  assert.deepEqual(result.data, { ok: true }, result.error);
  assert.match(requests[0]!.body, /JSON Schema/);
  assert.match(requests[1]!.body, /passt nicht zum verlangten JSON Schema: ok:/);
});

test("gibt nach zwei Korrekturen auf", { timeout: 60_000 }, async () => {
  const result = await run(["a", "b", "c", "d"], { schema });
  assert.equal(result.status, "failed");
  assert.match(result.error ?? "", /kein gültiges JSON/);
  assert.equal(requests.length, 3);
});

test("führt eine Abfrage im Dashboard aus und lehnt nicht freigegebene ab", { timeout: 60_000 }, async () => {
  const seen: unknown[] = [];
  const tool = (name: string) => ({ name, description: "Liest ein Ticket", parameters: { type: "object", properties: { number: { type: "integer" } }, required: ["number"] }, run: async (input: unknown) => { seen.push([name, input]); return "INHALT-TICKET"; } });
  const tools = [tool("github_ticket"), tool("github_update")];
  const events: AgentEvent[] = [];
  const read = await run([{ tool: "github_ticket", input: { number: 7 } }, "Fertig"], { phase: "discussion", tools, onEvent: (event: AgentEvent) => events.push(event) });
  assert.deepEqual(read, { status: "completed", text: "Fertig", denials: [] });
  assert.match(requests.at(-1)!.body, /INHALT-TICKET/);
  assert.ok(events.some((event) => event.type === "tool" && event.name === "github_ticket" && event.input.number === 7), JSON.stringify(events));
  const write = await run([{ tool: "github_update", input: { number: 7 } }, "Fertig"], { phase: "discussion", tools });
  assert.deepEqual(write.denials.map(({ action, target }) => [action, target]), [["lookup", "github_update"]]);
  const review = await run([{ tool: "github_ticket", input: { number: 7 } }, "Fertig"], { tools });
  assert.equal(review.denials.length, 1);
  assert.deepEqual(seen, [["github_ticket", { number: 7 }]]);
});
