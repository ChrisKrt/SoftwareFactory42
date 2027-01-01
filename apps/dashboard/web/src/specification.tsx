import { useEffect, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { SpecHit, SpecPage } from '../../server/spec.ts';
import { api } from './api.ts';

const TYPES: Record<string, string> = {
  goal: 'Ziele', 'functional-requirement': 'Funktionale Anforderungen', 'quality-requirement': 'Qualitätsanforderungen', constraint: 'Randbedingungen', context: 'Kontext',
  'solution-strategy': 'Lösungsstrategie', 'building-block': 'Bausteine', 'runtime-scenario': 'Laufzeitsicht', 'deployment-node': 'Verteilung', 'crosscutting-concept': 'Querschnittskonzepte',
  'external-interface': 'Schnittstellen', 'decision-record': 'Entscheidungen', issue: 'Offene Fragen', 'roadmap-entry': 'Roadmap', stakeholder: 'Stakeholder', resource: 'Ressourcen', diagram: 'Diagramme', 'domain-term': 'Glossar',
};

/** `[[FR-001-titel|Text]]` wird ein Link auf die Seite, Seiten ohne ID bleiben Text. */
function linkPages(markdown: string): string {
  return markdown.replace(/\[\[([^\]|]+)(?:\\?\|([^\]]+))?\]\]/g, (_all, target: string, label?: string) => {
    const id = /^[A-Z]+-\d+/.exec(target)?.[0];
    return id ? `[${label ?? target}](#/spezifikation/${id})` : label ?? target;
  }).replace(/^> \[!\w+\]\s*(.*)$/gm, '> **$1**\n>');
}

export function SpecificationPage({ id }: { id: string | null }) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SpecHit[] | null>(null);
  const [page, setPage] = useState<SpecPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      api.searchSpec(query).then((result) => current && setHits(result), (cause: Error) => current && setError(cause.message));
    }, query ? 200 : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [query]);

  useEffect(() => {
    let current = true;
    setError(null);
    if (!id) { setPage(null); return undefined; }
    api.specPage(id).then((result) => current && setPage(result), (cause: Error) => { if (current) { setPage(null); setError(cause.message); } });
    return () => { current = false; };
  }, [id]);

  const groups = Map.groupBy(hits ?? [], (hit) => hit.type);
  return (
    <div className="spec">
      <aside>
        <h1>Spezifikation</h1>
        <input type="search" aria-label="Spezifikation durchsuchen" placeholder="Durchsuchen" value={query} onChange={(event) => setQuery(event.target.value)} />
        <p className="small" role="status">{hits && `${hits.length} Seiten`}</p>
        <nav aria-label="Seiten">
          {[...groups].sort(([a], [b]) => Object.keys(TYPES).indexOf(a) - Object.keys(TYPES).indexOf(b)).map(([type, entries]) => (
            <details key={type} open={query !== '' || entries.some((entry) => entry.id === id) || type === 'functional-requirement'}>
              <summary>{TYPES[type] ?? type} <span>{entries.length}</span></summary>
              <ul>{entries.map((entry) => <li key={entry.id}><a href={`#/spezifikation/${entry.id}`} aria-current={entry.id === id ? 'page' : undefined}>{entry.id} {entry.title}</a>{entry.excerpt && <span className="small">{entry.excerpt}</span>}</li>)}</ul>
            </details>
          ))}
        </nav>
      </aside>
      <article className="prose">
        {error && <p className="error" role="alert">{error}</p>}
        {page ? <><p className="small">{page.id} · {page.status} · <code>{page.path}</code></p><Markdown remarkPlugins={[remarkGfm]}>{linkPages(page.markdown)}</Markdown></> : !error && <p className="empty">{id ? 'Seite wird geladen …' : 'Wähle links eine Seite.'}</p>}
      </article>
    </div>
  );
}
