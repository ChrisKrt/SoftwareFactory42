import { createContext, memo, use, useEffect, useId, useState } from 'react';
import type { Element, Root as HtmlRoot } from 'hast';
import type { Blockquote, PhrasingContent, Root } from 'mdast';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';
import { SKIP, visit } from 'unist-util-visit';
import { t } from './i18n.ts';
import { useShared } from './api.ts';
import { highlight } from './highlight.ts';
import { Icon } from './ui.tsx';
import { useScheme } from './scheme.ts';

/** `[[FR-001-titel|Text]]` wird ein Link auf die Seite, Verweise ohne ID bleiben Text. */
function wikiLinks() {
  return (tree: Root) => visit(tree, 'text', (node, index, parent) => {
    if (!parent || index === undefined || !node.value.includes('[[')) return undefined;
    const parts = node.value.split(/(\[\[[^\]|]+(?:\|[^\]]+)?\]\])/).filter(Boolean).map((value): PhrasingContent => {
      const [, target, label] = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/.exec(value) ?? [];
      if (!target) return { type: 'text', value };
      const id = /^[A-Z]+-\d+/.exec(target)?.[0];
      if (!id) return { type: 'text', value: label ?? target };
      // Ohne eigenen Text steht am Ende der Titel der Seite, siehe PageReference.
      return { type: 'link', url: `#/spezifikation/${id}`, children: label ? [{ type: 'text', value: label }] : [] };
    });
    parent.children.splice(index, 1, ...parts);
    return [SKIP, index + parts.length];
  });
}

