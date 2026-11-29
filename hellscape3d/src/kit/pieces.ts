/**
 * Catalogo dei pezzi di ingegneria civile ed edile della megastruttura
 * (primo passo della composizione delle stanze): ogni pezzo è una funzione
 * parametrica che costruisce primitive del kit in coordinate locali, con la
 * base in y = 0, centrata in X e Z, la lunghezza lungo X. Varianti di misura e
 * proporzione dal flusso pseudocasuale ricevuto.
 *
 * Ogni pezzo dichiara i punti d'aggancio (posizione e direzione uscente), che
 * la composizione delle stanze userà per attaccare pezzi ad altri pezzi.
 *
 * Tinte NEUTRE: materiali e texture definitivi appartengono alla direzione
 * artistica.
 */
import type { Vec3 } from "../layout/types.ts";
import type { Rng } from "../logic/rng.ts";
import { Builder, CONCRETE, shade, type Primitive } from "./kit.ts";

export interface Connector {
  position: Vec3;
  /** Direzione uscente, unitaria e allineata a un asse. */
  direction: Vec3;
}

export interface Piece {
  primitives: Primitive[];
  connectors: Connector[];
}

export type PieceId =
  | "trave-acciaio"
  | "trave-cemento"
  | "pilastro-tondo"
  | "pilastro-rettangolare"
  | "reticolo"
  | "cavi"
  | "ringhiera"
  | "arcata"
  | "torre"
  | "cupola"
  | "condotta"
  | "tubo-corrugato"
  | "lamiere"
  | "scala"
  | "tubi-neon"
  | "muro";

const between = (rng: Rng, a: number, b: number): number => a + rng.next() * (b - a);
const X = (s: 1 | -1): Vec3 => ({ x: s, y: 0, z: 0 });
const Y = (s: 1 | -1): Vec3 => ({ x: 0, y: s, z: 0 });
const Z = (s: 1 | -1): Vec3 => ({ x: 0, y: 0, z: s });

/** Tinta del calcestruzzo con una lieve variazione. */
const concrete = (rng: Rng, base: number = CONCRETE.pillar): number => shade(base, 0.85 + rng.next() * 0.3);

/** Trave d'acciaio a doppio T (o a T, senza ala inferiore), con irrigidimenti d'anima. */
function steelBeam(b: Builder, rng: Rng): Connector[] {
  const length = between(rng, 10, 24),
    h = between(rng, 0.8, 1.6);
  const tee = rng.next() < 0.3;
  const flange = h * 0.5,
    tf = h * 0.09,
    tw = h * 0.06;
  b.box("metal", { x: 0, y: h - tf / 2, z: 0 }, { x: length, y: tf, z: flange });
  if (!tee) b.box("metal", { x: 0, y: tf / 2, z: 0 }, { x: length, y: tf, z: flange });
  const webBottom = tee ? 0 : tf;
  b.box("metal", { x: 0, y: (webBottom + h - tf) / 2, z: 0 }, { x: length, y: h - tf - webBottom, z: tw });
  for (let x = -length / 2 + h; x < length / 2 - h / 2; x += h * 2) {
    for (const side of [-1, 1]) b.box("dark", { x, y: (webBottom + h - tf) / 2, z: side * (flange / 4 + tw / 4) }, { x: tw, y: h - tf - webBottom, z: flange / 2 - tw / 2 });
  }
  return [
    { position: { x: -length / 2, y: h / 2, z: 0 }, direction: X(-1) },
    { position: { x: length / 2, y: h / 2, z: 0 }, direction: X(1) },
    { position: { x: 0, y: h, z: 0 }, direction: Y(1) },
  ];
}

