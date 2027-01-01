import { createSign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { ISSUE_TYPES, STATUSES, TASK_TYPE } from '@factory/workflow';
import type { IssueType, PullRequestPort, Status, Ticket } from '@factory/workflow';
import type { Backlog, Check, PullRequestStatus } from './backlog.ts';
import type { FactoryConfig } from './config.ts';
import type { PushCredentials } from './git.ts';
import { GitHubApi, checkState, gh } from './github-api.ts';
import type { Gh, RawCheckRun } from './github-api.ts';

interface RawIssue {
  id: number;
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  state: string;
  labels: (string | { name: string })[];
  assignees: { login: string }[] | null;
  type?: { name: string } | null;
  parent_issue_url?: string | null;
  pull_request?: unknown;
}

interface RawField {
  id: number;
  name: string;
  data_type: string;
  options?: { id: string; name: Text }[];
  configuration?: { iterations: { id: string; title: Text }[] };
}

interface RawItem {
  id: number;
  content_type: string;
  content: { number?: number; repository_url?: string; url?: string } | null;
  fields?: { id: number; value: { name?: Text; title?: Text } | null }[];
}

type Text = string | { raw: string };
const plain = (text: Text | undefined): string | null => (text === undefined ? null : typeof text === 'string' ? text : text.raw);

interface ProjectView {
  statusField: RawField;
  sprintField: RawField | null;
  items: Map<number, { id: number; status: Status | null; sprint: string | null }>;
}

/** Ohne Issue Type trägt ein Label den Typ. */
const isTask = (issue: RawIssue) => [issue.type?.name, ...issue.labels.map((label) => (typeof label === 'string' ? label : label.name))].some((name) => name?.toLowerCase() === TASK_TYPE.toLowerCase());

export class GitHubBacklog implements Backlog {
  readonly #api: GitHubApi;
  readonly #config: FactoryConfig;
  readonly #repo: string;
  readonly #retryDelay: number;
  #login: Promise<string> | null = null;

  constructor(config: FactoryConfig, run: Gh = gh, retryDelay = 1000) {
    this.#api = new GitHubApi(run);
    this.#retryDelay = retryDelay;
    this.#config = config;
    this.#repo = `repos/${config.repository.owner}/${config.repository.name}`;
  }

  login(): Promise<string> {
    this.#login ??= this.#api.get<{ login: string }>('user').then((user) => user.login).catch((error) => {
      this.#login = null;
      throw error;
    });
    return this.#login;
  }

  async notices(): Promise<string[]> {
    return this.#config.project.number === null
      ? ['In factory.config.json fehlt die Nummer des GitHub Projects. Ohne sie gibt es weder Status noch Sprint.']
      : [];
  }

  get #project(): string {
    const { owner, ownerType, number } = this.#config.project;
    if (number === null) throw new Error('In factory.config.json fehlt die Nummer des GitHub Projects.');
    return `${ownerType === 'user' ? 'users' : 'orgs'}/${owner}/projectsV2/${number}`;
  }

  async #projectView(): Promise<ProjectView> {
    const fields = await this.#api.all<RawField>(`${this.#project}/fields`);
    const { statusField: statusName, sprintField: sprintName } = this.#config.project;
    const statusField = fields.find((field) => field.name === statusName && field.data_type === 'single_select');
    if (!statusField) throw new Error(`Das Project hat kein Auswahlfeld „${statusName}“.`);
    const sprintField = fields.find((field) => field.name === sprintName && field.data_type === 'iteration') ?? null;
    const ids = [statusField.id, ...(sprintField ? [sprintField.id] : [])];
    const items = await this.#api.all<RawItem>(`${this.#project}/items?fields=${ids.join(',')}`);
    const view: ProjectView = { statusField, sprintField, items: new Map() };
    const repository = `/${this.#repo}`.toLowerCase();
    for (const item of items) {
      const source = (item.content?.repository_url ?? item.content?.url?.replace(/\/issues\/\d+$/, '') ?? '').toLowerCase();
      if (item.content_type !== 'Issue' || !item.content?.number || !source.endsWith(repository)) continue;
      const value = (field: RawField | null) => item.fields?.find((entry) => entry.id === field?.id)?.value ?? null;
      const status = plain(value(statusField)?.name);
      view.items.set(item.content.number, {
        id: item.id,
        status: STATUSES.find((entry) => entry === status) ?? null,
        sprint: plain(value(sprintField)?.title),
      });
    }
    return view;
  }

  #ticket(issue: RawIssue, view: ProjectView | null): Ticket {
    const labels = issue.labels.map((label) => (typeof label === 'string' ? label : label.name));
    const names = [issue.type?.name, ...labels].filter((name) => name !== undefined).map((name) => name.toLowerCase());
    const parent = /\/issues\/(\d+)$/.exec(issue.parent_issue_url ?? '');
    const item = view?.items.get(issue.number);
    return {
      number: issue.number,
      title: issue.title,
      body: issue.body ?? '',
      url: issue.html_url,
      type: ISSUE_TYPES.find((type) => names.includes(type.toLowerCase())) ?? null,
      status: item?.status ?? null,
      open: issue.state === 'open',
      labels,
      assignees: (issue.assignees ?? []).map((user) => user.login),
      parent: parent ? Number(parent[1]) : null,
      sprint: item?.sprint ?? null,
    };
  }

  async list(): Promise<Ticket[]> {
    const [issues, view] = await Promise.all([
      this.#api.all<RawIssue>(`${this.#repo}/issues?state=all`),
      this.#config.project.number === null ? null : this.#projectView(),
    ]);
    return issues.filter((issue) => !issue.pull_request && !isTask(issue)).map((issue) => this.#ticket(issue, view));
  }

  async get(number: number): Promise<Ticket> {
    return this.#ticket(await this.#api.get<RawIssue>(`${this.#repo}/issues/${number}`), null);
  }

  async sprints(): Promise<string[]> {
    if (this.#config.project.number === null) return [];
    const fields = await this.#api.all<RawField>(`${this.#project}/fields`);
    const field = fields.find((entry) => entry.name === this.#config.project.sprintField);
    return (field?.configuration?.iterations ?? []).map((entry) => plain(entry.title) ?? '').filter(Boolean);
  }

  /** null: Diesen Issue Type gibt es nicht, ein Label trägt den Typ (ISS-003). GitHub würde ihn sonst still verwerfen. */
  async #issueType(type: string): Promise<string | null> {
    const types = await this.#api.get<{ name: string }[]>(`${this.#repo}/issue-types`).catch(() => []);
    return types.find((entry) => entry.name.toLowerCase() === type.toLowerCase())?.name ?? null;
  }

  async #link(parent: number, id: number): Promise<void> {
    await this.#api.send('POST', `${this.#repo}/issues/${parent}/sub_issues`, { sub_issue_id: id });
  }

  async #createIssue(input: { type: IssueType | typeof TASK_TYPE | null; title: string; body: string; parent: number | null }): Promise<RawIssue> {
    const type = input.type && await this.#issueType(input.type);
    const issue = await this.#api.send<RawIssue>('POST', `${this.#repo}/issues`, {
      title: input.title,
      body: input.body,
      ...(type ? { type } : input.type ? { labels: [input.type.toLowerCase()] } : {}),
    });
    if (input.parent !== null) await this.#link(input.parent, issue.id);
    return issue;
  }

  async createTask(parent: number, title: string): Promise<number> {
    return (await this.#createIssue({ type: TASK_TYPE, title, body: '', parent })).number;
  }

  async openTasks(parent: number): Promise<number[]> {
    const issues = await this.#api.all<RawIssue>(`${this.#repo}/issues/${parent}/sub_issues`);
    return issues.filter((issue) => issue.state === 'open' && isTask(issue)).map((issue) => issue.number);
  }

  async create(input: { type: IssueType | null; title: string; body: string; parent: number | null }): Promise<Ticket> {
    const issue = await this.#createIssue(input);
    const status = this.#config.project.number === null || input.type === null ? null : 'Backlog';
    if (status) await this.setStatus(issue.number, status);
    else if (this.#config.project.number !== null) await this.#addItem(issue.number);
    return { ...this.#ticket(issue, null), type: input.type, parent: input.parent, status };
  }

  async setType(number: number, wanted: IssueType): Promise<void> {
    const type = await this.#issueType(wanted);
    if (type) await this.#api.send('PATCH', `${this.#repo}/issues/${number}`, { type });
    else await this.addLabel(number, wanted.toLowerCase());
  }

  async setParent(number: number, parent: number): Promise<void> {
    await this.#link(parent, (await this.#api.get<RawIssue>(`${this.#repo}/issues/${number}`)).id);
  }

  async comment(number: number, body: string): Promise<void> {
    await this.#api.send('POST', `${this.#repo}/issues/${number}/comments`, { body });
  }

  /** null: Eine Automatik des Projects war schneller, das Ticket ist schon drin. */
  async #addItem(number: number): Promise<number | null> {
    const { owner, name } = this.#config.repository;
    try {
      return (await this.#api.send<{ id: number }>('POST', `${this.#project}/items`, { type: 'Issue', owner, repo: name, number })).id;
    } catch (error) {
      if (error instanceof Error && error.message.includes('already exists in this project')) return null;
      throw error;
    }
  }

  /** Ein eben aufgenommener Eintrag kann in der Liste kurz fehlen. */
  async #findItem(number: number): Promise<number> {
    for (let attempt = 0; attempt < 5; attempt++) {
      if (attempt) await wait(this.#retryDelay);
      const item = (await this.#projectView()).items.get(number);
      if (item) return item.id;
    }
    throw new Error(`#${number} ist angelegt, aber im GitHub Project noch nicht zu finden. Lade gleich neu, statt es noch einmal anzulegen.`);
  }

  async updateContent(number: number, content: { title: string; body: string }): Promise<void> {
    await this.#api.send('PATCH', `${this.#repo}/issues/${number}`, content);
  }

  async #setField(number: number, pick: (view: ProjectView) => { field: RawField; value: string | null }): Promise<void> {
    const view = await this.#projectView();
    const { field, value } = pick(view);
    const item = view.items.get(number)?.id ?? await this.#addItem(number) ?? await this.#findItem(number);
    await this.#api.send('PATCH', `${this.#project}/items/${item}`, { fields: [{ id: field.id, value }] });
  }

  setStatus(number: number, status: Status): Promise<void> {
    return this.#setField(number, ({ statusField }) => {
      const option = statusField.options?.find((entry) => plain(entry.name) === status);
      if (!option) throw new Error(`Das Project kennt den Status „${status}“ nicht.`);
      return { field: statusField, value: option.id };
    });
  }

  setSprint(number: number, sprint: string | null): Promise<void> {
    return this.#setField(number, ({ sprintField }) => {
      if (!sprintField) throw new Error('Das Project hat kein Sprint-Feld.');
      const iteration = sprintField.configuration?.iterations.find((entry) => plain(entry.title) === sprint);
      if (sprint !== null && !iteration) throw new Error(`Das Project kennt den Sprint „${sprint}“ nicht.`);
      return { field: sprintField, value: iteration?.id ?? null };
    });
  }

  async setAssignees(number: number, logins: string[]): Promise<void> {
    await this.#api.send('PATCH', `${this.#repo}/issues/${number}`, { assignees: logins });
  }

  async addLabel(number: number, label: string): Promise<void> {
    await this.#api.send('POST', `${this.#repo}/issues/${number}/labels`, { labels: [label] });
  }

  async close(number: number, reason: 'completed' | 'not_planned'): Promise<void> {
    await this.#api.send('PATCH', `${this.#repo}/issues/${number}`, { state: 'closed', state_reason: reason });
  }

  async lastEditor(number: number): Promise<string | null> {
    // Die Bearbeitungshistorie gibt es nur über GraphQL.
    const query = `query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){issue(number:$number){
      userContentEdits(first:20){nodes{editedAt editor{login}}}
      timelineItems(last:1,itemTypes:[RENAMED_TITLE_EVENT]){nodes{... on RenamedTitleEvent{createdAt actor{login}}}}}}}`;
    const { owner, name } = this.#config.repository;
    const result = (await this.#api.send('POST', 'graphql', { query, variables: { owner, name, number } })) as {
      data: { repository: { issue: {
        userContentEdits: { nodes: { editedAt: string; editor: { login: string } | null }[] } | null;
        timelineItems: { nodes: { createdAt: string; actor: { login: string } | null }[] };
      } } };
    };
    const { userContentEdits, timelineItems } = result.data.repository.issue;
    return [
      ...(userContentEdits?.nodes ?? []).map((entry) => ({ at: entry.editedAt, login: entry.editor?.login ?? null })),
      ...timelineItems.nodes.map((entry) => ({ at: entry.createdAt, login: entry.actor?.login ?? null })),
    ].sort((a, b) => b.at.localeCompare(a.at))[0]?.login ?? null;
  }

  async pullRequest(branchPrefix: string): Promise<PullRequestStatus | null> {
    interface RawPull { number: number; html_url: string; title: string; state: string; merged_at: string | null; head: { ref: string; sha: string; repo: { full_name: string } | null } }
    const { owner, name } = this.#config.repository;
    const full = `${owner}/${name}`.toLowerCase();
    const pulls = await this.#api.all<RawPull>(`${this.#repo}/pulls?state=all&sort=created&direction=desc`);
    // Nur Branches aus diesem Repository: Ein Fork könnte denselben Namen tragen.
    const pull = pulls.find((entry) => entry.head.ref.startsWith(branchPrefix) && entry.head.repo?.full_name.toLowerCase() === full);
    if (!pull) return null;
    const [runs, reviews] = await Promise.all([
      this.#api.get<{ check_runs: RawCheckRun[] }>(`${this.#repo}/commits/${pull.head.sha}/check-runs?per_page=100`),
      this.#api.all<{ user: { login: string } | null; state: string; commit_id: string }>(`${this.#repo}/pulls/${pull.number}/reviews`),
    ]);
    const latest = new Map<string, string>();
    for (const review of reviews) {
      if (!review.user || review.state === 'COMMENTED') continue;
      // Eine Freigabe zählt nur für den aktuellen Stand.
      const stale = review.state === 'APPROVED' && review.commit_id !== pull.head.sha;
      latest.set(review.user.login, stale ? 'STALE' : review.state);
    }
    const by = (state: string) => [...latest].filter(([, value]) => value === state).map(([login]) => login);
    return {
      number: pull.number,
      url: pull.html_url,
      title: pull.title,
      state: pull.merged_at ? 'gemergt' : pull.state === 'open' ? 'offen' : 'geschlossen',
      checks: runs.check_runs.map((run): Check => ({
        name: run.name,
        state: checkState(run),
        url: run.html_url,
      })),
      approvedBy: by('APPROVED'),
      changesRequestedBy: by('CHANGES_REQUESTED'),
    };
  }
}

