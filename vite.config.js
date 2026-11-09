import { defineConfig } from 'vite';

export default defineConfig({
  server: { host: 'localhost', port: 4176, strictPort: true },
  preview: { host: 'localhost', port: 4177, strictPort: true },
  build: {
    target: 'es2022',
    // Las fuentes van como archivos aparte (cacheables), no inline.
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
  },
});
