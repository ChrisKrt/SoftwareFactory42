import { useEffect, useRef, useState } from 'react';
import type { SpecHit, SpecPage } from '../../server/spec.ts';
import { t } from './i18n.ts';
import { api, useShared } from './api.ts';
import { Code, Markdown } from './markdown.tsx';
import { Icon } from './ui.tsx';
import { useWorkbench } from './workbench.tsx';

/** Die 17 Abschnitte von systems42, siehe sys42/method/metamodel/frameworks. */
const CHAPTERS: { group: string; chapters: { id: string; title: string; types: string[] }[] }[] = [
  { group: t('Anforderungen', 'Requirements'), chapters: [
    { id: 'R1', title: t('Visionen und Ziele', 'Vision and goals'), types: ['goal'] },
    { id: 'R2', title: t('Funktionale Anforderungen', 'Functional requirements'), types: ['functional-requirement'] },
    { id: 'R3', title: t('Modelle', 'Models'), types: ['diagram'] },
    { id: 'R4', title: t('Ressourcen und Teams', 'Resources and teams'), types: ['resource'] },
    { id: 'R5', title: 'Roadmap', types: ['roadmap-entry'] },
  ] },
  { group: t('Architektur', 'Architecture'), chapters: [
    { id: 'A1', title: t('Lösungsstrategie', 'Solution strategy'), types: ['solution-strategy'] },
    { id: 'A2', title: t('Bausteinsicht', 'Building block view'), types: ['building-block'] },
    { id: 'A3', title: t('Verteilungssicht', 'Deployment view'), types: ['deployment-node'] },
    { id: 'A4', title: t('Laufzeitsicht', 'Runtime view'), types: ['runtime-scenario'] },
    { id: 'A5', title: t('Querschnittliche Konzepte', 'Crosscutting concepts'), types: ['crosscutting-concept'] },
  ] },
  { group: t('Gemeinsam', 'Shared'), chapters: [
    { id: 'C1', title: t('Scope und Kontext', 'Scope and context'), types: ['context', 'external-interface'] },
    { id: 'C2', title: t('Qualitätsanforderungen', 'Quality requirements'), types: ['quality-requirement'] },
    { id: 'C3', title: t('Randbedingungen', 'Constraints'), types: ['constraint'] },
    { id: 'C4', title: 'Stakeholder', types: ['stakeholder'] },
    { id: 'C5', title: t('Domänenbegriffe', 'Domain terms'), types: ['domain-term'] },
    { id: 'C6', title: t('Entscheidungen', 'Decisions'), types: ['decision-record'] },
    { id: 'C7', title: t('Risiken und offene Fragen', 'Risks and open issues'), types: ['issue'] },
  ] },
];
const chapterOf = (type: string) => CHAPTERS.flatMap((entry) => entry.chapters).find((entry) => entry.types.includes(type));

const FIELDS: Record<string, string> = {
  sources: t('Quellen', 'Sources'), related: t('Verwandt', 'Related'), goal: t('Ziel', 'Goal'), parent: t('Übergeordnet', 'Parent'), 'implemented-by': t('Umgesetzt von', 'Implemented by'), uses: t('Nutzt', 'Uses'), drivers: t('Treiber', 'Drivers'), decisions: t('Entscheidungen', 'Decisions'), realizes: t('Setzt um', 'Realizes'),
  steps: t('Beteiligte', 'Participants'), shows: t('Zeigt', 'Shows'), 'superseded-by': t('Ersetzt durch', 'Superseded by'), owner: t('Verantwortlich', 'Owner'), 'raised-by': t('Gemeldet von', 'Raised by'), 'applies-to': t('Gilt für', 'Applies to'),
};

