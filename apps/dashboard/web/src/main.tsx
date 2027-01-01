import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app.tsx';
import '@vscode/codicons/dist/codicon.css';
import './styles.css';
import './repository.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
