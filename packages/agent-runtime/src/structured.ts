import { z } from "zod";

type Parsed = { data: unknown } | { problem: string };

/** Ergänzt den Auftrag für Modelle, deren Anbieter ein Schema nicht erzwingt. */
export function withSchema(prompt: string, schema: Record<string, unknown>): string {
  return `${prompt}\n\n## Form der Antwort\n\nDeine letzte Nachricht besteht nur aus einem JSON-Objekt nach diesem JSON Schema, ohne Text davor oder danach:\n\n${JSON.stringify(schema)}`;
}

export function correction(problem: string): string {
  return `Deine letzte Nachricht passt nicht zum verlangten JSON Schema: ${problem}\n\nSchick das vollständige Ergebnis noch einmal, nur als JSON-Objekt.`;
}

/** Liest das Ergebnis und prüft es gegen das Schema. Auch Anbieter, die ein Schema annehmen, halten es nicht immer ein. */
export function parseData(text: string, schema: Record<string, unknown>): Parsed {
  const candidates = [text, /```(?:json)?\s*\n([\s\S]*)\n\s*```/.exec(text)?.[1], text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)];
  for (const candidate of candidates) {
    if (!candidate) continue;
    let data: unknown;
    try {
      data = JSON.parse(candidate);
    } catch {
      continue;
    }
    const checked = z.fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0]).safeParse(data);
    return checked.success ? { data } : { problem: checked.error.issues.map((issue) => `${issue.path.join(".") || "Wurzel"}: ${issue.message}`).join("; ") };
  }
  return { problem: "Sie enthält kein gültiges JSON." };
}
