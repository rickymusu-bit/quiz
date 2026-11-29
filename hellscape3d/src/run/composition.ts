/**
 * Composizione delle stanze ripetute con i pezzi del catalogo (kit/pieces.ts):
 * una costruzione insensata, «tumorale», di elementi di ingegneria civile ed
 * edile (conversazione del 29 novembre).
 *
 * - Tavolozza: dal seme e dal tipo di stanza, un pezzo dominante e tre
 *   secondari, con le affinità per tipo (corridoio: travi e condotte; sala:
 *   pilastri, arcate, cupole; ponte: reticoli e cavi; pozzo: torri, scale,
 *   tubi).
 * - Crescita: alcuni nuclei del pezzo dominante, poi pezzi attaccati ai punti
 *   d'aggancio liberi dei pezzi già posati, in uno qualsiasi dei 24
 *   orientamenti a 90° (scale capovolte, pilastri coricati...), con quelli
 *   diritti più probabili per restare leggibili. Quando la crescita si
 *   ferma, nuovi nuclei dietro le parti vuote dell'inquadratura.
 * - Inquadratura (run/view.ts): conta quello che la camera della stanza vede.
 *   Un pezzo che non compare nell'inquadratura non si posa; la crescita
 *   continua finché l'inquadratura è coperta quanto `coverage`.
 * - Vincoli: alle spalle del percorso (lato opposto alla camera), oppure
 *   davanti purché non copra percorso e corridori (sotto il percorso se la
 *   camera è alta, sopra se è bassa) e non lo tocchi; sovrapposizioni limitate
 *   (anche fra copie della striscia periodica), entro un budget di primitive e
 *   uno di triangoli (cupole e anelli costano decine di parallelepipedi).
 * - Periodicità e pendenza: ogni pezzo si sposta in blocco (riportato nel
 *   periodo e alzato lungo la pendenza secondo il suo punto d'attacco), senza
 *   deformarsi; le copie della striscia lo ripetono senza giunture.
 *
 * Puro e deterministico. Parametri PROVVISORI.
 */
import type { Bounds } from "../kit/bounds.ts";
import { boundsOf, primitiveBounds } from "../kit/bounds.ts";
import { trianglesOf, type Primitive } from "../kit/kit.ts";
import { buildPiece, PIECES, type Connector, type PieceId } from "../kit/pieces.ts";
import { AXIS_ROTATIONS, IDENTITY, rotate, transformConnector, transformPrimitive, type Quat } from "../kit/transform.ts";
import type { Vec3 } from "../layout/types.ts";
import { rngFromSeed, type Rng } from "../logic/rng.ts";
import type { Room, RoomKind } from "./rooms.ts";
import { RoomView } from "./view.ts";

/** Affinità PROVVISORIE dei pezzi per tipo di stanza ripetuta. */
export const AFFINITY: Readonly<Partial<Record<RoomKind, Partial<Record<PieceId, number>>>>> = {
  corridoio: { "trave-acciaio": 3, "trave-cemento": 3, muro: 3, condotta: 2, "pilastro-rettangolare": 2, "tubo-corrugato": 2, lamiere: 2, ringhiera: 1, scala: 1, "tubi-neon": 1 },
  sala: { "pilastro-tondo": 3, "pilastro-rettangolare": 3, arcata: 3, cupola: 2, muro: 2, "trave-cemento": 2, scala: 1, "tubi-neon": 1 },
  ponte: { reticolo: 3, "trave-acciaio": 3, "pilastro-tondo": 2, muro: 1, cavi: 3, "tubo-corrugato": 1, lamiere: 1, "tubi-neon": 1 },
  pozzo: { torre: 3, muro: 2, "pilastro-tondo": 2, condotta: 2, reticolo: 1, scala: 3, "tubo-corrugato": 2, "tubi-neon": 1 },
  partenza: { arcata: 3, cupola: 2, "pilastro-tondo": 2, muro: 1, "trave-cemento": 1, "tubi-neon": 1 },
};

/** Ruolo del pezzo (kit/pieces.ts): solo le strutture caratterizzano una stanza. */
export const isStructure = (id: PieceId): boolean => PIECES[id].role === "struttura";

