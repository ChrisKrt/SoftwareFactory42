import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { commitMessage, safeLine } from './commit-message.ts';
import { implementationSchema, jsonSchema, planReviewSchema, planSchema, reviewSchema, testsSchema, unplannedTestsSchema } from './contracts.ts';
import type { Implementation, RawFinding } from './contracts.ts';
import { applyTests, fingerprint, noProgress, pullRequestGate, testFirstGate, testsGreenGate, unchangedBehaviourGate } from './gates.ts';
import type { TestMapping } from './gates.ts';
import { LENSES, SECURITY_LENS } from './lenses.ts';
import type { Lens } from './lenses.ts';
import { phasesOf } from './model.ts';
import type { Criterion, Finding, HumanAnswer, HumanRequest, Language, Outcome, Phase, PlanningMode, ReviewRound, RunEvent, RunState, Ticket } from './model.ts';
import type { AgentPhase, AgentRuntime, PullRequestPort, Rule, Screenshots, StackedCommit, TestReport, Workspace } from './ports.ts';
import { implementationPrompt, planPrompt, planReviewPrompt, reviewPrompt, testsPrompt } from './prompts.ts';
import type { Assignment } from './prompts.ts';
import { pullRequestBody, pullRequestTitle } from './pull-request-body.ts';
import { isSpecFile, specChange } from './spec-changes.ts';
import { criteriaOf } from './story.ts';

export interface FeatureRunOptions {
  id?: string;
  /** Das Feature des Runs oder der einzelne Bug oder Chore. */
  feature: Ticket;
  /** Was je einen Commit bekommt: die Stories des Features, bei einem Bug oder Chore er selbst. */
  stories: Ticket[];
  /** Nur bei einem Bug: die verletzten Stories und die Kriterien, an denen er gemessen wird. */
  bug?: { violated: Ticket[]; criteria: Criterion[] };
  startedBy: string;
  baseCommit: string;
  planning: PlanningMode;
  /** Sprache der Commit-Texte. */
  language: Language;
  /** Vorlage für die Beschreibung des PR, vor dem Run geprüft. */
  pullRequestTemplate: string;
  /** Regeln des Projekts aus dem Start-Commit. Sie gelten für alle Agenten des Runs. */
  instructions: string;
  rules: readonly Rule[];
  workspace: Workspace;
  runtime: AgentRuntime;
  pullRequests: PullRequestPort;
  /** Legt das Issue einer Task unter ihrer Story an und liefert die Nummer. */
  createTask(story: number, title: string): Promise<number>;
  /** Letzte Prüfung, ob sich Story-Inhalte geändert haben. Darf den Run selbst invalidieren. */
  checkContent(): Promise<void>;
  onChange(state: RunState): void;
}

/** Ende ohne PR: Branch und Befunde gehen an die verantwortliche Person. */
class Stop extends Error {
  readonly outcome: Outcome;
  constructor(outcome: Outcome, message: string) {
    super(message);
    this.outcome = outcome;
  }
}

const COMMIT_TYPE = { feature: 'feat', bug: 'fix', chore: 'chore' } as const;
const handoff = (message: string) => new Stop('übergeben', message);
type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;

export class AnswerError extends Error {}

/** Ein Agenten-Run für ein Feature nach RS-001. Der Zustand lebt nur im Speicher. */
export class FeatureRun {
  readonly state: RunState;
  readonly #options: FeatureRunOptions;
  readonly #assignment: Assignment;
  readonly #abort = new AbortController();
  readonly #answers = new Map<string, (answer: HumanAnswer, login: string) => void>();
  #testsConfirmed = false;
  #testGateCommit: string | null = null;
  #screenshots: Screenshots = { images: new Map(), problem: null, output: '' };
  #screenshotsRepaired = false;
  /** Kriterien, deren Test vor der Korrektur fehlschlug. */
  #reproduced: string[] = [];
  /** Nur bei einem Chore: der Testlauf vor der ersten Änderung. */
  #baseline: TestReport | null = null;
  /** Welche Dateien eine Story geändert hat und der Arbeitsstand danach. */
  readonly #touched = new Map<number, { files: Set<string>; commit: string }>();