/** Trave prefabbricata di cemento: ala superiore larga, anima, bulbo inferiore, appoggi scuri. */
function concreteBeam(b: Builder, rng: Rng): Connector[] {
  const length = between(rng, 12, 28),
    h = between(rng, 1.6, 3);
  const tint = concrete(rng, CONCRETE.light);
  b.box("concrete", { x: 0, y: h - h * 0.08, z: 0 }, { x: length, y: h * 0.16, z: h * 0.9 }, tint);
  b.box("concrete", { x: 0, y: h / 2, z: 0 }, { x: length, y: h * 0.7, z: h * 0.22 }, tint);
  b.box("concrete", { x: 0, y: h * 0.12, z: 0 }, { x: length, y: h * 0.24, z: h * 0.5 }, tint);
  for (const end of [-1, 1]) b.box("dark", { x: end * (length / 2 - 0.4), y: -0.1, z: 0 }, { x: 0.8, y: 0.2, z: h * 0.55 });
  return [
    { position: { x: -length / 2, y: h / 2, z: 0 }, direction: X(-1) },
    { position: { x: length / 2, y: h / 2, z: 0 }, direction: X(1) },
    { position: { x: 0, y: h, z: 0 }, direction: Y(1) },
    { position: { x: 0, y: 0, z: 0 }, direction: Y(-1) },
  ];
}

/** Pilastro tondo di cemento: plinto, fusto con riprese di getto, capitello a disco. */
function roundPillar(b: Builder, rng: Rng): Connector[] {
  const height = between(rng, 14, 40),
    d = between(rng, 1.4, 3.6);
  const tint = concrete(rng);
  b.box("concrete", { x: 0, y: d * 0.25, z: 0 }, { x: d * 1.5, y: d * 0.5, z: d * 1.5 }, tint);
  b.cylinder("concrete", { x: 0, y: height / 2, z: 0 }, d, height, tint);
  for (let y = 4; y < height - 2; y += 4) b.cylinder("dark", { x: 0, y, z: 0 }, d * 1.03, 0.12);
  b.cylinder("concrete", { x: 0, y: height + d * 0.2, z: 0 }, d * 1.9, d * 0.4, tint);
  return [
    { position: { x: 0, y: 0, z: 0 }, direction: Y(-1) },
    { position: { x: 0, y: height + d * 0.4, z: 0 }, direction: Y(1) },
  ];
}

/** Pilastro rettangolare di cemento: fasce scure dei giunti, mensole in testa. */
function rectPillar(b: Builder, rng: Rng): Connector[] {
  const height = between(rng, 14, 44),
    w = between(rng, 1.4, 3.4),
    dep = w * between(rng, 0.6, 1.4);
  const tint = concrete(rng);
  b.box("concrete", { x: 0, y: height / 2, z: 0 }, { x: w, y: height, z: dep }, tint);
  for (let y = 5; y < height - 2; y += 5) b.box("dark", { x: 0, y, z: 0 }, { x: w * 1.04, y: 0.18, z: dep * 1.04 });
  for (const side of [-1, 1]) b.box("concrete", { x: side * w * 0.75, y: height - w * 0.3, z: 0 }, { x: w * 0.5, y: w * 0.6, z: dep * 0.8 }, tint);
  return [
    { position: { x: 0, y: 0, z: 0 }, direction: Y(-1) },
    { position: { x: 0, y: height, z: 0 }, direction: Y(1) },
    { position: { x: w / 2, y: height / 2, z: 0 }, direction: X(1) },
    { position: { x: -w / 2, y: height / 2, z: 0 }, direction: X(-1) },
  ];
}