/** Wer Branch und PR einreicht: die GitHub App des Agenten oder ersatzweise die Person. */
export interface Submitter extends PullRequestPort {
  readonly identity: 'app' | 'person';
  readonly credentials: PushCredentials;
}

function pullRequestRequest(config: FactoryConfig, input: { branch: string; title: string; body: string }) {
  return {
    path: `repos/${config.repository.owner}/${config.repository.name}/pulls`,
    payload: JSON.stringify({ title: input.title, body: input.body, head: input.branch, base: 'main' }),
  };
}

export class PersonSubmitter implements Submitter {
  readonly identity = 'person';
  readonly credentials: PushCredentials = async () => ({});
  readonly #config: FactoryConfig;
  readonly #gh: Gh;

  constructor(config: FactoryConfig, run: Gh = gh) {
    this.#config = config;
    this.#gh = run;
  }

  async create(input: { branch: string; title: string; body: string }) {
    const { path, payload } = pullRequestRequest(this.#config, input);
    const pull = JSON.parse(await this.#gh(['api', '--method', 'POST', path, '--input', '-'], payload)) as { number: number; html_url: string };
    return { number: pull.number, url: pull.html_url };
  }
}

/** Eigene Identität des Agenten, damit die Person seine PRs freigeben kann. */
export class AppSubmitter implements Submitter {
  readonly identity = 'app';
  readonly #config: FactoryConfig;
  readonly #appId: string;
  readonly #keyFile: string;
  readonly #fetch: typeof fetch;

  constructor(config: FactoryConfig, app: { id: string; keyFile: string }, request: typeof fetch = fetch) {
    this.#config = config;
    this.#appId = app.id;
    this.#keyFile = app.keyFile;
    this.#fetch = request;
  }

  async #request<T>(method: string, path: string, token: string, body?: unknown): Promise<T> {
    const response = await this.#fetch(`https://api.github.com/${path}`, {
      method,
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'user-agent': 'software-factory' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) throw new Error(`GitHub App: ${method} ${path} endete mit ${response.status}: ${(await response.text()).slice(0, 500)}`);
    return (await response.json()) as T;
  }

