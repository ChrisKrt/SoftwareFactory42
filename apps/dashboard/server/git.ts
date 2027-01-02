import { randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { runSandboxed } from '@factory/agent-runtime';
import type { Rule, Screenshots, StackedCommit, TestReport, Workspace } from '@factory/workflow';
import type { FactoryConfig } from './config.ts';
import { exec } from './exec.ts';
import { parseJUnit } from './junit.ts';

/**
 * Hooks sind aus: Ein Agent könnte sie im Worktree ändern und so Code außerhalb seiner Sandbox starten.
 * Aus demselben Grund gibt es keinen fsmonitor.
 */
const SAFE = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false'];

export async function git(cwd: string, args: readonly string[], env?: NodeJS.ProcessEnv, input?: string): Promise<string> {
  const result = await exec('git', [...SAFE, ...args], { cwd, input, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env } });
  if (result.code !== 0) throw new Error(`git ${args[0]}: ${result.stderr.trim() || result.stdout.trim()}`);
  return result.stdout.trimEnd();
}

/**
 * Regeln des Projekts aus einem Commit. Im Worktree könnte ein Agent sie geändert haben.
 * Ist AGENTS.md ein Symlink, zählt sein Ziel im selben Commit.
 */
export async function projectInstructions(root: string, commit: string): Promise<string> {
  const answer = await git(root, ['cat-file', '--batch', '--follow-symlinks'], undefined, `${commit}:AGENTS.md\n`);
  const end = answer.indexOf('\n');
  const head = end < 0 ? answer : answer.slice(0, end);
  if (/^[0-9a-f]+ blob \d+$/.test(head)) return end < 0 ? '' : answer.slice(end + 1);
  if (head === `${commit}:AGENTS.md missing`) return '';
  throw new Error(`AGENTS.md lässt sich in Commit ${commit.slice(0, 8)} nicht lesen: ${head}`);
}

/** Hier liegen die Rego-Regeln eines Repositories. Agenten können den Ordner nicht ändern. */
export const RULES_FOLDER = 'factory/policies';

/** Rego-Regeln des Projekts aus einem Commit, aus demselben Grund. */
export async function projectRules(root: string, commit: string): Promise<Rule[]> {
  // Jeder Eintrag lautet „<Modus> <Art> <Hash>\t<Pfad>“.
  const entries = (await git(root, ['ls-tree', '-r', '-z', '--full-tree', commit, '--', `${RULES_FOLDER}/`])).split('\0').filter((entry) => entry.endsWith('.rego'));
  return Promise.all(entries.map(async (entry) => {
    const [head, name] = entry.split('\t') as [string, string];
    const [mode, , hash] = head.split(' ') as [string, string, string];
    if (!mode.startsWith('100')) throw new Error(`${name} muss eine Datei sein, keine Verknüpfung.`);
    return { name, rego: await git(root, ['cat-file', 'blob', hash]) };
  }));
}

export interface CheckoutState {
  commit: string;
  /** Gründe, die einen Dispatch blockieren. Beheben muss sie die Person selbst. */
  problems: string[];
}

export async function checkoutState(root: string): Promise<CheckoutState> {
  const problems: string[] = [];
  const [commit, branch, status] = await Promise.all([
    git(root, ['rev-parse', 'HEAD']),
    git(root, ['rev-parse', '--abbrev-ref', 'HEAD']),
    git(root, ['status', '--porcelain']),
  ]);
  if (branch !== 'main') problems.push(`Der Checkout steht auf „${branch}“ statt auf main.`);
  if (status) problems.push('Der Checkout enthält nicht committete Änderungen.');
  try {
    // ls-remote ändert lokal nichts: Pull bleibt Sache der Person.
    const remote = (await git(root, ['ls-remote', 'origin', 'refs/heads/main'])).split(/\s/)[0];
    if (!remote) problems.push('origin hat keinen Branch main.');
    else if (branch === 'main' && remote !== commit) problems.push('Das lokale main entspricht nicht origin/main. Bitte selbst pullen.');
  } catch (error) {
    problems.push(`origin/main ließ sich nicht prüfen: ${(error as Error).message}`);
  }
  return { commit, problems };
}

/** Zugangsdaten für den Push. Leer heißt: die Git-Anmeldung der Person. */
export type PushCredentials = () => Promise<NodeJS.ProcessEnv>;

