import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Für ältere Ziele ersetzt Vite light-dark() durch eine Abfrage des Systems, und der Umschalter für die Farben bliebe wirkungslos.
    cssTarget: ['chrome123', 'edge123', 'firefox120', 'safari17.5'],
  },
});
