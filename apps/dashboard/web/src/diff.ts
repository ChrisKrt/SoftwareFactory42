/** Zeilenweiser Vergleich im Format von `diff`, über die längste gemeinsame Teilfolge. */
export function lineDiff(before: string, after: string): string {
  const a = before.replaceAll('\r\n', '\n').split('\n');
  const b = after.replaceAll('\r\n', '\n').split('\n');
  const common = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) common[i]![j] = a[i] === b[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
  const lines: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { lines.push(`  ${a[i++]}`); j++; }
    else if (i < a.length && (j === b.length || common[i + 1]![j]! >= common[i]![j + 1]!)) lines.push(`- ${a[i++]}`);
    else lines.push(`+ ${b[j++]}`);
  }
  return lines.join('\n');
}

/** Lässt lange unveränderte Abschnitte aus einem Ergebnis von `lineDiff` weg. */
export function compactDiff(diff: string, around = 2): string {
  const lines = diff.split('\n');
  const near = lines.map((_, index) => lines.slice(Math.max(0, index - around), index + around + 1).some((line) => !line.startsWith('  ')));
  return lines.flatMap((line, index) => (near[index] ? [line] : index === 0 || near[index - 1] ? ['  …'] : [])).join('\n');
}
