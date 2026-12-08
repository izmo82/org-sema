import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Geliştirme: web 5380, /api → API 4380 (Origin korunur: API publicUrl = http://localhost:5380).
// Uçtan uca testler (e2e/playwright.config.ts) kendi API'sini başka bir portta açar: E2E_API_PORT ile vekil oraya gider.
const apiPort = Number(process.env.E2E_API_PORT ?? 4380);

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5380,
    strictPort: true,
    proxy: { '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false } },
  },
  preview: { port: 5380, strictPort: true },
  build: {
    // Sunucu CSP'si (script/style 'self', satır içi yok): satır içi varlık gömülmez, her şey ayrı dosya.
    assetsInlineLimit: 0,
    sourcemap: false,
  },
});
