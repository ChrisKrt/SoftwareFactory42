/** Ausnahme von CON-004: Die Aktualisierungen von Dependabot haben keine Task und schließen kein Ticket. */

export const UPDATE_BOT = 'dependabot[bot]';

const MANIFEST = /^(?:(?:apps|packages)\/[^/]+\/)?package\.json$|^package-lock\.json$/;
const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const USES = /^\s*(?:-\s+)?uses:\s+[\w.-]+(?:\/[\w.-]+)+@[\w./-]+(?:\s+#.*)?\s*$/;

export interface PullCommit {
  /** Konto, das den Pull Request geöffnet hat. */
  pullAuthor: string;
  /** Konto, dem GitHub den Commit zuordnet. Es folgt aus der E-Mail-Adresse, die jeder frei wählen kann. */
  author: string | null;
  /** GitHub hat die Signatur geprüft. Erst das belegt den Autor. */
  verified: boolean;
  files: readonly string[];
  /** Hinzugefügte und entfernte Zeilen der Workflows, ohne das führende + oder -. */
  workflowLines: readonly string[];
}

/** Ob für den Commit die Ausnahme gelten soll. Sonst gilt CON-004 wie für jeden anderen. */
export function claimsBotUpdate({ pullAuthor, author }: PullCommit): boolean {
  return pullAuthor === UPDATE_BOT && author === UPDATE_BOT;
}

export function botUpdateProblems({ verified, files, workflowLines }: PullCommit): string[] {
  const problems: string[] = [];
  if (!verified) problems.push('Die Signatur des Commits ist nicht bestätigt, er kann nicht von Dependabot stammen.');
  const foreign = files.filter((file) => !MANIFEST.test(file) && !WORKFLOW.test(file));
  if (foreign.length) problems.push(`Eine Aktualisierung ändert nur Manifest- und Lockdateien, nicht ${foreign.join(', ')}.`);
  if (workflowLines.some((line) => !USES.test(line))) problems.push('In Workflows darf eine Aktualisierung nur die Version hinter „uses:“ ändern.');
  return problems;
}
