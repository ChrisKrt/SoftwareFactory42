import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { rulesProblem } from '@factory/agent-runtime';
import { FeatureRun, LOCK_LABEL, OBSOLETE_LABEL, bugCriteria, inInbox, isContentLocked, mayEditLockedContent, missingFor, permissionsFor, readiness, templatePath, templateProblems, violatedBy } from '@factory/workflow';
import type { AgentRuntime, Criterion, HumanAnswer, IssueType, Language, PlanningMode, RunState, Status, Ticket, TicketPermissions, Violable } from '@factory/workflow';
import type { Backlog, PullRequestStatus } from './backlog.ts';
import type { FactoryConfig } from './config.ts';
import { GitWorkspace, checkoutState, projectInstructions, projectRules, slug } from './git.ts';
import type { CheckoutState, RunCommand } from './git.ts';
import type { Submitter } from './github.ts';
import type { Models } from './models.ts';
import { RuleError } from './rule-error.ts';
import type { Settings } from './settings.ts';
import { Specification, qualityIds } from './spec.ts';

export { RuleError };

export interface TicketView extends Ticket {
  permissions: TicketPermissions;
  locked: boolean;
  /** Was bis `Ready` fehlt, nur bei User Stories, Bugs und Chores. */
  missing: string[];
}

export interface Overview {
  login: string;
  repository: string;
  demo: boolean;
  language: Language;
  /** KI für Feature-Läufe. Ohne Namen fehlt die Anbindung. */
  runtime: { name: string | null; problem: string | null };
  /** KI für Chat und Refinement. */
  chat: { name: string | null; problem: string | null };
  submitter: Submitter['identity'];
  checkout: CheckoutState;
  notices: string[];
  sprints: string[];
  /** Voreinstellung beim Start eines Features. */
  planning: PlanningMode;
  tickets: TicketView[];
}

export interface FactoryOptions {
  root: string;
  worktrees: string;
  config: FactoryConfig;
  backlog: Backlog;
  models: Models;
  submitter: Submitter;
  settings: Settings;
  demo?: boolean;
  /** Nur für die Demo: Testbefehl ohne Sandbox. */
  runCommand?: RunCommand;
  /** Abstand, in dem laufende Stories auf Änderungen in GitHub geprüft werden. */
  watchInterval?: number;
}

interface ActiveRun {
  run: FeatureRun;
  /** Inhalte der Tickets, aus denen die Vorgaben stammen, beim Start bzw. nach der letzten gemeldeten Änderung. */
  content: Map<number, string>;
}

type RunType = 'Feature' | 'Bug' | 'Chore';

interface Start {
  login: string;
  /** Start-Commit aus dem geprüften Checkout. */
  commit: string;
  runtime: AgentRuntime;
  planning: PlanningMode;
}

/** Bei einem Bug ist das Ticket des Runs zugleich sein einziges Arbeitspaket. */
const unique = <T extends { number: number }>(entries: T[]) => [...new Map(entries.map((entry) => [entry.number, entry])).values()];

const contentOf = (ticket: Pick<Ticket, 'title' | 'body'>) => JSON.stringify([ticket.title, ticket.body.replaceAll('\r\n', '\n')]);
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Anwendungsfälle des Dashboards. Runs leben nur im Speicher, alles andere in GitHub und im Repository. */
export class Factory {
  readonly #options: FactoryOptions;
  readonly #runs = new Map<string, ActiveRun>();
  readonly #starting = new Set<number>();
  readonly #listeners = new Set<(state: RunState) => void>();
  readonly #timer: NodeJS.Timeout;
  #closing: Promise<void> | null = null;
  #startGuard: (feature: number) => string | null = () => null;
  readonly #availability = new WeakMap<AgentRuntime, Promise<string | undefined>>();

  constructor(options: FactoryOptions) {
    this.#options = options;
    this.#timer = setInterval(() => void this.#watch(), options.watchInterval ?? 30_000);
    this.#timer.unref();
  }

