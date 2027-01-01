import { useSyncExternalStore } from 'react';

type Scheme = 'light' | 'dark';
const KEY = 'factory.farben';
const system = window.matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();
const chosen = () => { const value = localStorage.getItem(KEY); return value === 'light' || value === 'dark' ? value : null; };
const current = (): Scheme => chosen() ?? (system.matches ? 'dark' : 'light');
const apply = () => { document.documentElement.style.colorScheme = current(); listeners.forEach((listener) => listener()); };
system.addEventListener('change', apply);
apply();

export const useScheme = (): Scheme => useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, current);
export function toggleScheme(): void {
  localStorage.setItem(KEY, current() === 'dark' ? 'light' : 'dark');
  apply();
}
