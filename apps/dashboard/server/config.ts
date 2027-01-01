import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PLANNING_MODES } from '@factory/workflow';
import { z } from 'zod';

const command = z.array(z.string().min(1)).min(1);

const configSchema = z.object({
  repository: z.object({ owner: z.string().min(1), name: z.string().min(1) }),
  /** Genau ein GitHub Project. `number` steht in dessen URL. */
  project: z.object({
    owner: z.string().min(1),
    ownerType: z.enum(['user', 'organization']),
    number: z.number().int().positive().nullable(),
    statusField: z.string().default('Status'),
    sprintField: z.string().default('Sprint'),
  }),
  roles: z.object({ productOwners: z.array(z.string()), architectureLeads: z.array(z.string()) }),
  /**
   * Womit Agenten laufen: `copilot` mit dem Copilot-Abo der angemeldeten Person, `copilot-anthropic` und `claude`
   * mit der Claude API. Zugangsdaten stehen nie hier (runtime.ts).
   */
  agent: z.object({ runtime: z.enum(['copilot', 'copilot-anthropic', 'claude']), model: z.string().min(1) }),
  /** Voreinstellung beim Start eines Features: `mit-review`, `ohne-review` (nur Plan) oder `ohne` (weder Plan noch Planreview). */
  planning: z.enum(PLANNING_MODES).default('mit-review'),
  /** Läuft einmal je Worktree, bevor Agenten starten. */
  setupCommand: command.nullable(),
  /** Eine Zeile für die Shell. Läuft in der Sandbox und muss einen JUnit-Bericht nach `{report}` schreiben. */
  testCommand: z.string().includes('{report}', 'braucht den Platzhalter {report}'),
  /**
   * Nimmt Bilder für die Beschreibung des PR auf und legt sie als PNG in den Ordner `{folder}`. Läuft wie die Tests in der Sandbox.
   * null: Der PR nennt die sichtbaren Änderungen ohne Bild.
   */
  screenshotCommand: z.string().includes('{folder}', 'braucht den Platzhalter {folder}').nullable().default(null),
  /** Regulärer Ausdruck für Pfade, die vor dem Test first Gate geändert werden dürfen. */
  testFilePattern: z.string().refine((value) => { try { new RegExp(value); return true; } catch { return false; } }, 'ist kein gültiger regulärer Ausdruck'),
});

export type FactoryConfig = z.infer<typeof configSchema>;

export async function loadConfig(root: string): Promise<FactoryConfig> {
  const file = join(root, 'factory.config.json');
  const parsed = configSchema.safeParse(JSON.parse(await readFile(file, 'utf8')));
  if (!parsed.success) throw new Error(`${file}: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}
