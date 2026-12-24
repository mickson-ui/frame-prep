import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** Same header set Vercel serves from vercel.json, so preview and E2E run under the production CSP. */
function productionHeaders(): Record<string, string> {
  const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as {
    headers: { headers: { key: string; value: string }[] }[];
  };
  return Object.fromEntries(vercel.headers[0].headers.map(({ key, value }) => [key, value]));
}

export default defineConfig({
  plugins: [react()],
  server: { port: 5199, strictPort: true },
  preview: { port: 5199, strictPort: true, headers: productionHeaders() },
  // The WebP fallback finds its .wasm via new URL(..., import.meta.url); pre-bundling would break that in dev.
  optimizeDeps: { exclude: ['@jsquash/webp'] },
  test: { include: ['src/**/*.test.ts'] },
});
