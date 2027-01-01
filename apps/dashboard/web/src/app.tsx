import { useEffect, useState } from 'react';
import { SharedProvider, useSharedState } from './api.ts';
import { Board } from './board.tsx';
import { ConversationList, ConversationPage } from './conversation.tsx';
import { RunList, RunPage } from './run.tsx';
import { SpecificationPage } from './specification.tsx';

function useRoute(): string[] {
  const read = () => window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const update = () => setRoute(read());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return route;
}

export function App() {
  const shared = useSharedState();
  const [area = 'backlog', id] = useRoute();
  const { overview, runs, connected, error } = shared;
  const waiting = runs?.reduce((sum, run) => sum + run.waiting.length, 0) ?? 0;
  const link = (target: string, label: string, badge = 0) => (
    <a href={`#/${target}`} aria-current={area === target ? 'page' : undefined}>
      {label}{badge > 0 && <span className="badge" aria-label={`${badge} offene Rückfragen`}>{badge}</span>}
    </a>
  );

  return (
    <SharedProvider value={shared}>
      <a className="skip" href="#inhalt" onClick={(event) => { event.preventDefault(); document.getElementById('inhalt')?.focus(); }}>Zum Inhalt</a>
      <header className="top">
        <strong>Factory Dashboard</strong>
        <nav aria-label="Hauptbereiche">
          {link('backlog', 'Backlog')}
          {link('laeufe', 'Läufe', waiting)}
          {link('gespraeche', 'Gespräche')}
          {link('spezifikation', 'Spezifikation')}
        </nav>
        <span className="who">{overview && <>{overview.repository} · {overview.login}</>}</span>
      </header>
      {overview?.demo && <p className="strip">Demo: GitHub und KI sind ersetzt. Git, Commits und Testläufe sind echt, liegen aber in einem Temp-Ordner.</p>}
      {!connected && <p className="strip warn" role="alert">Die Verbindung zum lokalen Server ist unterbrochen. Sie wird automatisch neu aufgebaut.</p>}
      {error && <p className="strip warn" role="alert">{error}</p>}
      <main id="inhalt" tabIndex={-1}>
        {area === 'laeufe' ? (id ? <RunPage key={id} id={id} /> : <RunList />) : area === 'gespraeche' ? (id ? <ConversationPage key={id} id={id} /> : <ConversationList />) : area === 'spezifikation' ? <SpecificationPage id={id ?? null} /> : <Board />}
      </main>
    </SharedProvider>
  );
}
