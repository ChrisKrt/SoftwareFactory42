import { useEffect, useState } from 'react';
import { A2uiSurface, MarkdownComponentContext } from '@a2ui/react';
import { MessageProcessor } from '@a2ui/web_core';
import { basicCatalog } from '@a2ui/web_core/catalogs/basic/v1';
import type { Surface } from '@factory/workflow';
import { t } from './i18n.ts';
import { Markdown } from './markdown.tsx';

const PlainMarkdown = ({ markdown }: { markdown: string }) => <Markdown text={markdown} />;
const readable = (value: unknown): string => (Array.isArray(value) ? value.map(readable).join(', ') : typeof value === 'boolean' ? (value ? t('ja', 'yes') : t('nein', 'no')) : value === null || value === undefined || value === '' ? t('keine Angabe', 'not specified') : typeof value === 'object' ? JSON.stringify(value) : String(value));

/** Aus dem Klick wird eine lesbare Nachricht der Person. Mehr kann ein Formular der KI nicht auslösen. */
function asMessage({ name, userMessage, context }: { name: string; userMessage?: unknown; context?: Record<string, unknown> }): string {
  const values = Object.entries(context ?? {}).map(([key, value]) => `- **${key}:** ${readable(value)}`);
  return [typeof userMessage === 'string' && userMessage ? userMessage : name, values.join('\n')].filter(Boolean).join('\n\n');
}

/** Zeichnet ein Formular der KI aus dem Basiskatalog von A2UI. Unbekannte Bausteine lehnt die Bibliothek ab. */
export default function A2uiForm({ surface, onSend }: { surface: Surface; onSend: ((text: string) => void) | null }) {
  const [state, setState] = useState<{ processor: MessageProcessor<any>; error: string | null } | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  useEffect(() => {
    const processor = new MessageProcessor<any>([basicCatalog], (action) => setAnswer(asMessage(action as Parameters<typeof asMessage>[0])));
    try {
      processor.processMessages([surface as never]);
      setState({ processor, error: null });
    } catch (cause) {
      setState({ processor, error: cause instanceof Error ? cause.message : String(cause) });
    }
    return () => processor.dispose();
  }, [surface]);
  useEffect(() => {
    if (answer === null) return;
    setAnswer(null);
    onSend?.(answer);
  }, [answer, onSend]);
  if (!state) return null;
  if (state.error) return <p className="hint">{t('Die KI hat ein ungültiges Formular geliefert. Antworte einfach als Text.', 'The AI sent an invalid form. Just answer in text.')}</p>;
  return (
    <MarkdownComponentContext.Provider value={PlainMarkdown}>
      <div className="form" inert={onSend === null} role="group" aria-label={t('Formular der KI', 'Form from the AI')}>
        {[...state.processor.getSurfaces().values()].map((entry) => <A2uiSurface key={entry.id} surface={entry} />)}
      </div>
    </MarkdownComponentContext.Provider>
  );
}
