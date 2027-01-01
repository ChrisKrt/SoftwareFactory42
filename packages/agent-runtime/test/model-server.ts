import http from "node:http";
import type { AddressInfo } from "node:net";

export type Step = { text: string } | { tool: string; input: Record<string, unknown> } | { status: number } | { hang: true };

/**
 * Lokaler Ersatz für die Anthropic Messages API. Spielt die Modellantworten der Reihe nach ab,
 * damit die echten SDKs ohne Schlüssel, Kosten und Zufall laufen.
 */
export async function startModelServer(steps: Step[]) {
  const requests: { body: string; json: { model: string; tools: { name: string }[] } }[] = [];
  let next = 0;
  const server = http.createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const json = (status: number, value: unknown) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(value));
      };
      if (request.url?.includes("count_tokens")) return json(200, { input_tokens: 1 });
      if (!request.url?.includes("/messages")) return json(404, {});
      const parsed = JSON.parse(body);
      // Nebenanfragen ohne Werkzeuge (etwa für Titel) gehören nicht zum Drehbuch.
      const main = (parsed.tools?.length ?? 0) > 0;
      if (main) requests.push({ body, json: parsed });
      const step: Step = main ? (steps[next++] ?? { text: "Ende des Drehbuchs" }) : { text: "ok" };
      if ("hang" in step) return;
      if ("status" in step) return json(step.status, { type: "error", error: { type: "authentication_error", message: "Testfehler" } });

      const usage = { input_tokens: 1, output_tokens: 1 };
      const isTool = "tool" in step;
      const stop_reason = isTool ? "tool_use" : "end_turn";
      const block = isTool ? { type: "tool_use", id: `toolu_${next}`, name: step.tool, input: step.input } : { type: "text", text: step.text };
      const base = { id: `msg_${next}`, type: "message", role: "assistant", model: parsed.model, stop_sequence: null, usage };
      if (!parsed.stream) return json(200, { ...base, content: [block], stop_reason });
      response.writeHead(200, { "content-type": "text/event-stream" });
      const send = (type: string, data: object) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send("message_start", { message: { ...base, content: [], stop_reason: null } });
      send("content_block_start", { index: 0, content_block: isTool ? { ...block, input: {} } : { type: "text", text: "" } });
      send("content_block_delta", {
        index: 0,
        delta: isTool ? { type: "input_json_delta", partial_json: JSON.stringify(step.input) } : { type: "text_delta", text: step.text },
      });
      send("content_block_stop", { index: 0 });
      send("message_delta", { delta: { stop_reason, stop_sequence: null }, usage });
      send("message_stop", {});
      response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    /** Alles, was das Modell zuletzt zu sehen bekam. */
    seen: () => requests.at(-1)?.body ?? "",
    /** Nur die Werkzeugergebnisse, für lesbare Fehlermeldungen. */
    toolResults: () => {
      const messages: { content: unknown }[] = JSON.parse(requests.at(-1)?.body ?? '{"messages":[]}').messages;
      return JSON.stringify(messages.flatMap(({ content }) => (Array.isArray(content) ? content : [])).filter((block) => block.type === "tool_result"));
    },
    close: () => { server.closeAllConnections(); server.close(); },
  };
}
