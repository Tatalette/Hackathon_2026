/**
 * Exports de la comparaison de deux états :
 * - images : la carte de chaque état (la timeline est placée à sa date le temps de la capture),
 *   collées côte à côte dans une seule image, avec le nom et la date de l'état au-dessus ;
 * - ODT / CSV : conso alimentée heure par heure des deux états et différence, calculées par le
 *   backend (`POST /compare/export`).
 */
import { api } from '../api/endpoints';
import { queryClient } from '../api/queryClient';
import { queryKeys } from '../api/queries';
import { capturerCarte } from '../map/capture';
import { useUiStore } from '../store/uiStore';
import type { FormatComparaison, PeriodeComparaison } from '../types/api';
import { horodatage, telecharger } from '../utils/telecharger';
import { libelleDate, nomEtat, useComparaisonStore, type EtatDate } from './store';

/** Laisse la carte redessiner le réseau de la nouvelle date avant la capture. */
const ATTENTE_RENDU_MS = 600;
/** Bandeau du nom de l'état au-dessus de chaque carte (px CSS) et écart entre les cartes. */
const BANDEAU = 34;
const ESPACE = 12;

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Carte de l'état : la timeline est placée à sa date, le réseau chargé, puis la carte lue. */
async function capturerEtat(etat: EtatDate): Promise<ImageBitmap> {
  useUiStore.getState().setDatetime(etat.datetime);
  await queryClient.fetchQuery({
    queryKey: queryKeys.networkState(etat.datetime),
    queryFn: ({ signal }) => api.getNetworkState(etat.datetime, signal),
    staleTime: Infinity,
  });
  await pause(ATTENTE_RENDU_MS);
  const png = await capturerCarte();
  if (!png) throw new Error("La carte n'est pas prête : réessayez dans un instant.");
  return createImageBitmap(png);
}

/** Les deux cartes côte à côte, chacune sous un bandeau « État N · date ». */
function assembler(images: ImageBitmap[], etats: EtatDate[]): Promise<Blob> {
  const echelle = window.devicePixelRatio || 1;
  const bandeau = Math.round(BANDEAU * echelle);
  const espace = Math.round(ESPACE * echelle);
  const hauteur = Math.max(...images.map((i) => i.height));
  const canvas = document.createElement('canvas');
  canvas.width = images.reduce((s, i) => s + i.width, 0) + espace * (images.length - 1);
  canvas.height = bandeau + hauteur;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image impossible à composer dans ce navigateur.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  let x = 0;
  images.forEach((image, i) => {
    const etat = etats[i];
    ctx.fillStyle = '#001a70';
    ctx.fillRect(x, 0, image.width, bandeau);
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${Math.round(14 * echelle)}px system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    if (etat)
      ctx.fillText(
        `${nomEtat(etat.numero)} · ${libelleDate(etat.datetime)}`,
        x + 12 * echelle,
        bandeau / 2,
      );
    ctx.drawImage(image, x, bandeau);
    x += image.width + espace;
  });
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image non générée.'))), 'image/png'),
  );
}

/**
 * Image des deux états côte à côte. Pendant les captures, les états ne sont pas modifiés par la
 * timeline ; elle revient ensuite à sa date de départ.
 */
export async function exporterImages(etats: [EtatDate, EtatDate]): Promise<void> {
  const store = useComparaisonStore.getState();
  const depart = useUiStore.getState().datetime;
  store.suspendre(true);
  try {
    const images: ImageBitmap[] = [];
    for (const etat of etats) images.push(await capturerEtat(etat));
    const png = await assembler(images, etats);
    images.forEach((i) => i.close());
    const [a, b] = etats;
    telecharger(
      png,
      `comparaison_etat${a.numero}-etat${b.numero}_${horodatage(a.datetime)}_${horodatage(b.datetime)}.png`,
    );
  } finally {
    if (depart) useUiStore.getState().setDatetime(depart);
    // Le retour à la date de départ ne doit pas non plus toucher l'état actif.
    await pause(0);
    useComparaisonStore.getState().suspendre(false);
  }
}

/** Tableau ODT ou CSV des deux états sur la période, à compter de la date de chacun. */
export async function exporterTableau(
  etats: [EtatDate, EtatDate],
  periode: PeriodeComparaison,
  format: FormatComparaison,
): Promise<void> {
  const [a, b] = etats;
  const fichier = await api.exporterComparaison({
    etats: [
      { nom: nomEtat(a.numero), date: a.datetime },
      { nom: nomEtat(b.numero), date: b.datetime },
    ],
    periode,
    format,
  });
  telecharger(
    fichier,
    `comparaison_${periode}_${a.datetime.slice(0, 10)}_${b.datetime.slice(0, 10)}.${format}`,
  );
}
