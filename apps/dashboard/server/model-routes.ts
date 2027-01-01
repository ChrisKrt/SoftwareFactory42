import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Models } from './models.ts';
import { providerInput } from './providers.ts';
import { MODEL_USES } from './settings.ts';

/** Modellwahl und eigene Anbieter. Keine Antwort enthält einen Schlüssel. */
export function addModelRoutes(app: FastifyInstance, models: Models): void {
  app.get<{ Querystring: { neu?: string } }>('/api/models', (request) => models.catalog(request.query.neu === '1'));
  app.put('/api/models/selection', async (request) => {
    const { use, model } = z.object({ use: z.enum(MODEL_USES), model: z.string().min(1).max(400) }).parse(request.body);
    await models.select(use, model);
    return {};
  });
  app.post('/api/providers', async (request) => {
    await models.saveProvider(providerInput.parse(request.body));
    return {};
  });
  app.post('/api/providers/models', (request) => models.discover(providerInput.parse(request.body)));
  app.delete<{ Params: { id: string } }>('/api/providers/:id', async (request) => {
    await models.removeProvider(request.params.id);
    return {};
  });
}
