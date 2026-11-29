/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the `/api/` proxy, to test against a local Worker (`wrangler dev`). */
  readonly VITE_ENERGY_API_BASE?: string;
}
