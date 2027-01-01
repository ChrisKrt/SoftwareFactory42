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
}

export interface SpecHit extends SpecEntry {
  /** Fundstelle bei einer Suche. */
  excerpt: string | null;
}

const FOLDER = join('sys42', 'spec', 'wiki');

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
    for (const { markdown, ...entry } of await this.#pages()) {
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
  return { id: field('id'), title: field('title'), type: field('type'), status: field('status'), path, markdown: source.slice(match?.[0].length ?? 0) };
}