  async #token(permissions: Record<string, string>): Promise<string> {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({ iat: now - 60, exp: now + 540, iss: this.#appId })}`;
    const signature = createSign('RSA-SHA256').update(unsigned).sign(await readFile(this.#keyFile, 'utf8'), 'base64url');
    const jwt = `${unsigned}.${signature}`;
    const { owner, name } = this.#config.repository;
    const installation = await this.#request<{ id: number }>('GET', `repos/${owner}/${name}/installation`, jwt);
    const access = await this.#request<{ token: string }>('POST', `app/installations/${installation.id}/access_tokens`, jwt, { repositories: [name], permissions });
    return access.token;
  }

  /** Über die Umgebung statt über Argumente, damit das Token in keiner Prozessliste steht. */
  readonly credentials: PushCredentials = async () => {
    const basic = Buffer.from(`x-access-token:${await this.#token({ contents: 'write' })}`).toString('base64');
    return {
      GIT_CONFIG_COUNT: '2',
      GIT_CONFIG_KEY_0: 'credential.helper',
      GIT_CONFIG_VALUE_0: '',
      GIT_CONFIG_KEY_1: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_1: `AUTHORIZATION: basic ${basic}`,
    };
  };

  async create(input: { branch: string; title: string; body: string }) {
    const { path, payload } = pullRequestRequest(this.#config, input);
    const pull = await this.#request<{ number: number; html_url: string }>('POST', path, await this.#token({ pull_requests: 'write', contents: 'read' }), JSON.parse(payload));
    return { number: pull.number, url: pull.html_url };
  }
}
