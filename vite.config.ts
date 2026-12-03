import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      // Two pages: the game, and the asset catalog for artists (served at /asset-catalog/).
      input: {
        main: 'index.html',
        catalog: 'asset-catalog/index.html',
      },
      output: {
        manualChunks: (id: string) => (id.includes('node_modules/three') ? 'three' : undefined),
      },
    },
  },
  server: { port: 5173 },
  preview: { port: 4173 },
  test: { include: ['tests/**/*.test.ts'] },
} as any);
