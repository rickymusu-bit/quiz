/**
 * Worker che compone le stanze della scena di corsa (run/strip.ts) fuori dal
 * thread principale: la composizione è puro calcolo, senza Three.js, e può
 * durare più di un fotogramma. Vedi run/roomBuilds.ts.
 */
import type { Room } from "./rooms.ts";
import { buildRoom } from "./strip.ts";

const scope = globalThis as unknown as { onmessage: ((e: MessageEvent<{ seed: string; room: Room }>) => void) | null; postMessage(message: unknown): void };
scope.onmessage = (e) => {
  const { seed, room } = e.data;
  scope.postMessage({ key: room.key, build: buildRoom(seed, room) });
};
