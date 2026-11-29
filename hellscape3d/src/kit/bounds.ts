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

/** Gli otto vertici del parallelepipedo che contiene la primitiva, ruotato con lei (Rx·Ry·Rz, come Three.js in ordine XYZ). */
export function primitiveCorners(p: Primitive): Vec3[] {
  const local = LOCAL[p.shape];
  const { x: rx, y: ry, z: rz } = p.rotation;
  const cx = Math.cos(rx),
    sx = Math.sin(rx),
    cy = Math.cos(ry),
    sy = Math.sin(ry),
    cz = Math.cos(rz),
    sz = Math.sin(rz);
  const out: Vec3[] = [];
  for (const lx of [local.min.x, local.max.x])
    for (const ly of [local.min.y, local.max.y])
      for (const lz of [local.min.z, local.max.z]) {
        // Rz, poi Ry, poi Rx.
        let x = lx * p.scale.x,
          y = ly * p.scale.y,
          z = lz * p.scale.z;
        [x, y] = [x * cz - y * sz, x * sz + y * cz];
        [x, z] = [x * cy + z * sy, -x * sy + z * cy];
        [y, z] = [y * cx - z * sx, y * sx + z * cx];
        out.push({ x: x + p.position.x, y: y + p.position.y, z: z + p.position.z });
      }
  return out;
}

export function primitiveBounds(p: Primitive): Bounds {
  const min = { x: Infinity, y: Infinity, z: Infinity },
    max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const v of primitiveCorners(p)) {
    if (v.x < min.x) min.x = v.x;
    if (v.y < min.y) min.y = v.y;
    if (v.z < min.z) min.z = v.z;
    if (v.x > max.x) max.x = v.x;
    if (v.y > max.y) max.y = v.y;
    if (v.z > max.z) max.z = v.z;
  }
  return { min, max };
}

/** Ingombro complessivo di un insieme di primitive. */
export function boundsOf(primitives: readonly Primitive[]): Bounds {
  const min = { x: Infinity, y: Infinity, z: Infinity },
    max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const p of primitives) {
    const b = primitiveBounds(p);
    for (const axis of ["x", "y", "z"] as const) {
      if (b.min[axis] < min[axis]) min[axis] = b.min[axis];
      if (b.max[axis] > max[axis]) max[axis] = b.max[axis];
    }
  }
  return { min, max };
}
