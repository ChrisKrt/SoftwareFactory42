import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { findLines, linesLabel, parsePatch, pointOf } from '@factory/workflow/patch';
import type { DiffLines, DiffRow } from '@factory/workflow/patch';
import type { PullFile, PullThread } from '../../server/pull-requests.ts';
import { Changes } from './git.tsx';
import { t } from './i18n.ts';
import { Markdown } from './markdown.tsx';
import { Icon, IconButton } from './ui.tsx';

export interface DraftComment { lines: DiffLines; body: string }

/** Vorgemerkte Kommentare, deren Stelle es im aktuellen Diff nicht mehr gibt. */
export const isLost = (draft: DraftComment, files: PullFile[]): boolean => {
  const patch = files.find((file) => file.path === draft.lines.path)?.patch;
  return !patch || findLines(parsePatch(patch), draft.lines) === null;
};

const Line = memo(function Line({ row, index, selected, first }: { row: DiffRow; index: number; selected: boolean; first: boolean }) {
  if (row.kind === 'abschnitt' || row.kind === 'hinweis') return <tr data-kind={row.kind}><td colSpan={2} /><td>{row.text}</td></tr>;
  const label = row.kind === 'alt' ? t(`Entfernte Zeile ${row.old} markieren`, `Select removed line ${row.old}`) : t(`Zeile ${row.new} markieren`, `Select line ${row.new}`);
  const button = <button type="button" aria-label={label} aria-pressed={selected} tabIndex={first ? 0 : -1}>{row.new ?? row.old}</button>;
  return (
    <tr data-kind={row.kind} data-row={index} data-selected={selected || undefined}>
      <td className="num">{row.new === null ? button : row.old}</td>
      <td className="num">{row.new !== null && button}</td>
      <td className="text"><span className="sr">{row.kind === 'neu' ? t('neu:', 'added:') : row.kind === 'alt' ? t('entfernt:', 'removed:') : ''}</span>{row.text || ' '}</td>
    </tr>
  );
});

interface Props {
  file: PullFile;
  open: boolean;
  threads: PullThread[];
  drafts: DraftComment[];
  /** Markierung, wenn sie in dieser Datei liegt. */
  selection: DiffLines | null;
  onSelect(lines: DiffLines | null): void;
  /** null: Der Pull Request ist nicht mehr offen. */
  onDraft: ((draft: DraftComment) => void) | null;
  onRemoveDraft(draft: DraftComment): void;
  onDiscuss(): void;
  renderThread(thread: PullThread): React.ReactNode;
}

export const FileDiff = memo(function FileDiff({ file, open: initial, threads, drafts, selection, onSelect, onDraft, onRemoveDraft, onDiscuss, renderThread }: Props) {
  const [open, setOpen] = useState(initial);
  const rows = useMemo(() => (open && file.patch ? parsePatch(file.patch) : []), [open, file.patch]);
  const table = useRef<HTMLTableElement>(null);
  const marked = selection && findLines(rows, selection);
  /** Zeile, von der aus Umschalt die Markierung erweitert. */
  const anchor = useRef(0);

  const choose = useCallback((from: number, to: number) => {
    let first = Math.min(from, to);
    let last = Math.max(from, to);
    while (first < last && !pointOf(rows[first]!)) first++;
    while (last > first && !pointOf(rows[last]!)) last--;
    const [start, end] = [pointOf(rows[first]!), pointOf(rows[last]!)];
    if (start && end) onSelect({ path: file.path, from: start, to: end });
  }, [rows, file.path, onSelect]);

  // Erst beim Loslassen: Die Leiste unter der Markierung würde den Text sonst beim Ziehen verschieben.
  useEffect(() => {
    const onUp = () => {
      const picked = document.getSelection();
      if (!picked || picked.isCollapsed || !picked.rangeCount) return;
      const { startContainer, endContainer, endOffset } = picked.getRangeAt(0);
      const rowOf = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('tr[data-row]');
      const start = rowOf(startContainer);
      let end = rowOf(endContainer);
      // Ein Dreifachklick endet am Anfang der nächsten Zeile.
      if (end && endOffset === 0 && end !== start) end = end.previousElementSibling as HTMLElement | null;
      if (start && end && table.current?.contains(start) && table.current.contains(end) && end.dataset.row) {
        anchor.current = Number(start.dataset.row);
        choose(anchor.current, Number(end.dataset.row));
      }
    };
    document.addEventListener('pointerup', onUp);
    return () => document.removeEventListener('pointerup', onUp);
  }, [choose]);

  const rowOf = (target: EventTarget) => (target as Element).closest('button') && (target as Element).closest<HTMLElement>('tr[data-row]');
  const onClick = (event: React.MouseEvent) => {
    const index = Number(rowOf(event.target)?.dataset.row ?? NaN);
    if (Number.isNaN(index)) return;
    if (event.shiftKey && marked) { choose(anchor.current, index); return; }
    anchor.current = index;
    if (marked?.first === index && marked.last === index) onSelect(null);
    else choose(index, index);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' && marked) { onSelect(null); return; }
    const down = event.key === 'ArrowDown';
    const current = rowOf(event.target);
    if (!current || (!down && event.key !== 'ArrowUp')) return;
    event.preventDefault();
    let next: Element | null = current;
    do next = down ? next.nextElementSibling : next.previousElementSibling; while (next && !next.matches('tr[data-row]'));
    if (!next) return;
    next.querySelector('button')!.focus();
    if (!event.shiftKey) return;
    if (!marked) anchor.current = Number(current.dataset.row);
    choose(anchor.current, Number((next as HTMLElement).dataset.row));
  };

  // Kommentare stehen unter der letzten Zeile, auf die sie sich beziehen.
  const below = new Map<number, React.ReactNode[]>();
  const lost: React.ReactNode[] = [];
  const put = (lines: DiffLines | null, node: React.ReactNode) => {
    const at = lines && findLines(rows, lines)?.last;
    if (at === null || at === undefined) lost.push(node);
    else below.set(at, [...(below.get(at) ?? []), node]);
  };
  if (open) {
    for (const thread of threads) put(thread.lines, <div key={`t${thread.id}`}>{renderThread(thread)}</div>);
    drafts.forEach((draft, index) => put(draft.lines, <DraftCard key={`d${index}`} draft={draft} onRemove={() => onRemoveDraft(draft)} />));
    if (marked) put(selection, <SelectionBar key="auswahl" lines={selection!} oneHunk={rows[marked.first]!.hunk === rows[marked.last]!.hunk} onDraft={onDraft} onDiscuss={onDiscuss} onClose={() => onSelect(null)} />);
  }
  const firstLine = rows.findIndex((row) => pointOf(row));
  const talks = threads.length + drafts.length;
  return (
    <details open={initial} onToggle={(event) => setOpen(event.currentTarget.open)} className="file">
      <summary className="row"><Icon name="chevron-right" /><span className="row-text">{file.previousPath && `${file.previousPath} → `}{file.path}</span>{file.kind !== 'geändert' && <span className="pill">{KINDS[file.kind]}</span>}{talks > 0 && <span className="count"><Icon name="comment" /> {talks}</span>}<Changes added={file.added} deleted={file.deleted} /></summary>
      {open && lost.length > 0 && <div className="diff-notes"><p className="small">{t('Zu Zeilen, die dieser Stand nicht mehr zeigt:', 'About lines this version no longer shows:')}</p>{lost}</div>}
      {open && (file.patch === null ? <p className="empty">{t('Keine Textdatei oder zu groß für die Anzeige. Auf GitHub ist die Änderung vollständig.', 'Not a text file or too large to show here. GitHub has the full change.')}</p> : (
        <table ref={table} className="diff" aria-label={t(`Änderungen in ${file.path}`, `Changes in ${file.path}`)} onClick={onClick} onKeyDown={onKeyDown}><tbody>{rows.flatMap((row, index) => [
          <Line key={index} row={row} index={index} first={index === firstLine} selected={marked !== null && index >= marked.first && index <= marked.last && pointOf(row) !== null} />,
          ...(below.has(index) ? [<tr key={`n${index}`} className="diff-notes"><td colSpan={3}>{below.get(index)}</td></tr>] : []),
        ])}</tbody></table>
      ))}
    </details>
  );
});