/** Reticolo d'acciaio (trave Warren a due piani): correnti, montanti, diagonali, traversi. */
function truss(b: Builder, rng: Rng): Connector[] {
  const h = between(rng, 2, 4.5),
    panels = 4 + Math.floor(rng.next() * 5),
    depth = between(rng, 1.5, 3);
  const length = panels * h;
  const bar = Math.max(0.12, h * 0.05);
  for (const z of [-depth / 2, depth / 2]) {
    for (const y of [bar / 2, h - bar / 2]) b.box("metal", { x: 0, y, z }, { x: length, y: bar * 1.6, z: bar * 1.6 });
    for (let i = 0; i <= panels; i++) {
      const x = -length / 2 + i * h;
      b.box("metal", { x, y: h / 2, z }, { x: bar, y: h, z: bar });
      if (i < panels) {
        const [y0, y1] = i % 2 === 0 ? [bar, h - bar] : [h - bar, bar];
        b.cylinderBetween("metal", { x, y: y0, z }, { x: x + h, y: y1, z }, bar);
      }
    }
  }
  for (let i = 0; i <= panels; i++) for (const y of [bar / 2, h - bar / 2]) b.box("dark", { x: -length / 2 + i * h, y, z: 0 }, { x: bar, y: bar, z: depth });
  return [
    { position: { x: -length / 2, y: h / 2, z: 0 }, direction: X(-1) },
    { position: { x: length / 2, y: h / 2, z: 0 }, direction: X(1) },
    { position: { x: 0, y: h, z: 0 }, direction: Y(1) },
  ];
}

/** Cavi di sospensione: due piloni, due funi paraboliche, pendini e un impalcato leggero. */
function cables(b: Builder, rng: Rng): Connector[] {
  const span = between(rng, 20, 40),
    tower = between(rng, 10, 18),
    sag = tower * between(rng, 0.55, 0.8),
    width = between(rng, 2, 3.5);
  const deck = 1;
  for (const end of [-1, 1]) {
    for (const z of [-width / 2, width / 2]) b.box("metal", { x: end * span / 2, y: tower / 2, z }, { x: 0.5, y: tower, z: 0.5 });
    b.box("metal", { x: end * span / 2, y: tower, z: 0 }, { x: 0.5, y: 0.5, z: width + 0.5 });
  }
  const segments = 14;
  const cableY = (x: number): number => tower - sag * (1 - (2 * x / span) ** 2);
  for (const z of [-width / 2, width / 2]) {
    for (let i = 0; i < segments; i++) {
      const xa = -span / 2 + (i * span) / segments,
        xb = -span / 2 + ((i + 1) * span) / segments;
      b.cylinderBetween("metal", { x: xa, y: cableY(xa), z }, { x: xb, y: cableY(xb), z }, 0.14);
      if (i > 0) b.cylinderBetween("metal", { x: xa, y: deck, z }, { x: xa, y: cableY(xa), z }, 0.05);
    }
  }
  b.box("dark", { x: 0, y: deck - 0.15, z: 0 }, { x: span, y: 0.3, z: width });
  return [
    { position: { x: -span / 2, y: deck, z: 0 }, direction: X(-1) },
    { position: { x: span / 2, y: deck, z: 0 }, direction: X(1) },
  ];
}

/** Ringhiera: montanti, corrimano, corrente intermedio e battipiede. */
function railing(b: Builder, rng: Rng): Connector[] {
  const length = between(rng, 6, 16),
    h = 1.1;
  const posts = Math.max(2, Math.round(length / 1.2));
  for (let i = 0; i <= posts; i++) b.cylinder("metal", { x: -length / 2 + (i * length) / posts, y: h / 2, z: 0 }, 0.07, h);
  b.cylinderBetween("metal", { x: -length / 2, y: h, z: 0 }, { x: length / 2, y: h, z: 0 }, 0.08);
  b.cylinderBetween("metal", { x: -length / 2, y: h * 0.5, z: 0 }, { x: length / 2, y: h * 0.5, z: 0 }, 0.05);
  b.box("dark", { x: 0, y: 0.08, z: 0 }, { x: length, y: 0.16, z: 0.04 });
  return [
    { position: { x: -length / 2, y: h / 2, z: 0 }, direction: X(-1) },
    { position: { x: length / 2, y: h / 2, z: 0 }, direction: X(1) },
  ];
}

