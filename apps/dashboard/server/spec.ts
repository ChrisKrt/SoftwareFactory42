import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

export interface SpecEntry {
  id: string;
  title: string;
  type: string;
  status: string;
  path: string;
}

export interface SpecPage extends SpecEntry {
  markdown: string;
  /** Zeile der Datei, in der `markdown` beginnt. */
  firstLine: number;
  /** Verweise aus dem Frontmatter, je Feld. */
  links: { field: string; ids: string[] }[];
}

export interface SpecHit extends SpecEntry {
  /** Fundstelle bei einer Suche. */
  excerpt: string | null;
}

const FOLDER = join('sys42', 'spec', 'wiki');

/** IDs aller Qualitätsanforderungen. Ohne Spezifikation gibt es keine. */
export async function qualityIds(root: string): Promise<Set<string>> {
  const files = await readdir(join(root, FOLDER, 'quality-requirements')).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return new Set(files.flatMap((file) => /^(QR-\d{3})\b.*\.md$/.exec(file)?.[1] ?? []));
}

/** Liest die Markdown-Dateien bei jeder Anfrage neu: Das Repository bleibt die Quelle. */
export class Specification {
  readonly #root: string;

  constructor(root: string) {
    this.#root = root;
  }

  async #pages(): Promise<SpecPage[]> {
    const folder = join(this.#root, FOLDER);
    const files = (await readdir(folder, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile() && /^[A-Z]+-\d+.*\.md$/.test(entry.name))
      .map((entry) => join(entry.parentPath, entry.name));
    const pages = await Promise.all(files.map(async (file) => parse(await readFile(file, 'utf8'), relative(this.#root, file).split(sep).join('/'))));
    return pages.sort((a, b) => a.id.localeCompare(b.id));
  }

  async search(query: string): Promise<SpecHit[]> {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const hits: SpecHit[] = [];
    for (const { markdown, firstLine, links, ...entry } of await this.#pages()) {
      const text = `${entry.id} ${entry.title}\n${markdown}`;
      if (!words.every((word) => text.toLowerCase().includes(word))) continue;
      const line = words.length ? markdown.split('\n').find((candidate) => words.some((word) => candidate.toLowerCase().includes(word))) : undefined;
      hits.push({ ...entry, excerpt: line?.trim().slice(0, 200) ?? null });
    }
    return hits;
  }

  async page(id: string): Promise<SpecPage | null> {
    return (await this.#pages()).find((entry) => entry.id === id) ?? null;
  }
}

function parse(source: string, path: string): SpecPage {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  const field = (name: string) => new RegExp(`^${name}:[ \\t]*(.*)$`, 'm').exec(match?.[1] ?? '')?.[1]?.trim().replace(/^(["'])(.*)\1$/, '$2') ?? '';
  const head = match?.[0] ?? '';
  const links = (match?.[1] ?? '').split(/^(?=[\w-]+:)/m).flatMap((block) => {
    const ids = [...new Set([...block.matchAll(/\[\[([A-Z]+-\d+)/g)].map((entry) => entry[1]!))];
    return ids.length ? [{ field: block.slice(0, block.indexOf(':')), ids }] : [];
  });
  return { id: field('id'), title: field('title'), type: field('type'), status: field('status'), path, markdown: source.slice(head.length), firstLine: head.split('\n').length, links };
}
