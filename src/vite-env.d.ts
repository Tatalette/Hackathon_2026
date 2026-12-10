/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_USE_MOCK?: string;
  readonly VITE_DEM_TILES_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
