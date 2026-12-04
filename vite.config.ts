/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { manifest } from './src/pwa/manifest.ts';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Home screen install (M1 step 5). The service worker is our own file (injectManifest), so
    // push can be added to it in M5. Registration is our own too (src/pwa/register.ts).
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src/sw',
      filename: 'sw.ts',
      injectRegister: false,
      manifest,
      // Icons are already in the shell list below; listing them twice adds nothing.
      includeManifestIcons: false,
      injectManifest: {
        // The app shell only: the page, scripts, styles, fonts and icons. Never data.
        globPatterns: ['**/*.{html,js,css,woff2,png}'],
        // The disposable tokens page is not part of the app.
        globIgnores: ['**/dev/**'],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    // Tailwind v4 needs Safari 16.4+, which is also the iOS minimum for web push.
    target: ['es2022', 'safari16.4', 'chrome111', 'firefox128'],
  },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'supabase/functions/**/*.test.ts'],
    environment: 'node',
  },
});
