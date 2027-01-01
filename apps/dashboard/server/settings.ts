import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { LANGUAGES } from '@factory/workflow';
import type { Language } from '@factory/workflow';
import { z } from 'zod';

const schema = z.object({ language: z.enum(LANGUAGES) });

/** Einstellungen der Person auf diesem Rechner. Ohne Datei gelten sie nur bis zum Ende des Prozesses. */
export class Settings {
  readonly #file: string | null;
  #language: Language = 'de';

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
      if (text !== null) settings.#language = schema.parse(JSON.parse(text)).language;
    }
    return settings;
  }

  /** Sprache der Oberfläche. Ihr folgen Commits, Tickets aus dem Refinement und Antworten der KI. */
  get language(): Language {
    return this.#language;
  }

  async setLanguage(language: Language): Promise<void> {
    if (this.#file) {
      await mkdir(dirname(this.#file), { recursive: true });
      await writeFile(this.#file, `${JSON.stringify({ language }, null, 2)}\n`);
    }
    this.#language = language;
  }
}