/** Arcata: una o più arcate a tutto sesto su piedritti, conci e chiave scura. */
function arcade(b: Builder, rng: Rng): Connector[] {
  const radius = between(rng, 4, 9),
    count = 1 + Math.floor(rng.next() * 3),
    pier = between(rng, 4, 10),
    thick = radius * 0.22,
    depth = between(rng, 2, 4);
  const tint = concrete(rng, CONCRETE.light);
  const pitch = radius * 2 + thick;
  const length = count * pitch + thick;
  const voussoirs = 11;
  for (let a = 0; a <= count; a++) {
    const x = -length / 2 + thick / 2 + a * pitch;
    b.box("concrete", { x, y: pier / 2, z: 0 }, { x: thick, y: pier, z: depth }, tint);
  }
  for (let a = 0; a < count; a++) {
    const cx = -length / 2 + thick + radius + a * pitch;
    for (let v = 0; v < voussoirs; v++) {
      const angle = Math.PI * (1 - (v + 0.5) / voussoirs);
      const r = radius + thick / 2;
      const segment = (Math.PI * r) / voussoirs;
      b.box(v === Math.floor(voussoirs / 2) ? "dark" : "concrete", { x: cx + Math.cos(angle) * r, y: pier + Math.sin(angle) * r, z: 0 }, { x: segment * 1.04, y: thick, z: depth }, tint, { x: 0, y: 0, z: angle - Math.PI / 2 });
    }
  }
  const top = pier + radius + thick;
  b.box("concrete", { x: 0, y: top + 0.3, z: 0 }, { x: length, y: 0.6, z: depth }, tint);
  return [
    { position: { x: -length / 2, y: top, z: 0 }, direction: X(-1) },
    { position: { x: length / 2, y: top, z: 0 }, direction: X(1) },
    { position: { x: 0, y: top + 0.6, z: 0 }, direction: Y(1) },
  ];
}

/** Torre a gradoni: piani che si restringono, fasce scure, feritoie, antenne in cima. */
function tower(b: Builder, rng: Rng): Connector[] {
  const tiers = 3 + Math.floor(rng.next() * 3);
  let w = between(rng, 6, 12),
    y = 0;
  const tint = concrete(rng, CONCRETE.mass);
  for (let t = 0; t < tiers; t++) {
    const h = between(rng, 8, 16);
    b.box("concrete", { x: 0, y: y + h / 2, z: 0 }, { x: w, y: h, z: w }, tint);
    b.box("dark", { x: 0, y: y + h - 0.3, z: 0 }, { x: w * 1.06, y: 0.6, z: w * 1.06 });
    for (let k = 2; k < h - 1.5; k += 3) for (const side of [-1, 1]) b.box("dark", { x: 0, y: y + k, z: side * (w / 2 + 0.02) }, { x: w * 0.6, y: 0.35, z: 0.08 });
    y += h;
    w *= between(rng, 0.6, 0.8);
  }
  for (let a = 0; a < 3; a++) b.cylinder("metal", { x: (a - 1) * w * 0.3, y: y + 3 + a, z: 0 }, 0.12, 6 + a * 2);
  return [
    { position: { x: 0, y: 0, z: 0 }, direction: Y(-1) },
    { position: { x: 0, y, z: 0 }, direction: Y(1) },
  ];
}

/** Cupola su tamburo: calotta, anelli, lanterna. */
function dome(b: Builder, rng: Rng): Connector[] {
  const d = between(rng, 8, 18),
    drum = between(rng, 2, 6);
  const tint = concrete(rng, CONCRETE.light);
  b.cylinder("concrete", { x: 0, y: drum / 2, z: 0 }, d, drum, tint);
  b.cylinder("dark", { x: 0, y: drum, z: 0 }, d * 1.04, 0.4);
  const rise = d * between(rng, 0.4, 0.6);
  b.dome("concrete", { x: 0, y: drum, z: 0 }, d, rise, tint);
  b.ring("dark", { x: 0, y: drum + rise * 0.55, z: 0 }, d * 0.86, { x: Math.PI / 2, y: 0, z: 0 });
  b.cylinder("concrete", { x: 0, y: drum + rise + 0.8, z: 0 }, d * 0.12, 1.6, tint);
  b.dome("metal", { x: 0, y: drum + rise + 1.6, z: 0 }, d * 0.14, d * 0.1);
  return [
    { position: { x: 0, y: 0, z: 0 }, direction: Y(-1) },
    { position: { x: 0, y: drum + rise + 1.6, z: 0 }, direction: Y(1) },
  ];
}

