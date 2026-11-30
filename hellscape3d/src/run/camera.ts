/**
 * Inquadratura della scena di corsa. In tutto il gioco la camera sta dietro
 * al giocatore (conversazione del 30 novembre), appena di lato perché il
 * corpo non copra il percorso davanti; il giocatore la fa girare attorno al
 * personaggio con le frecce o trascinando sulla scena (`Orbit`, `applyOrbit`),
 * e l'angolo scelto resta finché non lo cambia.
 *
 * Vincoli: il personaggio non scende sotto un'altezza minima sull'immagine;
 * con la domanda aperta la camera guarda il personaggio (`QUESTION_ZOOM`); l'inclinazione resta entro
 * `ORBIT_PITCH`, così la camera non passa sotto il percorso né sopra la verticale.
 */
type V3 = [number, number, number];

/**
 * Inquadratura di una stanza, rispetto al corridore all'origine che corre verso +X.
 * `yaw`: 0 di profilo (camera sul lato +Z), positivo ruotando verso il davanti,
 * negativo verso le spalle; `pitch`: positivo dall'alto, negativo dal basso.
 */
export interface RoomShot {
  yaw: number;
  pitch: number;
  distance: number;
  fov: number;
  /** Punto guardato davanti al corridore, lungo X. */
  lookAhead: number;
}

export interface CameraPose {
  position: V3;
  target: V3;
  fov: number;
}

/** Altezza del corridore e frazione minima dell'altezza dell'immagine che deve occupare (provvisoria). */
export const RUNNER_HEIGHT = 1.9;
export const MIN_SCREEN_FRACTION = 0.05;
/**
 * Con la domanda aperta la camera guarda il personaggio invece del percorso davanti a lui, da una distanza
 * ridotta di `QUESTION_ZOOM` rispetto al punto guardato: resta al centro dell'area libera sopra il pannello
 * anche negli schermi bassi, dove avvicinandosi finirebbe sotto il pannello.
 */
export const QUESTION_ZOOM = 0.8;

/** Inquadratura di tutte le stanze: dietro al giocatore, verso dove corre (e verso le porte del bivio). */
export const BEHIND: RoomShot = Object.freeze({ yaw: -80, pitch: 14, distance: 11, fov: 55, lookAhead: 4 });

/** Distanza massima perché il corridore occupi almeno MIN_SCREEN_FRACTION dell'altezza dell'immagine. */
export function maxDistance(fov: number): number {
  return RUNNER_HEIGHT / (2 * Math.tan(((fov / 2) * Math.PI) / 180) * MIN_SCREEN_FRACTION);
}

/** Inquadrature fisse, SOLO SVILUPPO (?camera=), le stesse del primo confronto. */
export const PRESETS: Readonly<Record<"laterale" | "angolata" | "trequarti" | "spalle", RoomShot>> = {
  laterale: { yaw: 0, pitch: 2, distance: 11, fov: 40, lookAhead: 1.5 },
  angolata: { yaw: 21, pitch: 8, distance: 10.5, fov: 40, lookAhead: 1.6 },
  trequarti: { yaw: 37, pitch: 18, distance: 11.5, fov: 46, lookAhead: 1.6 },
  spalle: { yaw: -79, pitch: 14, distance: 7, fov: 55, lookAhead: 6 },
};
export type PresetKind = keyof typeof PRESETS;

export function poseFor(shot: RoomShot, options: { question?: boolean } = {}): CameraPose {
  const distance = shot.distance * (options.question ? QUESTION_ZOOM : 1);
  const yaw = (shot.yaw * Math.PI) / 180,
    pitch = (shot.pitch * Math.PI) / 180;
  const target: V3 = [options.question ? 0 : shot.lookAhead, 1.2, 0];
  return {
    position: [target[0] + distance * Math.sin(yaw) * Math.cos(pitch), target[1] + distance * Math.sin(pitch), target[2] + distance * Math.cos(yaw) * Math.cos(pitch)],
    target,
    fov: shot.fov,
  };
}

