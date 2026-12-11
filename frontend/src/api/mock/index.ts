/**
 * Mock local du backend, activé par `VITE_USE_MOCK=true`.
 * Répond avec les mêmes formes que l'API réelle pour permettre d'avancer sans serveur.
 */
import type { ConsignationIn, LigneCoutIn } from '../../types/api';
import { ApiError } from '../errors';
import {
  ajouterConsignationMock,
  listerConsignationsMock,
  supprimerConsignationMock,
} from './data/consignations';
import { coutLignesMock } from './data/cout';
import { buildMockMeteoGrille } from './data/meteo';
import { buildMockNetwork } from './data/network';
import { buildMockState, mockJoursConsignes, mockTimelineRange } from './data/state';
import { MOCK_UI_CONFIG } from './data/uiConfig';

type Handler = (body: unknown, query: URLSearchParams) => unknown;

/** Réseau du mode simulation, gardé en mémoire le temps de la session (comme le ferait la base). */
let reseauSimule: unknown = null;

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
  'GET /meteo/plage': () => {
    const { instants, modele } = buildMockMeteoGrille();
    return {
      debut: instants[0] ?? null,
      fin: instants[instants.length - 1] ?? null,
      maintenant: new Date().toISOString().slice(0, 19),
      modele,
      mis_a_jour_le: null,
    };
  },
  'GET /simulation/reseau': () => reseauSimule,
  'PUT /simulation/reseau': (body) => {
    reseauSimule = structuredClone(body);
    return { enregistre_le: new Date().toISOString().slice(0, 19) };
  },
  'POST /simulation/cout-lignes': (body) =>
    coutLignesMock((body as { lignes: LigneCoutIn[] }).lignes),
  'GET /consignations': () => listerConsignationsMock(),
  'POST /consignations': (body) => ajouterConsignationMock(body as ConsignationIn),
};

/** Routes à paramètre de chemin : `DELETE /consignations/{id}`. */
function routeParametree(method: string, pathname: string): Handler | undefined {
  const m = /^\/consignations\/(\d+)$/.exec(pathname);
  if (method === 'DELETE' && m) return () => supprimerConsignationMock(Number(m[1]));
  return undefined;
}

export async function handleMockRequest<T>(
  method: string,
  path: string,
  body: unknown,
): Promise<T> {
  const [pathname = '', search = ''] = path.split('?');
  const route = `${method} ${pathname}`;
  const latency = FAST_ROUTES.has(route) ? FAST_LATENCY_MS : MOCK_LATENCY_MS;
  await new Promise((resolve) => setTimeout(resolve, latency));
  const handler = routes[route] ?? routeParametree(method, pathname);
  if (!handler) {
    throw new ApiError(404, 'MOCK_ROUTE_ABSENTE', `Route non simulée par le mock : ${route}`);
  }
  // Copie profonde : l'appelant ne doit jamais muter les données du mock.
  return structuredClone(handler(body, new URLSearchParams(search))) as T;
}