/** Condotta di cemento: tubo grande con collari ai giunti, appoggiato su selle. */
function conduit(b: Builder, rng: Rng): Connector[] {
  const d = between(rng, 2.5, 6),
    length = between(rng, 14, 30);
  const tint = concrete(rng);
  const y = d / 2 + 0.6;
  b.cylinderBetween("concrete", { x: -length / 2, y, z: 0 }, { x: length / 2, y, z: 0 }, d, tint);
  for (let x = -length / 2 + 0.3; x <= length / 2; x += 6) b.cylinderBetween("concrete", { x: x - 0.3, y, z: 0 }, { x: x + 0.3, y, z: 0 }, d * 1.1, shade(tint, 0.9));
  for (let x = -length / 2 + 3; x < length / 2; x += 6) b.box("dark", { x, y: 0.5, z: 0 }, { x: 0.8, y: 1, z: d * 0.8 });
  return [
    { position: { x: -length / 2, y, z: 0 }, direction: X(-1) },
    { position: { x: length / 2, y, z: 0 }, direction: X(1) },
    { position: { x: 0, y: y + d / 2, z: 0 }, direction: Y(1) },
  ];
}

/**
 * Tubo corrugato d'acciaio: cilindro con collari fitti. Collari cilindrici e
 * non anelli: a questa distanza si leggono allo stesso modo e costano un sesto
 * dei triangoli (un tubo ne ha fino a una cinquantina).
 */
function corrugated(b: Builder, rng: Rng): Connector[] {
  const d = between(rng, 1.2, 3),
    length = between(rng, 8, 20);
  const y = d / 2 + 0.2;
  b.cylinderBetween("metal", { x: -length / 2, y, z: 0 }, { x: length / 2, y, z: 0 }, d * 0.94);
  const pitch = Math.max(0.35, d * 0.22);
  for (let x = -length / 2 + pitch / 2; x < length / 2; x += pitch) b.cylinderBetween("metal", { x: x - pitch * 0.22, y, z: 0 }, { x: x + pitch * 0.22, y, z: 0 }, d);
  return [
    { position: { x: -length / 2, y, z: 0 }, direction: X(-1) },
    { position: { x: length / 2, y, z: 0 }, direction: X(1) },
  ];
}

/** Fogli di lamiera: lastre sovrapposte e storte, con nervature e fasce di rivetti. */
function sheets(b: Builder, rng: Rng): Connector[] {
  const count = 3 + Math.floor(rng.next() * 4);
  let x = -count * 1.4;
  for (let i = 0; i < count; i++) {
    const w = between(rng, 2.5, 4),
      h = between(rng, 3, 6);
    const tilt = between(rng, -0.25, 0.25),
      lean = between(rng, -0.2, 0.2);
    const material = rng.next() < 0.6 ? "metal" : "dark";
    b.box(material, { x, y: h / 2, z: i * 0.12 }, { x: w, y: h, z: 0.05 }, 0, { x: lean, y: 0, z: tilt });
    for (let r = -w / 2 + 0.4; r < w / 2; r += 0.5) b.box("dark", { x: x + r * Math.cos(tilt), y: h / 2 + r * Math.sin(tilt), z: i * 0.12 + 0.04 }, { x: 0.06, y: h * 0.96, z: 0.04 }, 0, { x: lean, y: 0, z: tilt });
    x += w * 0.7;
  }
  return [{ position: { x: 0, y: 0, z: 0 }, direction: Y(-1) }];
}

