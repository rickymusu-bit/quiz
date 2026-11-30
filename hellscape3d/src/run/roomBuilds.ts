/**
 * Stanze composte della scena di corsa, preparate in anticipo.
 *
 * Comporre una stanza (run/composition.ts) richiede decine di millisecondi, a
 * volte più di cento: fatto all'ingresso nella stanza, produrrebbe uno scatto.
 * Le stanze che serviranno presto si compongono quindi in un worker
 * (run/roomWorker.ts), una alla volta e nell'ordine chiesto, mentre il gioco
 * continua. Se una stanza serve prima che il worker l'abbia pronta, si
 * compone subito sul thread principale, come prima: il risultato è lo stesso,
 * perché la composizione è deterministica.
 */
import type { CityLayout } from "../layout/types.ts";
import type { GameState } from "../logic/state.ts";
import type { CityMap } from "../logic/types.ts";
import { junctionRoomOf, roomOf, type Room } from "./rooms.ts";
import { buildRoom, type RoomBuild } from "./strip.ts";

/** Il minimo che serve del worker: si può sostituire nei test. */
export interface RoomWorker {
  onmessage: ((e: MessageEvent<{ key: string; build: RoomBuild }>) => void) | null;
  onerror: ((e: unknown) => void) | null;
  postMessage(message: { seed: string; room: Room }): void;
}

export class RoomBuilds {
  private readonly seed: string;
  private readonly builds = new Map<string, RoomBuild>();
  private worker: RoomWorker | null;
  private queue: Room[] = [];
  private inFlight: string | null = null;
  /** Stanze composte nel worker e sul thread principale. */
  readonly counts = { prefetched: 0, synchronous: 0 };

  constructor(seed: string, worker: RoomWorker | null) {
    this.seed = seed;
    this.worker = worker;
    if (!worker) return;
    worker.onmessage = (e) => {
      if (!this.builds.has(e.data.key)) {
        this.builds.set(e.data.key, e.data.build);
        this.counts.prefetched++;
      }
      this.inFlight = null;
      this.pump();
    };
    // Senza worker (non disponibile o in errore) si compone tutto quando serve.
    worker.onerror = () => {
      this.worker = null;
      this.inFlight = null;
      this.queue = [];
    };
  }

  /** La stanza composta: già pronta, o composta adesso. */
  get(room: Room): RoomBuild {
    let build = this.builds.get(room.key);
    if (!build) {
      this.builds.set(room.key, (build = buildRoom(this.seed, room)));
      this.counts.synchronous++;
    }
    return build;
  }

  has(key: string): boolean {
    return this.builds.has(key);
  }

  /** Stanze da preparare, dalla più urgente; sostituisce la richiesta precedente. */
  prefetch(rooms: readonly Room[]): void {
    if (!this.worker) return;
    const seen = new Set<string>();
    this.queue = rooms.filter((r) => !this.builds.has(r.key) && !seen.has(r.key) && seen.add(r.key));
    this.pump();
  }

  /** Chiavi delle stanze ancora da preparare. */
  pending(): string[] {
    return [...(this.inFlight ? [this.inFlight] : []), ...this.queue.map((r) => r.key).filter((k) => k !== this.inFlight)];
  }

  private pump(): void {
    if (!this.worker || this.inFlight) return;
    let next = this.queue.shift();
    while (next && this.builds.has(next.key)) next = this.queue.shift();
    if (!next) return;
    this.inFlight = next.key;
    this.worker.postMessage({ seed: this.seed, room: next });
  }
}

/**
 * Stanze che serviranno presto, dalla più urgente: quelle che il giocatore di
 * turno può attraversare con il prossimo lancio (bivi compresi), poi quella del
 * giocatore successivo e quelle degli altri. Solo per preparare la grafica:
 * non arriva all'interfaccia.
 */
export function upcomingRooms(map: CityMap, layout: CityLayout, state: GameState): Room[] {
  const rooms: Room[] = [];
  const players = state.players.filter((p) => !p.escaped);
  const active = state.players[state.activeIndex];
  if (active && !active.escaped) {
    let frontier = [active.cellId];
    const seen = new Set(frontier);
    for (let step = 0; step < map.config.dieFaces && frontier.length > 0; step++) {
      const next: string[] = [];
      for (const id of frontier) {
        const cell = map.cells[id]!;
        if (cell.next.length >= 2) rooms.push(junctionRoomOf(map, id));
        for (const to of cell.next)
          if (!seen.has(to)) {
            seen.add(to);
            next.push(to);
            rooms.push(roomOf(map, layout, to));
          }
      }
      frontier = next;
    }
  }
  const order = state.players.map((_, i) => state.players[(state.activeIndex + 1 + i) % state.players.length]!);
  for (const p of order) if (players.includes(p)) rooms.push(roomOf(map, layout, p.cellId));
  return rooms;
}
