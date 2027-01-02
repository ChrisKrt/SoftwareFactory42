import { useState } from 'react';
import { AGENTS } from '@factory/workflow/agents';
import type { Proposal } from '@factory/workflow';
import { language, t } from './i18n.ts';
import { api, useAction, useShared } from './api.ts';
import { compactDiff, lineDiff } from './diff.ts';
import { Code, TicketLink } from './markdown.tsx';
import { PageLink } from './specification.tsx';
import { Icon, plainTitle } from './ui.tsx';

/** Eine offene Frage lässt sich nicht übernehmen: Sie bleibt in der Inbox, bis sie beantwortet ist. */
export const isApplicable = (proposal: Proposal) => proposal.state === 'offen' && !(proposal.kind === 'einordnen' && proposal.category === 'Offene Frage');

const CATEGORY: Record<string, string> = { 'Offene Frage': t('Offene Frage', 'Open question'), Duplikat: t('Duplikat', 'Duplicate') };
export const categoryLabel = (category: string) => CATEGORY[category] ?? category;

const source = ({ title, body }: { title: string; body: string }) => `${title}\n\n${body}`;

function Reference({ to }: { to: string }) {
  return to.startsWith('#') ? <TicketLink number={Number(to.slice(1))} /> : <PageLink id={to} />;
}

/** Überschrift eines Vorschlags. `short` lässt das Ticket weg, wenn es direkt darüber steht. */
function Heading({ proposal, short }: { proposal: Proposal; short: boolean }) {
  const ticket = (number: number, title: string) => <><TicketLink number={number} /> {plainTitle(title)}</>;
  switch (proposal.kind) {
    case 'ändern': return <><Icon name="diff-modified" /> <strong>{t('Ändern', 'Change')}:</strong> {ticket(proposal.number, proposal.after.title)}</>;
    case 'anlegen': return <><Icon name="diff-added" /> <strong>{t(`Neu: ${proposal.type}`, `New: ${proposal.type}`)}</strong> {plainTitle(proposal.after.title)}{proposal.parent !== null && <> {t('unter', 'under')} <TicketLink number={proposal.parent} /></>}</>;
    case 'entwurf': return <><Icon name="note" /> <strong>{t('Ticketentwurf', 'Ticket draft')}</strong> {proposal.state !== 'offen' && plainTitle(proposal.after.title)}</>;
    case 'einordnen': return (
      <>
        <Icon name="tag" /> {!short && <>{ticket(proposal.number, proposal.before.title)}: </>}<strong>{categoryLabel(proposal.category)}</strong>
        {proposal.duplicateOf !== null && <> {t('von', 'of')} <TicketLink number={proposal.duplicateOf} /></>}
        {proposal.parent !== null && <>, {t('passt zu', 'fits')} <TicketLink number={proposal.parent} /></>}
        {proposal.category === 'Bug' && (proposal.violates === null ? t(', verletzt keine bekannte User Story oder Qualitätsanforderung', ', violates no known user story or quality requirement') : <>, {t('verletzt', 'violates')} <Reference to={proposal.violates} /></>)}
      </>
    );
  }
}

const APPLY: Record<Proposal['kind'], string> = { ändern: t('Übernehmen', 'Apply'), anlegen: t('Anlegen', 'Create'), einordnen: t('Übernehmen', 'Apply'), entwurf: t('In die Inbox legen', 'Add to inbox') };