/** Rampa di scale: gradini, cosciali, corrimano con montanti; pianerottolo in cima. */
function stairs(b: Builder, rng: Rng): Connector[] {
  const steps = 10 + Math.floor(rng.next() * 14),
    rise = 0.3,
    tread = 0.42,
    width = between(rng, 1.4, 3);
  const run = steps * tread,
    height = steps * rise;
  const x0 = -run / 2;
  const tint = concrete(rng, CONCRETE.light);
  for (let i = 0; i < steps; i++) b.box("concrete", { x: x0 + (i + 0.5) * tread, y: (i + 1) * rise - 0.06, z: 0 }, { x: tread, y: 0.12, z: width }, tint);
  for (const z of [-width / 2, width / 2]) {
    b.beam("metal", { x: x0, y: 0, z }, { x: x0 + run, y: height, z }, 0.35, 0.12);
    b.cylinderBetween("metal", { x: x0, y: 1, z }, { x: x0 + run, y: height + 1, z }, 0.07);
    for (let i = 0; i <= steps; i += 3) b.cylinder("metal", { x: x0 + i * tread, y: i * rise + 0.5, z }, 0.05, 1);
  }
  b.box("concrete", { x: run / 2 + 1, y: height - 0.1, z: 0 }, { x: 2, y: 0.2, z: width }, tint);
  return [
    { position: { x: x0, y: 0, z: 0 }, direction: X(-1) },
    { position: { x: run / 2 + 2, y: height, z: 0 }, direction: X(1) },
  ];
}

/**
 * Tubi al neon, in tre varianti: plafoniera appesa a due cavi (carter metallico
 * con uno o più tubi sotto), fascio di tubi paralleli su staffe a muro, tubi
 * sciolti appesi storti a un cavo, come sul punto di cadere.
 */
function neon(b: Builder, rng: Rng): Connector[] {
  const kind = Math.floor(rng.next() * 3);
  const tube = 0.09;
  if (kind === 0) {
    // Plafoniera: appesa dall'alto (aggancio in cima), i tubi sotto il carter.
    const length = between(rng, 1.8, 3.6),
      tubes = 1 + Math.floor(rng.next() * 3),
      drop = between(rng, 2, 6);
    const y = 0.4;
    const width = tubes * 0.22 + 0.16;
    b.box("dark", { x: 0, y: y + 0.08, z: 0 }, { x: length, y: 0.16, z: width });
    for (let t = 0; t < tubes; t++) {
      const z = (t - (tubes - 1) / 2) * 0.22;
      b.cylinderBetween("glow", { x: -length / 2 + 0.1, y: y - 0.05, z }, { x: length / 2 - 0.1, y: y - 0.05, z }, tube);
    }
    for (const end of [-1, 1]) b.cylinderBetween("metal", { x: end * length * 0.4, y: y + 0.16, z: 0 }, { x: end * length * 0.4, y: y + drop, z: 0 }, 0.025);
    return [{ position: { x: 0, y: y + drop, z: 0 }, direction: Y(1) }];
  }
  if (kind === 1) {
    // Fascio a muro: tubi orizzontali uno sopra l'altro, su staffe con il dorso sul piano z = 0.
    const length = between(rng, 2.4, 6),
      rows = 3 + Math.floor(rng.next() * 5);
    const gap = between(rng, 0.25, 0.5);
    const height = rows * gap + 0.2;
    for (const x of [-length / 2 + 0.3, length / 2 - 0.3]) b.box("metal", { x, y: height / 2, z: 0.1 }, { x: 0.08, y: height, z: 0.2 });
    for (let r = 0; r < rows; r++) {
      const y = 0.2 + r * gap;
      const short = rng.next() < 0.2 ? between(rng, 0.3, 0.7) : 1;
      b.cylinderBetween("glow", { x: -length / 2, y, z: 0.24 }, { x: -length / 2 + length * short, y, z: 0.24 }, tube);
    }
    return [{ position: { x: 0, y: height / 2, z: 0 }, direction: Z(-1) }];
  }
  // Tubi sciolti: appesi a un cavo per un capo solo, storti. Il cavo sta tanto in alto che il tubo più basso arriva a terra.
  const count = 2 + Math.floor(rng.next() * 3);
  const loose = Array.from({ length: count }, (_, t) => ({
    x: (t - (count - 1) / 2) * between(rng, 0.6, 1.1),
    length: between(rng, 1.2, 2.4),
    swing: between(rng, -0.6, 0.6),
    drop: between(rng, 0.8, 2),
    z: between(rng, -0.3, 0.3),
  }));
  const top = Math.max(...loose.map((l) => l.drop + Math.cos(l.swing) * l.length)) + 0.2;
  for (const l of loose) {
    const hang = { x: l.x, y: top - l.drop, z: 0 };
    b.cylinderBetween("metal", hang, { x: l.x, y: top, z: 0 }, 0.02);
    b.cylinderBetween("glow", hang, { x: l.x + Math.sin(l.swing) * l.length, y: hang.y - Math.cos(l.swing) * l.length, z: l.z }, tube);
  }
  b.box("metal", { x: 0, y: top, z: 0 }, { x: count * 1.1 + 0.4, y: 0.06, z: 0.06 });
  return [{ position: { x: 0, y: top, z: 0 }, direction: Y(1) }];
}

