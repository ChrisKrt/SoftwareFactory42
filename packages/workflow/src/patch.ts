/** LEFT ist der Stand vor der Änderung, RIGHT der danach. Die Namen kommen aus der API von GitHub. */
export interface DiffPoint {
  side: 'LEFT' | 'RIGHT';
  line: number;
}

/** Zusammenhängende Zeilen im Diff einer Datei. */
export interface DiffLines {
  path: string;
  from: DiffPoint;
  to: DiffPoint;
}

export interface DiffRow {
  kind: 'abschnitt' | 'gleich' | 'neu' | 'alt' | 'hinweis';
  old: number | null;
  new: number | null;
  text: string;
  /** Nummer des Abschnitts. Ein Kommentar darf nicht darüber hinausgehen. */
  hunk: number;
}

/** Zerlegt den Patch einer Datei, so wie GitHub und `git diff` ihn ab der ersten `@@`-Zeile liefern. */
export function parsePatch(patch: string): DiffRow[] {
  const rows: DiffRow[] = [];
  let before = 0;
  let after = 0;
  let hunk = 0;
  for (const line of patch.split('\n')) {
    const start = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (start) {
      before = Number(start[1]);
      after = Number(start[2]);
      rows.push({ kind: 'abschnitt', old: null, new: null, text: line, hunk: ++hunk });
    } else if (line.startsWith('+')) rows.push({ kind: 'neu', old: null, new: after++, text: line.slice(1), hunk });
    else if (line.startsWith('-')) rows.push({ kind: 'alt', old: before++, new: null, text: line.slice(1), hunk });
    else if (line.startsWith('\\')) rows.push({ kind: 'hinweis', old: null, new: null, text: line.slice(2), hunk });
    else rows.push({ kind: 'gleich', old: before++, new: after++, text: line.slice(1), hunk });
  }
  return rows;
}

export function pointOf(row: DiffRow): DiffPoint | null {
  if (row.new !== null) return { side: 'RIGHT', line: row.new };
  return row.old === null ? null : { side: 'LEFT', line: row.old };
}

const indexOf = (rows: readonly DiffRow[], point: DiffPoint) => rows.findIndex((row) => (point.side === 'RIGHT' ? row.new : row.old) === point.line);

/** Erste und letzte Zeile einer Markierung. null: Es gibt sie in diesem Diff nicht. */
export function findLines(rows: readonly DiffRow[], lines: Pick<DiffLines, 'from' | 'to'>): { first: number; last: number } | null {
  const first = indexOf(rows, lines.from);
  const last = indexOf(rows, lines.to);
  return first < 0 || last < first ? null : { first, last };
}

const SIGN = { neu: '+', alt: '-', gleich: ' ', abschnitt: '', hinweis: '\\ ' };
export const formatRows = (rows: readonly DiffRow[]): string => rows.map((row) => `${SIGN[row.kind]}${row.text}`).join('\n');

/** `12–14`, entfernte Zeilen mit Minus davor. */
export function linesLabel({ from, to }: Pick<DiffLines, 'from' | 'to'>): string {
  const name = (point: DiffPoint) => `${point.side === 'LEFT' ? '−' : ''}${point.line}`;
  return name(from) === name(to) ? name(from) : `${name(from)}–${name(to)}`;
}
