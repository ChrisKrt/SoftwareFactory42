import { useCallback, useState } from 'react';
import type { BuiltInAgent, Harness, HarnessFile, HarnessKind } from '../../server/harness.ts';
import { api, useShared } from './api.ts';
import { AGENTS, AGENT_IDS } from '@factory/workflow/agents';
import { language, t } from './i18n.ts';
import { Code, Markdown } from './markdown.tsx';
import { Icon } from './ui.tsx';
import { useLoad } from './use-load.ts';
import { useWorkbench } from './workbench.tsx';

/** Reihenfolge und Ort, an dem GitHub Copilot oder Claude Code solche Dateien erwarten. */
const KINDS: { kind: HarnessKind; icon: string; title(): string; purpose(): string; place: string }[] = [
  { kind: 'instructions', icon: 'book', title: () => 'Instructions', purpose: () => t('Regeln, die für jeden Auftrag gelten', 'Rules that apply to every task'), place: 'AGENTS.md' },
  { kind: 'agent', icon: 'hubot', title: () => t('Agent-Dateien', 'Agent files'), purpose: () => t('Eigene Agenten mit Rolle und Werkzeugen', 'Custom agents with a role and tools'), place: '.github/agents/' },
  { kind: 'skill', icon: 'lightbulb', title: () => 'Skills', purpose: () => t('Anleitungen, die ein Agent bei Bedarf nachlädt', 'Guides an agent loads when it needs them'), place: '.github/skills/' },
  { kind: 'prompt', icon: 'comment-discussion', title: () => 'Prompts', purpose: () => t('Vorlagen für wiederkehrende Aufträge', 'Templates for recurring tasks'), place: '.github/prompts/' },
  { kind: 'hook', icon: 'zap', title: () => 'Hooks', purpose: () => t('Befehle, die Copilot bei bestimmten Ereignissen ausführt', 'Commands Copilot runs on certain events'), place: '.github/hooks/' },
  { kind: 'mcp', icon: 'mcp', title: () => t('MCP-Server', 'MCP servers'), purpose: () => t('Zusätzliche Werkzeuge über das Model Context Protocol', 'Extra tools through the Model Context Protocol'), place: '.mcp.json' },
  { kind: 'settings', icon: 'settings-gear', title: () => t('Einstellungen', 'Settings'), purpose: () => t('Konfiguration der Factory und der KI-Werkzeuge', 'Configuration of the factory and the AI tools'), place: 'factory/factory.config.json' },
];

const AGENT_TITLES: Record<string, () => string> = {
  planung: () => t('Planung', 'Planning'), planreview: () => t('Planreview', 'Plan review'), tests: () => t('Akzeptanztests', 'Acceptance tests'), implementierung: () => t('Implementierung', 'Implementation'),
  security: () => t('Security im Refinement', 'Security in refinement'),
  ...Object.fromEntries(AGENT_IDS.map((id) => [`chat-${id}`, () => `Chat: ${AGENTS[id].title[language]}`])),
};
const agentTitle = (agent: BuiltInAgent) => AGENT_TITLES[agent.id]?.() ?? agent.title;
const agentsTitle = () => t('Agenten der Factory', 'Factory agents');

export const harnessPath = (id: string) => `harness/${encodeURIComponent(id)}`;
/** Kurzname für Reiter und Brotkrumen. Ein Skill heißt nach seinem Ordner, sonst hießen alle SKILL.md. */
export const harnessLabel = (id: string) => (id.startsWith('agent:') ? AGENT_TITLES[id.slice(6)]?.() ?? id.slice(6).replace(/^review-/, 'Review: ') : id.endsWith('/SKILL.md') ? id.split('/').at(-2)! : id.split('/').at(-1)!);

const load = () => api.harness();

function Used({ used }: { used: boolean }) {
  return <span className="state" data-used={used}><Icon name={used ? 'pass-filled' : 'circle-slash'} />{used ? t('wird geladen', 'loaded') : t('wird nicht geladen', 'not loaded')}</span>;
}

