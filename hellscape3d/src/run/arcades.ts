/**
 * Stanza delle arcate (docs/HELLSCAPE_STANZE.md): pareti di arcate sovrapposte,
 * come un acquedotto romano, disposte di traverso al percorso una dopo l'altra;
 * il giocatore corre in cima a un acquedotto longitudinale che passa nei loro
 * fornici. Ogni parete ha archi di misura diversa dalla precedente (più larghi
 * o stretti, più alti o bassi); ai lati corrono altri acquedotti paralleli, più
 * alti o più bassi. Tutto si perde nella foschia in larghezza, in alto e verso
 * il basso.
 *
 * La striscia è periodica come le altre stanze ripetute, ma più lunga (`period`):
 * contiene alcune pareti trasversali diverse. Coordinate come in run/strip.ts:
 * corridore all'origine verso +X, piano di calpestio a y = 0. Misure PROVVISORIE.
 */
import { CONCRETE, shade, type Builder, type KitMaterial } from "../kit/kit.ts";
import type { Rng } from "../logic/rng.ts";

export const ARCADES = Object.freeze({
  /** Periodo della striscia, multiplo di quello delle altre stanze (48). */
  period: 192,
  /** Pareti trasversali per periodo, e distanza minima fra due pareti. */
  walls: 4,
  minSpacing: 34,
  /** Estensione delle pareti trasversali ai lati del percorso. */
  reach: 150,
  /**
   * Fornice del percorso: interasse degli archi larghi e stretti e quota dell'imposta sopra il piano di calpestio.
   * Abbastanza basso perché la camera, alle spalle del giocatore e inclinata verso il basso, lo inquadri passandoci sotto.
   */
  wideSpan: [32, 44] as const,
  narrowSpan: [20, 26] as const,
  spring: [4, 10] as const,
  /** Acquedotti paralleli per lato, e di quanto sono più alti o più bassi di quello del giocatore. */
  lateral: [2, 3] as const,
  higher: [6, 40] as const,
  lower: [6, 55] as const,
  /** Fondo: le pile scendono fin qui e si perdono nella nebbia. */
  bottom: -160,
  /**
   * Livello di dettaglio, perché il costo resti vicino a quello delle altre stanze: sotto `simpleBelow`, o lontano
   * dal percorso, archi con meno conci; sotto `bareBelow`, o oltre `bareBeyond` ai lati, solo pile e fasce
   * (la foschia nasconde comunque la forma dell'arco).
   */
  simpleBelow: -50,
  bareBelow: -95,
  bareBeyond: 90,
});

const between = (rng: Rng, a: number, b: number): number => a + rng.next() * (b - a);

/** Un ordine di arcate: pile, archi (ghiera di conci) e riempimento fino alla fascia in alto. */
interface Tier {
  base: number;
  top: number;
  /** Interasse degli archi e spessore delle pile. */
  span: number;
  pier: number;
}

/**
 * Fila di archi di un ordine. `along: "x"`: acquedotto longitudinale, archi nel piano XY a z = `at`;
 * `along: "z"`: parete trasversale, archi nel piano YZ a x = `at`. I centri degli archi stanno a
 * `phase + k·span` dentro [`from`, `to`]. Lontano dal percorso (`detail` falso) archi più semplici.
 */
