import fs from 'node:fs';
import { defineConfig, loadEnv } from 'vite';

/** The only platforms a build may point at: the testing environment or production. */
const ROLLERZ_URLS = ['https://test.rollerz.dev', 'https://prod.rollerz.dev'];

/**
 * The file types the game ships. The platform's uploader refuses types it does not know (.glb for
 * one), so a new type stops the build here instead of the upload there.
 */
const FILE_TYPES = ['html', 'js', 'css', 'json', 'png', 'jpg', 'webp', 'mp3', 'mp4'];
const checkFileTypes = {
  name: 'check-file-types',
  apply: 'build',
  closeBundle() {
    const odd = (fs.readdirSync('dist', { recursive: true, withFileTypes: true }) as any[]).filter((f) => f.isFile() && f.name !== '.DS_Store' && !FILE_TYPES.includes(f.name.split('.').pop()));
    if (odd.length) throw new Error(`The platform may refuse these files: ${odd.map((f) => `${f.parentPath}/${f.name}`).join(', ')}`);
  },
};

export default defineConfig(({ mode }) => {
  const url = loadEnv(mode, process.cwd(), 'VITE_').VITE_ROLLERZ_URL;
  if (!url || !ROLLERZ_URLS.includes(url)) throw new Error(`VITE_ROLLERZ_URL must be one of ${ROLLERZ_URLS.join(', ')} (got ${url ?? 'nothing'})`);
  return {
    base: './',
    plugins: [checkFileTypes],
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
  } as any;
});
