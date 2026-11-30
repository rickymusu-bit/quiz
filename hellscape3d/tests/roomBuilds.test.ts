import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCityLayout } from "../src/layout/layout.ts";
import { RoomBuilds, upcomingRooms, type RoomWorker } from "../src/run/roomBuilds.ts";
import { roomOf, type Room } from "../src/run/rooms.ts";
import { buildRoom, type RoomBuild } from "../src/run/strip.ts";
import { newGame } from "./helpers.ts";

/** Worker simulato: compone come quello vero, un messaggio alla volta, quando lo si fa avanzare. */
class FakeWorker implements RoomWorker {
  onmessage: RoomWorker["onmessage"] = null;
  onerror: RoomWorker["onerror"] = null;
  readonly received: string[] = [];
  private pending: { seed: string; room: Room } | null = null;
  postMessage(message: { seed: string; room: Room }): void {
    assert.equal(this.pending, null, "più di una stanza alla volta nel worker");
    this.received.push(message.room.key);
    this.pending = structuredClone(message);
  }
  /** Completa la stanza in corso; false se non ce n'è. */
  step(): boolean {
    if (!this.pending) return false;
    const { seed, room } = this.pending;
    this.pending = null;
    this.onmessage!({ data: structuredClone({ key: room.key, build: buildRoom(seed, room) }) } as MessageEvent<{ key: string; build: RoomBuild }>);
    return true;
  }
}

test("stanze in anticipo: prima quelle del prossimo lancio, poi quella del giocatore successivo", () => {
  const { game } = newGame("anticipo-1");
  const layout = buildCityLayout(game.map);
  const state = game.state;
  const rooms = upcomingRooms(game.map, layout, state);
  const active = state.players[state.activeIndex]!;
  const next = state.players[(state.activeIndex + 1) % state.players.length]!;
  // Le prime sono raggiungibili dal giocatore di turno; in fondo la stanza del giocatore successivo.
  const reachable = new Set<string>();
  let frontier = [active.cellId];
  for (let i = 0; i < game.map.config.dieFaces; i++) {
    frontier = frontier.flatMap((id) => game.map.cells[id]!.next);
    frontier.forEach((id) => reachable.add(id));
  }
  const ahead = rooms.filter((r) => !r.key.startsWith("bivio:") && r.key !== next.cellId);
  assert.ok(ahead.length > 0 && ahead.every((r) => reachable.has(r.key)), "stanze fuori dalla portata del lancio");
  assert.ok(rooms.some((r) => r.key === roomOf(game.map, layout, next.cellId).key), "manca la stanza del giocatore successivo");
  assert.ok(rooms.findIndex((r) => r.key === next.cellId) > rooms.findIndex((r) => r.key === ahead[0]!.key));
});

test("stanze in anticipo: composte nel worker una alla volta, uguali a quelle composte sul posto; senza worker si compongono quando servono", () => {
  const { game } = newGame("anticipo-2");
  const layout = buildCityLayout(game.map);
  const rooms = upcomingRooms(game.map, layout, game.state).slice(0, 4);
  const worker = new FakeWorker();
  const builds = new RoomBuilds(game.map.seed, worker);
  builds.prefetch([...rooms, rooms[0]!]);
  assert.deepEqual(builds.pending(), [...new Set(rooms.map((r) => r.key))]);
  while (worker.step());
  assert.deepEqual(worker.received, [...new Set(rooms.map((r) => r.key))]);
  for (const room of rooms) assert.deepEqual(builds.get(room), buildRoom(game.map.seed, room));
  assert.equal(builds.counts.synchronous, 0);
  assert.equal(builds.counts.prefetched, new Set(rooms.map((r) => r.key)).size);
  // Una nuova richiesta sostituisce la precedente e salta le stanze pronte.
  const later = upcomingRooms(game.map, layout, game.state).slice(4, 6);
  builds.prefetch([rooms[0]!, ...later]);
  assert.deepEqual(builds.pending(), later.map((r) => r.key));
  // Errore del worker: si compone sul posto.
  worker.onerror!(new Error("prova"));
  const room = later[1]!;
  assert.deepEqual(builds.get(room), buildRoom(game.map.seed, room));
  assert.ok(builds.counts.synchronous >= 1);
  assert.deepEqual(builds.pending(), []);
  const plain = new RoomBuilds(game.map.seed, null);
  plain.prefetch(rooms);
  assert.deepEqual(plain.pending(), []);
  plain.get(rooms[0]!);
  assert.equal(plain.counts.synchronous, 1);
});
