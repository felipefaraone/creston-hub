/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { manifest } from './src/pwa/manifest.ts';
import { existsSync, readFileSync } from 'node:fs';
import { headersFile, parseHeadersFile, securityHeaders } from './scripts/headers.ts';

/** Writes Cloudflare's `_headers` file into the built site (M5). */
function cloudflareHeaders(supabaseUrl: string | undefined): Plugin {
  return {
    name: 'creston-headers',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile(supabaseUrl) });
    },
  };
}

export default defineConfig(({ mode }) => {
  const supabaseUrl =
    process.env.VITE_SUPABASE_URL ?? loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPABASE_URL;
  return {
    // The preview (and so the browser tests) sends the headers of the build it serves.
    preview: {
      headers: existsSync('dist/_headers')
        ? parseHeadersFile(readFileSync('dist/_headers', 'utf8'))
        : securityHeaders(supabaseUrl),
    },
    plugins: [
      cloudflareHeaders(supabaseUrl),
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
  };
});
