/**
 * Mock local du backend, activé par `VITE_USE_MOCK=true`.
 * Répond avec les mêmes formes que l'API réelle pour permettre d'avancer sans serveur.
 */
import type { LigneCoutIn } from '../../types/api';
import { ApiError } from '../errors';
import { coutLignesMock } from './data/cout';
import { buildMockMeteoGrille } from './data/meteo';
import { buildMockNetwork } from './data/network';
import { buildMockState, mockJoursConsignes, mockTimelineRange } from './data/state';
import { MOCK_UI_CONFIG } from './data/uiConfig';

type Handler = (body: unknown, query: URLSearchParams) => unknown;

const MOCK_LATENCY_MS = 250;
/** L'état réseau est redemandé à chaque cran de la timeline : le backend répond en < 10 ms. */
const FAST_ROUTES = new Set(['GET /network/state']);
const FAST_LATENCY_MS = 30;

const routes: Record<string, Handler> = {
  'GET /config/ui': () => MOCK_UI_CONFIG,
  'GET /network': () => buildMockNetwork(),
  'GET /network/state': (_body, query) => buildMockState(query.get('datetime')),
  'GET /timeline/range': () => mockTimelineRange(),
  'GET /timeline/consignations': () => mockJoursConsignes(),
  'GET /meteo/grille': () => buildMockMeteoGrille(),
  'POST /simulation/cout-lignes': (body) =>
    coutLignesMock((body as { lignes: LigneCoutIn[] }).lignes),
};

export async function handleMockRequest<T>(
  method: string,
  path: string,
  body: unknown,
): Promise<T> {
  const [pathname = '', search = ''] = path.split('?');
  const route = `${method} ${pathname}`;
  const latency = FAST_ROUTES.has(route) ? FAST_LATENCY_MS : MOCK_LATENCY_MS;
  await new Promise((resolve) => setTimeout(resolve, latency));
  const handler = routes[route];
  if (!handler) {
    throw new ApiError(404, 'MOCK_ROUTE_ABSENTE', `Route non simulée par le mock : ${route}`);
  }
  // Copie profonde : l'appelant ne doit jamais muter les données du mock.
  return structuredClone(handler(body, new URLSearchParams(search))) as T;
}
