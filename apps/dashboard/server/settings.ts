import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { LANGUAGES } from '@factory/workflow';
import type { Language } from '@factory/workflow';
import { z } from 'zod';

/** Wofür ein Modell gewählt ist: Chat samt Refinement oder Feature-Läufe. */
export const MODEL_USES = ['chat', 'lauf'] as const;
export type ModelUse = (typeof MODEL_USES)[number];

const model = z.string().nullable().default(null);
const schema = z.object({
  language: z.enum(LANGUAGES).default('de'),
  /** null: Voreinstellung aus factory/factory.config.json. */
  models: z.object({ chat: model, lauf: model }).default({ chat: null, lauf: null }),
});
type Values = z.infer<typeof schema>;

/** Einstellungen der Person auf diesem Rechner. Ohne Datei gelten sie nur bis zum Ende des Prozesses. */
export class Settings {
  readonly #file: string | null;
  #values: Values = schema.parse({});

  private constructor(file: string | null) {
    this.#file = file;
  }

  static async load(file: string | null): Promise<Settings> {
    const settings = new Settings(file);
    if (file) {
      const text = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (text !== null) settings.#values = schema.parse(JSON.parse(text));
    }
    return settings;
  }

  /** Sprache der Oberfläche. Ihr folgen Commits, Tickets aus dem Refinement und Antworten der KI. */
  get language(): Language {
    return this.#values.language;
  }

  get models(): Readonly<Values['models']> {
    return this.#values.models;
  }

  setLanguage(language: Language): Promise<void> {
    return this.#save({ ...this.#values, language });
  }

  setModel(use: ModelUse, id: string | null): Promise<void> {
    return this.#save({ ...this.#values, models: { ...this.#values.models, [use]: id } });
  }

  async #save(values: Values): Promise<void> {
    if (this.#file) {
      await mkdir(dirname(this.#file), { recursive: true });
      await writeFile(this.#file, `${JSON.stringify(values, null, 2)}\n`);
    }
    this.#values = values;
  }
}
