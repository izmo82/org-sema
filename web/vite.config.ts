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
    // Giriş parçası < 500 kB (Task 17): ekranlar App.tsx'te ayrı parçalar; değişmeyen çerçeve kütüphaneleri ayrı, uzun
    // önbelleklenen parçalarda. zod ve @os/* bilerek giriş parçasında kalır: web/src/zodConfig.ts onlardan önce
    // çalışmalı (ayrı parça girişten önce değerlendirilir ve şemalar eval'siz kip ayarlanmadan kurulurdu).
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/, priority: 2 },
            { name: 'motion', test: /[\\/]node_modules[\\/](motion|motion-dom|motion-utils|framer-motion)[\\/]/, priority: 1 },
          ],
        },
      },
    },
  },
});
