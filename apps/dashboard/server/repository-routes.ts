import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { readHarness, readHarnessFile } from './harness.ts';
import { readCommit, readHistory } from './history.ts';
import { readWorkflows } from './workflows.ts';

const historyQuery = z.object({ limit: z.coerce.number().int().min(1).max(5000).default(100) });

/** Nur lesend: Harness, Git-Verlauf und Workflows des Repositories unter `root`. */
export function addRepositoryRoutes(app: FastifyInstance, root: string): void {
  app.get('/api/harness', () => readHarness(root));
  app.get<{ Querystring: { path?: string } }>('/api/harness/file', async (request, reply) => (await readHarnessFile(root, String(request.query.path ?? ''))) ?? reply.code(404).send({ error: 'Diese Datei gehört nicht zum Harness.' }));
  app.get('/api/git', (request) => readHistory(root, historyQuery.parse(request.query).limit));
  app.get<{ Params: { hash: string } }>('/api/git/:hash', async (request, reply) => {
    const { hash } = request.params;
    return (/^[0-9a-f]{40}$/.test(hash) ? await readCommit(root, hash) : null) ?? reply.code(404).send({ error: 'Diesen Commit gibt es hier nicht.' });
  });
  app.get('/api/workflows', () => readWorkflows(root));
}
