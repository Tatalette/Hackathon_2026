import type { Map as MapLibreMap } from 'maplibre-gl';

/**
 * MapLibre 5 renvoie au GPU la texture d'altitude de chaque tuile à chaque image dessinée
 * par une couche `color-relief` (le relief et le masque de la mer en ont une chacun), même si
 * l'altitude n'a pas changé : plusieurs dizaines de Mo par image. Pendant la lecture de la
 * timeline, la carte se redessine en continu (fondu jour / nuit) et la lecture saccade.
 *
 * On saute ces envois quand la texture contient déjà les mêmes altitudes. Une tuile ne change
 * qu'au remplissage de ses bords par ses voisines (`backfillBorder`), qui incrémente sa version.
 * Les classes internes de MapLibre ne sont pas exportées : on les retrouve par le prototype
 * d'une tuile d'altitude chargée.
 */

interface DemData {
  data: { buffer: ArrayBufferLike };
  getPixels: () => DemImage;
  backfillBorder: (...args: unknown[]) => void;
}
interface DemImage {
  width: number;
  height: number;
  data?: { buffer: ArrayBufferLike };
}
interface Texture {
  size?: [number, number];
  update: (image: DemImage, options?: unknown, position?: unknown) => void;
  envoiDem?: { buffer: ArrayBufferLike; version: number };
}
interface Tuile {
  dem?: DemData;
  demTexture?: Texture;
}
interface GestionnaireTuiles {
  getRenderableIds?: () => string[];
  getTileByID?: (id: string) => Tuile | undefined;
}

/** Version des altitudes de chaque tuile, repérée par le tampon mémoire de ses données. */
const versions = new WeakMap<ArrayBufferLike, number>();
let installe = false;

function patcher(demProto: DemData, textureProto: Texture): void {
  const getPixels = demProto.getPixels;
  demProto.getPixels = function (this: DemData) {
    if (!versions.has(this.data.buffer)) versions.set(this.data.buffer, 0);
    return getPixels.call(this);
  };
  const backfillBorder = demProto.backfillBorder;
  demProto.backfillBorder = function (this: DemData, ...args: unknown[]) {
    backfillBorder.apply(this, args);
    versions.set(this.data.buffer, (versions.get(this.data.buffer) ?? 0) + 1);
  };
  const update = textureProto.update;
  textureProto.update = function (this: Texture, image, options, position) {
    const buffer = image.data?.buffer;
    const version = buffer === undefined ? undefined : versions.get(buffer);
    const deja = this.envoiDem;
    if (
      version !== undefined &&
      position === undefined &&
      deja !== undefined &&
      deja.buffer === buffer &&
      deja.version === version &&
      this.size?.[0] === image.width &&
      this.size[1] === image.height
    ) {
      // Mêmes altitudes déjà sur le GPU ; l'appelant lie la texture juste après.
      return;
    }
    update.call(this, image, options, position);
    this.envoiDem =
      version !== undefined && buffer !== undefined && position === undefined
        ? { buffer, version }
        : undefined;
  };
}

function tuiles(map: MapLibreMap): Tuile[] {
  const style = (map as unknown as { style?: Record<string, unknown> }).style;
  const gestionnaires = (style?.tileManagers ?? style?.sourceCaches ?? {}) as Record<
    string,
    GestionnaireTuiles
  >;
  return Object.values(gestionnaires).flatMap((g) =>
    (g.getRenderableIds?.() ?? []).flatMap((id) => g.getTileByID?.(id) ?? []),
  );
}

/** À appeler une fois la carte créée ; le correctif s'installe dès la première tuile d'altitude. */
export function eviterEnvoisDemInutiles(map: MapLibreMap): void {
  if (installe) return;
  const essayer = () => {
    if (installe) {
      map.off('render', essayer);
      return;
    }
    const tuile = tuiles(map).find((t) => t.dem && t.demTexture);
    if (!tuile?.dem || !tuile.demTexture) return;
    const demProto = Object.getPrototypeOf(tuile.dem) as DemData;
    const textureProto = Object.getPrototypeOf(tuile.demTexture) as Texture;
    if (typeof demProto.getPixels !== 'function' || typeof textureProto.update !== 'function') {
      return;
    }
    patcher(demProto, textureProto);
    installe = true;
    map.off('render', essayer);
  };
  map.on('render', essayer);
}
