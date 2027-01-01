import { useCallback, useEffect, useRef, useState } from 'react';

/** Lädt Daten beim Öffnen und erneut, wenn das Fenster wieder in den Vordergrund kommt. `load` muss stabil sein. */
export function useLoad<T>(load: () => Promise<T>): { data: T | null; error: string | null; reload(): void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const reload = useCallback(() => {
    const request = ++latest.current;
    load().then((result) => { if (request === latest.current) { setData(result); setError(null); } }, (cause: Error) => { if (request === latest.current) setError(cause.message); });
  }, [load]);
  useEffect(() => {
    reload();
    window.addEventListener('focus', reload);
    return () => { latest.current += 1; window.removeEventListener('focus', reload); };
  }, [reload]);
  return { data, error, reload };
}
