import { useState } from 'react';
import type { ModelCatalog } from '../../server/models.ts';
import type { ProviderInput, ProviderKind, ProviderView } from '../../server/providers.ts';
import type { ModelUse } from '../../server/settings.ts';
import { t } from './i18n.ts';
import { api, useAction, useShared } from './api.ts';
import { Icon } from './ui.tsx';
import { open } from './workbench.tsx';

const MANAGE = '#verwalten';

/** Auswahl wie in VS Code: Modelle der Anbindung, eigene Anbieter, darunter der Weg zur Verwaltung. */
export function ModelSelect({ use, disabled = false }: { use: ModelUse; disabled?: boolean }) {
  const { models: catalog, overview, reload } = useShared();
  const { busy, error, perform } = useAction();
  const name = (use === 'chat' ? overview?.chat : overview?.runtime)?.name?.replace(/^.*? mit /, '');
  const selected = catalog?.selection[use] ?? '';
  const groups = [...new Set(catalog?.models.map((entry) => entry.group))];
  return (
    <select aria-label={use === 'chat' ? t('Modell', 'Model') : t('Modell für diesen Lauf', 'Model for this run')} title={error ?? name} aria-invalid={error ? true : undefined} disabled={disabled || busy || !catalog} value={selected}
      onChange={({ target: { value } }) => {
        if (value === MANAGE) open('modelle');
        else void perform(async () => { await api.selectModel(use, value); await reload(); });
      }}>
      {!catalog?.models.some((entry) => entry.id === selected) && <option value={selected}>{name ?? (catalog ? selected : t('Modelle werden geladen …', 'Loading models …'))}</option>}
      {groups.map((group) => (
        <optgroup key={group} label={group}>{catalog!.models.filter((entry) => entry.group === group).map((entry) => <option key={entry.id} value={entry.id} disabled={entry.problem !== null}>{entry.name}{entry.problem ? ` (${entry.problem})` : ''}</option>)}</optgroup>
      ))}
      <option value={MANAGE}>{t('Modelle verwalten …', 'Manage models …')}</option>
    </select>
  );
}

/** Name des Anbieters, übliche Adresse und ob es ohne Schlüssel geht. */
const KINDS: Record<ProviderKind, { label: string; url: string; keyless?: true }> = {
  openai: { label: 'OpenAI', url: 'https://api.openai.com/v1' },
  anthropic: { label: 'Anthropic', url: 'https://api.anthropic.com' },
  google: { label: t('Google Gemini (experimentell)', 'Google Gemini (experimental)'), url: 'https://generativelanguage.googleapis.com/v1beta' },
  azure: { label: 'Azure OpenAI', url: '' },
  ollama: { label: t('Ollama auf diesem Rechner', 'Ollama on this computer'), url: 'http://localhost:11434/v1', keyless: true },
  kompatibel: { label: t('Andere mit OpenAI-Schnittstelle', 'Other with OpenAI-compatible API'), url: '', keyless: true },
};

export function ModelsPage() {
  const { models: catalog, reloadModels } = useShared();
  const [editing, setEditing] = useState<string | null>(null);
  if (!catalog) return <p className="empty">{t('Modelle werden geladen …', 'Loading models …')}</p>;
  const done = () => setEditing(null);
  return (
    <div className="page">
      <h1>{t('Modelle', 'Models')}</h1>
      <section className="panel" aria-label={t('Auswahl', 'Selection')}>
        <h2>{t('Auswahl', 'Selection')}</h2>
        <div className="fields models">
          <div><span>{t('Chat und Refinement', 'Chat and refinement')}</span><ModelSelect use="chat" /></div>
          <div><span>{t('Feature-Läufe', 'Feature runs')}</span><ModelSelect use="lauf" /></div>
        </div>
        <p className="small">{t('Ein Wechsel gilt ab der nächsten Antwort und dem nächsten Lauf. Bei Copilot Fusion wählt GitHub je Anfrage ein passendes Modell.', 'A change applies from the next answer and the next run. With Copilot Fusion, GitHub picks a suitable model for each request.')}</p>
        {catalog.problem && <p className="error" role="alert">{catalog.problem}</p>}
        <button type="button" onClick={() => void reloadModels(true)}><Icon name="refresh" /> {t('Liste neu laden', 'Reload list')}</button>
      </section>
      <section className="panel" aria-label={t('Eigene Anbieter', 'Your providers')}>
        <h2>{t('Eigene Anbieter', 'Your providers')}</h2>
        <p>{t('Nutze Modelle mit deinem eigenen Schlüssel oder auf deinem Rechner. Aufträge und gelesene Dateien gehen dann direkt an diesen Anbieter, und er rechnet sie ab. Der Schlüssel bleibt auf diesem Rechner.', 'Use models with your own key or on your computer. Tasks and files read then go directly to that provider, who bills you for them. The key stays on this computer.')}</p>
        {catalog.providers.length > 0 && <ul className="stories">{catalog.providers.map((provider) => (
          <li key={provider.id}>{editing === provider.id ? <ProviderForm provider={provider} onDone={done} /> : <Provider provider={provider} catalog={catalog} onEdit={() => setEditing(provider.id)} />}</li>
        ))}</ul>}
        {editing === 'neu' ? <ProviderForm provider={null} onDone={done} /> : <button type="button" className="primary" onClick={() => setEditing('neu')}><Icon name="add" /> {t('Anbieter hinzufügen', 'Add provider')}</button>}
      </section>
    </div>
  );
}