/**
 * Muro di cemento, verticale o orizzontale. Verticale: parete con lesene,
 * fasce scure dei getti e aperture (finestre o varchi); il dorso sul piano
 * z = 0, la faccia verso +Z. Orizzontale: soletta con le nervature sotto.
 */
function wall(b: Builder, rng: Rng): Connector[] {
  const tint = concrete(rng, CONCRETE.mass);
  if (rng.next() < 0.6) {
    const length = between(rng, 12, 30),
      height = between(rng, 10, 30),
      t = between(rng, 0.8, 1.6);
    // Aperture: una griglia di finestre o pochi varchi alti; la parete si costruisce a fasce attorno.
    const openings = rng.next() < 0.5 ? { cols: 2 + Math.floor(rng.next() * 4), rows: 1 + Math.floor(rng.next() * 3), w: 1.6, h: 2.2 } : { cols: 1 + Math.floor(rng.next() * 2), rows: 1, w: 3, h: height * 0.45 };
    const colPitch = length / openings.cols,
      rowPitch = height / (openings.rows + 1);
    const holes: { x0: number; x1: number; y0: number; y1: number }[] = [];
    for (let c = 0; c < openings.cols; c++)
      for (let r = 0; r < openings.rows; r++) {
        const cx = -length / 2 + (c + 0.5) * colPitch,
          cy = openings.rows === 1 && openings.h > 4 ? openings.h / 2 : (r + 1) * rowPitch;
        holes.push({ x0: cx - openings.w / 2, x1: cx + openings.w / 2, y0: cy - openings.h / 2, y1: cy + openings.h / 2 });
      }
    // Fasce orizzontali piene fra le file di aperture e montanti fra le aperture della stessa fila.
    const ys = [0, ...[...new Set(holes.flatMap((h) => [h.y0, h.y1]))].sort((a, c) => a - c), height];
    for (let i = 0; i < ys.length - 1; i++) {
      const y0 = ys[i]!,
        y1 = ys[i + 1]!;
      const row = holes.filter((h) => h.y0 <= y0 + 1e-9 && h.y1 >= y1 - 1e-9).sort((a, c) => a.x0 - c.x0);
      let x = -length / 2;
      for (const h of [...row, { x0: length / 2, x1: length / 2 }]) {
        if (h.x0 - x > 1e-6) b.box("concrete", { x: (x + h.x0) / 2, y: (y0 + y1) / 2, z: t / 2 }, { x: h.x0 - x, y: y1 - y0, z: t }, tint);
        x = h.x1;
      }
    }
    for (let y = 4; y < height - 1; y += 4) b.box("dark", { x: 0, y, z: t + 0.02 }, { x: length, y: 0.15, z: 0.06 });
    for (let x = -length / 2; x <= length / 2 + 1e-9; x += length / Math.max(2, Math.round(length / 6))) b.box("concrete", { x, y: height / 2, z: t + 0.3 }, { x: 0.8, y: height, z: 0.6 }, shade(tint, 0.92));
    return [
      { position: { x: 0, y: 0, z: t / 2 }, direction: Y(-1) },
      { position: { x: 0, y: height, z: t / 2 }, direction: Y(1) },
      { position: { x: -length / 2, y: height / 2, z: t / 2 }, direction: X(-1) },
      { position: { x: length / 2, y: height / 2, z: t / 2 }, direction: X(1) },
      { position: { x: 0, y: height / 2, z: 0 }, direction: Z(-1) },
      { position: { x: 0, y: height / 2, z: t + 0.6 }, direction: Z(1) },
    ];
  }
  // Soletta orizzontale su nervature.
  const length = between(rng, 12, 28),
    width = between(rng, 6, 14),
    t = between(rng, 0.5, 0.9),
    rib = between(rng, 0.8, 1.4);
  b.box("concrete", { x: 0, y: rib + t / 2, z: 0 }, { x: length, y: t, z: width }, tint);
  for (let x = -length / 2 + 1; x < length / 2; x += 3) b.box("concrete", { x, y: rib / 2, z: 0 }, { x: 0.4, y: rib, z: width }, shade(tint, 0.9));
  b.box("dark", { x: 0, y: rib + t + 0.05, z: width / 2 - 0.2 }, { x: length, y: 0.1, z: 0.4 });
  return [
    { position: { x: 0, y: rib + t, z: 0 }, direction: Y(1) },
    { position: { x: 0, y: 0, z: 0 }, direction: Y(-1) },
    { position: { x: -length / 2, y: rib, z: 0 }, direction: X(-1) },
    { position: { x: length / 2, y: rib, z: 0 }, direction: X(1) },
    { position: { x: 0, y: rib, z: -width / 2 }, direction: Z(-1) },
    { position: { x: 0, y: rib, z: width / 2 }, direction: Z(1) },
  ];
}

