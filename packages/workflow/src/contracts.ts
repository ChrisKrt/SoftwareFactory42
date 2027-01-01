import { z } from 'zod';

/** Ergebnisse der Agenten. Ausgaben sind nicht vertrauenswürdig und werden immer geprüft. */
const finding = z.object({
  severity: z.enum(['blocker', 'hinweis']),
  title: z.string().min(1).max(300),
  detail: z.string().max(4000),
  file: z.string().nullable(),
  line: z.number().int().nullable(),
  relatesTo: z.string().max(100),
  evidence: z.enum(['belegt', 'offen']),
});

export const planSchema = z.object({
  plan: z.string().min(1),
  openDecisions: z.array(z.string().min(1)),
});

export const planReviewSchema = z.object({
  findings: z.array(finding),
});

export const testsSchema = z.object({
  tests: z.array(z.object({ criterion: z.string(), file: z.string(), name: z.string().min(1) })),
});

/** Ohne Planung stellt der Implementierungsagent die fachlichen Fragen, bevor Produktcode entsteht. */
export const unplannedTestsSchema = testsSchema.extend({ openDecisions: z.array(z.string().min(1)) });

export const implementationSchema = z.object({
  summary: z.string().min(1).max(4000),
  stories: z.array(z.object({
    story: z.number().int(),
    description: z.string().trim().min(1).max(1000),
    tasks: z.array(z.string().trim().min(1).max(200)).min(1).max(30),
  })),
  assumptions: z.array(z.string().max(500)),
  deviations: z.array(z.string().max(500)),
  /** Befehle und Adressen, um die Kriterien von Hand nachzuvollziehen. */
  startSteps: z.array(z.string().max(500)).max(15),
  screenshots: z.array(z.object({
    name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,60}$/),
    title: z.string().min(1).max(200),
    explanation: z.string().min(1).max(1000),
  })).max(12),
  /** Nur ohne Screenshots, sonst leer. */
  noScreenshotsReason: z.string().max(500),
  technicalChecks: z.array(z.string().max(500)),
  /** page: Pfad oder ID der geänderten Seite. Welche Seiten sich geändert haben, ermittelt der Ablauf selbst. */
  specChanges: z.array(z.object({ page: z.string().min(1).max(200), reason: z.string().min(1).max(500) })),
  openSpecGaps: z.array(z.string().max(500)),
  mostCriticalChange: z.string().min(1).max(1000),
  blastRadius: z.string().min(1).max(1000),
  riskScore: z.number().int().min(1).max(10),
});

export const reviewSchema = z.object({
  checked: z.string().min(1).max(2000),
  notChecked: z.string().max(2000),
  findings: z.array(finding),
});

export type Implementation = z.infer<typeof implementationSchema>;
export type RawFinding = z.infer<typeof finding>;

/** Lehnen strukturierte Ausgaben von Claude mit Fehler 400 ab. */
const UNSUPPORTED = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'maxItems'];

/** Grenzen, die die Modell-API nicht annimmt, stehen als Hinweis in `description`. Geprüft werden sie mit dem Zod-Schema. */
export function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema, {
    override: ({ jsonSchema: node }) => {
      const target = node as Record<string, unknown>;
      const limits = UNSUPPORTED.filter((key) => target[key] !== undefined);
      const hints = limits.filter((key) => Math.abs(Number(target[key])) !== Number.MAX_SAFE_INTEGER).map((key) => `${key}: ${target[key]}`);
      for (const key of limits) delete target[key];
      if (hints.length) target.description = [target.description, hints.join(', ')].filter(Boolean).join(' ');
    },
  }) as Record<string, unknown>;
}