function Provider({ provider, catalog, onEdit }: { provider: ProviderView; catalog: ModelCatalog; onEdit(): void }) {
  const { reloadModels } = useShared();
  const { busy, error, perform } = useAction();
  const [asking, setAsking] = useState(false);
  const problem = catalog.models.find((entry) => entry.group === provider.name)?.problem;
  return (
    <>
      <span><strong>{provider.name}</strong> <span className="small">{KINDS[provider.kind].label}, {provider.models.join(', ')}</span>{problem && <span className="small"> ({problem})</span>}</span>
      <span className="confirm">
        {asking ? (
          <>
            <button type="button" disabled={busy} onClick={() => void perform(async () => { await api.removeProvider(provider.id); await reloadModels(); })}>{t('Anbieter und Schlüssel löschen', 'Delete provider and key')}</button>
            <button type="button" onClick={() => setAsking(false)}>{t('Abbrechen', 'Cancel')}</button>
          </>
        ) : (
          <>
            <button type="button" aria-label={t(`${provider.name} bearbeiten`, `Edit ${provider.name}`)} onClick={onEdit}>{t('Bearbeiten', 'Edit')}</button>
            <button type="button" aria-label={t(`${provider.name} entfernen`, `Remove ${provider.name}`)} onClick={() => setAsking(true)}>{t('Entfernen …', 'Remove …')}</button>
          </>
        )}
      </span>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}

function ProviderForm({ provider, onDone }: { provider: ProviderView | null; onDone(): void }) {
  const { reloadModels, reload } = useShared();
  const { busy, error, perform } = useAction();
  const [kind, setKind] = useState<ProviderKind>(provider?.kind ?? 'openai');
  const [name, setName] = useState(provider?.name ?? KINDS.openai.label);
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? KINDS.openai.url);
  const [apiKey, setApiKey] = useState('');
  const [responses, setResponses] = useState(provider?.responses ?? false);
  const [models, setModels] = useState(provider?.models.join('\n') ?? '');
  const [found, setFound] = useState<string[] | null>(null);
  const chosen = models.split(/\s+/).filter(Boolean);
  const input = (): ProviderInput => ({ id: provider?.id ?? null, name, kind, baseUrl, apiKey, responses, models: chosen });
  const toggle = (model: string) => setModels((chosen.includes(model) ? chosen.filter((entry) => entry !== model) : [...chosen, model]).join('\n'));
  return (
    <form className="stack" autoComplete="off" aria-label={provider ? t('Anbieter bearbeiten', 'Edit provider') : t('Neuer Anbieter', 'New provider')} onSubmit={(event) => {
      event.preventDefault();
      void perform(async () => { await api.saveProvider(input()); await Promise.all([reloadModels(), reload()]); onDone(); });
    }}>
      <div className="fields">
        <label>{t('Anbieter', 'Provider')}
          <select value={kind} onChange={(event) => {
            const next = event.target.value as ProviderKind;
            if (name === KINDS[kind].label) setName(KINDS[next].label);
            if (baseUrl === KINDS[kind].url) setBaseUrl(KINDS[next].url);
            setKind(next);
            setFound(null);
          }}>{Object.entries(KINDS).map(([id, entry]) => <option key={id} value={id}>{entry.label}</option>)}</select>
        </label>
        <label>Name<input required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} /></label>
      </div>
      <label>{t('Adresse', 'URL')}<input required type="url" value={baseUrl} placeholder={kind === 'azure' ? 'https://name.openai.azure.com' : 'https://…/v1'} onChange={(event) => setBaseUrl(event.target.value)} /></label>
      <label>{KINDS[kind].keyless ? t('API-Schlüssel (falls nötig)', 'API key (if needed)') : t('API-Schlüssel', 'API key')}
        <input type="password" autoComplete="new-password" spellCheck={false} value={apiKey} required={!KINDS[kind].keyless && provider?.key !== 'gespeichert'} placeholder={provider?.key === 'gespeichert' ? t('Gespeichert. Leer lassen, um ihn zu behalten.', 'Saved. Leave empty to keep it.') : ''} onChange={(event) => setApiKey(event.target.value)} />
      </label>
      {(kind === 'openai' || kind === 'azure' || kind === 'kompatibel') && <label className="check"><input type="checkbox" checked={responses} onChange={(event) => setResponses(event.target.checked)} /> {t('Responses API statt Chat Completions nutzen', 'Use the Responses API instead of Chat Completions')}</label>}
      <label>{kind === 'azure' ? t('Bereitstellungen, eine je Zeile', 'Deployments, one per line') : t('Modelle, eines je Zeile', 'Models, one per line')}<textarea required rows={3} spellCheck={false} value={models} onChange={(event) => setModels(event.target.value)} /></label>
      {found && (found.length ? <div className="chips found" role="group" aria-label={t('Modelle des Anbieters', 'Models of this provider')}>{found.map((model) => <button key={model} type="button" className="chip" aria-pressed={chosen.includes(model)} onClick={() => toggle(model)}><Icon name={chosen.includes(model) ? 'check' : 'add'} />{model}</button>)}</div> : <p className="small">{t('Der Anbieter nennt keine Modelle.', 'The provider lists no models.')}</p>)}
      <p className="small">{t('Wähle Modelle, die Werkzeuge aufrufen können. Sonst kann die KI keine Dateien lesen.', 'Choose models that support tool calling. Otherwise the AI cannot read files.')}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <footer>
        <button type="submit" className="primary" disabled={busy}>{t('Speichern', 'Save')}</button>
        {kind !== 'azure' && <button type="button" disabled={busy || !baseUrl} onClick={() => void perform(async () => setFound(await api.discoverModels(input())))}>{t('Modelle abrufen', 'Fetch models')}</button>}
        <button type="button" onClick={onDone}>{t('Abbrechen', 'Cancel')}</button>
      </footer>
    </form>
  );
}