/** `#12` wird ein Verweis auf Ticket oder Pull Request. */
function numberLinks() {
  return (tree: Root) => visit(tree, 'text', (node, index, parent) => {
    if (!parent || index === undefined || parent.type === 'link' || !/#\d/.test(node.value)) return undefined;
    const parts = node.value.split(/((?<![\w&/])#\d+\b)/).filter(Boolean).map((value): PhrasingContent => (/^#\d+$/.test(value) ? { type: 'link', url: `#/nummer/${value.slice(1)}`, children: [{ type: 'text', value }] } : { type: 'text', value }));
    parent.children.splice(index, 1, ...parts);
    return [SKIP, index + parts.length];
  });
}

/** Führt zu Ticket oder Pull Request im Dashboard, sonst zu GitHub. */
export function TicketLink({ number }: { number: number }) {
  const { overview, pulls } = useShared();
  if (overview?.tickets.some((ticket) => ticket.number === number)) return <a href={`#/tickets/${number}`}>#{number}</a>;
  if (pulls?.some((pull) => pull.number === number)) return <a href={`#/pull-requests/${number}`}>#{number}</a>;
  return overview && !overview.demo ? <a href={`https://github.com/${overview.repository}/issues/${number}`} target="_blank" rel="noreferrer">#{number}</a> : <span>#{number}</span>;
}

/** Texte aus GitHub enthalten HTML, etwa für Bilder und aufklappbare Teile. Erlaubt ist, was auch GitHub erlaubt. */
const schema = { ...defaultSchema, attributes: { ...defaultSchema.attributes, div: [...(defaultSchema.attributes?.div ?? []), ['className', 'callout'] as [string, string], 'dataKind'], p: [['className', 'callout-title'] as [string, string]] } };

const CALLOUTS: Record<string, string> = {
  note: t('Hinweis', 'Note'), info: 'Info', tip: t('Tipp', 'Tip'), important: t('Wichtig', 'Important'), warning: t('Warnung', 'Warning'), caution: t('Vorsicht', 'Caution'), danger: t('Gefahr', 'Danger'),
  question: t('Frage', 'Question'), assumption: t('Annahme', 'Assumption'), example: t('Beispiel', 'Example'), quote: t('Zitat', 'Quote'),
};

/** `> [!note] Titel` wie in GitHub und Obsidian. */
function callouts() {
  return (tree: Root) => visit(tree, 'blockquote', (node: Blockquote) => {
    const [first] = node.children;
    const text = first?.type === 'paragraph' ? first.children[0] : undefined;
    if (first?.type !== 'paragraph' || text?.type !== 'text') return;
    const match = /^\[!(\w+)\][+-]?[ \t]*([^\n]*)\n?/.exec(text.value);
    if (!match) return;
    const kind = match[1]!.toLowerCase();
    text.value = text.value.slice(match[0].length);
    const rest = first.children.filter((child) => child !== text || text.value !== '');
    // Der Titel endet an der ersten Zeile, auch wenn darin Formatierungen stehen.
    node.children.splice(0, 1, { type: 'paragraph', children: [{ type: 'text', value: match[2] || CALLOUTS[kind] || match[1]! }], data: { hProperties: { className: ['callout-title'] } } }, ...(rest.length ? [{ ...first, children: rest }] : []));
    node.data = { hName: 'div', hProperties: { className: ['callout'], 'data-kind': kind } };
  });
}

/** Zeile der Datei an jedem Block, damit sich eine Markierung zurückrechnen lässt. */
function lineNumbers({ firstLine }: { firstLine: number }) {
  return (tree: HtmlRoot) => visit(tree, 'element', (node: Element) => {
    if (!node.position) return;
    node.properties['data-line'] = String(node.position.start.line + firstLine - 1);
    node.properties['data-end'] = String(node.position.end.line + firstLine - 1);
  });
}

const textOf = (node: Element): string => node.children.map((child) => (child.type === 'text' ? child.value : child.type === 'element' ? textOf(child) : '')).join('');

/** Während die KI noch schreibt, sind Diagramme unvollständig und bleiben Quelltext. */
const Unfinished = createContext(false);

function PageReference({ id, children }: { id: string; children: React.ReactNode }) {
  const title = useShared().pages?.find((page) => page.id === id)?.title;
  const empty = children === undefined || (Array.isArray(children) && children.length === 0);
  return <a href={`#/spezifikation/${id}`} title={title && `${id} ${title}`}>{empty ? `${id}${title ? ` ${title}` : ''}` : children}</a>;
}

const components: Components = {
  pre({ node, children, ...rest }) {
    const code = node?.children[0];
    if (code?.type !== 'element') return <pre {...rest}>{children}</pre>;
    const language = /language-(\S+)/.exec(String((code.properties.className as string[] | undefined)?.join(' ') ?? ''))?.[1] ?? '';
    const source = textOf(code).replace(/\n$/, '');
    const lines = { 'data-line': node?.properties['data-line'] as string | undefined, 'data-end': node?.properties['data-end'] as string | undefined };
    return <div {...lines} className="block">{language === 'mermaid' ? <Diagram source={source} /> : <Code source={source} language={language} />}</div>;
  },
  table: ({ node: _node, ...rest }) => <div className="table" tabIndex={0} role="group" aria-label={t('Tabelle', 'Table')}><table {...rest} /></div>,
  a: ({ node: _node, href, children, ...rest }) => (href?.startsWith('#/nummer/') ? <TicketLink number={Number(href.split('/')[2])} /> : href?.startsWith('#/spezifikation/') ? <PageReference id={href.split('/')[2]!}>{children}</PageReference> : href?.startsWith('#') ? <a href={href} {...rest}>{children}</a> : <a href={href} target="_blank" rel="noreferrer" {...rest}>{children}</a>),
};

export const Markdown = memo(function Markdown({ text, firstLine = null, unfinished = false, github = false }: { text: string; firstLine?: number | null; unfinished?: boolean; github?: boolean }) {
  return (
    <Unfinished value={unfinished}>
      <div className="prose">
        <ReactMarkdown remarkPlugins={github ? [remarkGfm, numberLinks, callouts] : [remarkGfm, wikiLinks, callouts]} rehypePlugins={github ? [rehypeRaw, [rehypeSanitize, schema]] : firstLine === null ? [] : [[lineNumbers, { firstLine }]]} components={components}>{text}</ReactMarkdown>
      </div>
    </Unfinished>
  );
});

/** `numbers` zeigt die Zeilen einer Datei ab dieser Nummer. */
export function Code({ source, language, numbers = null }: { source: string; language: string; numbers?: number | null }) {
  const [html, setHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let current = true;
    void highlight(source, language, numbers).then((result) => current && setHtml(result), () => current && setHtml(null));
    return () => { current = false; };
  }, [source, language, numbers]);
  return (
    <div className="code" data-numbers={numbers !== null || undefined}>
      {numbers === null && (
        <div className="code-bar"><span>{language || 'Text'}</span><button type="button" onClick={() => void navigator.clipboard.writeText(source).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}><Icon name={copied ? 'check' : 'copy'} /> {copied ? t('Kopiert', 'Copied') : t('Kopieren', 'Copy')}</button></div>
      )}
      {html === null ? <pre tabIndex={0}>{source}</pre> : <div className="shiki-host" dangerouslySetInnerHTML={{ __html: html }} />}
    </div>
  );
}

function Diagram({ source }: { source: string }) {
  const unfinished = use(Unfinished);
  const scheme = useScheme();
  const id = `d${useId().replace(/\W/g, '')}`;
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asSource, setAsSource] = useState(false);
  useEffect(() => {
    if (unfinished) return undefined;
    let current = true;
    setError(null);
    void import('mermaid').then(async ({ default: mermaid }) => {
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true, theme: scheme === 'dark' ? 'dark' : 'default', fontFamily: getComputedStyle(document.documentElement).fontFamily });
      const result = await mermaid.render(id, source);
      // Den Namen trägt der Rahmen, sonst stünde darin ein zweites, namenloses Bild.
      if (current) setSvg(result.svg.replace(' role="img"', ''));
    }).catch((cause: unknown) => current && setError(cause instanceof Error ? cause.message.split('\n')[0]! : String(cause)));
    return () => { current = false; };
  }, [source, scheme, unfinished, id]);
  if (unfinished) return <Code source={source} language="mermaid" />;
  return (
    <figure className="diagram">
      <figcaption className="code-bar"><span>{t('Diagramm', 'Diagram')}</span><button type="button" aria-pressed={asSource} onClick={() => setAsSource(!asSource)}><Icon name="code" /> {t('Quelltext', 'Source')}</button></figcaption>
      {error && <p className="error">{t('Das Diagramm lässt sich nicht zeichnen:', 'The diagram cannot be drawn:')} {error}</p>}
      {asSource || error ? <pre tabIndex={0}>{source}</pre> : svg ? <div role="img" aria-label={t('Diagramm, Inhalt unter „Quelltext“', 'Diagram, content available under “Source”')} dangerouslySetInnerHTML={{ __html: svg }} /> : <p className="empty">{t('Diagramm wird gezeichnet …', 'Drawing diagram …')}</p>}
    </figure>
  );
}
