export interface Node { id: string; needs: readonly string[] }

/**
 * Ordnet Jobs in Spalten: Jeder steht rechts von allem, was er braucht.
 * Kanten, die schon über einen anderen Job laufen, fallen weg, damit keine Linie Karten kreuzt.
 */
export function layoutJobs<T extends Node>(jobs: readonly T[]): { columns: T[][]; edges: { from: string; to: string }[] } {
  const byId = new Map(jobs.map((job) => [job.id, job]));
  const needs = (job: T) => job.needs.filter((id) => byId.has(id) && id !== job.id);
  const depths = new Map<string, number>();
  const depth = (job: T, path: ReadonlySet<string>): number => {
    const known = depths.get(job.id);
    if (known !== undefined) return known;
    // Ein Kreis ist in GitHub ungültig, darf die Anzeige aber nicht aufhängen.
    if (path.has(job.id)) return 0;
    const inner = new Set(path).add(job.id);
    const result = Math.max(-1, ...needs(job).map((id) => depth(byId.get(id)!, inner))) + 1;
    depths.set(job.id, result);
    return result;
  };
  const columns: T[][] = [];
  for (const job of jobs) (columns[depth(job, new Set())] ??= []).push(job);
  for (let index = 1; index < columns.length; index++) {
    const before = columns.slice(0, index).flatMap((column) => column.map((job, row) => [job.id, row] as const));
    const rows = new Map(before);
    const weight = (job: T) => { const all = needs(job).map((id) => rows.get(id) ?? 0); return all.reduce((sum, row) => sum + row, 0) / (all.length || 1); };
    columns[index] = (columns[index] ?? []).toSorted((a, b) => weight(a) - weight(b));
  }
  const reaches = (from: string, target: string, seen = new Set<string>()): boolean => {
    if (seen.has(from)) return false;
    seen.add(from);
    return needs(byId.get(from)!).some((id) => id === target || reaches(id, target, seen));
  };
  const edges = jobs.flatMap((job) => needs(job).filter((id) => !needs(job).some((other) => other !== id && reaches(other, id))).map((from) => ({ from, to: job.id })));
  return { columns, edges };
}
