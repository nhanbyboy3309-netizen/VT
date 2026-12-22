import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

export default defineConfig(({ mode }) => {
  // Relative ('./') by default — required for the Electron build, which loads
  // index.html via file:// and has no domain root for an absolute path to
  // resolve against. Only switch to an absolute base when a sub-path
  // deployment (VITE_BASE_PATH, e.g. "/RMS") is explicitly configured —
  // that needs the built HTML's asset tags to carry the prefix outright,
  // since a relative base silently breaks once the URL lacks a trailing slash.
  const basePath = loadEnv(mode, process.cwd(), '').VITE_BASE_PATH;
  return {
    base: basePath ? `${basePath}/` : './',
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // Allow reaching the dev server by its LAN hostname/IP (e.g.
      // http://desktop-0u0qq9j/RMS), not just localhost — Vite's dev
      // middleware otherwise rejects any other Host header by default.
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: {
        // The JSON 'database' and uploaded-file storage live inside the project
        // folder and are rewritten on every API call. Without this, Vite treats
        // each write as a source change and force-reloads the whole page,
        // wiping in-progress UI state (e.g. right after saving Settings).
        ignored: ['**/database/**', '**/storage/**'],
      },
    },
  };
});
