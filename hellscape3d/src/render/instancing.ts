/**
 * Primitive del kit trasformate in mesh istanziate, una per forma e materiale:
 * condiviso dal renderer della città e dalla scena di corsa.
 */
import * as THREE from "three";
import type { KitMaterial, KitShape, Primitive } from "../kit/kit.ts";

export interface KitMeshes {
  geometries: Readonly<Record<KitShape, THREE.BufferGeometry>>;
  materials: Readonly<Record<KitMaterial, THREE.Material>>;
}

/**
 * Geometrie unitarie e materiali del kit, con tinte NEUTRE in attesa della
 * direzione artistica: un solo punto per città, scena di corsa e catalogo.
 * Le forme rispettano le convenzioni di `KitShape` (kit/kit.ts).
 */
export function createKit(): KitMeshes & { dispose(): void } {
  const dome = new THREE.SphereGeometry(0.5, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 2, 1);
  const geometries: Record<KitShape, THREE.BufferGeometry> = {
    box: new THREE.BoxGeometry(1, 1, 1),
    cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
    dome,
    ring: new THREE.TorusGeometry(0.44, 0.06, 6, 24),
    rod: new THREE.CylinderGeometry(0.5, 0.5, 1, 6),
  };
  const materials: Record<KitMaterial, THREE.Material> = {
    concrete: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.04 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x70757d, roughness: 0.45, metalness: 0.6 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x2f3136, roughness: 0.9, metalness: 0.1 }),
    // Tubi al neon: luce fredda, superficie luminosa senza luci vere (costose); l'atmosfera luminosa arriverà con la taratura.
    glow: new THREE.MeshStandardMaterial({ color: 0xeef9ff, emissive: 0xc8ecff, emissiveIntensity: 2.4, roughness: 0.3 }),
    // Sagome lontane: colore piatto per istanza, solo nebbia.
    far: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  };
  return {
    geometries,
    materials,
    dispose: () => {
      for (const g of Object.values(geometries)) g.dispose();
      for (const m of Object.values(materials)) m.dispose();
    },
  };
}

/** Mesh istanziata di primitive della stessa forma; il colore per istanza vale per il calcestruzzo. */
export function instancedMesh(primitives: readonly Primitive[], geometry: THREE.BufferGeometry, material: THREE.Material, tinted: boolean): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, primitives.length);
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3(),
    scale = new THREE.Vector3(),
    quaternion = new THREE.Quaternion(),
    euler = new THREE.Euler(),
    color = new THREE.Color();
  primitives.forEach((p, i) => {
    quaternion.setFromEuler(euler.set(p.rotation.x, p.rotation.y, p.rotation.z));
    mesh.setMatrixAt(i, matrix.compose(position.set(p.position.x, p.position.y, p.position.z), quaternion, scale.set(p.scale.x, p.scale.y, p.scale.z)));
    if (tinted) mesh.setColorAt(i, color.setHex(p.color));
  });
  return mesh;
}

/** Raggruppa per forma e materiale e crea una mesh per gruppo. */
export function kitMeshes(primitives: readonly Primitive[], kit: KitMeshes): THREE.InstancedMesh[] {
  const groups = new Map<string, Primitive[]>();
  for (const p of primitives) {
    const key = `${p.shape}|${p.material}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(p);
  }
  return [...groups].map(([key, group]) => {
    // Dalle più vicine alla camera (che sta dal lato +Z) alle più lontane: il test di
    // profondità evita di ombreggiare di nuovo i pixel già coperti.
    group.sort((a, b) => b.position.z - a.position.z);
    const [shape, material] = key.split("|") as [Primitive["shape"], Primitive["material"]];
    const mesh = instancedMesh(group, kit.geometries[shape], kit.materials[material], material === "concrete" || material === "far");
    // Le sagome lontane dopo il resto: dove la megastruttura le copre non si disegnano.
    if (material === "far") mesh.renderOrder = 1;
    return mesh;
  });
}
