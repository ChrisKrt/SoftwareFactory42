import { closedBy } from '@factory/workflow';
import type { IssueType, PullRequestRef, Status, Ticket } from '@factory/workflow';
import type { Backlog, PullRequestStatus } from '../server/backlog.ts';
import type { Submitter } from '../server/github.ts';

export const DEMO_AGENT = 'demo-agent[bot]';

/** GitHub-Ersatz im Speicher für Demo und Tests. */
export class MemoryBacklog implements Backlog {
  readonly tickets = new Map<number, Ticket>();
  /** Tasks stehen wie in GitHub nicht in `list`. */
  readonly tasks = new Map<number, { title: string; parent: number; status: Status | null; open: boolean }>();
  readonly pulls: (PullRequestStatus & { branch: string; body: string; author: string })[] = [];
  readonly editors = new Map<number, string>();
  person = 'demo-person';
  /** Zum Nachstellen von GitHub-Fehlern. */
  failStatusFor: number | null = null;
  readonly comments: { number: number; body: string }[] = [];

  add(ticket: Partial<Ticket> & Pick<Ticket, 'type' | 'title'>): Ticket {
    const number = this.#next();
    const entry: Ticket = { number, body: '', url: `https://github.com/demo/demo/issues/${number}`, status: 'Backlog', open: true, labels: [], assignees: [], parent: null, sprint: null, ...ticket };
    this.tickets.set(number, entry);
    return entry;
  }

  #next(): number {
    return this.tickets.size + this.tasks.size + this.pulls.length + 1;
  }

  #find(number: number): Ticket {
    const ticket = this.tickets.get(number);
    if (!ticket) throw new Error(`#${number} fehlt.`);
    return ticket;
  }

  async login() { return this.person; }
  async notices() { return []; }
  async list() { return [...this.tickets.values()].map((ticket) => ({ ...ticket, labels: [...ticket.labels] })); }
  async get(number: number) { return { ...this.#find(number) }; }
  async sprints() { return ['Sprint 1', 'Sprint 2']; }
  async create(input: { type: IssueType | null; title: string; body: string; parent: number | null }) { return { ...this.add({ ...input, status: input.type === null ? null : 'Backlog' }) }; }
  async setType(number: number, type: IssueType) { this.#find(number).type = type; }
  async setParent(number: number, parent: number) { this.#find(number).parent = this.#find(parent).number; }
  async comment(number: number, body: string) { this.comments.push({ number: this.#find(number).number, body }); }
  async createTask(parent: number, title: string) {
    const number = this.#next();
    this.tasks.set(number, { title, parent: this.#find(parent).number, status: null, open: true });
    return number;
  }
  async updateContent(number: number, content: { title: string; body: string }) {
    Object.assign(this.#find(number), content);
    this.editors.set(number, this.person);
  }
  async setStatus(number: number, status: Status) {
    if (this.failStatusFor === number && status === 'Doing') throw new Error('GitHub antwortet nicht.');
    (this.tasks.get(number) ?? this.#find(number)).status = status;
  }
  async setSprint(number: number, sprint: string | null) { this.#find(number).sprint = sprint; }
  async setAssignees(number: number, logins: string[]) { this.#find(number).assignees = logins; }
  async addLabel(number: number, label: string) { this.#find(number).labels.push(label); }
  async close(number: number, _reason: 'completed' | 'not_planned') { (this.tasks.get(number) ?? this.#find(number)).open = false; }
  async lastEditor(number: number) { return this.editors.get(number) ?? null; }
  async pullRequest(branchPrefix: string) { return this.pulls.findLast((pull) => pull.branch.startsWith(branchPrefix)) ?? null; }

  /** Wie GitHub: Der Merge schließt verlinkte Issues, und das Project setzt sie auf „Done“. */
  merge(number: number) {
    const pull = this.pulls.find((entry) => entry.number === number)!;
    pull.state = 'gemergt';
    for (const closed of closedBy(pull.body)) Object.assign(this.tasks.get(closed) ?? this.#find(closed), { open: false, status: 'Done' });
  }

  async createPull(input: { branch: string; title: string; body: string; author?: string }): Promise<PullRequestRef> {
    const number = this.#next();
    const url = `https://github.com/demo/demo/pull/${number}`;
    this.pulls.push({ number, url, title: input.title, state: 'offen', branch: input.branch, body: input.body, author: input.author ?? DEMO_AGENT, checks: [{ name: 'test', state: 'bestanden', url: null }], approvedBy: [], changesRequestedBy: [] });
    return { number, url };
  }

  /** Dieselbe Klasse spielt Project und PRs; `create` ist deshalb je Port getrennt. */
  submitter(): Submitter {
    return { identity: 'app', credentials: async () => ({}), create: (input) => this.createPull(input) };
  }
}