export function slug(title: string): string {
  return title.replace(/^\[[^\]]*\]\s*/, '').toLowerCase()
    .replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '') || 'feature';
}

const MAX_DIFF = 300_000;
/** Ein hängender Browser darf den Run nicht aufhalten. */
const SCREENSHOT_LIMIT = 5 * 60_000;
const MAX_IMAGE = 5 * 1024 * 1024;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Eigener Branch ohne gemeinsame Historie mit main. Löschen würde die Bilder aller PRs entfernen. */
const SCREENSHOT_BRANCH = 'pr-screenshots';

/** Führt den Testbefehl aus. Nur die Demo ersetzt die Sandbox, weil dort kein fremder Code läuft. */
export type RunCommand = typeof runSandboxed;

type RunCommands = Pick<FactoryConfig, 'repository' | 'screenshotCommand' | 'setupCommand' | 'testCommand' | 'testFilePattern'>;

export class GitWorkspace implements Workspace {
  readonly path: string;
  readonly branch: string;
  readonly #config: RunCommands;
  readonly #credentials: PushCredentials;
  readonly #runCommand: RunCommand;

  private constructor(path: string, branch: string, config: RunCommands, credentials: PushCredentials, runCommand: RunCommand) {
    this.path = path;
    this.branch = branch;
    this.#config = config;
    this.#credentials = credentials;
    this.#runCommand = runCommand;
  }

  static async create(input: { root: string; worktrees: string; branch: string; commit: string; config: FactoryConfig; credentials: PushCredentials; runCommand?: RunCommand }): Promise<GitWorkspace> {
    const path = join(input.worktrees, basename(input.root), input.branch.replaceAll('/', '-'));
    await mkdir(join(path, '..'), { recursive: true });
    await git(input.root, ['worktree', 'add', '-b', input.branch, path, input.commit]);
    return new GitWorkspace(path, input.branch, input.config, input.credentials, input.runCommand ?? runSandboxed);
  }

  /** Nur für Runs, die nie begonnen haben. Begonnene Arbeit bleibt zur Übergabe liegen. */
  async discard(root: string): Promise<void> {
    await git(root, ['worktree', 'remove', '--force', this.path]);
    await git(root, ['branch', '-D', this.branch]);
  }

  get testCommand(): string {
    return this.#config.testCommand.replaceAll('{report}', '<Bericht>');
  }

