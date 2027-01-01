// Abnahmetests der GitHub-Freigaben mit der GitHub App (ISS-003, CON-002).
// Aufruf: node scripts/abnahme-freigaben.mjs <Pfad zur PEM-Datei> vor|nach|ende
// Schlüssel und Tokens bleiben im Speicher und werden nie ausgegeben.
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [pem, step] = process.argv.slice(2);
const api = process.env.ABNAHME_API ?? 'https://api.github.com';
const pause = Number(process.env.ABNAHME_PAUSE ?? 15000);
const repo = '/repos/ChrisKrt/SoftwareFactory42';
const app = { id: '6493896', login: 'softwarefactory42-agent[bot]' };
const owner = 'ChrisKrt';
const branch = 'abnahme/github-app';
const probe = 'abnahme/workflow';
const page = 'sys42/spec/wiki/issues/ISS-003-github-konfiguration.md';
const index = 'sys42/spec/index.md';
const required = ['test (ubuntu-24.04)', 'test (windows-2025)', 'dashboard', 'commits'];
const message = `chore(#37): GitHub-Konfiguration als geprüft festhalten

Issue Types, Sub-Issues und Project 11 sind angelegt und geprüft.
ISS-003 ist damit beantwortet.

task(#38): ISS-003 mit dem geprüften Stand abschließen`;

