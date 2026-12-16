import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Production builds are served from GitHub Pages under /HandballDashboard/,
// while the dev server keeps working at the domain root.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/HandballDashboard/' : '/',
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
  },
}));