/**
 * Ruolo dei pezzi nella composizione delle stanze: le strutture hanno massa e
 * possono caratterizzare una stanza (dominante, nuclei); gli accessori la
 * decorano attaccandosi alle strutture, perché da soli lascerebbero la stanza
 * vuota (conversazione del 29 novembre).
 */
export type PieceRole = "struttura" | "accessorio";

export const PIECES: Readonly<Record<PieceId, { name: string; role: PieceRole; build(b: Builder, rng: Rng): Connector[] }>> = {
  "trave-acciaio": { name: "Trave d'acciaio a T", role: "struttura", build: steelBeam },
  "trave-cemento": { name: "Trave di cemento", role: "struttura", build: concreteBeam },
  "pilastro-tondo": { name: "Pilastro tondo", role: "struttura", build: roundPillar },
  "pilastro-rettangolare": { name: "Pilastro rettangolare", role: "struttura", build: rectPillar },
  reticolo: { name: "Reticolo d'acciaio", role: "struttura", build: truss },
  cavi: { name: "Cavi di sospensione", role: "accessorio", build: cables },
  ringhiera: { name: "Ringhiera", role: "accessorio", build: railing },
  arcata: { name: "Arcata", role: "struttura", build: arcade },
  torre: { name: "Torre", role: "struttura", build: tower },
  cupola: { name: "Cupola", role: "struttura", build: dome },
  condotta: { name: "Condotta di cemento", role: "struttura", build: conduit },
  "tubo-corrugato": { name: "Tubo corrugato", role: "accessorio", build: corrugated },
  lamiere: { name: "Fogli di lamiera", role: "accessorio", build: sheets },
  scala: { name: "Scala", role: "accessorio", build: stairs },
  "tubi-neon": { name: "Tubi al neon", role: "accessorio", build: neon },
  muro: { name: "Muro", role: "struttura", build: wall },
};

export const PIECE_IDS = Object.keys(PIECES) as PieceId[];

/** Pezzo `id` in coordinate locali, con le varianti date dal flusso `rng`. */
export function buildPiece(id: PieceId, rng: Rng): Piece {
  const b = new Builder();
  b.ref = { kind: "mass", key: `pezzo:${id}` };
  const connectors = PIECES[id].build(b, rng);
  return { primitives: b.primitives, connectors };
}
