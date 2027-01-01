import { useEffect, useRef } from 'react';
import type { ContextInput } from '../../server/conversations.ts';
import { t } from './i18n.ts';

/** Zeichen aus der Icon-Schrift von VS Code. Die Bedeutung steht immer auch als Text daneben oder im Namen des Knopfs. */
export const Icon = ({ name, spin = false }: { name: string; spin?: boolean }) => <i className={`codicon codicon-${name}${spin ? ' codicon-modifier-spin' : ''}`} aria-hidden="true" />;

export function IconButton({ icon, label, ...rest }: { icon: string; label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className="icon" aria-label={label} title={label} {...rest}><Icon name={icon} /></button>;
}

export function Dialog({ title, onClose, children }: { title: string; onClose(): void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose}>
      <header><h2>{title}</h2><IconButton icon="close" label={t('Schließen', 'Close')} onClick={() => ref.current!.close()} /></header>
      {children}
    </dialog>
  );
}

export const plainTitle = (title: string) => title.replace(/^\[(Feature|Story|\w+)\]\s*/i, '');
export const TYPE_ICON: Record<string, string> = { Feature: 'layers', 'User Story': 'book', Bug: 'bug', Chore: 'tools' };
export const TypeIcon = ({ type }: { type: string | null }) => <span className="type" data-type={type ?? undefined}><Icon name={TYPE_ICON[type ?? ''] ?? 'issues'} /></span>;

export const samePlace = (a: ContextInput, b: ContextInput) => (a.kind === 'seite' ? b.kind === 'seite' && a.id === b.id : b.kind === 'ticket' && a.number === b.number);
export const placeOf = (ref: ContextInput) => (ref.kind === 'seite' ? `#/spezifikation/${ref.id}` : `#/tickets/${ref.number}`);
export function shortLabel(ref: ContextInput): string {
  if (ref.kind === 'ticket') return `#${ref.number}`;
  return ref.lines ? `${ref.id}:${ref.lines.from}${ref.lines.to === ref.lines.from ? '' : `–${ref.lines.to}`}` : ref.id;
}
