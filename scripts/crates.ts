/** Ausgabe von `cargo metadata`, soweit gebraucht. */
export interface CargoMetadata {
  packages: { id: string; name: string; version: string; license: string | null; manifest_path: string; targets: { kind: string[] }[] }[];
  resolve: { root: string; nodes: { id: string; deps: { pkg: string; dep_kinds: { kind: string | null }[] }[] }[] };
}

/** Alle fremden Bausteine. Makros und Bauhilfen laufen nur beim Übersetzen und gelten nicht als ausgeliefert. */
export function crates({ packages, resolve }: CargoMetadata): (CargoMetadata['packages'][number] & { shipped: boolean })[] {
  const nodes = new Map(resolve.nodes.map((node) => [node.id, node]));
  const macros = new Set(packages.filter(({ targets }) => targets.some(({ kind }) => kind.includes('proc-macro'))).map(({ id }) => id));
  const shipped = new Set<string>();
  const open = [resolve.root];
  for (let id = open.pop(); id !== undefined; id = open.pop()) {
    if (shipped.has(id) || macros.has(id)) continue;
    shipped.add(id);
    for (const { pkg, dep_kinds } of nodes.get(id)!.deps) if (dep_kinds.some(({ kind }) => kind === null)) open.push(pkg);
  }
  return packages.filter(({ id }) => id !== resolve.root).map((entry) => ({ ...entry, shipped: shipped.has(entry.id) }));
}
