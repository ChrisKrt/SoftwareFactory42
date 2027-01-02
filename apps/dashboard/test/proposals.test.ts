import { expect, test } from 'vitest';
import { SECURITY_HEADINGS, keepSecurity, sections, withSecurity } from '@factory/workflow';
import type { AgentTask, Proposal } from '@factory/workflow';
import { storyBody } from '../demo/story-body.ts';
import { INBOX, answer, demo, hanging, say, script, settled, state, ticketView, type Demo } from './talk.ts';

const change = { number: 4, type: 'User Story' as const, title: 'Neu', body: 'Neu', reason: 'r', security: false };
const sorting = { number: 7, category: 'Chore' as const, duplicateOf: null, parent: null, violates: null, reason: 'r' };
const parts = { abuse1: 'Eins', abuse2: 'Zwei', actors: 'A', assets: 'S', boundaries: 'V', threats: 'T' };
const isExpert = (task: AgentTask) => 'abuse1' in (task.outputSchema!.properties as object);
const criteria = 'Scenario: A\n  Given a\n  When b\n  Then c';
/** Ohne Bedarf an einer neuen Security-Ausarbeitung: Nur der Titel ändert sich. */
const complete = ({ backlog }: Demo) => Object.assign(backlog.tickets.get(4)!, { body: storyBody('S', criteria) });

async function propose(created: Demo, view = ticketView(4)): Promise<{ id: string; proposals: Proposal[] }> {
  const { id } = await created.conversations.start(view, say('Los'));
  const { messages, error } = await settled(created, id);
  expect(error).toBeNull();
  return { id, proposals: messages[1]!.proposals };
}
const securityOf = (body: string) => SECURITY_HEADINGS.filter((heading) => sections(body).get(heading));
const proposalsOf = (created: Demo, id: string) => state(created, id).messages.flatMap((entry) => entry.proposals);

test('arbeitet eine Story über Rückfrage aus; erst das Übernehmen ändert GitHub', async () => {
  const created = await demo();
  const { conversations, factory, backlog } = created;
  const before = structuredClone(backlog.tickets);
  const { id } = await conversations.start(ticketView(4), say('Arbeite dieses Ticket aus.'));
  expect((await settled(created, id)).messages[1]!.questions).toHaveLength(1);
  await conversations.say(id, say('Eigener Name'));
  const last = (await settled(created, id)).messages.at(-1)!;
  expect(last).toMatchObject({ agent: 'refinement', rejected: [], notices: [], proposals: [{ kind: 'ändern', number: 4, experts: ['security'] }, { kind: 'anlegen', parent: 1, experts: ['security'] }] });
  expect(last.steps.filter((step) => step.tool === 'Security-Experte').map((step) => step.target)).toEqual(['#4', '„[Story] Gespeicherte Suche löschen“']);
  expect(backlog.tickets).toEqual(before);

  expect(await conversations.settle(id, last.proposals.map((entry) => entry.id), 'übernehmen')).toEqual({ settled: 2, failed: 0 });
  const [, added] = proposalsOf(created, id);
  expect(backlog.tickets.get(added!.result!.number)).toMatchObject({ parent: 1, status: 'Backlog' });
  expect((await factory.overview()).tickets.find((entry) => entry.number === 4)).toMatchObject({ missing: [], status: 'Backlog' });
  for (const { kind, ...proposal } of proposalsOf(created, id)) expect(securityOf((proposal as { after: { body: string } }).after.body), kind).toHaveLength(3);
  await factory.changeStatus(4, 'Ready');
});

test('ein Agent kommt über seine Aufgabe nicht hinaus', async () => {
  const created = await demo(script(async () => answer({ changes: [change, { ...change, number: null }], sortings: [sorting], drafts: [{ title: 'D', body: 'D' }] })));
  const { agent: pull } = await created.pullStore.seed();
  const review = await propose(created, { kind: 'pull-request', number: pull });
  expect(review.proposals.map((entry) => entry.kind)).toEqual(['entwurf']);
  expect(state(created, review.id).messages[1]!.rejected.map((entry) => entry.reason)).toEqual(Array(3).fill('Review-Agent: Solche Vorschläge gehören nicht zu seiner Aufgabe.'));
  const inbox = await propose(created, INBOX);
  expect(inbox.proposals.map((entry) => entry.kind)).toEqual(['einordnen', 'entwurf']);
});

test('verwirft Änderungen außerhalb des Auftrags, doppelte und unveränderte', async () => {
  const created = await demo(script(async () => {
    const { title, body } = created.backlog.tickets.get(4)!;
    return answer({ changes: [{ ...change, title: title, body: `${body}\n\n` }, change, { ...change, number: 2 }, { ...change, number: 5, type: 'Bug' }] });
  }));
  complete(created);
  const { id, proposals } = await propose(created);
  expect(proposals).toEqual([]);
  expect(state(created, id).messages[1]!.rejected.map((entry) => entry.target)).toEqual(['#4', '#2', '#5']);
});