  close(): void {
    clearInterval(this.#timer);
    for (const { run } of this.#runs.values()) run.cancel('Dashboard (beendet)');
  }

  async overview(): Promise<Overview> {
    const { backlog, config, models, submitter, root, demo = false } = this.#options;
    const runtime = models.runtime('lauf');
    const chat = models.runtime('chat');
    const [login, tickets, sprints, notices, checkout, problem = null] = await Promise.all([
      backlog.login(), backlog.list(), backlog.sprints(), backlog.notices(), checkoutState(root), this.#runtimeProblem(runtime, false),
    ]);
    const violable = await this.violable(tickets);
    return {
      login,
      repository: `${config.repository.owner}/${config.repository.name}`,
      demo,
      language: this.language,
      runtime: { name: typeof runtime === 'string' ? null : runtime.name, problem },
      chat: typeof chat === 'string' ? { name: null, problem: chat } : { name: chat.name, problem: null },
      submitter: submitter.identity,
      checkout,
      notices,
      sprints,
      planning: config.planning,
      tickets: tickets.map((ticket) => ({
        ...ticket,
        permissions: permissionsFor(ticket, login, config.roles, violable),
        locked: isContentLocked(ticket),
        missing: missingFor(ticket, violable),
      })),
    };
  }

  get language(): Language {
    return this.#options.settings.language;
  }

  /** Gilt ab dem nächsten Run. Ein laufender behält seine Sprache. */
  async setLanguage(language: Language): Promise<void> {
    await this.#options.settings.setLanguage(language);
  }

  /** Die Prüfung startet ein SDK. Die Übersicht nutzt deshalb das letzte Ergebnis, der Start prüft neu. */
  #runtimeProblem(runtime: AgentRuntime | string, fresh: boolean): Promise<string | undefined> {
    if (typeof runtime === 'string') return Promise.resolve(runtime);
    const known = fresh ? undefined : this.#availability.get(runtime);
    const checked = known ?? runtime.unavailable().catch(message);
    this.#availability.set(runtime, checked);
    return checked;
  }

  // Backlog

  async #ticket(number: number): Promise<Ticket> {
    return (await this.#ticketWithRules(number)).ticket;
  }

  async #ticketWithRules(number: number): Promise<{ ticket: Ticket; violable: Violable }> {
    const tickets = await this.#options.backlog.list();
    const ticket = tickets.find((entry) => entry.number === number);
    if (!ticket) throw new RuleError(`Ticket #${number} gibt es nicht.`);
    return { ticket, violable: await this.violable(tickets) };
  }

