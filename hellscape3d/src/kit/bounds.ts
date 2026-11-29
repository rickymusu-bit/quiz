/**
 * Ingombro (riquadro allineato agli assi) delle primitive del kit, anche
 * ruotate: serve ai test e alla composizione delle stanze per controllare che
 * un pezzo stia dove deve (per esempio, fuori dal lato della camera).
 * Puro, senza Three.js: rotazioni di Eulero in ordine XYZ come Three.js
 * (matrice Rx·Ry·Rz).
 */
import type { Vec3 } from "../layout/types.ts";
import type { KitShape, Primitive } from "./kit.ts";

export interface Bounds {
  min: Vec3;
  max: Vec3;
}

/** Estensione locale delle forme unitarie (vedi `KitShape`). */
const LOCAL: Readonly<Record<KitShape, { min: Vec3; max: Vec3 }>> = {
  box: { min: { x: -0.5, y: -0.5, z: -0.5 }, max: { x: 0.5, y: 0.5, z: 0.5 } },
  cylinder: { min: { x: -0.5, y: -0.5, z: -0.5 }, max: { x: 0.5, y: 0.5, z: 0.5 } },
  dome: { min: { x: -0.5, y: 0, z: -0.5 }, max: { x: 0.5, y: 1, z: 0.5 } },
  ring: { min: { x: -0.5, y: -0.5, z: -0.06 }, max: { x: 0.5, y: 0.5, z: 0.06 } },
  rod: { min: { x: -0.5, y: -0.5, z: -0.5 }, max: { x: 0.5, y: 0.5, z: 0.5 } },
};

function rotate(v: Vec3, r: Vec3): Vec3 {
  // Rz, poi Ry, poi Rx (la matrice Rx·Ry·Rz applicata al vettore).
  let { x, y, z } = v;
  [x, y] = [x * Math.cos(r.z) - y * Math.sin(r.z), x * Math.sin(r.z) + y * Math.cos(r.z)];
  [x, z] = [x * Math.cos(r.y) + z * Math.sin(r.y), -x * Math.sin(r.y) + z * Math.cos(r.y)];
  [y, z] = [y * Math.cos(r.x) - z * Math.sin(r.x), y * Math.sin(r.x) + z * Math.cos(r.x)];
  return { x, y, z };
}

export function primitiveBounds(p: Primitive): Bounds {
  const local = LOCAL[p.shape];
  const min = { x: Infinity, y: Infinity, z: Infinity },
    max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const cx of [local.min.x, local.max.x])
    for (const cy of [local.min.y, local.max.y])
      for (const cz of [local.min.z, local.max.z]) {
        const v = rotate({ x: cx * p.scale.x, y: cy * p.scale.y, z: cz * p.scale.z }, p.rotation);
        for (const axis of ["x", "y", "z"] as const) {
          min[axis] = Math.min(min[axis], v[axis] + p.position[axis]);
          max[axis] = Math.max(max[axis], v[axis] + p.position[axis]);
        }
      }
  return { min, max };
}

/** Ingombro complessivo di un insieme di primitive. */
export function boundsOf(primitives: readonly Primitive[]): Bounds {
  const all = primitives.map(primitiveBounds);
  return {
    min: { x: Math.min(...all.map((b) => b.min.x)), y: Math.min(...all.map((b) => b.min.y)), z: Math.min(...all.map((b) => b.min.z)) },
    max: { x: Math.max(...all.map((b) => b.max.x)), y: Math.max(...all.map((b) => b.max.y)), z: Math.max(...all.map((b) => b.max.z)) },
  };
}
