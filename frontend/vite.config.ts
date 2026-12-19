import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The app imports the solver from ../shared, so the dev server may read one level up.
export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  server: { fs: { allow: ['..'] } },
});
