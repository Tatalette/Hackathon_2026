/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_USE_MOCK?: string;
  readonly VITE_DEM_TILES_URL?: string;
  /** Courant : `mots-cles` (défaut) ou `serveur` (LLM côté backend, préparé). */
  readonly VITE_COURANT_MOTEUR?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
