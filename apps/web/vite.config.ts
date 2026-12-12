/**
 * Vite 3 entry (TECH-01): /pos, /display (màn khách), /manage. Build target theo TECH-02.
 * Kết quả build vào dist/ — Worker phục vụ qua Static Assets (ARC-02).
 */
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    // TECH-01: PWA — cache app + font để mở được khi mất mạng.
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      manifest: false,
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,svg,png,webmanifest}'],
        navigateFallback: null,
        // API, WebSocket, webhook không cache.
        navigateFallbackDenylist: [/^\/api\//, /^\/ws/, /^\/webhooks\//],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: {
    target: ['chrome87', 'edge88', 'safari14', 'firefox90'],
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        home: resolve(__dirname, 'index.html'),
        pos: resolve(__dirname, 'pos/index.html'),
        display: resolve(__dirname, 'display/index.html'),
        manage: resolve(__dirname, 'manage/index.html'),
      },
      output: {
        // Tách vendor để mỗi ứng dụng chỉ tải phần mình cần (PERF-04).
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'v-react';
          if (id.includes('dexie')) return 'v-dexie';
          if (id.includes('zod')) return 'v-zod';
          if (id.includes('@tanstack')) return 'v-query';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    // Dev: gọi API của `wrangler dev` (cổng 8787).
    proxy: {
      '/api': 'http://127.0.0.1:8787',
      '/webhooks': 'http://127.0.0.1:8787',
      '/ws': { target: 'ws://127.0.0.1:8787', ws: true },
    },
  },
});
