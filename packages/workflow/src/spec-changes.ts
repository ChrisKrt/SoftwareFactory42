/** Änderungen an der Spezifikation im selben Pull Request wie Tests und Code (CC-002). */

const SCENARIO = /^\s*(?:Scenario(?: Outline)?|Szenario(?:grundriss)?|Example|Beispiel):\s*(.*)$/i;

export interface Scenario {
  title: string;
  gherkin: string;
}

/** Was die Agenten an der Spezifikation ändern dürfen. Inbox und Archiv gehören der Person und dem Capture. */
export function isSpecFile(path: string): boolean {
  return /^sys42\/spec\/(?:wiki\/.+\.md|index\.md)$/.test(path);
}

/** Gherkin-Szenarien in Tickets und Seiten. Ein Szenario endet am nächsten, am Ende des Codeblocks oder an einer Überschrift. */
export function scenariosIn(text: string): Scenario[] {
  const found: { title: string; lines: string[] }[] = [];
  let current: string[] | null = null;
  for (const line of text.replaceAll('\r\n', '\n').split('\n')) {
    const match = SCENARIO.exec(line);
    if (match) {
      current = [line.trim()];
      found.push({ title: match[1]!.trim(), lines: current });
    } else if (/^\s*```|^##/.test(line)) current = null;
    else if (line.trim()) current?.push(line.trim());
  }
  return found.map(({ title, lines }) => ({ title, gherkin: lines.join('\n') }));
}

export interface SpecChange {
  path: string;
  kind: 'neu' | 'geändert' | 'entfernt';
  /** before und after: null heißt, das Kriterium gab es vorher nicht bzw. gibt es nicht mehr. */
  criteria: { title: string; before: string | null; after: string | null }[];
}

/** Vergleicht die Stände selbst, damit eine geänderte Vorgabe auch dann auffällt, wenn der Agent sie nicht nennt. */
export function specChange(path: string, before: string | null, after: string | null): SpecChange {
  const count = new Map<string, number>();
  // Gleiche Titel auf einer Seite der Reihe nach unterscheiden.
  const keyed = (text: string | null) => {
    count.clear();
    return new Map(scenariosIn(text ?? '').map((entry) => {
      const index = (count.get(entry.title) ?? 0) + 1;
      count.set(entry.title, index);
      return [`${entry.title}\n${index}`, entry] as const;
    }));
  };
  const old = keyed(before);
  const now = keyed(after);
  const criteria = [...new Set([...old.keys(), ...now.keys()])]
    .map((key) => ({ title: (now.get(key) ?? old.get(key))!.title, before: old.get(key)?.gherkin ?? null, after: now.get(key)?.gherkin ?? null }))
    .filter((entry) => entry.before !== entry.after);
  return { path, kind: before === null ? 'neu' : after === null ? 'entfernt' : 'geändert', criteria };
}
