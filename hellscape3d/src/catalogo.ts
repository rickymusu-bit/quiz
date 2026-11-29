/**
 * Catalogo dei pezzi della megastruttura (SOLO SVILUPPO, catalogo.html): per
 * giudicare forme, proporzioni e varianti prima di vederli composti nelle
 * stanze. Ogni pezzo ha accanto un corridore alto 1,9 per la scala.
 *
 * Senza parametri: tutti i pezzi in griglia, una variante ciascuno.
 * ?pezzo=ID (o i tasti ← →): un pezzo in quattro varianti.
 * ?t=S (SOLO TEST): istante fisso della rotazione; ?motion=reduced: pezzi fermi.
 */
import * as THREE from "three";
import { boundsOf } from "./kit/bounds.ts";
import { buildPiece, PIECE_IDS, PIECES, type PieceId } from "./kit/pieces.ts";
import { rngFromSeed } from "./logic/rng.ts";
import { createKit, kitMeshes } from "./render/instancing.ts";

const params = new URLSearchParams(location.search);
const fixedTime = params.has("t") ? Number(params.get("t")) : null;
const still = fixedTime !== null || params.get("motion") === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches;
const requested = params.get("pezzo") as PieceId | null;
let focus: PieceId | null = requested && requested in PIECES ? requested : null;

const canvas = document.querySelector<HTMLCanvasElement>("#scene")!;
const labels = document.querySelector<HTMLElement>("#labels")!;
const help = document.querySelector<HTMLElement>("#catalog-help")!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const scene = new THREE.Scene();
// Sfondo più chiaro del gioco: nel catalogo conta leggere le forme, anche quelle d'acciaio scuro.
scene.background = new THREE.Color(0x4a4e57);
scene.add(new THREE.HemisphereLight(0xc8d0dc, 0x3a3028, 1.8));
const sun = new THREE.DirectionalLight(0xffe2c0, 2.0);
sun.position.set(-40, 90, 60);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 2000);
const kit = createKit();
const world = new THREE.Group();
scene.add(world);

interface Shown {
  id: PieceId;
  variant: number;
  group: THREE.Group;
  primitives: number;
  size: THREE.Vector3;
  label: HTMLElement;
}
let shown: Shown[] = [];

function runner(): THREE.Group {
  const material = new THREE.MeshStandardMaterial({ color: 0xd04a35, roughness: 0.6 });
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.3, 0.35), material);
  body.position.y = 0.65 + 0.3;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), material);
  head.position.y = 1.7;
  group.add(body, head);
  return group;
}

