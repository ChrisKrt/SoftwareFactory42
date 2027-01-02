import { createContext, use, useCallback, useEffect, useMemo, useState } from 'react';
import type { DiffLines } from '@factory/workflow/patch';
import type { View } from '@factory/workflow';
import type { ContextInput } from '../../server/conversations.ts';

/** Hauptbereiche in der Aktivitätsleiste, zugleich erster Teil des Pfads. Ein neuer Bereich braucht hier den Namen und in app.tsx einen Eintrag in AREAS. */
const AREAS = ['inbox', 'backlog', 'spezifikation', 'laeufe', 'pull-requests', 'git', 'pipelines', 'harness'] as const;
export type Area = (typeof AREAS)[number];
/** `vorschau` wird vom nächsten geöffneten Dokument ersetzt, wie in VS Code. */
export interface Tab { path: string; vorschau: boolean }
interface Layout { side: number; chat: number; sideOpen: boolean; chatOpen: boolean }

const narrow = () => window.innerWidth <= 1000;
function stored<T>(key: string, fallback: T): T {
  try { return { ...fallback, ...(JSON.parse(localStorage.getItem(key) ?? '{}') as T) }; } catch { return fallback; }
}
const readPath = () => window.location.hash.replace(/^#\/?/, '') || 'backlog';
export const areaOf = (path: string): Area => AREAS.find((area) => path.split('/')[0] === area) ?? 'backlog';
export const open = (path: string) => { window.location.hash = `#/${path}`; };

/** Markierte Zeilen einer Seite. Bleibt stehen, wenn der Fokus in den Chat wechselt. */
export interface Selection { id: string; from: number; to: number }

/** Markierte Zeilen im Diff eines Pull Requests. */
export interface DiffSelection { number: number; lines: DiffLines }

/** Markierter Text in einem Ticket. `section` ist die Überschrift, unter der er beginnt. */
export interface TicketSelection { number: number; section: string | null; text: string }

export interface ShownPull { number: number; head: string }

interface Workbench {
  path: string;
  tabs: Tab[];
  pin(path?: string): void;
  closeTab(path: string): void;
  view: Area;
  show(view: Area): void;
  layout: Layout;
  setLayout(change: Partial<Layout>): void;
  selection: Selection | null;
  select(selection: Selection | null): void;
  diffSelection: DiffSelection | null;
  selectDiff(selection: DiffSelection | null): void;
  selectTicket(selection: TicketSelection | null): void;
  /** Meldet, welchen Commit eines Pull Requests die Seite zeigt. */
  showPull(shown: ShownPull | null): void;
  /** Was gerade im Editor offen ist, als Kontext für den Chat. */
  focus: ContextInput | null;
  /** Ansicht, zu der der Chat gehört. */
  chatView: View;
}

const Context = createContext<Workbench | null>(null);
export const useWorkbench = () => use(Context)!;

export function WorkbenchProvider({ children }: { children: React.ReactNode }) {
  const [path, setPath] = useState(readPath);
  const [{ list }, setTabs] = useState(() => stored<{ list: Tab[] }>('factory.tabs', { list: [] }));
  const [view, setView] = useState<Area>(() => areaOf(readPath()));
  const [layout, setLayoutState] = useState(() => ({ ...stored<Layout>('factory.layout', { side: 280, chat: 420, sideOpen: true, chatOpen: true }), ...(narrow() ? { sideOpen: false, chatOpen: false } : {}) }));
  const [selection, select] = useState<Selection | null>(null);
  const [diffSelection, selectDiff] = useState<DiffSelection | null>(null);
  const [ticketSelection, selectTicket] = useState<TicketSelection | null>(null);
  const [shownPull, showPull] = useState<ShownPull | null>(null);
  const tabs = useMemo(() => (list.some((tab) => tab.path === path) ? list : [...list.filter((tab) => !tab.vorschau), { path, vorschau: true }]), [list, path]);

  useEffect(() => {
    const update = () => {
      const next = readPath();
      setPath(next);
      setView(areaOf(next));
      if (narrow()) setLayoutState((current) => ({ ...current, sideOpen: false }));
    };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  // Übernimmt das gerade geöffnete Dokument in die gespeicherte Liste.
  useEffect(() => { if (tabs !== list) setTabs({ list: tabs }); localStorage.setItem('factory.tabs', JSON.stringify({ list: tabs })); }, [tabs, list]);
  useEffect(() => { if (!narrow()) localStorage.setItem('factory.layout', JSON.stringify(layout)); }, [layout]);

  const pin = useCallback((target = readPath()) => setTabs((current) => ({ list: current.list.map((tab) => (tab.path === target ? { ...tab, vorschau: false } : tab)) })), []);
  useEffect(() => {
    const onDouble = (event: MouseEvent) => { if ((event.target as Element).closest('a[href^="#/"]')) pin(); };
    document.addEventListener('dblclick', onDouble);
    return () => document.removeEventListener('dblclick', onDouble);
  }, [pin]);

  const closeTab = (target: string) => {
    const index = tabs.findIndex((tab) => tab.path === target);
    const rest = tabs.filter((tab) => tab.path !== target);
    setTabs({ list: rest });
    if (target === path) open((rest[index] ?? rest.at(-1))?.path ?? 'backlog');
  };
  const setLayout = useCallback((change: Partial<Layout>) => setLayoutState((current) => ({ ...current, ...change })), []);
  const show = (next: Area) => {
    if (view === next && layout.sideOpen && areaOf(path) === next) { setLayout({ sideOpen: false }); return; }
    setLayout({ sideOpen: true });
    setView(next);
    if (areaOf(path) !== next) open(tabs.findLast((tab) => areaOf(tab.path) === next)?.path ?? next);
  };

  const [, page] = /^spezifikation\/([A-Z]+-\d+)$/.exec(path) ?? [];
  const [, ticket] = /^tickets\/(\d+)$/.exec(path) ?? [];
  const pull = Number(/^pull-requests\/(\d+)$/.exec(path)?.[1] ?? 0);
  const focus: ContextInput | null = pull ? { kind: 'pull-request', number: pull, lines: diffSelection?.number === pull ? diffSelection.lines : null, ...(shownPull?.number === pull ? { head: shownPull.head } : {}) } : page ? { kind: 'seite', id: page, lines: selection?.id === page ? { from: selection.from, to: selection.to } : null } : ticket ? { kind: 'ticket', number: Number(ticket), ...(ticketSelection?.number === Number(ticket) ? { marked: { section: ticketSelection.section, text: ticketSelection.text } } : {}) } : null;
  const chatView: View = pull ? { kind: 'pull-request', number: pull } : page ? { kind: 'seite', id: page } : ticket ? { kind: 'ticket', number: Number(ticket) } : path === 'inbox' ? { kind: 'inbox' } : { kind: 'sonst' };
  return <Context value={{ path, tabs, pin, closeTab, view, show, layout, setLayout, selection, select, diffSelection, selectDiff, selectTicket, showPull, focus, chatView }}>{children}</Context>;
}

/** Ziehbare Trennlinie, mit Pfeiltasten bedienbar. */
export function Sash({ label, value, min, max, side, onChange }: { label: string; value: number; min: number; max: number; side: 'links' | 'rechts'; onChange(value: number): void }) {
  const sign = side === 'links' ? 1 : -1;
  const set = (next: number) => onChange(Math.round(Math.min(max, Math.max(min, next))));
  return (
    <div className="sash" data-side={side} role="separator" aria-orientation="vertical" aria-label={label} aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} tabIndex={0}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        set(value + (event.key === 'ArrowRight' ? 20 : -20) * sign);
      }}
      onPointerDown={(event) => {
        event.preventDefault();
        const target = event.currentTarget;
        const start = event.clientX;
        target.setPointerCapture(event.pointerId);
        const move = (next: PointerEvent) => set(value + (next.clientX - start) * sign);
        target.addEventListener('pointermove', move);
        target.addEventListener('lostpointercapture', () => target.removeEventListener('pointermove', move), { once: true });
      }} />
  );
}