/** Ein Vorschlag mit genau dem Wortlaut, den das Dashboard beim Übernehmen schreibt. */
export function ProposalCard({ conversation, proposal, disabled = false, outdated = false, short = false }: { conversation: string; proposal: Proposal; disabled?: boolean; outdated?: boolean; short?: boolean }) {
  const { reload } = useShared();
  const { busy, error, perform } = useAction();
  const draft = proposal.kind === 'entwurf' && proposal.state === 'offen' ? proposal.after : null;
  const [title, setTitle] = useState(draft?.title ?? '');
  const [body, setBody] = useState(draft?.body ?? '');
  const open = proposal.state === 'offen';
  const settle = (action: 'übernehmen' | 'verwerfen') => void perform(async () => {
    await api.settleProposals(conversation, [proposal.id], action, draft && action === 'übernehmen' ? { title, body } : undefined);
    await reload();
  });
  return (
    <form className="card proposal" data-state={proposal.state} onSubmit={(event) => { event.preventDefault(); settle('übernehmen'); }}>
      <span className="title"><Heading proposal={proposal} short={short} /></span>
      {proposal.reason && <span className="small">{proposal.reason}</span>}
      {proposal.experts.map((expert) => <span key={expert} className="small"><Icon name="shield" /> {expert === 'security' ? t(`Abuse Stories und Threat Model: ${AGENTS.security.title.de}`, `Abuse stories and threat model: ${AGENTS.security.title.en}`) : expert}</span>)}
      {proposal.kind === 'ändern' && <details open={open}><summary><Icon name="chevron-right" />{t('Unterschied', 'Difference')}</summary><div tabIndex={0} role="region" aria-label={t(`Unterschied zu #${proposal.number}`, `Difference to #${proposal.number}`)}><Code source={compactDiff(lineDiff(source(proposal.before), source(proposal.after)))} language="diff" /></div></details>}
      {(proposal.kind === 'anlegen' || (proposal.kind === 'entwurf' && !draft)) && <details open={open}><summary><Icon name="chevron-right" />Text</summary><div tabIndex={0} role="region" aria-label={t('Text des Tickets', 'Ticket text')}><Code source={source(proposal.after)} language="markdown" /></div></details>}
      {draft && (
        <div className="stack">
          <label>{t('Titel', 'Title')}<input required maxLength={256} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
          <label>{t('Beschreibung', 'Description')}<textarea rows={8} required maxLength={60_000} value={body} onChange={(event) => setBody(event.target.value)} /></label>
          <span className="small">{t('Das Dashboard ergänzt, welcher Agent es entworfen und wer es geprüft hat.', 'The dashboard adds which agent drafted it and who reviewed it.')}</span>
        </div>
      )}
      {outdated && open && <span className="pill">{t('Veraltet: Das Ticket hat sich geändert', 'Outdated: the ticket has changed')}</span>}
      {(error ?? proposal.problem) && <p className="error" role="alert">{error ?? proposal.problem}</p>}
      {open ? (
        <footer>
          {isApplicable(proposal) && !outdated && <button type="submit" className="primary" disabled={busy || disabled}>{APPLY[proposal.kind]}</button>}
          <button type="button" disabled={busy || disabled} onClick={() => settle('verwerfen')}>{t('Verwerfen', 'Discard')}</button>
        </footer>
      ) : <span className="small" role="status"><Icon name={proposal.state === 'übernommen' ? 'pass-filled' : 'circle-slash'} /> {proposal.state === 'übernommen' ? <>{t('Übernommen', 'Applied')}{proposal.result && <>: <TicketLink number={proposal.result.number} /></>}</> : t('Verworfen', 'Discarded')}</span>}
    </form>
  );
}

export function Proposals({ conversation, proposals, disabled }: { conversation: string; proposals: readonly Proposal[]; disabled: boolean }) {
  const { reload } = useShared();
  const { busy, error, perform } = useAction();
  const [result, setResult] = useState('');
  // Ein Entwurf entsteht einzeln, sonst gingen ungespeicherte Anpassungen verloren.
  const applicable = proposals.filter((entry) => isApplicable(entry) && entry.kind !== 'entwurf');
  return (
    <div className="proposals">
      <ul className="proposals" aria-label={t('Vorschläge', 'Proposals')}>{proposals.map((proposal) => <li key={proposal.id}><ProposalCard conversation={conversation} proposal={proposal} disabled={disabled || busy} /></li>)}</ul>
      {(applicable.length > 1 || error || result) && (
        <div className="proposals-all">
          {applicable.length > 1 && <button type="button" disabled={disabled || busy} onClick={() => void perform(async () => {
            const { settled, failed } = await api.settleProposals(conversation, applicable.map((entry) => entry.id), 'übernehmen');
            setResult(failed ? t(`${settled} übernommen, ${failed} nicht. Der Grund steht am Vorschlag.`, `${settled} applied, ${failed} not. The reason is shown at the proposal.`) : t(`${settled} übernommen`, `${settled} applied`));
            await reload();
          })}><Icon name="check-all" /> {busy ? t('Wird übernommen …', 'Applying …') : t('Alle übernehmen', 'Apply all')}</button>}
          <span className="small" role="status">{result}</span>
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
