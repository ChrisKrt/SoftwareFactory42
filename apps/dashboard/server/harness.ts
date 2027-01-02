import { samplePrompts } from '@factory/workflow';
import type { AgentPhase } from '@factory/workflow';
import { CONFIG_FILE } from './config.ts';
import { RULES_FOLDER, git } from './git.ts';
import { agentAccess } from './runtime.ts';

export const HARNESS_KINDS = ['instructions', 'agent', 'skill', 'prompt', 'hook', 'mcp', 'settings'] as const;
export type HarnessKind = (typeof HARNESS_KINDS)[number];

export interface HarnessFile {
  path: string;
  kind: HarnessKind;
  name: string;
  description: string;
  /** Ob die Factory die Datei wirklich verwendet. Maßgeblich ist packages/agent-runtime. */
  used: boolean;
  /** Weitere Dateien im Ordner eines Skills. */
  attachments: string[];
}

/** Ein Agent, den die Factory selbst mitbringt. Sein Auftrag steht im Code, nicht in einer Datei des Repositories. */
export interface BuiltInAgent {
  id: string;
  title: string;
  phase: AgentPhase;
  writes: boolean;
  /** Auftrag mit Platzhaltern statt echter Tickets. */
  prompt: string;
}

export interface Harness {
  commit: string;
  files: HarnessFile[];
  agents: BuiltInAgent[];
}

const PATTERNS: [HarnessKind, RegExp][] = [
  ['instructions', /(^|\/)(AGENTS|CLAUDE|GEMINI)\.md$|^\.github\/copilot-instructions\.md$|^\.github\/instructions\/.+\.instructions\.md$|^\.claude\/rules\/.+\.md$/],
  ['skill', /^\.(github|claude|agents)\/skills\/.+\/SKILL\.md$/],
  ['agent', /^\.(github|claude)\/agents\/.+\.md$/],
  ['prompt', /^\.github\/prompts\/.+\.prompt\.md$|^\.claude\/commands\/.+\.md$/],
  ['hook', /^\.github\/hooks\/.+|^\.claude\/hooks\/.+/],
  ['mcp', /^(\.github\/|\.vscode\/)?\.?mcp\.json$/],
  ['settings', /^factory\/policies\/.+\.rego$|^factory\/factory\.config\.json$|^\.claude\/settings\.json$|^\.github\/copilot\/.+|^\.github\/workflows\/copilot-setup-steps\.ya?ml$/],
];
/** AGENTS.md liest projectInstructions() aus dem Start-Commit, die Konfiguration liest das Dashboard, die Rego-Regeln liest projectRules(). Alles andere lädt heute niemand. */
const USED = new Set(['AGENTS.md', CONFIG_FILE]);

/**
 * Liest den letzten Commit statt des Arbeitsordners: Aus ihm entstehen die Worktrees der Agenten.
 * Persönliche, nicht eingecheckte Dateien tauchen so gar nicht erst auf.
 */
export async function readHarness(root: string): Promise<Harness> {
  const [commit, listing] = await Promise.all([git(root, ['rev-parse', 'HEAD']), git(root, ['ls-tree', '-r', '-z', '--name-only', '--full-tree', 'HEAD'])]);
  const paths = listing.split('\0').filter(Boolean);
  const files = paths.flatMap((path) => {
    const kind = PATTERNS.find(([, pattern]) => pattern.test(path))?.[0];
    return kind ? [{ path, kind }] : [];
  });
  return {
    commit,
    files: await Promise.all(files.map(async ({ path, kind }) => {
      const meta = path.endsWith('.md') ? frontmatter(await show(root, path)) : {};
      const folder = path.slice(0, path.lastIndexOf('/') + 1);
      return {
        path, kind,
        name: meta.name ?? (kind === 'skill' ? folder.split('/').at(-2)! : path),
        description: meta.description ?? '',
        used: USED.has(path) || (path.startsWith(`${RULES_FOLDER}/`) && path.endsWith('.rego')),
        attachments: kind === 'skill' ? paths.filter((entry) => entry.startsWith(folder) && entry !== path) : [],
      };
    })),
    agents: samplePrompts().map((entry) => ({ ...entry, writes: agentAccess(entry.phase).writes })),
  };
}

/** null, wenn der Pfad nicht zum Harness gehört. So lässt sich nichts anderes aus dem Repository abfragen. */
export async function readHarnessFile(root: string, path: string): Promise<{ path: string; text: string } | null> {
  const { files } = await readHarness(root);
  const known = files.some((file) => file.path === path || file.attachments.includes(path));
  return known ? { path, text: await show(root, path) } : null;
}

const show = (root: string, path: string) => git(root, ['show', `HEAD:${path}`]);

function frontmatter(source: string): { name?: string; description?: string } {
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1] ?? '';
  const field = (name: string) => new RegExp(`^${name}:[ \\t]*(.+)$`, 'm').exec(head)?.[1]?.trim().replace(/^(["'])(.*)\1$/, '$2');
  const name = field('name');
  const description = field('description');
  return { ...(name ? { name } : {}), ...(description ? { description } : {}) };
}
