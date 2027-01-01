import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/** Nur diese Variablen erreichen den Agenten. Tokens und API-Schlüssel gehören nicht dazu. */
const PASS_THROUGH = [
  "PATH", "PATHEXT", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMDATA",
  "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL", "TZ",
  "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS",
];

export interface Isolation {
  /** Leeres Benutzerverzeichnis nur für diesen Auftrag. */
  home: string;
  env: Record<string, string>;
  dispose(): Promise<void>;
}

/** Hält persönliche Einstellungen, Anmeldungen und Secrets vom Agenten fern. */
export function isolate(): Isolation {
  const home = mkdtempSync(path.join(tmpdir(), "factory-run-"));
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && PASS_THROUGH.includes(name.toUpperCase())) env[name] = value;
  }
  const appData = path.join(home, "AppData", "Roaming");
  const localAppData = path.join(home, "AppData", "Local");
  for (const dir of [appData, localAppData]) mkdirSync(dir, { recursive: true });
  Object.assign(env, {
    HOME: home,
    USERPROFILE: home,
    APPDATA: appData,
    LOCALAPPDATA: localAppData,
    GH_CONFIG_DIR: path.join(home, "gh"),
    GIT_TERMINAL_PROMPT: "0",
  });
  return {
    home,
    env,
    // rmSync würde bei EBUSY unter Windows nicht wiederholen und ein fertiges Ergebnis in einen Fehler verwandeln.
    dispose: () => rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }),
  };
}

/** Beide Runtimes erhalten dieselben Projektregeln, unabhängig davon, was ein SDK selbst laden würde. */
export function projectInstructions(worktree: string): string {
  const file = path.join(worktree, "AGENTS.md");
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}

export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