export function SpecificationTree() {
  const { pages } = useShared();
  const { path } = useWorkbench();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SpecHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = path.split('/')[1];

  useEffect(() => {
    if (!query.trim()) { setHits(null); return undefined; }
    let current = true;
    const timer = setTimeout(() => void api.searchSpec(query).then((result) => { if (current) { setHits(result); setError(null); } }, (cause: Error) => current && setError(cause.message)), 200);
    return () => { current = false; clearTimeout(timer); };
  }, [query]);

  const row = (entry: SpecHit) => (
    <li key={entry.id}>
      <a className="row" href={`#/spezifikation/${entry.id}`} aria-current={entry.id === id ? 'page' : undefined} title={`${entry.title} (${entry.status})`}><Icon name="markdown" /><span className="row-id">{entry.id}</span><span className="row-text">{entry.title}</span></a>
      {hits && entry.excerpt && <span className="excerpt">{entry.excerpt}</span>}
    </li>
  );
  return (
    <>
      <div className="side-search"><input type="search" aria-label={t('Spezifikation durchsuchen', 'Search the specification')} placeholder={t('Durchsuchen', 'Search')} value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      {error && <p className="error" role="alert">{error}</p>}
      <p className="sr" role="status">{hits && `${hits.length} ${t('Seiten gefunden', 'pages found')}`}</p>
      <nav aria-label={t('Seiten', 'Pages')} className="tree">
        {hits ? (hits.length ? <ul>{hits.map(row)}</ul> : <p className="empty">{t('Nichts gefunden', 'Nothing found')}</p>) : pages === null ? <p className="empty">{t('Wird geladen …', 'Loading …')}</p> : CHAPTERS.map(({ group, chapters }) => (
          <details key={group} open>
            <summary className="row group"><Icon name="chevron-right" />{group}</summary>
            {chapters.map((chapter) => {
              const entries = pages.filter((entry) => chapter.types.includes(entry.type));
              const active = entries.some((entry) => entry.id === id);
              return (
                <details key={`${chapter.id}-${active}`} open={active || chapter.id === 'R2'} className="nested">
                  <summary className="row"><Icon name="chevron-right" /><span className="row-id">{chapter.id}</span><span className="row-text">{chapter.title}</span><span className="count">{entries.length}</span></summary>
                  <ul>{entries.map(row)}</ul>
                </details>
              );
            })}
          </details>
        ))}
      </nav>
    </>
  );
}

/** Rechnet die Auswahl im Dokument auf Zeilen der Datei um. */
function selectedLines(article: HTMLElement): { range: Range; from: number; to: number } | 'außerhalb' | null {
  const selection = document.getSelection();
  if (!selection?.rangeCount || !article.contains(selection.anchorNode)) return 'außerhalb';
  const range = selection.getRangeAt(0);
  if (selection.isCollapsed || !range.toString().trim()) return null;
  const blockAt = (node: Node, offset: number) => {
    const element = node instanceof Element ? node.children[Math.min(offset, node.children.length - 1)] ?? node : node.parentElement;
    return element?.closest<HTMLElement>('[data-line]');
  };
  const first = blockAt(range.startContainer, range.startOffset);
  // Ein Dreifachklick endet am Anfang des nächsten Blocks, markiert ist aber nur der erste.
  const last = range.endOffset === 0 ? first : blockAt(range.endContainer, range.endOffset);
  if (!first || !last || !article.contains(first) || !article.contains(last)) return null;
  const from = Number(first.dataset.line);
  return { range, from, to: Math.max(from, Number(last.dataset.end ?? last.dataset.line)) };
}