function arcadeRow(b: Builder, along: "x" | "z", at: number, thick: number, from: number, to: number, phase: number, tier: Tier, tint: number, detail: (u: number) => boolean): void {
  const r = (tier.span - tier.pier) / 2;
  const band = Math.max(0.8, r * 0.25);
  const spring = tier.top - band - r;
  if (r <= 0.5 || spring <= tier.base) return;
  const box = (u: number, y: number, su: number, sy: number, color: number, rot = 0, material: KitMaterial = "concrete"): void => {
    if (along === "x") b.box(material, { x: u, y, z: at }, { x: su, y: sy, z: thick }, color, { x: 0, y: 0, z: rot });
    else b.box(material, { x: at, y, z: u }, { x: thick, y: sy, z: su }, color, { x: -rot, y: 0, z: 0 });
  };
  // Fascia in alto, per tutta la lunghezza.
  box((from + to) / 2, tier.top - band / 2, to - from, band, shade(tint, 0.92));
  // Centri in [from, to): negli acquedotti longitudinali `to` è il periodo, che ripete l'arco in 0.
  const first = Math.ceil((from - phase) / tier.span),
    last = Math.ceil((to - phase) / tier.span) - 1;
  const ring = Math.max(0.6, r * 0.16);
  for (let k = first; k <= last; k++) {
    const c = phase + k * tier.span;
    // In basso e lontano la nebbia nasconde i dettagli (`simpleBelow`, `bareBelow`, `bareBeyond`).
    const fine = detail(c) && tier.top > ARCADES.simpleBelow;
    const bare = tier.top < ARCADES.bareBelow || Math.abs(along === "z" ? c : at) > ARCADES.bareBeyond;
    // Pila a destra dell'arco (quella a sinistra è dell'arco precedente), con il riempimento sopra.
    const p = c + tier.span / 2;
    // Negli acquedotti longitudinali una pila oltre il periodo si riporta nel periodo (run/strip.ts).
    if (along === "x" || p <= to) {
      box(p, (tier.base + spring) / 2, tier.pier, spring - tier.base, tint);
      const slices = bare ? 0 : fine ? 3 : 1;
      for (let j = 0; j < slices; j++) {
        const y0 = spring + (r * j) / slices,
          y1 = spring + (r * (j + 1)) / slices;
        const w = Math.sqrt(Math.max(0, r * r - (y0 - spring) ** 2));
        box(p, (y0 + y1) / 2, tier.span - 2 * w, y1 - y0, tint);
      }
    }
    // Ghiera di conci attorno all'arco.
    if (bare) continue;
    const voussoirs = fine ? 9 : 4;
    const rr = r + ring / 2;
    const segment = ((Math.PI * rr) / voussoirs) * 1.06;
    for (let v = 0; v < voussoirs; v++) {
      const angle = Math.PI * (1 - (v + 0.5) / voussoirs);
      box(c + Math.cos(angle) * rr, spring + Math.sin(angle) * rr, segment, ring, v === Math.floor(voussoirs / 2) ? shade(tint, 0.78) : shade(tint, 1.06), angle - Math.PI / 2);
    }
  }
}

/** Ordini di arcate dal `top` fino al fondo, sempre più alti scendendo. */
function tiersDown(rng: Rng, top: number, first: number, span: (i: number) => number, pier: number): Tier[] {
  const tiers: Tier[] = [];
  let y = top,
    h = first;
  for (let i = 0; y > ARCADES.bottom; i++) {
    const base = Math.max(ARCADES.bottom - 5, y - h);
    tiers.push({ base, top: y, span: span(i), pier });
    y = base;
    h *= between(rng, 1.1, 1.35);
  }
  return tiers;
}

/** Interasse vicino a `target` che divide il periodo, perché gli acquedotti longitudinali si ripetano senza giunture. */
const periodicSpan = (period: number, target: number): number => period / Math.max(1, Math.round(period / target));

/** Disposizione della stanza, per i test e le verifiche. */
export interface ArcadeLayout {
  /** Pareti trasversali: posizione nel periodo, interasse e spessore delle pile, imposta e chiave del fornice del percorso. */
  walls: { x: number; span: number; pier: number; spring: number; crown: number; thick: number }[];
  /** Acquedotti paralleli: distanza dal percorso (con il lato) e quota della sommità rispetto al piano di calpestio. */
  lateral: { z: number; deck: number }[];
}

/**
 * La stanza delle arcate, nella striscia [0, period); `deckBottom` è la quota sotto la passerella e `width` la
 * larghezza dell'acquedotto del giocatore (come la passerella, così non sporge ai lati).
 */