/** Interpolazione fra due pose (cambi di inquadratura morbidi). */
/** Rotazione scelta dal giocatore attorno al personaggio, in gradi, sommata all'inquadratura della stanza. */
export interface Orbit {
  yaw: number;
  pitch: number;
}

/** Inclinazione della camera vista dal personaggio (gradi): appena sotto l'orizzonte (la camera resta sopra la passerella) e fino a quasi la verticale. */
export const ORBIT_PITCH = Object.freeze({ min: -3, max: 75 });
/** Centro della rotazione: il personaggio, all'altezza del petto. */
export const ORBIT_PIVOT: V3 = [0, 1.2, 0];

const elevationOf = (pose: CameraPose): number => {
  const [px, py, pz] = ORBIT_PIVOT;
  const dx = pose.position[0] - px,
    dy = pose.position[1] - py,
    dz = pose.position[2] - pz;
  return (Math.asin(dy / Math.hypot(dx, dy, dz)) * 180) / Math.PI;
};

/**
 * Posa girata attorno al personaggio: la camera ruota attorno a lui alla stessa distanza; il punto guardato
 * ruota con lei e, quando la camera sale o scende, si avvicina al personaggio, che resta così nell'inquadratura.
 */
export function applyOrbit(pose: CameraPose, orbit: Orbit): CameraPose {
  if (orbit.yaw === 0 && orbit.pitch === 0) return pose;
  const [px, py, pz] = ORBIT_PIVOT;
  const dx = pose.position[0] - px,
    dy = pose.position[1] - py,
    dz = pose.position[2] - pz;
  const r = Math.hypot(dx, dy, dz);
  const turn = (orbit.yaw * Math.PI) / 180;
  const yaw = Math.atan2(dx, dz) + turn;
  const base = elevationOf(pose);
  const elevation = Math.min(ORBIT_PITCH.max, Math.max(ORBIT_PITCH.min, base + orbit.pitch));
  const pitch = (elevation * Math.PI) / 180;
  // Punto guardato: ruotato con la camera attorno alla verticale del personaggio, e avvicinato a lui se la camera sale o scende.
  const tx = pose.target[0] - px,
    tz = pose.target[2] - pz;
  const k = 1 - Math.min(1, Math.abs(elevation - base) / 45);
  const target: V3 = [px + k * (tx * Math.cos(turn) + tz * Math.sin(turn)), py + k * (pose.target[1] - py), pz + k * (-tx * Math.sin(turn) + tz * Math.cos(turn))];
  return { ...pose, target, position: [px + r * Math.sin(yaw) * Math.cos(pitch), py + r * Math.sin(pitch), pz + r * Math.cos(yaw) * Math.cos(pitch)] };
}

/**
 * Posa nella stanza in pendenza (`tan`: pendenza della striscia): camera e punto guardato si alzano o si
 * abbassano come il percorso sotto di loro, così la camera alle spalle resta sopra la passerella anche in
 * discesa, dove altrimenti la passerella che sale verso di lei coprirebbe il personaggio.
 */
export function slopePose(pose: CameraPose, tan: number): CameraPose {
  if (tan === 0) return pose;
  const lift = (p: V3): V3 => [p[0], p[1] + p[0] * tan, p[2]];
  return { ...pose, position: lift(pose.position), target: lift(pose.target) };
}

/** Orbita limitata: l'inclinazione complessiva vista dal personaggio resta entro `ORBIT_PITCH`; l'angolo fra −180 e 180. */
export function clampOrbit(orbit: Orbit, pose: CameraPose): Orbit {
  const yaw = ((((orbit.yaw + 180) % 360) + 360) % 360) - 180;
  const base = elevationOf(pose);
  return { yaw, pitch: Math.min(ORBIT_PITCH.max - base, Math.max(ORBIT_PITCH.min - base, orbit.pitch)) };
}

export function blendPose(a: CameraPose, b: CameraPose, t: number): CameraPose {
  const u = t * t * (3 - 2 * t);
  const mix = (p: V3, q: V3): V3 => [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u];
  return { position: mix(a.position, b.position), target: mix(a.target, b.target), fov: a.fov + (b.fov - a.fov) * u };
}
