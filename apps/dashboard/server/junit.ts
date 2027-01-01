import type { TestReport } from '@factory/workflow';

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };

function decode(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex?: string, dec?: string, name?: string) => {
    if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
    if (dec) return String.fromCodePoint(Number(dec));
    return ENTITIES[name ?? ''] ?? all;
  });
}

/**
 * Liest die Testfälle eines JUnit-Berichts. `failure` ist ein fachlicher Fehlschlag,
 * `error` heißt: nicht ausführbar. Ausgaben in CDATA werden vorher entfernt.
 */
export function parseJUnit(xml: string): TestReport['cases'] {
  const clean = xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  const cases: TestReport['cases'] = [];
  for (const match of clean.matchAll(/<testcase\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const name = /(?:^|\s)name=(?:"([^"]*)"|'([^']*)')/.exec(match[1]!);
    const content = match[2] ?? '';
    cases.push({
      name: decode(name?.[1] ?? name?.[2] ?? ''),
      status: /<error\b/.test(content) ? 'nicht ausführbar' : /<failure\b/.test(content) ? 'fehlgeschlagen' : /<skipped\b/.test(content) ? 'übersprungen' : 'bestanden',
    });
  }
  return cases;
}
