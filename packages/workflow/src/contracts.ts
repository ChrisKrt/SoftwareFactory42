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

export const implementationSchema = z.object({
  summary: z.string().min(1).max(4000),
  assumptions: z.array(z.string().max(500)),
  deviations: z.array(z.string().max(500)),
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

export function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema) as Record<string, unknown>;
}