  async prepare(signal: AbortSignal): Promise<void> {
    if (!this.#config.setupCommand) return;
    const [command, ...args] = this.#config.setupCommand;
    const result = await exec(command!, args, { cwd: this.path, signal, windowsScript: true, env: childEnvironment() });
    if (result.code !== 0) throw new Error(`Einrichtung des Worktrees schlug fehl: ${result.stderr.trim().slice(-1000)}`);
  }

  head(): Promise<string> {
    return git(this.path, ['rev-parse', 'HEAD']);
  }

  async changedFiles(since: string): Promise<string[]> {
    const [tracked, untracked] = await Promise.all([
      git(this.path, ['diff', '--name-only', '--no-renames', '-z', since]),
      git(this.path, ['ls-files', '--others', '--exclude-standard', '-z']),
    ]);
    return [...new Set([...tracked.split('\0'), ...untracked.split('\0')].filter(Boolean))].sort();
  }

  async diff(since: string): Promise<string> {
    const text = await git(this.path, ['diff', '--no-ext-diff', '--no-textconv', since, 'HEAD']);
    return text.length <= MAX_DIFF ? text : `${text.slice(0, MAX_DIFF)}\n[Diff gekürzt. Lies die übrigen Dateien im Worktree: ${(await this.changedFiles(since)).join(', ')}]`;
  }

  async commit(message: string): Promise<string> {
    await this.#onBranch();
    await git(this.path, ['add', '--all']);
    if (await git(this.path, ['status', '--porcelain'])) await git(this.path, ['commit', '--quiet', '-m', message]);
    return this.head();
  }

  async restack(base: string, commits: readonly StackedCommit[]): Promise<void> {
    await this.#onBranch();
    const reviewed = await git(this.path, ['rev-parse', 'HEAD^{tree}']);
    const trees = new Map<string, Map<string, string>>();
    const filesOf = async (commit: string) => {
      const known = trees.get(commit);
      if (known) return known;
      // Jeder Eintrag lautet „<Modus> <Art> <Hash>\t<Pfad>“.
      const entries = (await git(this.path, ['ls-tree', '-r', '-z', '--full-tree', commit])).split('\0').filter(Boolean);
      const files = new Map(entries.map((entry) => [entry.slice(entry.indexOf('\t') + 1), entry.slice(0, entry.indexOf('\t'))]));
      trees.set(commit, files);
      return files;
    };
    // Eigener Index, damit der Worktree bis zum letzten Schritt unberührt bleibt.
    const folder = await mkdtemp(join(tmpdir(), 'factory-index-'));
    const env = { GIT_INDEX_FILE: join(folder, 'index') };
    try {
      await git(this.path, ['read-tree', base], env);
      let parent = base;
      let tree = await git(this.path, ['rev-parse', `${base}^{tree}`]);
      for (const { message, files } of commits) {
        const removed: string[] = [];
        const added: string[] = [];
        for (const { path, from } of files) {
          const entry = (await filesOf(from)).get(path);
          if (entry) added.push(`${entry}\t${path}\0`);
          else removed.push(`0 ${'0'.repeat(40)}\t${path}\0`);
        }
        // Entferntes zuerst: Ein Ordner kann eine gleichnamige Datei ersetzen.
        await git(this.path, ['update-index', '-z', '--index-info'], env, [...removed, ...added].join(''));
        const next = await git(this.path, ['write-tree'], env);
        if (next === tree) throw new Error(`Ohne eigene Änderung gibt es keinen Commit: ${message.split('\n')[0]}`);
        parent = await git(this.path, ['commit-tree', next, '-p', parent, '-F', '-'], undefined, message);
        tree = next;
      }
      if (tree !== reviewed) throw new Error('Der Stand der Commits weicht vom geprüften ab.');
      await git(this.path, ['reset', '--soft', parent]);
    } finally {
      await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }

  async runTests(signal: AbortSignal): Promise<TestReport> {
    // Die Sandbox erlaubt Schreiben nur im Worktree. Der Bericht verschwindet vor dem nächsten Commit.
    const report = `.factory-${randomUUID()}.xml`;
    const file = join(this.path, report);
    try {
      const result = await this.#runCommand({ command: this.#config.testCommand.replaceAll('{report}', report), worktree: this.path, signal });
      if (result.status === 'aborted') signal.throwIfAborted();
      if (result.status !== 'completed') throw new Error(`Der Testlauf ist gescheitert: ${result.error ?? result.status}`);
      const xml = await readFile(file, 'utf8').catch(() => '');
      return { exitCode: result.exitCode ?? 1, cases: parseJUnit(xml), output: result.output.trim().slice(-6000) };
    } finally {
      await rm(file, { force: true });
    }
  }

  get screenshotCommand(): string | null {
    return this.#config.screenshotCommand?.replaceAll('{folder}', '<Ordner>') ?? null;
  }

  async takeScreenshots(signal: AbortSignal): Promise<Screenshots> {
    const command = this.#config.screenshotCommand;
    if (command === null) throw new Error('Für dieses Repository ist kein Befehl für Screenshots eingerichtet.');
    const name = `.factory-${randomUUID()}`;
    const folder = join(this.path, name);
    await mkdir(folder);
    try {
      const limited = AbortSignal.any([signal, AbortSignal.timeout(SCREENSHOT_LIMIT)]);
      const result = await this.#runCommand({ command: command.replaceAll('{folder}', name), worktree: this.path, signal: limited });
      signal.throwIfAborted();
      const problem = result.status === 'aborted' ? `Der Befehl war nach ${SCREENSHOT_LIMIT / 60_000} Minuten nicht fertig.` : result.status !== 'completed' ? `Der Befehl ist gescheitert: ${result.error ?? result.status}` : result.exitCode === 0 ? null : `Der Befehl endete mit Code ${result.exitCode}.`;
      return { images: await readImages(folder), problem, output: result.output.trim().slice(-6000) };
    } finally {
      await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }

  async publishScreenshots(images: ReadonlyMap<string, Uint8Array>): Promise<Map<string, string>> {
    const ref = `refs/heads/${SCREENSHOT_BRANCH}`;
    const credentials = await this.#credentials();
    const folder = await mkdtemp(join(tmpdir(), 'factory-bilder-'));
    try {
      const entries: { name: string; path: string; line: string }[] = [];
      for (const [name, image] of images) {
        const file = join(folder, `${name}.png`);
        await writeFile(file, image);
        const path = `${this.branch}/${name}.png`;
        entries.push({ name, path, line: `100644 ${await git(this.path, ['hash-object', '-w', '--no-filters', file])}\t${path}\0` });
      }
      for (let attempt = 1; ; attempt += 1) {
        const parent = (await git(this.path, ['ls-remote', 'origin', ref], credentials)).split(/\s/)[0];
        const env = { GIT_INDEX_FILE: join(folder, `index-${attempt}`) };
        if (parent) {
          await git(this.path, ['fetch', '--quiet', '--no-tags', 'origin', ref], credentials);
          await git(this.path, ['read-tree', parent], env);
        }
        await git(this.path, ['update-index', '-z', '--index-info'], env, entries.map(({ line }) => line).join(''));
        const commit = await git(this.path, ['commit-tree', await git(this.path, ['write-tree'], env), ...(parent ? ['-p', parent] : []), '-F', '-'], undefined, `Screenshots: ${this.branch}`);
        try {
          await git(this.path, ['push', 'origin', `${commit}:${ref}`], credentials);
        } catch (error) {
          // Ein anderer Run kann dazwischen abgelegt haben.
          if (attempt < 3) continue;
          throw error;
        }
        const { owner, name } = this.#config.repository;
        // Mit Commit statt Branch, damit die Adresse genau dieses Bild zeigt.
        return new Map(entries.map((entry) => [entry.name, `https://github.com/${owner}/${name}/blob/${commit}/${entry.path}?raw=true`]));
      }
    } finally {
      await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }

  async read(commit: string, path: string): Promise<string | null> {
    if (!(await git(this.path, ['ls-tree', '--full-tree', commit, '--', path]))) return null;
    return git(this.path, ['cat-file', 'blob', `${commit}:${path}`]);
  }

  isTestFile(path: string): boolean {
    return new RegExp(this.#config.testFilePattern).test(path);
  }

  async push(): Promise<void> {
    await this.#onBranch();
    try {
      await git(this.path, ['push', 'origin', `HEAD:refs/heads/${this.branch}`], await this.#credentials());
    } catch (error) {
      const text = (error as Error).message;
      throw new Error(/workflow/i.test(text) ? `GitHub lehnt den Push ab, weil er Dateien unter .github/workflows ändert. Diese Änderung muss die Person selbst einreichen. (${text})` : text);
    }
  }

  async #onBranch(): Promise<void> {
    const current = await git(this.path, ['rev-parse', '--abbrev-ref', 'HEAD']);
    if (current !== this.branch) throw new Error(`Der Worktree steht auf „${current}“ statt auf „${this.branch}“.`);
  }
}

/**
 * Code des Agenten hat den Ordner gefüllt, und die Bilder werden öffentlich. Deshalb zählen nur echte PNG-Dateien
 * direkt darin: Eine Verknüpfung könnte auf Dateien zeigen, die der Agent selbst nicht lesen darf.
 */
export async function readImages(folder: string): Promise<Map<string, Uint8Array>> {
  const images = new Map<string, Uint8Array>();
  const info = await lstat(folder).catch(() => null);
  if (!info?.isDirectory() || (await realpath(folder)) !== join(await realpath(join(folder, '..')), basename(folder))) return images;
  for (const entry of await readdir(folder)) {
    const name = /^([a-z0-9][a-z0-9-]*)\.png$/.exec(entry)?.[1];
    const file = join(folder, entry);
    const stat = name ? await lstat(file) : null;
    if (!name || !stat?.isFile() || stat.nlink !== 1 || stat.size > MAX_IMAGE) continue;
    const image = await readFile(file);
    if (image.subarray(0, PNG.length).equals(PNG)) images.set(name, image);
  }
  return images;
}

const SECRET = /TOKEN|SECRET|PASSWORD|API_?KEY|CREDENTIAL|^FACTORY_APP_|^GH_|^GITHUB_|^SSH_AUTH_SOCK$|^NODE_TEST_CONTEXT$|^NODE_OPTIONS$/i;

/** Die Einrichtung braucht Netz und läuft ohne Sandbox, aber vor dem ersten Agenten und ohne Zugangsdaten in der Umgebung. */
export function childEnvironment(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !SECRET.test(name)));
}
