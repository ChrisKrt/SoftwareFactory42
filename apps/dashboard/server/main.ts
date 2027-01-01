import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadConfig } from './config.ts';
import { Conversations } from './conversations.ts';
import { Factory } from './factory.ts';
import { AppSubmitter, GitHubBacklog, PersonSubmitter } from './github.ts';
import { GitHubPullRequests } from './github-pull-requests.ts';
import { createServer } from './http.ts';
import { PullRequests } from './pull-requests.ts';
import { addRepositoryRoutes } from './repository-routes.ts';
import { createRuntime } from './runtime.ts';
import { Settings } from './settings.ts';
import { Specification } from './spec.ts';

const root = resolve(process.env.FACTORY_ROOT ?? join(import.meta.dirname, '../../..'));
const config = await loadConfig(root);
const { FACTORY_APP_ID: appId, FACTORY_APP_KEY_FILE: keyFile } = process.env;
if (Boolean(appId) !== Boolean(keyFile)) throw new Error('FACTORY_APP_ID und FACTORY_APP_KEY_FILE gehören zusammen.');

const options = {
  root,
  worktrees: join(homedir(), '.software-factory', 'worktrees'),
  storage: join(homedir(), '.software-factory', 'conversations'),
  config,
  settings: await Settings.load(join(homedir(), '.software-factory', 'settings.json')),
  backlog: new GitHubBacklog(config),
  runtime: await createRuntime(config),
  submitter: appId && keyFile ? new AppSubmitter(config, { id: appId, keyFile }) : new PersonSubmitter(config),
};
const factory = new Factory(options);
const specification = new Specification(root);
const pulls = new PullRequests(new GitHubPullRequests(config), () => options.backlog.login());
const conversations = new Conversations({ ...options, factory, specification, pulls });
await conversations.restore();
const app = await createServer(factory, specification, join(import.meta.dirname, '../web/dist'), conversations, pulls);
addRepositoryRoutes(app, root);
const port = Number(process.env.PORT ?? 4242);
await app.listen({ host: '127.0.0.1', port });
void conversations.removeLeftovers();
console.log(`Factory Dashboard: http://localhost:${port}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    factory.close();
    void Promise.all([conversations.close(), app.close()]).then(() => process.exit(0));
  });
}
