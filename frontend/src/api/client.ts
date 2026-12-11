/**
 * Client HTTP minimal et typé.
 *
 * Toutes les requêtes passent par `apiRequest`, qui :
 *  - préfixe l'URL avec `VITE_API_URL` ;
 *  - redirige vers le mock local si `VITE_USE_MOCK=true` ;
 *  - transforme les réponses d'erreur du backend en `ApiError`.
 */
import type { ApiErrorBody } from '../types/api';
import { ApiError } from './errors';
import { handleMockRequest } from './mock';

const API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
export const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal } = options;

  if (USE_MOCK) {
    return handleMockRequest<T>(method, path, body);
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      signal,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiError(
      0,
      'BACKEND_INJOIGNABLE',
      `Backend injoignable (${API_URL || 'URL non définie'}).`,
    );
  }

  if (!response.ok) {
    throw await toApiError(response);
  }
  // 204 (suppression) : pas de corps à lire.
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** Requête qui renvoie un fichier (export) : le corps de la réponse brut. */
export async function apiFichier(path: string, body: unknown): Promise<Blob> {
  if (USE_MOCK) {
    throw new ApiError(501, 'MOCK', 'Export indisponible avec le backend simulé (mock).');
  }
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      0,
      'BACKEND_INJOIGNABLE',
      `Backend injoignable (${API_URL || 'URL non définie'}).`,
    );
  }
  if (!response.ok) throw await toApiError(response);
  return response.blob();
}

async function toApiError(response: Response): Promise<ApiError> {
  try {
    const payload = (await response.json()) as Partial<ApiErrorBody>;
    if (payload.error) {
      return new ApiError(response.status, payload.error.code, payload.error.message);
    }
  } catch {
    // Corps non JSON : on retombe sur le message générique ci-dessous.
  }
  return new ApiError(response.status, 'HTTP_ERROR', `Erreur HTTP ${response.status}.`);
}