  constructor(options: FeatureRunOptions) {
    const { feature, stories, workspace } = options;
    this.#options = options;
    this.state = {
      kind: feature.type === 'Bug' ? 'bug' : feature.type === 'Chore' ? 'chore' : 'feature',
      id: options.id ?? randomUUID(),
      feature: { number: feature.number, title: feature.title },
      stories: stories.map(({ number, title }) => ({ number, title, description: '', tasks: [] })),
      startedBy: options.startedBy,
      startedAt: new Date().toISOString(),
      baseCommit: options.baseCommit,
      branch: workspace.branch,
      worktree: workspace.path,
      planning: options.planning,
      phase: phasesOf(options.planning, feature.type === 'Chore' ? 'chore' : 'feature')[0]!,
      outcome: 'läuft',
      reason: null,
      criteria: (options.bug?.criteria ?? stories.flatMap(criteriaOf)).map((criterion) => ({ ...criterion, test: null, status: null })),
      rounds: [],
      accepted: [],
      waiting: [],
      events: [],
      pullRequest: null,
    };
    this.#assignment = { feature, stories, violated: options.bug?.violated ?? [], criteria: this.state.criteria, baseCommit: options.baseCommit, decisions: [], language: options.language };
  }

  get active(): boolean {
    return this.state.outcome === 'läuft';
  }

  /** Läuft bis zu einem Ergebnis und wirft nie. */
  async start(): Promise<void> {
    try {
      await this.#options.workspace.prepare(this.#abort.signal);
      if (this.state.kind === 'chore') await this.#testBaseline();
      const plan = await this.#plan();
      const mapping = this.state.kind === 'chore' ? [] : await this.#writeTests(plan);
      const { result, report } = await this.#implementAndReview(plan, mapping);
      await this.#openPullRequest(result, report, mapping);
    } catch (error) {
      const cause = this.#abort.signal.aborted ? this.#abort.signal.reason : error;
      const stop = cause instanceof Stop ? cause : handoff(`Fehler in der Phase „${this.state.phase}“: ${message(cause)}`);
      this.state.outcome = stop.outcome;
      this.state.reason = stop.message;
      this.#event(stop.message, stop.outcome === 'abgebrochen' ? 'warnung' : 'fehler');
    } finally {
      this.#abort.abort();
      this.state.waiting = [];
      this.#answers.clear();
      this.#changed();
    }
  }

  cancel(login: string): void {
    this.#stop(new Stop('abgebrochen', `Abgebrochen von ${login}.`));
  }

  invalidate(reason: string): void {
    this.#stop(new Stop('ungültig', reason));
  }

  note(text: string, level: RunEvent['level'] = 'info'): void {
    this.#event(text, level);
  }

  answer(id: string, answer: HumanAnswer, login: string): void {
    const request = this.state.waiting.find((entry) => entry.id === id);
    const resolve = this.#answers.get(id);
    if (!request || !resolve) throw new AnswerError('Diese Rückfrage ist nicht mehr offen.');
    if (request.kind !== answer.kind) throw new AnswerError('Die Antwort passt nicht zur Rückfrage.');
    if (answer.kind === 'entscheidung' && !answer.text.trim()) throw new AnswerError('Die Entscheidung braucht einen Text.');
    if (answer.kind === 'findings' && answer.decision === 'akzeptieren' && !answer.reason.trim()) {
      throw new AnswerError('Offene Findings brauchen eine Begründung.');
    }
    resolve(answer, login);
  }

  // Planung und Planreview

