/** Eine Zeile des Commit-Graphen. Spalten zählen ab 0. */
export interface GraphRow {
  column: number;
  /** Linien von der Oberkante: durchlaufend oder zum Punkt dieses Commits. */
  above: { from: number; to: number }[];
  /** Linien zur Unterkante: durchlaufend oder vom Punkt zu den Eltern. */
  below: { from: number; to: number }[];
}

/** Verteilt Commits auf Spalten. `commits` muss Kinder vor Eltern liefern, wie `git log --topo-order`. */
export function layoutCommits(commits: readonly { hash: string; parents: readonly string[] }[]): { rows: GraphRow[]; width: number } {
  /** Je Spalte der Commit, auf den die Linie zuläuft. */
  const lanes: (string | null)[] = [];
  const free = () => { const index = lanes.indexOf(null); return index === -1 ? lanes.length : index; };
  let width = 1;
  const rows = commits.map(({ hash, parents }): GraphRow => {
    const known = lanes.indexOf(hash);
    const column = known === -1 ? free() : known;
    const above = lanes.flatMap((target, from) => (target === null ? [] : [{ from, to: target === hash ? column : from }]));
    const passing = lanes.flatMap((target, from) => (target === null || target === hash ? [] : [{ from, to: from }]));
    for (const [index, target] of lanes.entries()) if (target === hash) lanes[index] = null;
    lanes[column] = null;
    const below = [...passing];
    for (const [index, parent] of parents.entries()) {
      // Der erste Parent setzt die eigene Linie fort, damit der Hauptzweig gerade bleibt.
      const existing = index === 0 ? -1 : lanes.indexOf(parent);
      const to = index === 0 ? column : existing === -1 ? free() : existing;
      lanes[to] = parent;
      below.push({ from: column, to });
    }
    width = Math.max(width, lanes.length, column + 1);
    return { column, above, below };
  });
  return { rows, width };
}