function layout(): void {
  for (const s of shown) {
    world.remove(s.group);
    s.group.traverse((o) => o instanceof THREE.InstancedMesh && o.dispose());
    s.label.remove();
  }
  shown = [];
  const items = focus ? [0, 1, 2, 3].map((variant) => ({ id: focus!, variant })) : PIECE_IDS.map((id) => ({ id, variant: 0 }));
  const columns = focus ? 4 : 5;
  const built = items.map(({ id, variant }) => {
    const piece = buildPiece(id, rngFromSeed("catalogo", `${id}:${variant}`));
    const b = boundsOf(piece.primitives);
    const size = new THREE.Vector3(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
    const centre = new THREE.Vector3((b.min.x + b.max.x) / 2, 0, (b.min.z + b.max.z) / 2);
    const group = new THREE.Group();
    const inner = new THREE.Group();
    inner.position.set(-centre.x, -b.min.y, -centre.z);
    for (const mesh of kitMeshes(piece.primitives, kit)) inner.add(mesh);
    group.add(inner);
    const figure = runner();
    figure.position.set(Math.max(size.x, size.z) / 2 + 1.5, 0, 0);
    group.add(figure);
    return { id, variant, group, primitives: piece.primitives.length, size, footprint: Math.max(size.x, size.z) + 5 };
  });
  // Righe di `columns` pezzi; ogni pezzo occupa quanto il suo ingombro (in pianta, con la rotazione).
  let z = 0;
  for (let start = 0; start < built.length; start += columns) {
    const row = built.slice(start, start + columns);
    const depth = Math.max(...row.map((item) => item.footprint));
    let x = 0;
    for (const item of row) {
      item.group.position.set(x + item.footprint / 2, 0, z + depth / 2);
      x += item.footprint;
    }
    for (const item of row) item.group.position.x -= x / 2;
    z += depth;
  }
  for (const item of built) item.group.position.z -= z / 2;
  built.forEach((item) => {
    world.add(item.group);
    const label = document.createElement("span");
    label.className = "catalog-label";
    label.textContent = focus ? `${PIECES[item.id].name} · variante ${item.variant + 1}` : PIECES[item.id].name;
    labels.append(label);
    shown.push({ ...item, label });
  });
  frame3d();
  help.textContent = focus ? `${PIECES[focus].name}: ← → altro pezzo, Esc tutti i pezzi` : "Tutti i pezzi: ← → un pezzo alla volta in quattro varianti";
  Object.assign(window, {
    __catalogo: {
      ready: true,
      mode: focus ? "pezzo" : "tutti",
      pieces: shown.map((s) => ({ id: s.id, variant: s.variant, primitives: s.primitives, size: s.size.toArray() })),
    },
  });
}

/** Camera a tre quarti che inquadra esattamente l'ingombro dei pezzi mostrati (anche ruotando). */
function frame3d(): void {
  const box = new THREE.Box3();
  for (const s of shown) {
    const r = Math.max(s.size.x, s.size.z) / 2;
    box.expandByPoint(new THREE.Vector3(s.group.position.x - r, 0, s.group.position.z - r));
    box.expandByPoint(new THREE.Vector3(s.group.position.x + r, s.size.y, s.group.position.z + r));
  }
  const centre = box.getCenter(new THREE.Vector3()),
    size = box.getSize(new THREE.Vector3());
  const direction = new THREE.Vector3(0.12, 0.45, 1).normalize();
  const vfov = THREE.MathUtils.degToRad(camera.fov) / 2;
  const hfov = Math.atan(Math.tan(vfov) * camera.aspect);
  const distance = Math.max(size.x / 2 / Math.tan(hfov), Math.hypot(size.y, size.z) / 2 / Math.tan(vfov)) * 1.08 + size.z / 2;
  camera.position.copy(centre).addScaledVector(direction, distance);
  camera.lookAt(centre);
  camera.far = distance * 4;
  camera.updateProjectionMatrix();
}

function resize(): void {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (shown.length > 0) frame3d();
}

let elapsed = 0,
  last = performance.now();
function frame(now: number): void {
  elapsed += (now - last) / 1000;
  last = now;
  if (canvas.width !== Math.round(canvas.clientWidth * renderer.getPixelRatio())) resize();
  const t = fixedTime ?? (still ? 0 : elapsed);
  const v = new THREE.Vector3();
  for (const s of shown) s.group.rotation.y = (t / 20) * Math.PI * 2;
  scene.updateMatrixWorld();
  for (const s of shown) {
    v.set(0, s.size.y + 1.5, 0).applyMatrix4(s.group.matrixWorld).project(camera);
    s.label.style.transform = `translate(${((v.x + 1) / 2) * canvas.clientWidth}px, ${((1 - v.y) / 2) * canvas.clientHeight}px) translate(-50%, -100%)`;
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

window.addEventListener("keydown", (event) => {
  if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
    const index = focus ? PIECE_IDS.indexOf(focus) : -1;
    const step = event.key === "ArrowRight" ? 1 : -1;
    focus = PIECE_IDS[(index + step + PIECE_IDS.length) % PIECE_IDS.length]!;
    layout();
  } else if (event.key === "Escape" && focus) {
    focus = null;
    layout();
  }
});

const style = document.createElement("style");
style.textContent = `
html, body { margin: 0; height: 100%; background: #4a4e57; color: #ececec; font-family: system-ui, sans-serif; overflow: hidden; }
#scene { display: block; width: 100%; height: 100%; }
#labels { position: fixed; inset: 0; pointer-events: none; }
.catalog-label { position: absolute; left: 0; top: 0; font-size: 13px; padding: 2px 8px; border-radius: 4px; background: rgb(10 10 12 / 0.7); white-space: nowrap; }
#catalog-help { position: fixed; left: 12px; bottom: 8px; margin: 0; font-size: 13px; color: #b9b9c0; }
`;
document.head.append(style);
resize();
layout();
requestAnimationFrame(frame);