export function HarnessTree() {
  const { data, error } = useLoad(load);
  const { path } = useWorkbench();
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!data) return <p className="empty">{t('Wird geladen …', 'Loading …')}</p>;
  const row = (id: string, label: string, icon: string, used: boolean) => (
    <li key={id}><a className="row" href={`#/${harnessPath(id)}`} title={id.startsWith('agent:') ? label : id} aria-current={path === harnessPath(id) ? 'page' : undefined}>
      <Icon name={icon} /><span className="row-text">{label}</span><span className="used-dot" data-used={used} /><span className="sr">, {used ? t('wird geladen', 'loaded') : t('wird nicht geladen', 'not loaded')}</span>
    </a></li>
  );
  return (
    <nav className="tree" aria-label="Harness">
      <ul><li><a className="row" href="#/harness" aria-current={path === 'harness' ? 'page' : undefined}><Icon name="list-tree" /><span className="row-text">{t('Übersicht', 'Overview')}</span></a></li></ul>
      <details open>
        <summary className="row group"><Icon name="chevron-right" />{agentsTitle()}<span className="count">{data.agents.length}</span></summary>
        <ul>{data.agents.filter((agent) => agent.phase !== 'review').map((agent) => row(`agent:${agent.id}`, agentTitle(agent), 'hubot', true))}</ul>
        <details className="nested" open={path.includes('agent%3Areview-') || undefined}>
          <summary className="row"><Icon name="chevron-right" /><span className="row-text">Review</span><span className="count">{data.agents.filter((agent) => agent.phase === 'review').length}</span></summary>
          <ul>{data.agents.filter((agent) => agent.phase === 'review').map((agent) => row(`agent:${agent.id}`, agentTitle(agent).replace(/^Review: /, ''), 'hubot', true))}</ul>
        </details>
      </details>
      {KINDS.map(({ kind, icon, title }) => {
        const files = data.files.filter((file) => file.kind === kind);
        return (
          <details key={kind} open={files.length > 0}>
            <summary className="row group"><Icon name="chevron-right" />{title()}<span className="count">{files.length}</span></summary>
            {files.length ? <ul>{files.map((file) => row(file.path, file.name, icon, file.used))}</ul> : <p className="empty">{t('Nicht vorhanden', 'None')}</p>}
          </details>
        );
      })}
    </nav>
  );
}

export function HarnessPage({ id }: { id: string | null }) {
  const { data, error } = useLoad(load);
  if (error) return <div className="page"><p className="error" role="alert">{error}</p></div>;
  if (!data) return <p className="empty">{t('Wird geladen …', 'Loading …')}</p>;
  if (!id) return <Summary harness={data} />;
  if (id.startsWith('agent:')) {
    const agent = data.agents.find((entry) => entry.id === id.slice(6));
    return agent ? <AgentView agent={agent} /> : <p className="empty">{t('Diesen Agenten gibt es nicht.', 'This agent does not exist.')}</p>;
  }
  const file = data.files.find((entry) => entry.path === id || entry.attachments.includes(id));
  return file ? <FileView key={id} path={id} file={file} /> : <p className="empty">{t('Diese Datei gehört nicht zum Harness.', 'This file is not part of the harness.')}</p>;
}

