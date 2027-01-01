import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from '../server/http.ts';
import { Specification } from '../server/spec.ts';
import { createDemo } from './create-demo.ts';

const { factory, folder } = await createDemo({ delay: Number(process.env.DEMO_DELAY ?? 1200) });
const app = await createServer(factory, new Specification(join(import.meta.dirname, '../../..')), join(import.meta.dirname, '../web/dist'));
const port = Number(process.env.PORT ?? 4243);
await app.listen({ host: '127.0.0.1', port });
console.log(`Factory Dashboard, Demo ohne GitHub und KI: http://localhost:${port}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    factory.close();
    void app.close().then(() => rm(folder, { recursive: true, force: true })).then(() => process.exit(0));
  });
}
