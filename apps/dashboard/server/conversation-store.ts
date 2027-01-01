import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ConversationState } from '@factory/workflow';
import { z } from 'zod';

export interface StoredConversation {
  /** Feature, für das während des Refinements kein Run starten darf. */
  family: number | null;
  state: ConversationState;
}

// Prüft nur, ob die Datei ein Gespräch dieser Fassung ist. Geschrieben hat sie das Dashboard selbst.
const schema = z.object({
  version: z.literal(1),
  family: z.number().nullable(),
  state: z.looseObject({ id: z.uuid(), startedAt: z.string(), status: z.enum(['antwortet', 'bereit', 'beendet']), topic: z.looseObject({ kind: z.enum(['refinement', 'diskussion']) }), messages: z.array(z.looseObject({})) }),
});

/** Gespräche als Dateien im Benutzerordner, eine je Gespräch. */
export class ConversationStore {
  readonly #folder: string;
  #writing: Promise<void> = Promise.resolve();

  constructor(folder: string) {
    this.#folder = folder;
  }

  /** Älteste zuerst. Eine unlesbare Datei bleibt liegen und hält den Start nicht auf. */
  async load(): Promise<StoredConversation[]> {
    const names = await readdir(this.#folder).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const found: StoredConversation[] = [];
    for (const name of names.filter((entry) => entry.endsWith('.json'))) {
      try {
        found.push(schema.parse(JSON.parse(await readFile(join(this.#folder, name), 'utf8'))) as unknown as StoredConversation);
      } catch {
        console.warn(`Das gespeicherte Gespräch ${join(this.#folder, name)} ist nicht lesbar und wird übersprungen.`);
      }
    }
    return found.sort((a, b) => a.state.startedAt.localeCompare(b.state.startedAt));
  }

  /** Schreibt der Reihe nach und ersetzt die Datei erst, wenn die neue vollständig ist. */
  save({ family, state }: StoredConversation): void {
    const file = join(this.#folder, `${state.id}.json`);
    this.#writing = this.#writing.then(async () => {
      await mkdir(this.#folder, { recursive: true });
      await writeFile(`${file}.neu`, JSON.stringify({ version: 1, family, state }), { mode: 0o600 });
      await rename(`${file}.neu`, file);
    }).catch((error: unknown) => console.error(`Das Gespräch ließ sich nicht speichern: ${error instanceof Error ? error.message : String(error)}`));
  }

  flush(): Promise<void> {
    return this.#writing;
  }
}
