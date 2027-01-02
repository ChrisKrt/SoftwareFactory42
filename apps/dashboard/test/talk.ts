import { rm } from 'node:fs/promises';
import { afterEach, expect } from 'vitest';
import type { AgentRuntime, AgentTask, ChatAnswer, ConversationState, View } from '@factory/workflow';
import { createDemo } from '../demo/create-demo.ts';
import type { ContextInput, Said } from '../server/conversations.ts';

/** Hilfen für Tests mit Gesprächen. */
export type Demo = Awaited<ReturnType<typeof createDemo>>;
const open: Demo[] = [];
export async function demo(runtime?: AgentRuntime | string): Promise<Demo> {
  const created = await createDemo({ delay: 0, ...(runtime === undefined ? {} : { runtime }) });
  open.push(created);
  return created;
}
afterEach(async () => {
  for (const { factory, conversations, folder } of open.splice(0)) {
    factory.close();
    await conversations.close();
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

export const ALL: View = { kind: 'sonst' };
export const INBOX: View = { kind: 'inbox' };
export const ticketView = (number: number): View => ({ kind: 'ticket', number });
export const script = (run: (task: AgentTask) => Promise<unknown>): AgentRuntime => ({ name: 'Test', unavailable: async () => undefined, run });
/** Antwortet erst, wenn jemand abbricht. */
export const hanging = (task: AgentTask) => new Promise<never>((_resolve, reject) => task.signal.addEventListener('abort', () => reject(task.signal.reason)));
export const answer = (rest: Partial<ChatAnswer> | string = 'x') => ({ reply: 'x', questions: [], changes: [], sortings: [], drafts: [], ...(typeof rest === 'string' ? { reply: rest } : rest) });
export const state = ({ conversations }: Demo, id: string): ConversationState => conversations.list().find((entry) => entry.id === id)!;
export async function settled(created: Demo, id: string): Promise<ConversationState> {
  await expect.poll(() => state(created, id).status).not.toBe('antwortet');
  return state(created, id);
}
export const say = (text: string, ...context: ContextInput[]): Said => ({ text, context });