let token;
let failed = false;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function report(test, passed, detail) {
  failed ||= !passed;
  console.log(`${passed ? 'BESTANDEN' : 'FEHLER   '} ${test}: ${detail}`);
}
async function call(method, path, body, auth = token) {
  const response = await fetch(api + path, {
    method,
    headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'abnahme', authorization: `Bearer ${auth}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, ok: response.ok, data: text ? JSON.parse(text) : null };
}
async function need(method, path, body, auth) {
  const result = await call(method, path, body, auth);
  if (!result.ok) throw new Error(`${method} ${path}: ${result.status} ${result.data?.message ?? ''}`);
  return result.data;
}
const answer = ({ status, data }) => `${status} ${data?.message ?? ''}`.trim();

async function login() {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iat: now - 60, exp: now + 540, iss: app.id })}`;
  const jwt = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(readFileSync(pem), 'base64url')}`;
  const { id } = await need('GET', `${repo}/installation`, undefined, jwt);
  ({ token } = await need('POST', `/app/installations/${id}/access_tokens`, { repositories: ['SoftwareFactory42'] }, jwt));
}
const mainSha = async () => (await need('GET', `${repo}/git/ref/heads/main`)).object.sha;
async function read(path, ref) {
  const { content } = await need('GET', `${repo}/contents/${path}?ref=${ref}`);
  return Buffer.from(content, 'base64').toString('utf8');
}
function swap(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`Textstelle nicht eindeutig gefunden: ${from.slice(0, 60)}`);
  return text.replace(from, () => to);
}
async function commit(parent, files) {
  const { tree } = await need('GET', `${repo}/git/commits/${parent}`);
  const created = await need('POST', `${repo}/git/trees`, {
    base_tree: tree.sha,
    tree: Object.entries(files).map(([path, content]) => ({ path, mode: '100644', type: 'blob', content })),
  });
  return (await need('POST', `${repo}/git/commits`, { message, tree: created.sha, parents: [parent] })).sha;
}
async function pullRequest() {
  const [found] = await need('GET', `${repo}/pulls?state=all&head=${owner}:${branch}&per_page=1`);
  if (!found) throw new Error('Der Test-PR fehlt. Zuerst den Schritt „vor“ ausführen.');
  return need('GET', `${repo}/pulls/${found.number}`);
}
async function checksGreen(sha) {
  for (let round = 0; round < 80; round++) {
    const { check_runs: runs } = await need('GET', `${repo}/commits/${sha}/check-runs?per_page=100`);
    const state = required.map((name) => runs.filter((run) => run.name === name));
    if (state.every((list) => list.length && list.every((run) => run.conclusion === 'success'))) return;
    const broken = state.flat().find((run) => run.status === 'completed' && run.conclusion !== 'success');
    if (broken) throw new Error(`Der Check ${broken.name} endete mit ${broken.conclusion}.`);
    await wait(pause);
  }
  throw new Error('Die Checks sind nach 20 Minuten nicht fertig.');
}
const reviews = async (number) => (await need('GET', `${repo}/pulls/${number}/reviews?per_page=100`)).filter((entry) => entry.user.login === owner);

function answered(text) {
  const start = text.indexOf('**Zwischenstand (2027-01-01).**');
  if (start < 0) throw new Error('ISS-003 hat sich geändert, bitte das Skript anpassen.');
  return `${swap(text.slice(0, start), '**Offen.** Unterstützt', '**Frage.** Unterstützt')
    .replace('**Kontext.** Die konkrete GitHub-Organisation und ihr Project sind noch nicht validiert.\n\n', '')}**Geprüft (2027-01-01).**

- **Issue Types:** \`Feature\`, \`User Story\`, \`Bug\`, \`Chore\` und \`Task\` sind im Konto angelegt und gelten in jedem seiner Repositories ([Doku](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/managing-issue-types)). Labels als Ersatz sind nicht nötig.
- **Parent und Child:** Sub-Issues funktionieren. Jede [[DT-025-task]] hängt an ihrem Ticket.
- **Project:** [Project 11](https://github.com/users/ChrisKrt/projects/11) hat die Status \`Backlog\`, \`Ready\`, \`Doing\`, \`In Review\` und \`Done\` sowie \`Sprint\` als Iteration.
- **Project über die API:** Tokens einer GitHub App und fein abgestufte persönliche Tokens erreichen das Project eines persönlichen Kontos nicht ([Doku](https://docs.github.com/en/enterprise-server@3.22/rest/projects/projects)). Project-Felder schreibt das Dashboard deshalb über die \`gh\`-Anmeldung der Person mit dem Scope \`project\`.

**Ergebnis.** GitHub unterstützt alles, was der Ticketlebenszyklus braucht.
`;
}

async function before() {
  for (const name of [branch, probe]) {
    if ((await call('GET', `${repo}/git/ref/heads/${name}`)).ok) throw new Error(`Der Branch ${name} besteht schon. Erst aufräumen.`);
  }
  const base = await mainSha();
  const first = await commit(base, { [page]: answered(await read(page, base)) });

  const direct = await call('PATCH', `${repo}/git/refs/heads/main`, { sha: first });
  report('2 App pusht direkt auf main', !direct.ok && await mainSha() === base, answer(direct));
  if (direct.ok) return;

  await need('POST', `${repo}/git/refs`, { ref: `refs/heads/${probe}`, sha: base });
  const workflow = '.github/workflows/ci.yml';
  const { sha, content } = await need('GET', `${repo}/contents/${workflow}?ref=${base}`);
  const changed = Buffer.concat([Buffer.from(content, 'base64'), Buffer.from('# Abnahmetest\n')]).toString('base64');
  const edit = await call('PUT', `${repo}/contents/${workflow}`, { message: 'Abnahmetest', content: changed, sha, branch: probe });
  const probeSha = (await need('GET', `${repo}/git/ref/heads/${probe}`)).object.sha;
  report('7 App ändert einen Workflow', !edit.ok && probeSha === base, answer(edit));
  await need('DELETE', `${repo}/git/refs/heads/${probe}`);

  await need('POST', `${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha: first });
  const { number } = await need('POST', `${repo}/pulls`, {
    title: message.split('\n')[0], head: branch, base: 'main',
    body: 'Hält in ISS-003 fest, dass Issue Types, Sub-Issues und Project geprüft sind (#37). Der Pull Request kommt von der GitHub App und ist zugleich der Abnahmetest der Freigaben.',
  });
  await wait(pause / 3);
  const pull = await pullRequest();
  const asked = pull.requested_reviewers.map((user) => user.login);
  report('3 App öffnet einen Pull Request', pull.user.login === app.login && asked.includes(owner), `PR ${number}, Autor ${pull.user.login}, Freigabe angefragt bei ${asked.join(', ') || 'niemandem'}`);

  console.log('Warte auf die Pflicht-Checks, damit nur noch die Freigabe fehlt ...');
  await checksGreen(first);
  const merge = await call('PUT', `${repo}/pulls/${number}/merge`, { merge_method: 'rebase', sha: first });
  report('4 App mergt vor der Freigabe', !merge.ok && await mainSha() === base, answer(merge));
  console.log(`\nJetzt Christian: PR freigeben, NICHT mergen. https://github.com${repo.replace('/repos', '')}/pull/${number}/files`);
}

async function after() {
  const pull = await pullRequest();
  if (pull.state !== 'open') throw new Error('Der Test-PR ist nicht mehr offen.');
  const approval = (await reviews(pull.number)).findLast((entry) => entry.state === 'APPROVED' && entry.commit_id === pull.head.sha);
  if (!approval) throw new Error('Die Freigabe von Christian fehlt noch.');
  await checksGreen(pull.head.sha);

  const main = await mainSha();
  const merge = await call('PUT', `${repo}/pulls/${pull.number}/merge`, { merge_method: 'rebase', sha: pull.head.sha });
  report('5 App mergt nach der Freigabe', !merge.ok && await mainSha() === main, answer(merge));
  if (merge.ok) return;

  // Ein Commit je Ticket (CON-004): Der neue Stand ersetzt den ersten Commit auf dem Test-Branch.
  const text = swap(swap(await read(page, pull.head.sha), 'status: in-progress', 'status: resolved'), 'resolved: null', 'resolved: 2027-01-01');
  const list = swap(await read(index, pull.head.sha), 'GitHub Konfiguration (open)', 'GitHub Konfiguration (resolved)');
  const { parents } = await need('GET', `${repo}/git/commits/${pull.head.sha}`);
  const second = await commit(parents[0].sha, { [page]: text, [index]: list });
  await need('PATCH', `${repo}/git/refs/heads/${branch}`, { sha: second, force: true });
  let state;
  for (let round = 0; round < 8 && state !== 'DISMISSED'; round++) {
    await wait(pause / 3);
    state = (await reviews(pull.number)).find((entry) => entry.id === approval.id)?.state;
  }
  report('6 App pusht nach der Freigabe', state === 'DISMISSED', `Freigabe steht auf ${state}`);
  console.log('Warte auf die Pflicht-Checks des neuen Stands ...');
  await checksGreen(second);
  console.log(`\nJetzt Christian: PR noch einmal freigeben und mit „Rebase and merge“ mergen, OHNE Bypass-Haken. https://github.com${repo.replace('/repos', '')}/pull/${pull.number}`);
}

async function end() {
  const pull = await pullRequest();
  const approved = (await reviews(pull.number)).some((entry) => entry.state === 'APPROVED' && entry.commit_id === pull.head.sha);
  report('8 Christian gibt frei und mergt', pull.merged && pull.merged_by?.login === owner && approved, `gemergt: ${pull.merged}, von ${pull.merged_by?.login ?? 'niemandem'}, Freigabe für den letzten Stand: ${approved}`);
  if (!pull.merged) return;
  if ((await call('GET', `${repo}/git/ref/heads/${branch}`)).ok) await need('DELETE', `${repo}/git/refs/heads/${branch}`);
  console.log('Der Test-Branch ist gelöscht.');
}

const run = { vor: before, nach: after, ende: end }[step];
if (!pem || !run) throw new Error('Aufruf: node scripts/abnahme-freigaben.mjs <PEM-Datei> vor|nach|ende');
try {
  await login();
  await run();
} catch (error) {
  failed = true;
  console.log(`ABBRUCH ${error.message}`);
}
if (failed) process.exitCode = 1;