  /** null: Die Person hat die Planung beim Start übersprungen. */
  async #plan(): Promise<string | null> {
    const { planning } = this.state;
    if (planning === 'ohne') {
      this.#event('Plan und Planreview sind übersprungen.');
      return null;
    }
    let plan: string | null = null;
    let findings: Finding[] = [];
    for (;;) {
      this.#phase('planung');
      const draft = await this.#readOnly(() => this.#agent('planung', 'Planungsagent', planSchema, planPrompt(this.#assignment, plan, findings)));
      plan = draft.plan;
      if (draft.openDecisions.length) {
        await this.#decide(draft.openDecisions);
        continue;
      }
      if (planning === 'ohne-review') {
        this.#event('Plan erstellt. Das Planreview ist übersprungen.');
        return plan;
      }
      this.#phase('planreview');
      const text = plan;
      const review = await this.#readOnly(() => this.#agent('planreview', 'Planreview-Agent', planReviewSchema, planReviewPrompt(this.#assignment, text)));
      const next = review.findings.map((entry) => complete(entry, 'planreview'));
      if (next.length === 0) {
        this.#event('Planreview ohne Findings abgeschlossen.');
        return plan;
      }
      if (noProgress(findings, next)) throw handoff(`Das Planreview meldet unveränderte Findings: ${titles(next)}`);
      this.#event(`Der Plan wird überarbeitet. Findings im Planreview: ${next.length}.`);
      findings = next;
    }
  }

  async #decide(questions: readonly string[]): Promise<void> {
    for (const question of questions) {
      const { answer } = await this.#ask({ kind: 'entscheidung', question });
      if (answer.kind === 'entscheidung') this.#assignment.decisions.push(`${question} → ${answer.text.trim()}`);
    }
  }

  // Unverändertes Verhalten

  /** Ohne grünen Stand davor lässt sich nicht zeigen, dass sich nichts geändert hat. */
  async #testBaseline(): Promise<void> {
    const report = await this.#runTests();
    const reasons = testsGreenGate([], report);
    if (reasons.length) throw handoff(`Die Tests schlagen schon vor der Änderung fehl. ${reasons.join(' ')}`);
    this.#baseline = report;
    const commit = await this.#options.workspace.head();
    for (const { number } of this.#assignment.stories) this.#touched.set(number, { files: new Set(), commit });
    const passed = report.cases.filter(({ status }) => status === 'bestanden').length;
    this.#event(`Stand vor der Änderung: ${passed} Tests bestehen.`, passed ? 'info' : 'warnung');
  }

  async #behaviourReasons(report: TestReport): Promise<string[]> {
    if (!this.#baseline) return [];
    const { workspace, baseCommit } = this.#options;
    const tests = (await workspace.changedFiles(baseCommit)).filter((file) => workspace.isTestFile(file));
    const existing = await Promise.all(tests.map(async (file) => ((await workspace.read(baseCommit, file)) === null ? [] : [file])));
    return unchangedBehaviourGate(this.#baseline, report, existing.flat());
  }

  // Test first

  async #writeTests(plan: string | null): Promise<TestMapping[]> {
    const { workspace } = this.#options;
    let problems: string[] = [];
    let output = '';
    this.#phase('tests');
    const before = await workspace.head();
    for (;;) {
      const prompt = testsPrompt(this.#assignment, plan, workspace.testCommand, withOutput(problems, output));
      const { tests, openDecisions } = plan === null
        ? await this.#agent('tests', 'Implementierungsagent: Tests', unplannedTestsSchema, prompt)
        : { ...await this.#agent('tests', 'Implementierungsagent: Tests', testsSchema, prompt), openDecisions: [] };
      const changed = await workspace.changedFiles(before);
      // Produktcode vor dem Gate wird gar nicht erst ausgeführt.
      const early = changed.filter((file) => !workspace.isTestFile(file) && !isSpecFile(file)).map((file) => `Produktcode vor den Tests geändert: ${file}`);
      if (early.length) {
        if (sameReasons(problems, early)) throw handoff(`Test first Gate nicht bestanden. ${early.join(' ')}`);
        this.#event(`Test first Gate noch geschlossen: ${early.join(' ')}`, 'warnung');
        problems = early;
        continue;
      }
      if (openDecisions.length) {
        await this.#decide(openDecisions);
        continue;
      }
      const report = await this.#runTests();
      this.#setCriteria(tests, report);
      const reasons = testFirstGate(this.state.criteria, changed.filter((file) => !isSpecFile(file)), (path) => workspace.isTestFile(path), this.state.kind === 'bug');
      if (reasons.length === 0) {
        this.#reproduced = this.state.criteria.filter((criterion) => criterion.status === 'fehlgeschlagen').map((criterion) => criterion.id);
        this.#testGateCommit = await workspace.commit('wip: acceptance tests');
        // Gemeinsame Hilfsdateien der Tests und die Spezifikation gehören zur ersten Story.
        const ownerOf = (file: string) => this.state.criteria.find((entry) => entry.test?.file === file)?.story ?? this.#assignment.stories[0]!.number;
        for (const { number } of this.#assignment.stories) {
          this.#touched.set(number, { files: new Set(changed.filter((file) => ownerOf(file) === number)), commit: this.#testGateCommit });
        }
        this.#event(`Test first Gate bestanden: ${this.state.criteria.length} Kriterien haben ausführbare Tests.`);
        return tests;
      }
      if (sameReasons(problems, reasons)) throw handoff(`Test first Gate nicht bestanden. ${reasons.join(' ')}`);
      this.#event(`Test first Gate noch geschlossen: ${reasons.join(' ')}`, 'warnung');
      problems = reasons;
      output = report.output;
    }
  }

  // Implementierung und Review-Schleife

  async #implementAndReview(plan: string | null, mapping: TestMapping[]): Promise<{ result: Implementation; report: TestReport }> {
    let toFix: Finding[] = [];
    let done: { result: Implementation; report: TestReport } | null = null;
    for (const story of this.#assignment.stories) done = await this.#implement(plan, mapping, story, done?.result ?? null, []);
    for (;;) {
      if (toFix.length || !done) done = await this.#implement(plan, mapping, null, done?.result ?? null, toFix);
      const { result, report } = done;
      const round = await this.#review();
      const findings = round.lenses.flatMap((lens) => lens.findings);
      const accepted = new Set(this.state.accepted.map((entry) => fingerprint(entry.finding)));
      const open = findings.filter((entry) => entry.severity === 'blocker' || !accepted.has(fingerprint(entry)));
      if (open.length === 0) return { result, report };
      if (noProgress(toFix, open)) throw handoff(`Runde ${round.number} meldet unveränderte Findings: ${titles(toFix)}`);

      if (!open.some((entry) => entry.severity === 'blocker')) {
        const { answer, login } = await this.#ask({ kind: 'findings', findings: open });
        if (answer.kind === 'findings' && answer.decision === 'akzeptieren') {
          const reason = answer.reason.trim();
          this.state.accepted.push(...open.map((finding) => ({ finding, reason, acceptedBy: login })));
          this.#event(`${login} akzeptiert offene Findings (${open.length}): ${reason}`);
          return { result, report };
        }
      }
      this.#event(`Findings aus Runde ${round.number} gehen an den Implementierungsagenten: ${open.length}.`);
      toFix = open;
    }
  }

  async #implement(plan: string | null, mapping: TestMapping[], story: Ticket | null, previous: Implementation | null, findings: Finding[]): Promise<{ result: Implementation; report: TestReport }> {
    const { workspace } = this.#options;
    this.#phase('implementierung');
    const before = await workspace.head();
    const position = story ? this.#assignment.stories.indexOf(story) : this.#assignment.stories.length;
    const later = new Set(this.#assignment.stories.slice(position + 1).map(({ number }) => number));
    let problems: string[] = [];
    let output = '';
    for (;;) {
      const result = await this.#agent('implementierung', 'Implementierungsagent', implementationSchema,
        implementationPrompt(this.#assignment, story, previous, plan, workspace.testCommand, workspace.screenshotCommand, withOutput(problems, output), findings));
      const report = await this.#runTests();
      this.#setCriteria(mapping, report);
      const reasons = testsGreenGate(
        this.state.criteria.filter((entry) => !later.has(entry.story)), report, this.state.criteria.filter((entry) => later.has(entry.story)));
      reasons.push(...await this.#behaviourReasons(report));
      if (story && !result.stories.some((entry) => entry.story === story.number)) reasons.push(`Beschreibung und Tasks für Story #${story.number} fehlen im Ergebnis.`);
      if (reasons.length === 0) {
        if (later.size === 0 && this.state.kind !== 'chore' && !(await this.#takeScreenshots(result)) && !this.#screenshotsRepaired) {
          this.#screenshotsRepaired = true;
          problems = [this.#screenshots.problem!];
          output = this.#screenshots.output;
          continue;
        }
        const files = await workspace.changedFiles(before);
        const commit = await workspace.commit(story ? `wip: story #${story.number}` : 'wip: review findings');
        if (story) {
          const touched = this.#touched.get(story.number)!;
          files.forEach((file) => touched.files.add(file));
          touched.commit = commit;
        }
        this.#record(result, story);
        const done = { feature: `Story #${story?.number} ist umgesetzt, ihre Tests bestehen.`, bug: `Bug #${story?.number} ist behoben, alle Tests bestehen.`, chore: `Chore #${story?.number} ist erledigt, alle Tests bestehen weiter.` };
        this.#event(story ? done[this.state.kind] : 'Die Findings sind bearbeitet, alle Tests bestehen.');
        return { result, report };
      }
      if (sameReasons(problems, reasons)) throw handoff(`Kein Fortschritt bei fehlschlagenden Tests. ${reasons.join(' ')}`);
      this.#event(`Noch fehlschlagende Prüfungen: ${reasons.length}.`, 'warnung');
      problems = reasons;
      output = report.output;
    }
  }

  /**
   * Nimmt die Bilder auf dem Stand auf, der danach ins Review geht. false: Der Agent darf einmal je Run nachbessern.
   * Danach läuft der Run ohne Bild weiter, und der PR nennt den Grund.
   */
  async #takeScreenshots(result: Implementation): Promise<boolean> {
    const { workspace } = this.#options;
    const wanted = result.screenshots.map(({ name }) => name);
    this.#screenshots = { images: new Map(), problem: null, output: '' };
    if (!wanted.length) return true;
    if (workspace.screenshotCommand === null) {
      this.#screenshots.problem = 'Für dieses Repository ist kein Befehl für Screenshots eingerichtet.';
      return true;
    }
    const taken = await workspace.takeScreenshots(this.#abort.signal).catch((error): Screenshots => ({ images: new Map(), problem: message(error), output: '' }));
    this.#abort.signal.throwIfAborted();
    const missing = wanted.filter((name) => !taken.images.has(name));
    this.#screenshots = {
      images: new Map([...taken.images].filter(([name]) => wanted.includes(name))),
      problem: missing.length ? `Kein Screenshot für ${missing.join(', ')}. ${taken.problem ?? 'Der Befehl hat diese Dateien nicht angelegt.'}` : null,
      output: taken.output,
    };
    if (missing.length) this.#event(this.#screenshots.problem!, 'warnung');
    return missing.length === 0;
  }

  /** Scheitert das Ablegen der Bilder, öffnet der PR trotzdem und nennt den Grund. */
  async #publishScreenshots(): Promise<{ urls: Map<string, string>; problem: string | null }> {
    const { images, problem } = this.#screenshots;
    if (!images.size) return { urls: new Map(), problem };
    try {
      return { urls: await this.#options.workspace.publishScreenshots(images), problem };
    } catch (error) {
      const reason = `Die Screenshots ließen sich nicht ablegen: ${message(error)}`;
      this.#event(reason, 'warnung');
      return { urls: new Map(), problem: reason };
    }
  }

  /** Übernimmt Beschreibung und Tasks. Korrekturen ergänzen die Tasks der betroffenen Stories. */
  #record(result: Implementation, only: Ticket | null): void {
    for (const entry of result.stories) {
      const story = this.state.stories.find(({ number }) => number === entry.story);
      if (!story || (only && only.number !== story.number)) continue;
      story.description = entry.description;
      story.tasks.push(...entry.tasks.map((title) => ({ number: null, title: safeLine(title) })));
    }
  }

  /**
   * Ein Commit je Story. Eine Datei, die mehrere Stories ändern, erreicht ihren geprüften Endstand mit der letzten davon.
   * Dort landen auch Korrekturen aus dem Review, und was nur sie ändern, in der letzten Story.
   */
  async #commits(head: string): Promise<StackedCommit[]> {
    const { workspace, baseCommit } = this.#options;
    const { stories } = this.state;
    const last = new Map((await workspace.changedFiles(baseCommit)).map((file) => [file, stories.at(-1)!.number]));
    for (const { number } of stories) this.#touched.get(number)!.files.forEach((file) => last.set(file, number));
    return stories.map(({ number, title, description, tasks: entries }) => {
      const tasks = entries.map((task) => ({ number: task.number!, title: task.title }));
      const { files, commit } = this.#touched.get(number)!;
      const own = new Set([...files, ...[...last].filter(([, story]) => story === number).map(([file]) => file)]);
      return {
        message: commitMessage({ type: COMMIT_TYPE[this.state.kind], ticket: number, title, description, tasks }),
        files: [...own].sort().map((path) => ({ path, from: last.get(path) === number ? head : commit })),
      };
    });
  }

  async #review(): Promise<ReviewRound> {
    this.#phase('review');
    const commit = await this.#options.workspace.head();
    const round: ReviewRound = {
      number: this.state.rounds.length + 1,
      commit,
      lenses: LENSES.map((lens) => ({ lens: lens.id, state: 'wartet', checked: '', notChecked: '', findings: [] })),
    };
    this.state.rounds.push(round);
    this.#event(`Review-Runde ${round.number} prüft ${commit.slice(0, 8)}.`);
    const diff = await this.#options.workspace.diff(this.#assignment.baseCommit);
    await this.#readOnly(async () => {
      const results = await Promise.allSettled(LENSES.filter((lens) => lens.id !== SECURITY_LENS).map((lens) => this.#reviewLens(round, lens, diff)));
      const failed = results.filter((entry) => entry.status === 'rejected');
      if (failed.length) throw handoff(`${failed.length} Review-Agenten sind fehlgeschlagen: ${failed.map((entry) => message(entry.reason)).join(' ')}`);
      await this.#reviewLens(round, LENSES.find((lens) => lens.id === SECURITY_LENS)!, diff);
    });
    return round;
  }

  async #reviewLens(round: ReviewRound, lens: Lens, diff: string): Promise<void> {
    const entry = round.lenses.find((candidate) => candidate.lens === lens.id)!;
    entry.state = 'läuft';
    this.#changed();
    try {
      const result = await this.#agent('review', `Review: ${lens.title}`, reviewSchema, reviewPrompt(this.#assignment, lens, round.commit, diff));
      entry.checked = result.checked;
      entry.notChecked = result.notChecked;
      entry.findings = result.findings.map((finding) => complete(finding, lens.id));
      entry.state = 'fertig';
    } catch (error) {
      entry.state = 'fehler';
      throw error;
    } finally {
      this.#changed();
    }
  }

  // Pull Request

  async #openPullRequest(result: Implementation, report: TestReport, mapping: TestMapping[]): Promise<void> {
    const { workspace, pullRequests, checkContent, baseCommit } = this.#options;
    this.#phase('pull-request');
    await checkContent();
    this.#abort.signal.throwIfAborted();
    const head = await workspace.head();
    const reasons = pullRequestGate({ head, criteria: this.state.criteria, report, rounds: this.state.rounds, accepted: this.state.accepted });
    reasons.push(...await this.#behaviourReasons(report));
    if ((await workspace.changedFiles(head)).length) reasons.push('Der Worktree enthält ungeprüfte Änderungen.');
    if (reasons.length) throw handoff(`PR-Gate nicht bestanden. ${reasons.join(' ')}`);

    const changedTests = this.#testGateCommit ? (await workspace.changedFiles(this.#testGateCommit)).filter((file) => mapping.some((entry) => entry.file === file)) : [];
    const specFiles = (await workspace.changedFiles(baseCommit)).filter(isSpecFile);
    const specChanges = await Promise.all(specFiles.map(async (path) => specChange(path, await workspace.read(baseCommit, path), await workspace.read(head, path))));
    const title = pullRequestTitle(this.state);
    // Erst jetzt, damit abgebrochene Runs keine Issues hinterlassen.
    for (const story of this.state.stories) {
      for (const task of story.tasks) {
        task.number ??= await this.#options.createTask(story.number, task.title);
        this.#abort.signal.throwIfAborted();
      }
    }
    // Der Merge erfolgt per Rebase: Genau diese Commits landen auf main (CON-004).
    await workspace.restack(baseCommit, await this.#commits(head));
    await workspace.push();
    const screenshots = await this.#publishScreenshots();
    this.state.pullRequest = await pullRequests.create({
      branch: workspace.branch,
      title,
      body: pullRequestBody({ state: this.state, result, assignment: this.#assignment, template: this.#options.pullRequestTemplate, changedTests, specChanges, screenshots, reproduced: this.#reproduced, unchangedTests: this.#baseline?.cases.filter(({ status }) => status === 'bestanden').length ?? 0 }),
    });
    this.state.outcome = 'pr-offen';
    this.#event(`Pull Request #${this.state.pullRequest.number} ist offen. Freigabe und Merge liegen bei ${this.state.startedBy}.`);
  }

  // Hilfen

  async #agent<S extends z.ZodType>(phase: AgentPhase, role: string, schema: S, prompt: string): Promise<z.infer<S>> {
    const { runtime, workspace } = this.#options;
    this.#abort.signal.throwIfAborted();
    const denied = new Set<string>();
    const output = await runtime.run({
      phase,
      role,
      worktree: workspace.path,
      prompt,
      instructions: this.#options.instructions,
      rules: this.#options.rules,
      outputSchema: jsonSchema(schema),
      signal: this.#abort.signal,
      confirmShell: async (command) => {
        const { answer } = await this.#ask({ kind: 'shell', role, command });
        return answer.kind === 'shell' && answer.allow;
      },
      onDenial: ({ target, reason }) => {
        const text = `${role}: abgelehnt – ${target.length > 200 ? `${target.slice(0, 200)}…` : target}: ${reason}`;
        // Agenten versuchen Abgelehntes oft mehrmals.
        if (!denied.has(text)) this.#event(text, 'warnung');
        denied.add(text);
      },
    });
    this.#abort.signal.throwIfAborted();
    const parsed = schema.safeParse(output);
    if (!parsed.success) throw handoff(`${role} lieferte kein gültiges Ergebnis: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`);
    return parsed.data;
  }

  /** Zusätzlich zur Runtime: Nach lesenden Phasen muss der Worktree unverändert sein. */
  async #readOnly<T>(work: () => Promise<T>): Promise<T> {
    const { workspace } = this.#options;
    const before = await workspace.head();
    const result = await work();
    const changed = await workspace.changedFiles(before);
    if (changed.length || (await workspace.head()) !== before) {
      throw handoff(`Ein lesender Agent hat den Worktree verändert: ${changed.join(', ') || 'neuer Commit'}`);
    }
    return result;
  }

  async #runTests(): Promise<TestReport> {
    const { workspace } = this.#options;
    if (!this.#testsConfirmed) {
      const { answer } = await this.#ask({
        kind: 'shell',
        role: workspace.screenshotCommand === null ? 'Testlauf, gilt für diesen Run' : 'Testlauf und Screenshots, gilt für diesen Run',
        command: [workspace.testCommand, workspace.screenshotCommand].filter(Boolean).join('\n'),
      });
      if (answer.kind !== 'shell' || !answer.allow) throw handoff('Der Testbefehl wurde nicht erlaubt.');
      this.#testsConfirmed = true;
    }
    const report = await workspace.runTests(this.#abort.signal);
    this.#abort.signal.throwIfAborted();
    return report;
  }

  async #ask(request: WithoutId<HumanRequest>): Promise<{ answer: HumanAnswer; login: string }> {
    const { signal } = this.#abort;
    signal.throwIfAborted();
    const id = randomUUID();
    this.state.waiting.push({ ...request, id } as HumanRequest);
    this.#changed();
    try {
      return await new Promise((resolve, reject) => {
        this.#answers.set(id, (answer, login) => resolve({ answer, login }));
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    } finally {
      this.#answers.delete(id);
      this.state.waiting = this.state.waiting.filter((entry) => entry.id !== id);
      this.#changed();
    }
  }

  #setCriteria(mapping: readonly TestMapping[], report: TestReport): void {
    this.state.criteria = applyTests(this.state.criteria, mapping, report);
    this.#assignment.criteria = this.state.criteria;
    this.#changed();
  }

  #stop(stop: Stop): void {
    if (this.active) this.#abort.abort(stop);
  }

  #phase(phase: Phase): void {
    this.#abort.signal.throwIfAborted();
    this.state.phase = phase;
    this.#changed();
  }

  #event(text: string, level: RunEvent['level'] = 'info'): void {
    this.state.events.push({ at: new Date().toISOString(), text, level });
    this.#changed();
  }

  #changed(): void {
    this.#options.onChange(this.state);
  }
}

function complete(finding: RawFinding, lens: string): Finding {
  return { ...finding, lens, id: randomUUID() };
}

/** Testausgaben helfen dem Agenten, zählen aber nicht beim Vergleich auf Stillstand. */
function withOutput(problems: readonly string[], output: string): string[] {
  return problems.length && output ? [...problems, `Ausgabe:\n${output}`] : [...problems];
}

function titles(findings: readonly Finding[]): string {
  return findings.map((entry) => entry.title).join('; ');
}

function sameReasons(previous: readonly string[], current: readonly string[]): boolean {
  return previous.length > 0 && [...previous].sort().join('\n') === [...current].sort().join('\n');
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