/** Limiti della composizione (provvisori). */
export const COMPOSITION = Object.freeze({
  /** Quota oltre la quale un pezzo è davanti al percorso: lì serve il controllo dell'inquadratura. */
  maxZ: -2,
  /** Profondità e quote massime della stanza; contano soprattutto l'inquadratura e la foschia. */
  depth: 110,
  height: 150,
  budget: 1100,
  /** Quota dell'inquadratura da coprire (run/view.ts). */
  coverage: 0.9,
  /** Distanza dalla camera dei nuovi nuclei. */
  nucleusDepth: [10, 80] as const,
  /**
   * Scala dei nuclei: 1 fino a `scaleFrom` dalla camera, poi cresce con la distanza fino a `maxScale`
   * (a passi di 0,5); i pezzi attaccati ereditano la scala. Lontano la megastruttura è più grande.
   */
  scaleFrom: 14,
  maxScale: 6,
  /** Triangoli per periodo: il costo di disegno, che si ripete in ogni copia visibile della striscia. */
  triangles: 30000,
  /** Pezzi più lunghi del periodo si sovrapporrebbero alle proprie copie. */
  maxLengthX: 46,
  /** Quota della sovrapposizione ammessa fra due pezzi, rispetto al più piccolo. */
  overlap: 0.12,
  attempts: 700,
  /** Tentativi di crescita falliti di fila prima di un nuovo nucleo. */
  stall: 30,
  nuclei: [3, 5] as const,
});

export interface Composition {
  primitives: Primitive[];
  palette: { dominant: PieceId; secondary: PieceId[] };
  /** Pezzi posati, in ordine, con la quota d'attacco usata per la pendenza. */
  pieces: { id: PieceId; bounds: Bounds; upright: boolean }[];
}

function pickWeighted<T>(rng: Rng, items: readonly T[], weight: (item: T) => number): T {
  let roll = rng.next() * items.reduce((sum, item) => sum + weight(item), 0);
  for (const item of items) if ((roll -= weight(item)) < 0) return item;
  return items.at(-1)!;
}

/** Quota massima di accessori fra i pezzi posati: da soli lascerebbero la stanza vuota. */
export const ACCESSORY_SHARE = 0.25;

/**
 * Tavolozza della stanza: una struttura dominante, una struttura secondaria e
 * due accessori, scelti con le affinità del tipo.
 */
export function roomPalette(kind: RoomKind, rng: Rng): Composition["palette"] {
  const affinity = AFFINITY[kind] ?? AFFINITY.corridoio!;
  const ids = Object.keys(affinity) as PieceId[];
  const structures = ids.filter(isStructure),
    accessories = ids.filter((id) => !isStructure(id));
  const dominant = pickWeighted(rng, structures, (id) => affinity[id]!);
  const secondary: PieceId[] = [];
  const add = (pool: PieceId[], n: number): void => {
    for (let i = 0; i < n; i++) {
      const rest = pool.filter((id) => id !== dominant && !secondary.includes(id));
      if (rest.length === 0) return;
      secondary.push(pickWeighted(rng, rest, (id) => affinity[id]!));
    }
  };
  add(structures, 1);
  add(accessories, 2);
  return { dominant, secondary };
}

const volume = (b: Bounds): number => Math.max(0, b.max.x - b.min.x) * Math.max(0, b.max.y - b.min.y) * Math.max(0, b.max.z - b.min.z);
function intersection(a: Bounds, b: Bounds, dx: number): number {
  const ix = Math.min(a.max.x, b.max.x + dx) - Math.max(a.min.x, b.min.x + dx),
    iy = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y),
    iz = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z);
  return ix > 0 && iy > 0 && iz > 0 ? ix * iy * iz : 0;
}

/** Pezzo ingrandito di `k` attorno alla sua origine (primitive e agganci). */
function scalePiece(piece: ReturnType<typeof buildPiece>, k: number): ReturnType<typeof buildPiece> {
  const mul = (v: Vec3): Vec3 => ({ x: v.x * k, y: v.y * k, z: v.z * k });
  return {
    ...piece,
    primitives: piece.primitives.map((p) => ({ ...p, position: mul(p.position), scale: mul(p.scale) })),
    connectors: piece.connectors.map((c) => ({ ...c, position: mul(c.position) })),
  };
}

/** La Y locale resta verso l'alto: orientamenti «diritti». */
const UPRIGHT = AXIS_ROTATIONS.filter((q) => Math.abs(rotate(q, { x: 0, y: 1, z: 0 }).y - 1) < 1e-9);

