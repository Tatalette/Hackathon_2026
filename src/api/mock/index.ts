/**
 * Mock local du backend, activé par `VITE_USE_MOCK=true`.
 * Répond avec les mêmes formes que l'API réelle pour permettre d'avancer sans serveur.
 */
import { ApiError } from '../errors';
import { buildMockNetwork } from './data/network';
import { MOCK_UI_CONFIG } from './data/uiConfig';

type Handler = (body: unknown) => unknown;

const MOCK_LATENCY_MS = 250;

const routes: Record<string, Handler> = {
  'GET /config/ui': () => MOCK_UI_CONFIG,
  'GET /network': () => buildMockNetwork(),
  'GET /timeline/range': () => ({
    histo: { debut: '2025-01-01T00:00:00', fin: '2025-12-31T23:00:00', pas: 'PT1H' },
    prev: { debut: '2027-01-01T00:00:00', fin: '2027-12-31T23:00:00', pas: 'PT1H' },
  }),
};

export async function handleMockRequest<T>(
  method: string,
  path: string,
  body: unknown,
): Promise<T> {
  await new Promise((resolve) => setTimeout(resolve, MOCK_LATENCY_MS));
  const route = `${method} ${path.split('?')[0]}`;
  const handler = routes[route];
  if (!handler) {
    throw new ApiError(404, 'MOCK_ROUTE_ABSENTE', `Route non simulée par le mock : ${route}`);
  }
  // Copie profonde : l'appelant ne doit jamais muter les données du mock.
  return structuredClone(handler(body)) as T;
}