  /** Was ein Bug verletzen kann: alle User Stories, auch erledigte, und die Qualitätsanforderungen im Checkout. */
  async violable(tickets: readonly Ticket[]): Promise<Violable> {
    return { stories: new Set(tickets.filter((entry) => entry.type === 'User Story').map((entry) => entry.number)), qualities: await qualityIds(this.#options.root) };
  }

  async createTicket(input: { type: IssueType | null; title: string; body: string; parent: number | null }): Promise<Ticket> {
    await this.#checkParent(input.type, input.parent);
    return this.#options.backlog.create(input);
  }

  async #checkParent(type: IssueType | null, parent: number | null): Promise<void> {
    if (parent === null) return;
    if (type === null) throw new RuleError('Ein Ticket in der Inbox gehört noch zu keinem Feature.');
    if (type === 'Feature') throw new RuleError('Ein Feature kann keinem Feature zugeordnet werden.');
    if ((await this.#ticket(parent)).type !== 'Feature') throw new RuleError(`#${parent} ist kein Feature.`);
  }

  async #inboxTicket(number: number): Promise<Ticket> {
    const ticket = await this.#ticket(number);
    if (!inInbox(ticket)) throw new RuleError(`#${number} liegt nicht in der Inbox.`);
    return ticket;
  }

  /** Macht aus einem Ticket der Inbox ein Arbeitspaket im Backlog. */
  async acceptTicket(number: number, type: IssueType, parent: number | null): Promise<void> {
    const { backlog } = this.#options;
    const ticket = await this.#inboxTicket(number);
    if (ticket.type !== null && ticket.type !== type) throw new RuleError(`#${number} hat schon den Typ „${ticket.type}“.`);
    await this.#checkParent(type, parent);
    if (ticket.type === null) await backlog.setType(number, type);
    if (parent !== null && ticket.parent === null) await backlog.setParent(number, parent);
    // Zuletzt: Scheitert ein Schritt davor, bleibt das Ticket in der Inbox und lässt sich erneut übernehmen.
    await backlog.setStatus(number, 'Backlog');
  }

  async rejectTicket(number: number, reason: string): Promise<void> {
    const { backlog } = this.#options;
    await this.#inboxTicket(number);
    await backlog.comment(number, `${this.language === 'en' ? '**Rejected.**' : '**Abgelehnt.**'} ${reason}`);
    await backlog.close(number, 'not_planned');
  }

  /** Schließt ein Ticket der Inbox mit Verweis auf das andere, das dasselbe will. */
  async closeDuplicate(number: number, original: number): Promise<void> {
    const { backlog } = this.#options;
    await this.#inboxTicket(number);
    if (original === number || !(await this.#ticket(original)).open) throw new RuleError(`#${original} ist kein offenes anderes Ticket.`);
    await backlog.comment(number, this.language === 'en' ? `**Duplicate** of #${original}.` : `**Duplikat** von #${original}.`);
    await backlog.close(number, 'not_planned');
  }

  async changeStatus(number: number, status: Status): Promise<void> {
    const { backlog, config } = this.#options;
    const { ticket, violable } = await this.#ticketWithRules(number);
    if (!permissionsFor(ticket, await backlog.login(), config.roles, violable).statuses.includes(status)) {
      throw new RuleError(`#${number} kann nicht von „${ticket.status ?? 'ohne Status'}“ auf „${status}“ wechseln.`);
    }
    if (this.#activeFor(number)) throw new RuleError(`Zu #${number} läuft ein Run. Brich ihn zuerst ab.`);
    await backlog.setStatus(number, status);
  }

  async assign(number: number, logins: string[]): Promise<void> {
    await this.#options.backlog.setAssignees(number, logins);
  }

  async changeSprint(number: number, sprint: string | null): Promise<void> {
    await this.#options.backlog.setSprint(number, sprint);
  }

  async editContent(number: number, content: { title: string; body: string }): Promise<void> {
    const { backlog, config } = this.#options;
    const { ticket, violable } = await this.#ticketWithRules(number);
    const login = await backlog.login();
    if (!permissionsFor(ticket, login, config.roles, violable).editContent) {
      throw new RuleError('Der Inhalt ist gesperrt. Nur Product Owner und Architecture Lead dürfen ihn ändern.');
    }
    if (contentOf(ticket) === contentOf(content)) return;
    await backlog.updateContent(number, content);
    for (const { run, content: watched } of this.#runs.values()) {
      if (watched.has(number)) run.invalidate(`${login} hat ${ticket.type === 'Bug' ? 'Bug' : 'Story'} #${number} während des Runs geändert. Starte den Run neu.`);
    }
  }

  async markObsolete(number: number, copy: boolean): Promise<Ticket | null> {
    const { backlog } = this.#options;
    const ticket = await this.#ticket(number);
    if (!ticket.open) throw new RuleError(`#${number} ist bereits geschlossen.`);
    const replacement = copy
      ? await backlog.create({ type: ticket.type ?? 'User Story', title: ticket.title, body: ticket.body, parent: ticket.parent })
      : null;
    await backlog.addLabel(number, OBSOLETE_LABEL);
    await backlog.close(number, 'not_planned');
    this.#activeFor(number)?.run.invalidate(`#${number} ist obsolet. Starte das Feature bei Bedarf neu.`);
    return replacement;
  }

  // Feature-Lauf

  startFeature(number: number, planning: PlanningMode = this.#options.config.planning): Promise<RunState> {
    return this.#start('Feature', number, planning);
  }

  /** Ein Chore läuft ohne eigenes Feature. */
  startChore(number: number, planning: PlanningMode = this.#options.config.planning): Promise<RunState> {
    return this.#start('Chore', number, planning);
  }

  /** Ein Bug läuft ohne eigenes Feature. */
  startBug(number: number, planning: PlanningMode = this.#options.config.planning): Promise<RunState> {
    return this.#start('Bug', number, planning);
  }

  async #start(type: RunType, number: number, planning: PlanningMode): Promise<RunState> {
    if (this.#starting.has(number)) throw new RuleError(`Das ${type === 'Feature' ? 'Feature' : 'Ticket'} wird gerade gestartet.`);
    this.#starting.add(number);
    try {
      return await this.#dispatch(type, number, planning);
    } finally {
      this.#starting.delete(number);
    }
  }

  /** Weiterer Grund, aus dem ein Feature nicht starten darf, z. B. eine laufende Antwort im Chat. */
  guardStart(guard: (feature: number) => string | null): void {
    this.#startGuard = guard;
  }

  /** Das Ticket startet gerade oder gehört zu einem laufenden Run. */
  isBusy(number: number): boolean {
    return this.#starting.has(number) || this.#activeFor(number) !== undefined;
  }

  async #dispatch(type: RunType, number: number, planning: PlanningMode): Promise<RunState> {
    const blocked = this.#startGuard(number);
    if (blocked) throw new RuleError(blocked);
    const { backlog, models, root } = this.#options;
    const runtime = models.runtime('lauf');
    const problem = await this.#runtimeProblem(runtime, true);
    if (typeof runtime === 'string' || problem) throw new RuleError(`Es ist keine Agentenruntime verfügbar: ${problem}`);
    if (this.#activeFor(number)) throw new RuleError(`Für ${{ Feature: 'dieses Feature', Bug: 'diesen Bug', Chore: 'diesen Chore' }[type]} läuft bereits ein Run.`);
    const [login, tickets, checkout] = await Promise.all([backlog.login(), backlog.list(), checkoutState(root)]);
    if (checkout.problems.length) throw new RuleError(checkout.problems.join(' '));

    const feature = tickets.find((entry) => entry.number === number);
    if (!feature || feature.type !== type) throw new RuleError(`#${number} ist kein ${type}.`);
    if (type !== 'Feature') return this.#dispatchSingle(feature, tickets, { login, commit: checkout.commit, runtime, planning });
    if (!feature.open || (feature.status !== 'Ready' && feature.status !== 'Doing')) throw new RuleError('Ein Feature startet nur aus „Ready“ oder nach einem beendeten Run aus „Doing“.');
    const children = tickets.filter((entry) => entry.parent === number && entry.open && entry.type === 'User Story');
    const stories = children.filter((entry) => entry.status === 'Ready' || entry.status === 'Doing').sort((a, b) => a.number - b.number);
    const incomplete = stories.filter((entry) => readiness(entry).length > 0);
    if (incomplete.length) throw new RuleError(`Nicht vollständig refinert: ${incomplete.map((entry) => `#${entry.number} (${readiness(entry).join(', ')})`).join('; ')}`);
    if (stories.length === 0) throw new RuleError('Das Feature hat keine startbereite User Story.');

    const active = await this.#launch(feature, stories, { login, commit: checkout.commit, runtime, planning });
    active.run.note(`${login} startet das Feature mit ${stories.length} Stories auf ${checkout.commit.slice(0, 8)}.`);
    const skipped = children.filter((entry) => !stories.includes(entry) && entry.status !== 'Done');
    if (skipped.length) active.run.note(`Nicht startbereit und deshalb nicht im Run: ${skipped.map((entry) => `#${entry.number}`).join(', ')}.`, 'warnung');
    void active.run.start().then(() => this.#finished(active));
    return active.run.state;
  }

  /** Bug oder Chore: Das Ticket ist zugleich das einzige Arbeitspaket. */
  async #dispatchSingle(ticket: Ticket, tickets: Ticket[], start: Start): Promise<RunState> {
    if (!ticket.open || (ticket.status !== 'Ready' && ticket.status !== 'Doing')) throw new RuleError(`Ein ${ticket.type} startet nur aus „Ready“ oder nach einem beendeten Run aus „Doing“.`);
    const missing = missingFor(ticket, await this.violable(tickets));
    if (missing.length) throw new RuleError(`#${ticket.number} kann nicht starten: ${missing.join(', ')}.`);
    const bug = ticket.type === 'Bug' ? await this.#bugMeasure(ticket, tickets) : undefined;

    const active = await this.#launch(ticket, [ticket], start, bug);
    const measure = bug ? `den Bug mit ${bug.criteria.length} Kriterien` : 'den Chore';
    active.run.note(`${start.login} startet ${measure} auf ${start.commit.slice(0, 8)}.`);
    void active.run.start().then(() => this.#finished(active));
    return active.run.state;
  }

  async #bugMeasure(bug: Ticket, tickets: Ticket[]): Promise<{ violated: Ticket[]; criteria: Criterion[] }> {
    const references = violatedBy(bug);
    const violated = tickets.filter((entry) => references.stories.includes(entry.number));
    const specification = new Specification(this.#options.root);
    const pages = await Promise.all(references.qualities.map(async (id) => ({ id, markdown: (await specification.page(id))?.markdown ?? '' })));
    const criteria = bugCriteria(bug.number, violated, pages);
    if (!criteria.length) throw new RuleError(`#${bug.number} kann nicht starten: ${[...references.stories.map((entry) => `#${entry}`), ...references.qualities].join(', ')} nennt kein Kriterium.`);

    return { violated, criteria };
  }

  /** Worktree, Statuswechsel und Run. Gestartet wird er erst vom Aufrufer. */
  async #launch(feature: Ticket, stories: Ticket[], { login, commit, runtime, planning }: Start, bug?: { violated: Ticket[]; criteria: Criterion[] }): Promise<ActiveRun> {
    const { backlog, config, submitter, root, worktrees } = this.#options;
    const { language } = this;
    const kind = feature.type === 'Bug' ? 'bug' : feature.type === 'Chore' ? 'chore' : 'feature';
    const pullRequestTemplate = await this.#template(kind, language);
    const [instructions, rules] = await Promise.all([projectInstructions(root, commit), projectRules(root, commit)]);
    const problem = rulesProblem(rules);
    if (problem !== undefined) throw new RuleError(`Die Rechteprüfung ist nicht einsatzbereit: ${problem}`);

    const id = randomUUID();
    const branch = `${kind}/${feature.number}-${slug(feature.title)}-${id.slice(0, 6)}`;
    const workspace = await GitWorkspace.create({ root, worktrees, branch, commit, config, credentials: submitter.credentials, ...(this.#options.runCommand ? { runCommand: this.#options.runCommand } : {}) });
    try {
      await this.#moveToDoing(unique([feature, ...stories]));
    } catch (error) {
      await workspace.discard(root).catch(() => {});
      throw error;
    }

    const active: ActiveRun = {
      content: new Map([...stories, ...(bug?.violated ?? [])].map((ticket) => [ticket.number, contentOf(ticket)])),
      run: new FeatureRun({
        id,
        feature,
        stories,
        startedBy: login,
        baseCommit: commit,
        ...(bug ? { bug } : {}),
        planning,
        language,
        pullRequestTemplate,
        instructions,
        rules,
        workspace,
        runtime,
        pullRequests: submitter,
        createTask: (story, title) => backlog.createTask(story, title),
        checkContent: () => this.#checkContent(active),
        onChange: (state) => this.#listeners.forEach((listener) => listener(state)),
      }),
    };
    this.#runs.set(id, active);
    return active;
  }

  /** Aus dem geprüften Checkout und vor dem Run: Der Agent kann sie nicht für den eigenen PR ändern. */
  async #template(type: RunState['kind'], language: Language): Promise<string> {
    const path = templatePath(type, language);
    const template = await readFile(join(this.#options.root, path), 'utf8').catch(() => null);
    if (template === null) throw new RuleError(`Die Vorlage für Pull Requests fehlt: ${path}`);
    const problems = templateProblems(template, type);
    if (problems.length) throw new RuleError(`Die Vorlage ${path} ist unvollständig. ${problems.join(' ')}`);
    return template;
  }

  /** Alles oder nichts: Scheitert ein Wechsel, werden die vorherigen zurückgenommen. */
  async #moveToDoing(tickets: Ticket[]): Promise<void> {
    const { backlog } = this.#options;
    const moved: Ticket[] = [];
    try {
      for (const ticket of tickets) {
        if (ticket.type === 'User Story' && !ticket.labels.includes(LOCK_LABEL)) await backlog.addLabel(ticket.number, LOCK_LABEL);
        if (ticket.status === 'Doing') continue;
        await backlog.setStatus(ticket.number, 'Doing');
        moved.push(ticket);
      }
    } catch (error) {
      const stuck: string[] = [];
      for (const ticket of moved) await backlog.setStatus(ticket.number, ticket.status!).catch(() => stuck.push(`#${ticket.number}`));
      throw new RuleError(`Der Statuswechsel auf „Doing“ schlug fehl: ${message(error)}${stuck.length ? ` Bitte von Hand zurücksetzen: ${stuck.join(', ')}.` : ' Alle Status sind zurückgesetzt.'}`);
    }
  }

  async #finished({ run }: ActiveRun): Promise<void> {
    if (run.state.outcome !== 'pr-offen') return;
    const tasks = run.state.stories.flatMap((story) => story.tasks.flatMap(({ number }) => (number === null ? [] : [{ number }])));
    for (const { number } of unique([run.state.feature, ...run.state.stories, ...tasks])) {
      await this.#options.backlog.setStatus(number, 'In Review').catch((error) => run.note(`#${number} blieb auf „Doing“: ${message(error)}`, 'warnung'));
    }
  }

  async #watch(): Promise<void> {
    // GitHub nicht erreichbar: Der nächste Durchgang versucht es wieder.
    this.#closing ??= this.#closeFeatures().catch(() => {}).finally(() => { this.#closing = null; });
    for (const active of this.#runs.values()) {
      if (active.run.active) await this.#checkContent(active).catch((error) => active.run.note(`Story-Änderungen ließen sich nicht prüfen: ${message(error)}`, 'warnung'));
    }
  }

  /** Stories und Tasks schließt GitHub beim Merge. Das Feature folgt, sobald keine Story mehr offen ist, auch nach einem Merge auf GitHub. */
  async #closeFeatures(): Promise<void> {
    const { backlog } = this.#options;
    const open = (await backlog.list()).filter((entry) => entry.open);
    for (const { number, type, status } of open) {
      if (type !== 'Feature' || status !== 'In Review' || open.some((entry) => entry.parent === number)) continue;
      if ((await this.pullRequest(number))?.state !== 'gemergt') continue;
      await backlog.setStatus(number, 'Done');
      await backlog.close(number, 'completed');
    }
  }

  /** Erkennt Änderungen außerhalb des Dashboards (CC-001). Nichts wird still zurückgesetzt. */
  async #checkContent({ run, content }: ActiveRun): Promise<void> {
    const { backlog, config } = this.#options;
    for (const [number, before] of content) {
      const ticket = await backlog.get(number);
      if (!ticket.open) {
        run.invalidate(`Ticket #${number} wurde während des Runs geschlossen.`);
        return;
      }
      const now = contentOf(ticket);
      if (now === before) continue;
      content.set(number, now);
      const editor = await backlog.lastEditor(number).catch(() => null);
      if (editor && mayEditLockedContent(editor, config.roles)) {
        run.invalidate(`${editor} hat Story #${number} in GitHub geändert. Starte das Feature neu.`);
        return;
      }
      run.note(`Nicht autorisierte Änderung an Story #${number} durch ${editor ?? 'eine unbekannte Person'}. Der Run nutzt weiter den Stand vom Start.`, 'warnung');
    }
  }

  /** Der PR zum Run eines Features, Bugs oder Chores. */
  async pullRequest(number: number): Promise<PullRequestStatus | null> {
    const { type } = await this.#options.backlog.get(number);
    return this.#options.backlog.pullRequest(`${type === 'Bug' ? 'bug' : type === 'Chore' ? 'chore' : 'feature'}/${number}-`);
  }

  // Runs

  runs(): RunState[] {
    return [...this.#runs.values()].map(({ run }) => run.state).reverse();
  }

  async answer(runId: string, requestId: string, answer: HumanAnswer): Promise<void> {
    this.#run(runId).answer(requestId, answer, await this.#options.backlog.login());
  }

  async cancel(runId: string): Promise<void> {
    this.#run(runId).cancel(await this.#options.backlog.login());
  }

  subscribe(listener: (state: RunState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #run(id: string): FeatureRun {
    const active = this.#runs.get(id);
    if (!active) throw new RuleError('Diesen Run gibt es nicht. Nach einem Neustart des Dashboards sind Runs nicht mehr verfügbar.');
    return active.run;
  }

  #activeFor(number: number): ActiveRun | undefined {
    return [...this.#runs.values()].find(({ run }) => run.active && (run.state.feature.number === number || run.state.stories.some((story) => story.number === number)));
  }
}
