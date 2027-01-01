import type { HighlighterCore } from 'shiki/core';

const LANGUAGES = {
  bash: () => import('shiki/langs/bash.mjs'), css: () => import('shiki/langs/css.mjs'), diff: () => import('shiki/langs/diff.mjs'), gherkin: () => import('shiki/langs/gherkin.mjs'),
  html: () => import('shiki/langs/html.mjs'), javascript: () => import('shiki/langs/javascript.mjs'), json: () => import('shiki/langs/json.mjs'), markdown: () => import('shiki/langs/markdown.mjs'),
  powershell: () => import('shiki/langs/powershell.mjs'), python: () => import('shiki/langs/python.mjs'), tsx: () => import('shiki/langs/tsx.mjs'), typescript: () => import('shiki/langs/typescript.mjs'), yaml: () => import('shiki/langs/yaml.mjs'),
};
const ALIASES: Record<string, keyof typeof LANGUAGES> = { sh: 'bash', shell: 'bash', js: 'javascript', ts: 'typescript', jsx: 'tsx', md: 'markdown', yml: 'yaml', ps1: 'powershell', py: 'python', feature: 'gherkin' };

let highlighter: Promise<HighlighterCore> | null = null;
/** Ohne WebAssembly, damit die Content Security Policy streng bleiben kann. */
const load = () => (highlighter ??= Promise.all([import('shiki/core'), import('shiki/engine/javascript')]).then(([{ createHighlighterCore }, { createJavaScriptRegexEngine }]) => createHighlighterCore({
  themes: [import('shiki/themes/light-plus.mjs'), import('shiki/themes/dark-plus.mjs')], langs: [], engine: createJavaScriptRegexEngine({ forgiving: true }),
})));

/** HTML in den Farben von VS Code, maskiert. null: Die Sprache ist unbekannt. `firstLine` versieht jede Zeile mit ihrer Nummer. */
export async function highlight(code: string, language: string, firstLine: number | null = null): Promise<string | null> {
  const name = ALIASES[language] ?? language;
  if (!(name in LANGUAGES)) return null;
  const shiki = await load();
  await shiki.loadLanguage(LANGUAGES[name as keyof typeof LANGUAGES]());
  return shiki.codeToHtml(code, {
    lang: name, themes: { light: 'light-plus', dark: 'dark-plus' }, defaultColor: 'light-dark()',
    transformers: firstLine === null ? [] : [{ line(node, line) { node.properties['data-line'] = String(firstLine + line - 1); } }],
  });
}
