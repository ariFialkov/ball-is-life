/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The Rollerz platform: https://test.rollerz.dev or https://prod.rollerz.dev (checked by vite.config.ts). */
  readonly VITE_ROLLERZ_URL?: string;
  /** The highlights server (highlights/server.mjs), e.g. https://highlights.example.com. Unset: highlights stay in the browser. */
  readonly VITE_HIGHLIGHTS_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