function Summary({ harness }: { harness: Harness }) {
  const unused = harness.files.filter((file) => !file.used).length;
  return (
    <div className="page harness-page">
      <h1>Harness</h1>
      <p className="lead">{t('Alles, was die Agenten der Factory steuert. Gezeigt wird der letzte Commit, denn aus ihm entstehen ihre Arbeitskopien.', 'Everything that steers the factory’s agents. This shows the latest commit, because their working copies are created from it.')}</p>
      {unused > 0 && <p className="notices">{t(
        `${unused === 1 ? 'Eine Datei liegt' : `${unused} Dateien liegen`} im Repository, aber die Factory lädt sie noch nicht. Von sich aus bekommen die Agenten nur ihren eingebauten Auftrag und AGENTS.md im Hauptordner.`,
        `${unused === 1 ? 'One file is' : `${unused} files are`} in the repository, but the factory does not load ${unused === 1 ? 'it' : 'them'} yet. By default, agents only get their built-in task and the AGENTS.md in the root folder.`,
      )}</p>}
      <ul className="harness-list">
        <li>
          <Icon name="robot" />
          <div><h2>{agentsTitle()}</h2><p>{t('Im Code der Factory festgelegt, mit Auftrag und Rechten', 'Defined in the factory’s code, with their task and permissions')}</p></div>
          <ul>{harness.agents.filter((agent) => agent.phase !== 'review').map((agent) => <li key={agent.id}><a href={`#/${harnessPath(`agent:${agent.id}`)}`}>{agentTitle(agent)}</a><span className="small">{agent.writes ? t('schreibt', 'writes') : t('liest nur', 'read-only')}</span></li>)}
            <li><span>{t(`${harness.agents.filter((agent) => agent.phase === 'review').length} Review-Agenten`, `${harness.agents.filter((agent) => agent.phase === 'review').length} review agents`)}</span><span className="small">{t('lesen nur', 'read-only')}</span></li></ul>
        </li>
        {KINDS.map(({ kind, icon, title, purpose, place }) => {
          const files = harness.files.filter((file) => file.kind === kind);
          return (
            <li key={kind} data-empty={files.length === 0 || undefined}>
              <Icon name={icon} />
              <div><h2>{title()}</h2><p>{purpose()}</p></div>
              {files.length ? <ul>{files.map((file) => <li key={file.path}><a href={`#/${harnessPath(file.path)}`}>{file.name}</a><Used used={file.used} /></li>)}</ul> : <p className="small">{t('Nicht vorhanden. Üblicher Ort:', 'None. Usual place:')} <code>{place}</code></p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function AgentView({ agent }: { agent: BuiltInAgent }) {
  const runtime = useShared().overview?.runtime.name;
  return (
    <div className="page">
      <p className="kicker"><Icon name="hubot" /> {agentsTitle()}</p>
      <h1>{agentTitle(agent)}</h1>
      <dl className="facts">
        <div><dt>{t('Rechte', 'Permissions')}</dt><dd>{agent.writes ? t('Dateien im Worktree ändern, Shell-Befehle nur mit deiner Bestätigung', 'Change files in the worktree, shell commands only with your approval') : t('Nur Dateien lesen', 'Read files only')}</dd></div>
        {runtime && <div><dt>{t('KI', 'AI')}</dt><dd>{runtime}</dd></div>}
        <div><dt>{t('Festgelegt in', 'Defined in')}</dt><dd><code>packages/workflow/src/{agent.phase === 'refinement' || agent.phase === 'diskussion' ? 'conversation-prompts.ts' : 'prompts.ts'}</code></dd></div>
      </dl>
      <h2>{t('Auftrag', 'Task')}</h2>
      <p className="small">{t('Im Lauf stehen echte Tickets und Inhalte an Stelle von „…“.', 'In a run, real tickets and content replace “…”.')}</p>
      <pre className="prompt" tabIndex={0}>{agent.prompt}</pre>
    </div>
  );
}

const LANGUAGE: Record<string, string> = { json: 'json', yml: 'yaml', yaml: 'yaml', sh: 'bash', ps1: 'powershell', js: 'javascript', mjs: 'javascript', ts: 'typescript', py: 'python', md: 'markdown' };

function FileView({ path, file }: { path: string; file: HarnessFile }) {
  const { data, error } = useLoad(useCallback(() => api.harnessFile(path), [path]));
  const [source, setSource] = useState(false);
  const main = path === file.path;
  const markdown = path.endsWith('.md');
  const text = data?.text ?? '';
  const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const firstLine = text.slice(0, text.length - body.length).split('\n').length;
  const kind = KINDS.find((entry) => entry.kind === file.kind)!;
  return (
    <>
      <div className="crumbs">
        <nav aria-label={t('Pfad', 'Path')}><a href="#/harness">Harness</a><Icon name="chevron-right" /><span>{kind.title()}</span><Icon name="chevron-right" /><span>{path}</span></nav>
        <Used used={file.used} />
        {markdown && <div className="segments"><button type="button" aria-pressed={!source} onClick={() => setSource(false)}>{t('Vorschau', 'Preview')}</button><button type="button" aria-pressed={source} onClick={() => setSource(true)}>{t('Quelltext', 'Source')}</button></div>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!data ? !error && <p className="empty">{t('Wird geladen …', 'Loading …')}</p> : markdown && !source ? (
        <article className="document">
          {main && (file.description || file.attachments.length > 0) && (
            <section className="panel skill-head" aria-label={t('Angaben zur Datei', 'About this file')}>
              <h2>{file.name}</h2>
              {file.description && <p>{file.description}</p>}
              {file.attachments.length > 0 && <p className="small">{t('Weitere Dateien:', 'More files:')} {file.attachments.map((entry) => <a key={entry} href={`#/${harnessPath(entry)}`}>{entry.slice(file.path.length - 'SKILL.md'.length)}</a>)}</p>}
            </section>
          )}
          <Markdown text={body} firstLine={firstLine} />
        </article>
      ) : <div className="document source"><Code source={text} language={LANGUAGE[path.split('.').at(-1)!] ?? ''} numbers={1} /></div>}
    </>
  );
}