export function arcadeRoom(b: Builder, rng: Rng, period: number, deckBottom: number, width: number): ArcadeLayout {
  const layout: ArcadeLayout = { walls: [], lateral: [] };
  const near = (u: number): boolean => Math.abs(u) < 70;
  // Acquedotto del giocatore, sotto la passerella.
  b.ref = { kind: "pillar", key: "acquedotto" };
  const ownSpan = periodicSpan(period, between(rng, 12, 18));
  const ownTint = shade(CONCRETE.pillar, between(rng, 0.95, 1.1));
  for (const tier of tiersDown(rng, deckBottom, between(rng, 12, 18), () => ownSpan, between(rng, 2.2, 3.2))) arcadeRow(b, "x", 0, width, 0, period, ownSpan / 2, tier, ownTint, () => true);

  // Pareti trasversali: distanze diverse, archi diversi da una parete all'altra.
  const raw = Array.from({ length: ARCADES.walls }, () => between(rng, 1, 2));
  const spare = period - ARCADES.walls * ARCADES.minSpacing;
  const total = raw.reduce((s, v) => s + v, 0);
  let x = between(rng, 0, period);
  let wide = rng.next() < 0.5;
  for (let w = 0; w < ARCADES.walls; w++) {
    b.ref = { kind: "mass", key: `parete-arcate:${w}` };
    const at = ((x % period) + period) % period;
    x += ARCADES.minSpacing + (spare * raw[w]!) / total;
    wide = !wide;
    const tint = shade(CONCRETE.mass, between(rng, 0.85, 1.15));
    const thick = between(rng, 4, 10);
    const pier = between(rng, 3, 6);
    // Ordine del percorso: il fornice centrato sul percorso, largo o stretto, alto o basso.
    const span = wide ? between(rng, ...ARCADES.wideSpan) : between(rng, ...ARCADES.narrowSpan);
    const r = (span - pier) / 2;
    const band = Math.max(0.8, r * 0.25);
    const spring = between(rng, ...ARCADES.spring);
    const pathTier: Tier = { base: -between(rng, 8, 30), top: spring + r + band, span, pier };
    layout.walls.push({ x: at, span, pier, spring, crown: spring + r, thick });
    arcadeRow(b, "z", at, thick, -ARCADES.reach, ARCADES.reach, 0, pathTier, tint, near);
    // Ordini sopra: archi uguali o dimezzati, fino a perdersi in alto.
    let top = pathTier.top;
    for (let i = 0, n = 1 + Math.floor(rng.next() * 2); i < n; i++) {
      const s = rng.next() < 0.5 ? span : span / 2;
      const h = between(rng, 0.6, 1.1) * s;
      arcadeRow(b, "z", at, thick * 0.85, -ARCADES.reach, ARCADES.reach, 0, { base: top, top: top + h, span: s, pier: pier * (s / span) }, tint, near);
      top += h;
    }
    // Ordini sotto, fino al fondo.
    for (const tier of tiersDown(rng, pathTier.base, between(rng, 0.8, 1.2) * span, (i) => (i % 2 === 0 ? span : span * 1.5), pier * 1.2)) arcadeRow(b, "z", at, thick * 1.1, -ARCADES.reach, ARCADES.reach, 0, tier, shade(tint, 0.9), near);
  }

  // Acquedotti paralleli ai lati, più alti o più bassi di quello del giocatore.
  for (const side of [-1, 1]) {
    let z = between(rng, 14, 26);
    const n = ARCADES.lateral[0] + Math.floor(rng.next() * (ARCADES.lateral[1] - ARCADES.lateral[0] + 1));
    for (let i = 0; i < n; i++) {
      b.ref = { kind: "mass", key: `acquedotto:${side}:${i}` };
      // Più alto o più basso di quello del giocatore, mai alla stessa quota.
      const deck = rng.next() < 0.5 ? between(rng, ...ARCADES.higher) : -between(rng, ...ARCADES.lower);
      layout.lateral.push({ z: side * z, deck });
      const s = periodicSpan(period, between(rng, 10, 26));
      const thick = between(rng, 4, 8);
      const tint = shade(CONCRETE.mass, between(rng, 0.85, 1.15));
      for (const tier of tiersDown(rng, deck, between(rng, 0.9, 1.5) * s, () => s, between(rng, 0.15, 0.25) * s)) arcadeRow(b, "x", side * z, thick, 0, period, s * rng.next(), tier, tint, () => z < 45);
      z += thick + between(rng, 12, 40);
    }
  }
  return layout;
}