const KINDS = { neu: t('neu', 'new'), gelöscht: t('gelöscht', 'deleted'), umbenannt: t('umbenannt', 'renamed'), geändert: '' };

function SelectionBar({ lines, oneHunk, onDraft, onDiscuss, onClose }: { lines: DiffLines; oneHunk: boolean; onDraft: Props['onDraft']; onDiscuss(): void; onClose(): void }) {
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState('');
  return (
    <div className="selection-bar" role="group" aria-label={t('Markierte Zeilen', 'Selected lines')}>
      <div className="bar">
        <span className="small">{lines.from.line === lines.to.line && lines.from.side === lines.to.side ? t('Zeile', 'Line') : t('Zeilen', 'Lines')} {linesLabel(lines)}</span>
        {onDraft && !writing && <button type="button" disabled={!oneHunk} title={oneHunk ? undefined : t('GitHub erlaubt Kommentare nur innerhalb eines Abschnitts.', 'GitHub only allows comments within one section.')} onClick={() => setWriting(true)}><Icon name="comment-add" /> {t('Kommentieren', 'Comment')}</button>}
        <button type="button" onClick={onDiscuss}><Icon name="comment-discussion" /> {t('Mit KI besprechen', 'Discuss with AI')}</button>
        <IconButton icon="close" label={t('Markierung aufheben', 'Clear selection')} onClick={onClose} />
      </div>
      {writing && onDraft && (
        <form className="stack" onSubmit={(event) => { event.preventDefault(); onDraft({ lines, body: text.trim() }); }}>
          <label>{t('Kommentar zu den Zeilen', 'Comment on the lines')}<textarea autoFocus rows={3} value={text} onChange={(event) => setText(event.target.value)} /></label>
          <footer><button type="submit" className="primary" disabled={!text.trim()}>{t('Für das Review vormerken', 'Add to review')}</button><button type="button" onClick={() => setWriting(false)}>{t('Abbrechen', 'Cancel')}</button></footer>
        </form>
      )}
    </div>
  );
}

export function DraftCard({ draft, lost = false, onRemove }: { draft: DraftComment; lost?: boolean; onRemove(): void }) {
  return (
    <div className="remark" data-draft>
      <p className="author"><Icon name="comment-draft" /><strong>{t('Vorgemerkt', 'Pending')}</strong><span>{draft.lines.path}:{linesLabel(draft.lines)}</span><IconButton icon="trash" label={t('Vorgemerkten Kommentar löschen', 'Delete pending comment')} onClick={onRemove} /></p>
      {lost && <p className="error">{t('Diese Stelle gibt es im aktuellen Stand nicht mehr. Lösche den Kommentar, bevor du das Review abgibst.', 'These lines no longer exist. Delete the comment before submitting the review.')}</p>}
      <Markdown text={draft.body} github />
    </div>
  );
}
