/**
 * Trasformazioni rigide dei pezzi del kit: rotazione (quaternione) e
 * traslazione applicate a primitive e agganci. Puro, senza Three.js, con le
 * stesse convenzioni (angoli di Eulero in ordine XYZ); un test lo confronta
 * con three.js.
 */
import type { Vec3 } from "../layout/types.ts";
import type { Primitive } from "./kit.ts";
import type { Connector } from "./pieces.ts";

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const IDENTITY: Quat = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });

export function quatFromEuler(e: Vec3): Quat {
  const c1 = Math.cos(e.x / 2),
    c2 = Math.cos(e.y / 2),
    c3 = Math.cos(e.z / 2),
    s1 = Math.sin(e.x / 2),
    s2 = Math.sin(e.y / 2),
    s3 = Math.sin(e.z / 2);
  return {
    x: s1 * c2 * c3 + c1 * s2 * s3,
    y: c1 * s2 * c3 - s1 * c2 * s3,
    z: c1 * c2 * s3 + s1 * s2 * c3,
    w: c1 * c2 * c3 - s1 * s2 * s3,
  };
}

export function eulerFromQuat(q: Quat): Vec3 {
  const { x, y, z, w } = q;
  const m11 = 1 - 2 * (y * y + z * z),
    m12 = 2 * (x * y - w * z),
    m13 = 2 * (x * z + w * y),
    m22 = 1 - 2 * (x * x + z * z),
    m23 = 2 * (y * z - w * x),
    m32 = 2 * (y * z + w * x),
    m33 = 1 - 2 * (x * x + y * y);
  const ey = Math.asin(Math.max(-1, Math.min(1, m13)));
  return Math.abs(m13) < 0.9999999 ? { x: Math.atan2(-m23, m33), y: ey, z: Math.atan2(-m12, m11) } : { x: Math.atan2(m32, m22), y: ey, z: 0 };
}

/** Prodotto a·b: prima b, poi a. */
export function multiply(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

export function rotate(q: Quat, v: Vec3): Vec3 {
  // v' = q v q*
  const ix = q.w * v.x + q.y * v.z - q.z * v.y,
    iy = q.w * v.y + q.z * v.x - q.x * v.z,
    iz = q.w * v.z + q.x * v.y - q.y * v.x,
    iw = -q.x * v.x - q.y * v.y - q.z * v.z;
  return {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x,
  };
}

/**
 * Le 24 rotazioni che portano gli assi su assi (multipli di 90°), ordinate in
 * modo stabile: la prima è l'identità.
 */
export const AXIS_ROTATIONS: readonly Quat[] = (() => {
  const h = Math.SQRT1_2;
  const steps: Quat[] = [
    { x: h, y: 0, z: 0, w: h },
    { x: 0, y: h, z: 0, w: h },
    { x: 0, y: 0, z: h, w: h },
  ];
  const key = (q: Quat): string => {
    // q e -q sono la stessa rotazione: si normalizza il segno.
    const s = q.w < -1e-9 || (Math.abs(q.w) < 1e-9 && (q.x < -1e-9 || (Math.abs(q.x) < 1e-9 && (q.y < -1e-9 || (Math.abs(q.y) < 1e-9 && q.z < 0))))) ? -1 : 1;
    return [q.x, q.y, q.z, q.w].map((c) => Math.round(c * s * 1000)).join();
  };
  const found = new Map<string, Quat>([[key(IDENTITY), IDENTITY]]);
  const queue: Quat[] = [IDENTITY];
  while (queue.length > 0) {
    const q = queue.shift()!;
    for (const s of steps) {
      const n = multiply(s, q);
      const k = key(n);
      if (!found.has(k)) {
        found.set(k, n);
        queue.push(n);
      }
    }
  }
  return [...found.values()];
})();

/** Primitiva ruotata di `q` attorno all'origine e poi traslata di `t`. */
export function transformPrimitive(p: Primitive, q: Quat, t: Vec3): Primitive {
  const r = rotate(q, p.position);
  return {
    ...p,
    position: { x: r.x + t.x, y: r.y + t.y, z: r.z + t.z },
    rotation: eulerFromQuat(multiply(q, quatFromEuler(p.rotation))),
  };
}

export function transformConnector(c: Connector, q: Quat, t: Vec3): Connector {
  const r = rotate(q, c.position);
  const d = rotate(q, c.direction);
  // Le direzioni restano su un asse: si arrotondano gli errori numerici.
  return { position: { x: r.x + t.x, y: r.y + t.y, z: r.z + t.z }, direction: { x: Math.round(d.x), y: Math.round(d.y), z: Math.round(d.z) } };
}
