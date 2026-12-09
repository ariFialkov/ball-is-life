/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The Rollerz platform: https://test.rollerz.dev or https://prod.rollerz.dev (checked by vite.config.ts). */
  readonly VITE_ROLLERZ_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