/** Megastruttura di una stanza ripetuta, nella striscia [0, period) e già alzata lungo la pendenza `tan`. */
export function composeRoom(seed: string, room: Room, period: number, tan: number, path: readonly Primitive[] = []): Composition {
  const rng = rngFromSeed(seed, `composizione:${room.key}`);
  const palette = roomPalette(room.kind, rng);
  const region = { minY: -COMPOSITION.height, maxY: COMPOSITION.height, minZ: -COMPOSITION.depth };
  const view = new RoomView(room.shot, period, tan, path.filter((p) => p.ref.key !== "lontano"));
  // Ostacoli fisici per i pezzi davanti: passerella, ringhiere, piloni.
  const obstacles = path.filter((p) => p.ref.key !== "lontano").map(primitiveBounds);
  const placed: Composition["pieces"] = [];
  const primitives: Primitive[] = [];
  let triangles = 0;
  /** Agganci liberi, con il pezzo a cui appartengono. */
  const free: (Connector & { owner?: PieceId; scale: number })[] = [];
  // Pezzo da posare: dominante con metà del peso, i secondari con il resto; e il dominante ogni volta che non è in testa,
  // così prevale anche quando è ingombrante e trova posto più di rado.
  const count = (id: PieceId): number => placed.filter((p) => p.id === id).length;
  const accessories = palette.secondary.filter((id) => !isStructure(id)),
    structures = palette.secondary.filter(isStructure);
  const nextId = (target: Connector & { owner?: PieceId }): PieceId => {
    if (palette.secondary.some((id) => count(id) >= count(palette.dominant))) return palette.dominant;
    // Accessori: solo attaccati a una struttura e al più per una quota dei pezzi.
    const accessoryShare = placed.filter((p) => !isStructure(p.id)).length / Math.max(1, placed.length + 1);
    const onStructure = target.owner !== undefined && isStructure(target.owner);
    if (accessories.length > 0 && onStructure && accessoryShare < ACCESSORY_SHARE && rng.next() < 0.45) return accessories[Math.floor(rng.next() * accessories.length)]!;
    return structures.length > 0 && rng.next() < 0.35 ? structures[Math.floor(rng.next() * structures.length)]! : palette.dominant;
  };

  /**
   * `attached`: il pezzo si attacca a un aggancio già posato, quindi in coordinate già alzate lungo la pendenza;
   * un nucleo invece si alza qui secondo la sua posizione.
   */
  const tryPlace = (id: PieceId, attached: boolean, scale: number, orient: (local: Connector[]) => { q: Quat; t: Vec3; used: number } | null): boolean => {
    const base = buildPiece(id, rngFromSeed(seed, `pezzo:${room.key}:${placed.length}:${Math.floor(rng.next() * 1e9)}`));
    // Un nucleo troppo lungo per il periodo si rimpicciolisce (non sotto la scala 1).
    if (!attached) {
      const b = boundsOf(base.primitives);
      const length = Math.max(b.max.x - b.min.x, b.max.z - b.min.z, b.max.y - b.min.y);
      scale = Math.min(scale, Math.max(1, (COMPOSITION.maxLengthX / length) * 0.98));
    }
    const piece = scale === 1 ? base : scalePiece(base, scale);
    const placement = orient(piece.connectors);
    if (!placement) return false;
    const { q, t, used } = placement;
    let prims = piece.primitives.map((p) => transformPrimitive(p, q, t));
    let bounds = boundsOf(prims);
    if (bounds.max.x - bounds.min.x > COMPOSITION.maxLengthX) return false;
    if (bounds.min.z < region.minZ || bounds.min.y < region.minY || bounds.max.y > region.maxY) return false;
    // Nel periodo e lungo la pendenza, in blocco. Riportare un pezzo di k periodi equivale a prenderne la copia
    // k-esima della striscia, più bassa di k·periodo·tan; un nucleo si alza inoltre secondo la sua posizione.
    const cx = (bounds.min.x + bounds.max.x) / 2;
    const shift = { x: -Math.floor(cx / period) * period, y: 0, z: 0 };
    shift.y = attached ? shift.x * tan : (cx + shift.x) * tan;
    prims = prims.map((p) => ({ ...p, position: { x: p.position.x + shift.x, y: p.position.y + shift.y, z: p.position.z } }));
    bounds = { min: { x: bounds.min.x + shift.x, y: bounds.min.y + shift.y, z: bounds.min.z }, max: { x: bounds.max.x + shift.x, y: bounds.max.y + shift.y, z: bounds.max.z } };
    for (const other of placed) {
      const limit = COMPOSITION.overlap * Math.min(volume(bounds), volume(other.bounds));
      // Con la pendenza le copie vicine sono anche più alte o più basse: si confrontano con lo stesso spostamento.
      for (const k of [-1, 0, 1]) {
        const dx = k * period;
        const shifted = { min: { ...other.bounds.min, y: other.bounds.min.y + k * period * tan }, max: { ...other.bounds.max, y: other.bounds.max.y + k * period * tan } };
        if (intersection(bounds, shifted, dx) > limit) return false;
      }
    }
    const cost = trianglesOf(prims);
    if (primitives.length + prims.length > COMPOSITION.budget || triangles + cost > COMPOSITION.triangles) return false;
    // Davanti al percorso: non lo tocca e non copre percorso e corridori.
    if (bounds.max.z > COMPOSITION.maxZ) {
      for (const o of obstacles)
        for (const k of [-1, 0, 1]) {
          const shifted = { min: { ...o.min, y: o.min.y + k * period * tan }, max: { ...o.max, y: o.max.y + k * period * tan } };
          if (intersection(bounds, shifted, k * period) > 0) return false;
        }
      if (view.occludes(prims)) return false;
    }
    // Solo pezzi che la camera vede.
    const footprint = view.footprint(prims);
    if (footprint.close || footprint.cells.every((c) => c.length === 0)) return false;
    view.cover(footprint);
    triangles += cost;
    primitives.push(...prims);
    const world = piece.connectors.map((c) => ({ ...transformConnector(c, q, { x: t.x + shift.x, y: t.y + shift.y, z: t.z }), owner: id, scale }));
    free.push(...world.filter((_, i) => i !== used));
    placed.push({ id, bounds, upright: UPRIGHT.includes(q) });
    return true;
  };

  // Nucleo (diritto) dietro una parte vuota dell'inquadratura: il dominante, o la struttura secondaria se non lo supera.
  const nucleus = (): boolean => {
    const sample = view.sample(rng, COMPOSITION.nucleusDepth[0], COMPOSITION.nucleusDepth[1]);
    if (!sample) return false;
    const id = structures.length > 0 && rng.next() < 0.3 && count(structures[0]!) + 1 < count(palette.dominant) ? structures[0]! : palette.dominant;
    const q = UPRIGHT[Math.floor(rng.next() * UPRIGHT.length)]!;
    const scale = Math.min(COMPOSITION.maxScale, Math.max(1, Math.round((2 * sample.depth) / COMPOSITION.scaleFrom) / 2));
    // Se ingrandito non trova posto (arriva al percorso, copre i corridori...), lo si riprova più piccolo.
    for (const k of new Set([scale, Math.max(1, Math.round(scale * 1.5) / 2), Math.max(1, Math.round(scale) / 2)])) if (tryPlace(id, false, k, () => ({ q, t: sample.at, used: -1 }))) return true;
    return false;
  };
  const nuclei = COMPOSITION.nuclei[0] + Math.floor(rng.next() * (COMPOSITION.nuclei[1] - COMPOSITION.nuclei[0] + 1));
  for (let n = 0, attempts = 0; n < nuclei && attempts < 40; attempts++) if (nucleus()) n++;
  // Crescita per agganci, con nuovi nuclei quando si ferma, finché l'inquadratura non è coperta.
  for (let a = 0, stall = 0; a < COMPOSITION.attempts && primitives.length < COMPOSITION.budget * 0.95 && triangles < COMPOSITION.triangles * 0.95 && view.coverage() < COMPOSITION.coverage; a++) {
    if (free.length === 0 || stall >= COMPOSITION.stall) {
      stall = nucleus() ? 0 : stall;
      continue;
    }
    const index = Math.floor(rng.next() * free.length);
    const target = free[index]!;
    const ok = tryPlace(nextId(target), true, target.scale, (local) => {
      const k = Math.floor(rng.next() * local.length);
      const c = local[k]!;
      // Orientamenti che portano la direzione dell'aggancio contro quella del bersaglio; i diritti più probabili.
      const fits = AXIS_ROTATIONS.filter((q) => {
        const d = rotate(q, c.direction);
        return Math.abs(d.x + target.direction.x) + Math.abs(d.y + target.direction.y) + Math.abs(d.z + target.direction.z) < 1e-6;
      });
      if (fits.length === 0) return null;
      const upright = fits.filter((q) => UPRIGHT.includes(q));
      const pool = upright.length > 0 && rng.next() < 0.7 ? upright : fits;
      const q = pool[Math.floor(rng.next() * pool.length)] ?? IDENTITY;
      const p = rotate(q, c.position);
      return { q, t: { x: target.position.x - p.x, y: target.position.y - p.y, z: target.position.z - p.z }, used: k };
    });
    if (ok) {
      free.splice(index, 1);
      stall = 0;
    } else {
      stall++;
      if (rng.next() < 0.3) free.splice(index, 1);
    }
  }
  return { primitives, palette, pieces: placed };
}
