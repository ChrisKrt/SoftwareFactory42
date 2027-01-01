import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentRuntime } from '@factory/workflow';
import type { FactoryConfig } from '../server/config.ts';
import { Conversations } from '../server/conversations.ts';
import { Factory } from '../server/factory.ts';
import { exec } from '../server/exec.ts';
import { childEnvironment, git } from '../server/git.ts';
import { PullRequests } from '../server/pull-requests.ts';
import { Settings } from '../server/settings.ts';
import { Specification } from '../server/spec.ts';
import { DemoAgent } from './demo-agent.ts';
import { MemoryBacklog } from './memory-backlog.ts';
import { MemoryPullRequests } from './memory-pull-requests.ts';
import { storyBody } from './story-body.ts';

export const DEMO_CONFIG: FactoryConfig = {
  repository: { owner: 'demo', name: 'demo' },
  project: { owner: 'demo', ownerType: 'user', number: 1, statusField: 'Status', sprintField: 'Sprint' },
  roles: { productOwners: ['demo-person'], architectureLeads: [] },
  agent: { runtime: 'copilot', model: 'demo' },
  planning: 'mit-review',
  setupCommand: null,
  testCommand: 'node --test --test-reporter=junit --test-reporter-destination={report}',
  testFilePattern: '^test/',
};

/** Echtes Git-Repository mit eigenem origin in einem Temp-Ordner, GitHub und KI sind ersetzt. */
export async function createDemo(options: { delay: number; runtime?: AgentRuntime | string; watchInterval?: number }) {
  const folder = await mkdtemp(join(tmpdir(), 'factory-demo-'));
  const origin = join(folder, 'origin.git');
  const root = join(folder, 'checkout');
  await mkdir(root);
  await git(folder, ['init', '--quiet', '--bare', '--initial-branch=main', origin]);
  await git(root, ['init', '--quiet', '--initial-branch=main']);
  for (const [key, value] of [['user.name', 'Factory Demo'], ['user.email', 'demo@example.invalid'], ['commit.gpgsign', 'false']]) await git(root, ['config', key!, value!]);
  await writeFile(join(root, 'package.json'), '{ "name": "demo", "type": "module", "private": true }\n');
  await git(root, ['add', '--all']);
  await git(root, ['commit', '--quiet', '-m', 'chore: Demo anlegen']);
  await git(root, ['remote', 'add', 'origin', origin]);
  await git(root, ['push', '--quiet', 'origin', 'main']);

  const backlog = new MemoryBacklog();
  backlog.add({ type: 'Feature', title: '[Feature] Stories suchen und filtern', status: 'Ready', sprint: 'Sprint 1', body: '### Gemeinsamer Nutzen\n\nStories schnell finden.\n\n### Verknüpfte systems42-Anforderungen\n\n- FR-001' });
  backlog.add({ type: 'User Story', title: '[Story] Stories nach Text durchsuchen', status: 'Ready', sprint: 'Sprint 1', parent: 1, body: storyBody('Als entwickelnde Person möchte ich Stories durchsuchen, damit ich sie schnell finde.', `Scenario: Suche findet passende Stories
  Given zwei Stories im Backlog
  When ich nach "run" suche
  Then sehe ich nur die passende Story

Scenario: Suche ohne Treffer
  Given zwei Stories im Backlog
  When ich nach "xyz" suche
  Then ist die Liste leer`) });
  backlog.add({ type: 'User Story', title: '[Story] Stories nach Sprint filtern', status: 'Ready', sprint: 'Sprint 1', parent: 1, body: storyBody('Als entwickelnde Person möchte ich nach Sprint filtern, damit ich die aktuelle Arbeit sehe.', `Scenario: Filter zeigt einen Sprint
  Given Stories in zwei Sprints
  When ich "Sprint 1" wähle
  Then sehe ich nur Stories aus Sprint 1`) });
  backlog.add({ type: 'User Story', title: '[Story] Suche speichern', parent: 1, body: '### User Story\n\nAls entwickelnde Person möchte ich eine Suche speichern.' });
  backlog.add({ type: 'Bug', title: 'Lange Titel laufen aus der Karte', status: 'Ready', sprint: 'Sprint 2' });
  backlog.add({ type: 'Chore', title: 'Abhängigkeiten aktualisieren', status: 'Done', open: false });

  const shared = {
    root,
    worktrees: join(folder, 'worktrees'),
    config: DEMO_CONFIG,
    backlog,
    runtime: options.runtime ?? new DemoAgent(options.delay),
    submitter: backlog.submitter(),
    settings: await Settings.load(null),
  };
  const factory = new Factory({
    ...shared,
    demo: true,
    runCommand: async ({ command, worktree, signal }) => {
      const [, ...args] = command.split(' ');
      const result = await exec(process.execPath, args, { cwd: worktree, env: childEnvironment(), ...(signal ? { signal } : {}) });
      return { status: 'completed', exitCode: result.code, output: `${result.stdout}\n${result.stderr}` };
    },
    ...(options.watchInterval === undefined ? {} : { watchInterval: options.watchInterval }),
  });
  // Diskutiert wird die echte Spezifikation der Factory.
  const specification = new Specification(join(import.meta.dirname, '../../..'));
  const pullStore = new MemoryPullRequests(backlog, origin);
  const pulls = new PullRequests(pullStore, () => backlog.login());
  const openConversations = () => new Conversations({ ...shared, pulls, storage: join(folder, 'conversations'), factory, specification });
  return { factory, conversations: openConversations(), openConversations, pulls, pullStore, specification, backlog, folder, root, origin };
}