test('überschreibt nichts, was sich seit dem Vorschlag geändert hat oder ab „Doing“ steht', async () => {
  const created = await demo(script(async () => answer({ changes: [change] })));
  complete(created);
  const { conversations, factory, backlog } = created;
  const { id, proposals } = await propose(created);
  const apply = () => conversations.settle(id, [proposals[0]!.id], 'übernehmen');
  const { title, body } = backlog.tickets.get(4)!;
  await factory.editContent(4, { title: 'Von mir', body: 'Von mir' });
  expect(await apply()).toEqual({ settled: 0, failed: 1 });
  expect(proposalsOf(created, id)[0]).toMatchObject({ state: 'offen', problem: expect.stringContaining('inzwischen') });
  expect(backlog.tickets.get(4)!.title).toBe('Von mir');
  Object.assign(backlog.tickets.get(4)!, { title, body, status: 'Doing' });
  await apply();
  expect(proposalsOf(created, id)[0]!.problem).toContain('nur vor „Doing“');
  Object.assign(backlog.tickets.get(4)!, { status: 'Backlog' });
  expect(await apply()).toEqual({ settled: 1, failed: 0 });
  expect(backlog.tickets.get(4)!.title).toBe('Neu');
  await expect(apply()).rejects.toThrow('schon übernommen');
});

test('während eines Runs lässt sich zu seinem Feature nichts übernehmen', async () => {
  const created = await demo(script(async (task) => (isExpert(task) ? parts : task.role === 'Refinement-Agent' ? answer({ changes: [change] }) : hanging(task))));
  complete(created);
  const { id, proposals } = await propose(created);
  await created.factory.startFeature(1);
  await created.conversations.settle(id, [proposals[0]!.id], 'übernehmen');
  expect(proposalsOf(created, id)[0]!.problem).toContain('läuft ein Run');
  expect(created.backlog.tickets.get(4)!.title).not.toBe('Neu');
});

test('zwei Klicks zugleich schreiben nur einmal, ein verworfener Vorschlag nie', async () => {
  const created = await demo(script(async () => answer({ drafts: [{ title: 'A', body: 'A' }, { title: 'B', body: 'B' }] })));
  const { id, proposals: [first, second] } = await propose(created, INBOX);
  const before = created.backlog.tickets.size;
  const twice = await Promise.allSettled([1, 2].map(() => created.conversations.settle(id, [first!.id], 'übernehmen')));
  expect(twice.map((entry) => entry.status)).toEqual(['fulfilled', 'rejected']);
  expect(created.backlog.tickets.size).toBe(before + 1);
  await created.conversations.settle(id, [second!.id], 'verwerfen');
  await expect(created.conversations.settle(id, [second!.id], 'übernehmen')).rejects.toThrow('schon verworfen');
});

test('ein Ticketentwurf nennt Agent und Person und enthält deren Fassung', async () => {
  const created = await demo();
  const { id, proposals: [draft] } = await (async () => {
    const started = await created.conversations.start({ kind: 'seite', id: 'FR-001' }, say('Mach daraus ein Ticket.'));
    return { id: started.id, proposals: (await settled(created, started.id)).messages[1]!.proposals };
  })();
  await created.conversations.settle(id, [draft!.id], 'übernehmen', { title: 'Meine Fassung', body: 'Mein Text' });
  const { result } = proposalsOf(created, id)[0]!;
  expect(created.backlog.tickets.get(result!.number)).toMatchObject({ type: null, status: null, parent: null, title: 'Meine Fassung' });
  expect(created.backlog.tickets.get(result!.number)!.body).toMatch(/^Mein Text\n\n---\nIm Chat entworfen von: Spezifikations-Agent, Demo-Drehbuch.*\. Geprüft von: demo-person\.$/);
});

test('der Security-Experte schreibt seine Abschnitte, der Refinement-Agent kann sie nicht ändern', async () => {
  const phases: string[] = [];
  const created = await demo(script(async (task) => {
    if (isExpert(task)) { phases.push(task.phase); return parts; }
    return answer({ changes: [{ ...change, body: withSecurity(storyBody('Andere Story', criteria), { ...parts, abuse1: 'Vom Falschen' }) }] });
  }));
  complete(created);
  const { proposals: [proposal] } = await propose(created);
  const body = (proposal as Extract<Proposal, { kind: 'ändern' }>).after.body;
  expect(sections(body).get('Abuse Story 1')).toBe('Eins');
  expect(body).not.toContain('Vom Falschen');
  expect(proposal!.experts).toEqual(['security']);
  expect(phases).toEqual(['refinement']);
});

