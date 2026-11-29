import assert from "node:assert/strict";
import { test } from "node:test";
import { boundsOf, primitiveBounds } from "../src/kit/bounds.ts";
import { Builder, type KitMaterial } from "../src/kit/kit.ts";
import { buildPiece, PIECE_IDS, type PieceId } from "../src/kit/pieces.ts";
import { rngFromSeed } from "../src/logic/rng.ts";

/** Materiale che caratterizza ciascun pezzo: acciaio, cemento o luce. */
const CHARACTER: Readonly<Record<PieceId, KitMaterial>> = {
  "trave-acciaio": "metal",
  "trave-cemento": "concrete",
  "pilastro-tondo": "concrete",
  "pilastro-rettangolare": "concrete",
  reticolo: "metal",
  cavi: "metal",
  ringhiera: "metal",
  arcata: "concrete",
  torre: "concrete",
  cupola: "concrete",
  condotta: "concrete",
  "tubo-corrugato": "metal",
  lamiere: "metal",
  scala: "concrete",
  "tubi-neon": "glow",
};

test("catalogo dei pezzi: deterministici, varianti diverse, numeri finiti, materiali giusti, entro il budget", () => {
  assert.equal(PIECE_IDS.length, 15);
  for (const id of PIECE_IDS) {
    const a = buildPiece(id, rngFromSeed("pezzi", `${id}:0`));
    assert.deepEqual(buildPiece(id, rngFromSeed("pezzi", `${id}:0`)), a, `${id}: non deterministico`);
    assert.notDeepEqual(buildPiece(id, rngFromSeed("pezzi", `${id}:1`)).primitives, a.primitives, `${id}: varianti identiche`);
    assert.ok(a.primitives.length > 0 && a.primitives.length <= 400, `${id}: ${a.primitives.length} primitive`);
    for (const p of a.primitives) {
      for (const v of [p.position, p.rotation, p.scale]) assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z), `${id}: valore non finito`);
      assert.ok(p.scale.x > 0 && p.scale.y > 0 && p.scale.z > 0, `${id}: dimensione nulla o negativa`);
      assert.equal(p.ref.key, `pezzo:${id}`);
    }
    assert.ok(a.primitives.some((p) => p.material === CHARACTER[id]), `${id}: manca il materiale ${CHARACTER[id]}`);
    // Base a terra (y ≈ 0) in ogni variante: gli appoggi delle travi scendono di poco.
    for (let v = 0; v < 12; v++) {
      const variant = buildPiece(id, rngFromSeed("pezzi", `${id}:${v}`));
      const vb = boundsOf(variant.primitives);
      assert.ok(vb.min.y > -0.5 && vb.min.y < 1.5, `${id}, variante ${v}: base a quota ${vb.min.y.toFixed(2)}`);
      assert.ok(variant.primitives.length <= 400, `${id}, variante ${v}: ${variant.primitives.length} primitive`);
    }
    const b = boundsOf(a.primitives);
    // Agganci: dentro l'ingombro (con un margine) e con una direzione unitaria lungo un asse.
    assert.ok(a.connectors.length > 0, `${id}: senza agganci`);
    for (const c of a.connectors) {
      for (const axis of ["x", "y", "z"] as const) assert.ok(c.position[axis] >= b.min[axis] - 0.6 && c.position[axis] <= b.max[axis] + 0.6, `${id}: aggancio fuori dall'ingombro (${axis})`);
      const d = [c.direction.x, c.direction.y, c.direction.z].map(Math.abs).sort();
      assert.deepEqual(d, [0, 0, 1], `${id}: direzione d'aggancio non lungo un asse`);
    }
  }
});

test("cilindri fra due punti: l'ingombro contiene gli estremi e li supera al massimo della mezza diagonale della sezione", () => {
  const rng = rngFromSeed("cilindri", "x");
  for (let i = 0; i < 50; i++) {
    const a = { x: rng.next() * 20 - 10, y: rng.next() * 20 - 10, z: rng.next() * 20 - 10 };
    const c = { x: rng.next() * 20 - 10, y: rng.next() * 20 - 10, z: rng.next() * 20 - 10 };
    const b = new Builder();
    b.cylinderBetween("metal", a, c, 0.2);
    const box = primitiveBounds(b.primitives[0]!);
    // L'ingombro tratta il cilindro come un parallelepipedo: la sezione quadrata sporge al più di raggio × √2.
    const slack = 0.1 * Math.SQRT2 + 1e-9;
    for (const axis of ["x", "y", "z"] as const) {
      assert.ok(box.min[axis] <= Math.min(a[axis], c[axis]) + 1e-9 && Math.min(a[axis], c[axis]) - box.min[axis] <= slack, `min ${axis}`);
      assert.ok(box.max[axis] >= Math.max(a[axis], c[axis]) - 1e-9 && box.max[axis] - Math.max(a[axis], c[axis]) <= slack, `max ${axis}`);
    }
  }
});