export function SpecificationPage({ id }: { id: string | null }) {
  const { select, selection, setLayout, layout } = useWorkbench();
  const [page, setPage] = useState<SpecPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState(false);
  const article = useRef<HTMLElement>(null);

  useEffect(() => {
    let current = true;
    setError(null);
    if (!id) return undefined;
    const load = () => void api.specPage(id).then((result) => current && setPage((known) => (JSON.stringify(known) === JSON.stringify(result) ? known : result)), (cause: Error) => { if (current) { setPage(null); setError(cause.message); } });
    load();
    window.addEventListener('focus', load);
    return () => { current = false; window.removeEventListener('focus', load); };
  }, [id]);

  useEffect(() => {
    if (!page) return undefined;
    const marked = new Highlight();
    CSS.highlights.set('kontext', marked);
    const update = () => {
      const result = article.current && selectedLines(article.current);
      if (result === 'außerhalb') return;
      marked.clear();
      if (!result) { select(null); return; }
      marked.add(result.range.cloneRange());
      select({ id: page.id, from: result.from, to: result.to });
    };
    document.addEventListener('selectionchange', update);
    return () => { document.removeEventListener('selectionchange', update); CSS.highlights.delete('kontext'); select(null); };
  }, [page, source, select]);

  if (!id) return <Overview />;
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!page || page.id !== id) return <p className="empty">{t('Seite wird geladen …', 'Loading page …')}</p>;
  const chapter = chapterOf(page.type);
  return (
    <>
      <div className="crumbs">
        <nav aria-label={t('Pfad', 'Path')}><a href="#/spezifikation">{t('Spezifikation', 'Specification')}</a><Icon name="chevron-right" />{chapter && <><span>{chapter.id} {chapter.title}</span><Icon name="chevron-right" /></>}<span>{page.path.split('/').at(-1)}</span></nav>
        <span className="pill">{page.status}</span>
        <div className="segments" role="group" aria-label={t('Darstellung', 'Display')}>
          <button type="button" aria-pressed={!source} onClick={() => setSource(false)}>{t('Vorschau', 'Preview')}</button>
          <button type="button" aria-pressed={source} onClick={() => setSource(true)}>{t('Quelltext', 'Source')}</button>
        </div>
      </div>
      {selection?.id === page.id && !layout.chatOpen && <button type="button" className="floating primary" onClick={() => setLayout({ chatOpen: true })}><Icon name="comment-discussion" /> {t(`Zeilen ${selection.from}–${selection.to} besprechen`, `Discuss lines ${selection.from}–${selection.to}`)}</button>}
      <article ref={article} className={source ? 'document source' : 'document'} aria-label={`${page.id} ${page.title}`}>
        {source ? <Code source={page.markdown.replace(/\n+$/, '')} language="markdown" numbers={page.firstLine} /> : (
          <>
            <Markdown text={page.markdown} firstLine={page.firstLine} />
            {page.links.length > 0 && (
              <section className="relations" aria-label={t('Verknüpfungen', 'Links')}>
                <h2>{t('Verknüpfungen', 'Links')}</h2>
                <dl>{page.links.map(({ field, ids }) => <div key={field}><dt>{FIELDS[field] ?? field}</dt><dd>{ids.map((target) => <PageLink key={target} id={target} />)}</dd></div>)}</dl>
              </section>
            )}
          </>
        )}
      </article>
    </>
  );
}

/** Mit Titel, sobald die Seite bekannt ist. Quellen liegen im Archiv und haben hier keine Seite. */
export function PageLink({ id }: { id: string }) {
  const { pages } = useShared();
  const page = pages?.find((entry) => entry.id === id);
  return page ? <a className="chip" href={`#/spezifikation/${id}`} title={page.title}><Icon name="markdown" />{id} <span>{page.title}</span></a> : <span className="chip"><Icon name="archive" />{id}</span>;
}

function Overview() {
  const { pages } = useShared();
  return (
    <div className="page">
      <h1>{t('Spezifikation', 'Specification')}</h1>
      <p className="lead">{pages ? t(`${pages.length} Seiten in 17 Kapiteln, aufgebaut nach dem Standard systems42.`, `${pages.length} pages in 17 chapters, structured by the systems42 standard.`) : t('Wird geladen …', 'Loading …')} {t('Öffne ein Kapitel und frag rechts im Chat, was du wissen willst.', 'Open a chapter and ask whatever you want to know in the chat on the right.')}</p>
      <div className="cabinet">{CHAPTERS.map(({ group, chapters }) => (
        <section key={group}>
          <h2>{group}</h2>
          <ul>{chapters.map((chapter) => {
            const entries = pages?.filter((entry) => chapter.types.includes(entry.type)) ?? [];
            return <li key={chapter.id}><span className="row-id">{chapter.id}</span><div><strong>{chapter.title}</strong><p>{entries.length ? entries.slice(0, 4).map((entry) => <a key={entry.id} href={`#/spezifikation/${entry.id}`}>{entry.id}</a>) : t('Noch leer', 'Still empty')}{entries.length > 4 && t(` und ${entries.length - 4} weitere`, ` and ${entries.length - 4} more`)}</p></div></li>;
          })}</ul>
        </section>
      ))}</div>
    </div>
  );
}
