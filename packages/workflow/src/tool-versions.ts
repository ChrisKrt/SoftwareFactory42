/** Vergleich der festgelegten Versionen von Node und npm mit den veröffentlichten. */

export interface Release {
  version: string;
  security?: boolean;
}

export interface ToolState {
  /** Neuester Stand der festgelegten Hauptversion, falls neuer als festgelegt. */
  update: string | null;
  /** Unter den fehlenden Ständen ist ein Sicherheitsupdate. */
  security: boolean;
  /** Neueste höhere Hauptversion. Der Wechsel ist eine eigene Entscheidung. */
  major: string | null;
}

const STABLE = /^(\d+)\.(\d+)\.(\d+)$/;
const compare = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
const majorOf = (version: string) => Number(version.split('.')[0]);

export function toolState(pinned: string, releases: readonly Release[]): ToolState {
  if (!STABLE.test(pinned)) throw new Error(`Keine genaue Version: „${pinned}“`);
  const stable = releases.filter(({ version }) => STABLE.test(version)).sort((a, b) => compare(a.version, b.version));
  if (!stable.some(({ version }) => version === pinned)) throw new Error(`Die Version ${pinned} ist nicht veröffentlicht.`);
  const newer = stable.filter(({ version }) => majorOf(version) === majorOf(pinned) && compare(version, pinned) > 0);
  const highest = stable.at(-1)!.version;
  return {
    update: newer.at(-1)?.version ?? null,
    security: newer.some(({ security }) => security),
    major: majorOf(highest) > majorOf(pinned) ? highest : null,
  };
}
