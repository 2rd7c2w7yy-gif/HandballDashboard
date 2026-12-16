import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Production builds and `vite preview` are served from GitHub Pages under
// /HandballDashboard/, while the dev server keeps working at the domain root.
export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/HandballDashboard/' : '/',
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
  },
}));
