import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5199, strictPort: true },
  preview: { port: 5199, strictPort: true },
  // The WebP fallback finds its .wasm via new URL(..., import.meta.url); pre-bundling would break that in dev.
  optimizeDeps: { exclude: ['@jsquash/webp'] },
  test: { include: ['src/**/*.test.ts'] },
});