test('fällt der Security-Experte aus, sagt es der Chat, und niemand füllt die Abschnitte', async () => {
  const created = await demo(script(async (task) => (isExpert(task) ? { abuse1: '' } : answer({ changes: [{ ...change, body: storyBody('S', criteria) }] }))));
  const { id, proposals: [proposal] } = await propose(created);
  expect(proposal).toMatchObject({ kind: 'ändern', experts: [] });
  expect(securityOf((proposal as Extract<Proposal, { kind: 'ändern' }>).after.body)).toEqual([]);
  expect(state(created, id).messages[1]!.notices[0]).toMatch(/Security-Experte hat zu #4 nichts Gültiges geliefert.*fehlen noch/);
});

test('zu einer Markierung im Threat Model antwortet der Security-Experte und ändert nur seine Abschnitte', async () => {
  const prompts: string[] = [];
  const created = await demo(script(async (task) => {
    prompts.push(task.prompt);
    return answer({ changes: [{ ...change, body: withSecurity(storyBody('Umgeschrieben', criteria), parts) }] });
  }));
  complete(created);
  const before = created.backlog.tickets.get(4)!;
  const { id } = await created.conversations.start(ticketView(4), say('Was fehlt?', { kind: 'ticket', number: 4, marked: { section: 'Threat Model', text: 'Akteure: angemeldete Person' } }));
  const reply = (await settled(created, id)).messages[1]!;
  expect(reply.agent).toBe('security');
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toContain('<markiert>\n#4, Abschnitt „Threat Model“:\nAkteure: angemeldete Person');
  const { after } = reply.proposals[0] as Extract<Proposal, { kind: 'ändern' }>;
  expect(after.title).toBe(before.title);
  expect(sections(after.body).get('Abuse Story 1')).toBe('Eins');
  expect(keepSecurity(after.body, '')).toBe(keepSecurity(before.body, ''));
});

test('ordnet die Inbox nur nach bekannten Tickets und Typen ein und ändert dabei nichts', async () => {
  const created = await demo(script(async () => answer({ sortings: [
    { ...sorting, number: 8, category: 'Duplikat', duplicateOf: 2 },
    { ...sorting, number: 9, category: 'Duplikat', duplicateOf: 8 },
    { ...sorting, number: 10, category: 'Duplikat', duplicateOf: 999 },
    { ...sorting, number: 11, category: 'Bug', violates: '#2', parent: 4 },
    { ...sorting, number: 12, category: 'Bug', violates: 'QR-999' },
    { ...sorting, number: 2 }, { ...sorting, number: 11 },
  ] })));
  for (let number = 8; number <= 12; number++) created.backlog.add({ type: null, status: null, title: `T${number}` });
  const before = structuredClone(created.backlog.tickets);
  const { id, proposals } = await propose(created, INBOX);
  expect(proposals).toMatchObject([{ number: 8, category: 'Duplikat', duplicateOf: 2 }, { number: 11, violates: '#2', parent: null }, { number: 12, violates: null }]);
  const { rejected, notices } = state(created, id).messages[1]!;
  expect(rejected.map((entry) => entry.target)).toEqual(['#9', '#10', '#2', '#11']);
  expect(notices).toEqual(['Ohne Vorschlag: #7, #9, #10.']);
  expect(created.backlog.tickets).toEqual(before);
});

test('übernimmt Einordnungen: Typ und Status, Duplikat mit Verweis, Bug mit verletzter Story', async () => {
  const created = await demo(script(async () => answer({ sortings: [sorting, { ...sorting, number: 8, category: 'Duplikat', duplicateOf: 2 }, { ...sorting, number: 9, category: 'Bug', violates: '#2' }, { ...sorting, number: 10, category: 'Offene Frage' }, { ...sorting, number: 11 }] })));
  const { backlog, conversations } = created;
  for (let number = 8; number <= 11; number++) backlog.add({ type: null, status: null, title: `T${number}`, body: 'Text' });
  const { id, proposals } = await propose(created, INBOX);
  backlog.tickets.get(11)!.body = 'Geändert';
  expect(await conversations.settle(id, proposals.map((entry) => entry.id), 'übernehmen')).toEqual({ settled: 3, failed: 2 });
  expect(backlog.tickets.get(7)).toMatchObject({ type: 'Chore', status: 'Backlog' });
  expect(backlog.tickets.get(8)).toMatchObject({ open: false, type: null });
  expect(backlog.comments).toEqual([{ number: 8, body: '**Duplikat** von #2.' }]);
  expect(backlog.tickets.get(9)).toMatchObject({ type: 'Bug', status: 'Backlog', body: 'Text\n\n### Verletzt: User Story oder Qualitätsanforderung\n\n- #2' });
  expect(backlog.tickets.get(10)).toMatchObject({ type: null, status: null });
  expect(backlog.tickets.get(11)).toMatchObject({ type: null, status: null });
  expect(proposalsOf(created, id).at(-1)!.problem).toContain('seit dem Vorschlag geändert');
});
