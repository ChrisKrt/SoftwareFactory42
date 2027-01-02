import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from '../server/http.ts';
import { addModelRoutes } from '../server/model-routes.ts';
import { addRepositoryRoutes } from '../server/repository-routes.ts';
import { createDemo } from './create-demo.ts';

const { factory, conversations, models, pulls, pullStore, specification, backlog, folder } = await createDemo({ delay: Number(process.env.DEMO_DELAY ?? 1200), sandboxed: process.env.DEMO_SANDBOXED === '1' });
await pullStore.seed();
for (const [title, body] of [
  ['Stories nach Stichwort suchen', 'Bei vielen Stories finde ich nichts wieder.'],
  ['Suche friert bei Klammern ein', 'Nach der Eingabe von (((( reagiert die Seite nicht mehr.'],
  ['Node auf die nächste LTS-Version heben', 'Die aktuelle läuft im Frühjahr aus.'],
] as const) backlog.add({ type: null, status: null, title, body });
const app = await createServer(factory, specification, join(import.meta.dirname, '../web/dist'), conversations, pulls);
// Wie die Spezifikation: Gezeigt wird das echte Repository der Factory.
addRepositoryRoutes(app, join(import.meta.dirname, '../../..'));
addModelRoutes(app, models);
const port = Number(process.env.PORT ?? 4243);
await app.listen({ host: '127.0.0.1', port });
console.log(`Factory Dashboard, Demo ohne GitHub und KI: http://localhost:${port}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    factory.close();
    void Promise.all([conversations.close(), app.close()]).then(() => rm(folder, { recursive: true, force: true })).then(() => process.exit(0));
  });
}
