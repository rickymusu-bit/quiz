import assert from "node:assert/strict";
import * as THREE from "three";
import { test } from "node:test";
import { applyAction, type Game, type GameEvent, type GameState } from "../src/logic/index.ts";
import { BAFOMETTO_LINES } from "../src/bafometto.ts";
import { buildCityLayout } from "../src/layout/layout.ts";
import { maxDistance, MIN_SCREEN_FRACTION, poseFor, RUNNER_HEIGHT } from "../src/run/camera.ts";
import { junctionRoomOf, roomOf, slopeOf, type Room } from "../src/run/rooms.ts";
import { RUN_TIMING, RunDirector, type RunFrame } from "../src/run/runDirector.ts";
import { STRIDE } from "../src/run/runScene.ts";
import { primitiveBounds, type Bounds } from "../src/kit/bounds.ts";
import { trianglesOf } from "../src/kit/kit.ts";
import { ACCESSORY_SHARE, COMPOSITION, isStructure } from "../src/run/composition.ts";
import { buildRoom, FAR, STRIP } from "../src/run/strip.ts";
import { eyeOf, project, RoomView, VIEW } from "../src/run/view.ts";

/**
 * Quota minima dell'inquadratura coperta in ogni stanza ripetuta, e in mediana per tipo (run/view.ts). Il minimo
 * è basso per i ponti di reticoli: si vede attraverso le maglie, e la griglia lo conta come sfondo.
 */
const MIN_COVERAGE = 0.4,
  MEDIAN_COVERAGE = 0.7;
import { autoAction, newGame } from "./helpers.ts";

function city(seed: string) {
  const { game } = newGame(seed);
  return { game, layout: buildCityLayout(game.map) };
}

test("stanze: una per casella, deterministiche, tipi e pendenze dalla città generata", () => {
  const kinds = new Set<string>(),
    slopes = new Set<string>();
  for (const seed of ["stanze-1", "stanze-2", "stanze-3"]) {
    const { game, layout } = city(seed);
    for (const cell of Object.values(game.map.cells)) {
      const room = roomOf(game.map, layout, cell.id);
      assert.deepEqual(roomOf(game.map, layout, cell.id), room);
      assert.equal(room.key, cell.id);
      if (cell.kind === "start") assert.equal(room.kind, "partenza");
      else if (cell.kind === "exit") assert.equal(room.kind, "uscita");
      else assert.ok(["corridoio", "sala", "ponte", "pozzo"].includes(room.kind));
      const next = cell.next.length === 1 ? layout.positions[cell.next[0]!]!.y - layout.positions[cell.id]!.y : 0;
      assert.equal(room.slope, next > 0.3 ? "salita" : next < -0.3 ? "discesa" : "piano");
      kinds.add(room.kind);
      slopes.add(slopeOf(game.map, layout, cell.id));
    }
    for (const cellId of Object.keys(game.map.options)) {
      const junction = junctionRoomOf(game.map, cellId);
      assert.equal(junction.kind, "bivio");
      assert.equal(junction.doors, game.map.cells[cellId]!.next.length);
    }
  }
  assert.deepEqual([...slopes].sort(), ["discesa", "piano", "salita"]);
  assert.equal(kinds.size, 6, `tipi generati: ${[...kinds].join(", ")}`);
});

test("geometria delle stanze: periodica per le ripetute, con porte per bivio e uscita", () => {
  const { game, layout } = city("stanze-4");
  for (const cell of Object.values(game.map.cells)) {
    const room = roomOf(game.map, layout, cell.id);
    const build = buildRoom(game.map.seed, room);
    assert.deepEqual(buildRoom(game.map.seed, room), build);
    if (room.kind === "uscita") {
      assert.ok(!build.periodic);
      assert.equal(build.doors.length, 1);
      continue;
    }
    assert.ok(build.periodic);
    // Percorso: ogni primitiva nel periodo. I pezzi della megastruttura si riportano nel periodo in blocco, secondo il loro
    // centro (composition.ts): qualche primitiva può sporgere oltre il bordo, e le copie della striscia la ripetono.
    for (const p of build.primitives.filter((q) => !q.ref.key.startsWith("pezzo:"))) assert.ok(p.position.x >= 0 && p.position.x < STRIP.period, "centro fuori dal periodo");
    // Passerella continua, inclinata come la stanza.
    const deck = build.primitives.filter((p) => p.ref.kind === "walkway" && p.material === "concrete");
    assert.equal(deck.length, STRIP.period / STRIP.module);
    for (const p of deck) assert.ok(Math.abs(p.rotation.z - build.angle) < 1e-12);
    assert.equal(Math.sign(build.angle), room.slope === "salita" ? 1 : room.slope === "discesa" ? -1 : 0);
  }
  for (const cellId of Object.keys(game.map.options)) {
    const build = buildRoom(game.map.seed, junctionRoomOf(game.map, cellId));
    assert.ok(!build.periodic);
    assert.equal(build.doors.length, game.map.cells[cellId]!.next.length);
    assert.ok(build.doors.every((d) => d.x === STRIP.wall));
    assert.equal(new Set(build.doors.map((d) => d.z)).size, build.doors.length, "porte sovrapposte");
  }
  assert.ok(Number.isInteger(STRIP.period / STRIDE), "il passo divide il periodo");
});

test("inquadratura scelta con la stanza: deterministica, per tipo, dal lato del percorso, personaggio visibile", () => {
  const byKind = new Map<string, Room[]>();
  for (const seed of ["inquadrature-1", "inquadrature-2", "inquadrature-3", "inquadrature-4"]) {
    const { game, layout } = city(seed);
    const rooms = [...Object.keys(game.map.cells).map((id) => roomOf(game.map, layout, id)), ...Object.keys(game.map.options).map((id) => junctionRoomOf(game.map, id))];
    for (const r of rooms) {
      (byKind.get(r.kind) ?? byKind.set(r.kind, []).get(r.kind)!).push(r);
      const pose = poseFor(r.shot);
      const d = Math.hypot(pose.position[0] - pose.target[0], pose.position[1] - pose.target[1], pose.position[2] - pose.target[2]);
      // Altezza minima del personaggio sull'immagine.
      const fraction = RUNNER_HEIGHT / (2 * d * Math.tan(((r.shot.fov / 2) * Math.PI) / 180));
      assert.ok(fraction >= MIN_SCREEN_FRACTION - 1e-9, `${r.kind}: personaggio al ${(100 * fraction).toFixed(1)}%`);
      assert.ok(d <= maxDistance(r.shot.fov) + 1e-9);
      // Lato fisso: la camera resta dal lato +Z del percorso.
      assert.ok(pose.position[2] >= 0, `${r.kind}: camera dall'altra parte del percorso`);
      // Il personaggio, dai piedi alla testa, sta dentro l'inquadratura e lontano dalla camera, anche con la domanda aperta.
      // Nella stanza del bivio non ci sono domande: ci si passa solo durante l'avanzamento.
      for (const question of r.kind === "bivio" ? [false] : [false, true]) {
        const p = poseFor(r.shot, { question });
        const camera = new THREE.PerspectiveCamera(p.fov, 16 / 9, 0.3, 400);
        camera.position.set(...p.position);
        camera.lookAt(...p.target);
        camera.updateMatrixWorld();
        for (const y of [0, 1.0, 1.9]) {
          const v = new THREE.Vector3(0, y, 0).project(camera);
          assert.ok(Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95 && v.z < 1, `${r.kind}: personaggio fuori dall'inquadratura (${v.x.toFixed(2)}, ${v.y.toFixed(2)})`);
        }
        assert.ok(Math.hypot(...p.position.map((c, i) => c - [0, 1, 0][i]!)) > 5, `${r.kind}: camera addosso al personaggio`);
        // Bivio: le porte, con i loro numeri, restano nell'inquadratura.
        if (r.kind === "bivio") {
          for (const door of buildRoom("inquadrature", r).doors) {
            const v = new THREE.Vector3(door.x, 3.8, door.z).project(camera);
            assert.ok(Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95 && v.z < 1, `bivio: porta fuori dall'inquadratura (${v.x.toFixed(2)}, ${v.y.toFixed(2)})`);
          }
        }
      }
      // Con la domanda aperta si avvicina.
      const near = poseFor(r.shot, { question: true });
      assert.ok(Math.hypot(near.position[0] - near.target[0], near.position[1] - near.target[1], near.position[2] - near.target[2]) < d);
    }
  }
  // Bivio sempre alle spalle, verso le porte; nelle altre stanze di lato o di tre quarti.
  for (const r of byKind.get("bivio")!) assert.ok(r.shot.yaw < -60 && r.shot.lookAhead > 3);
  for (const [kind, rooms] of byKind) if (kind !== "bivio") assert.ok(rooms.every((r) => r.shot.yaw >= 0 && r.shot.yaw <= 45), kind);
  // L'inquadratura dipende dalla stanza, non dalla pendenza: stanze dello stesso tipo variano.
  const corridors = byKind.get("corridoio") ?? [];
  assert.ok(new Set(corridors.map((r) => r.shot.yaw.toFixed(2))).size > 1, "nessuna variazione fra stanze dello stesso tipo");
  assert.equal(MIN_SCREEN_FRACTION, 0.05);
});

/** Partita automatica con la regia della corsa: ogni fotogramma registrato. */
function play(game: Game, layout: ReturnType<typeof buildCityLayout>, actions: number, reducedMotion = false) {
  const director = new RunDirector(game.map, layout, game.state, { reducedMotion });
  let state: GameState = game.state;
  const log: { before: GameState; after: GameState; events: GameEvent[]; frames: RunFrame[] }[] = [];
  for (let i = 0; i < actions && state.phase !== "ended"; i++) {
    // Una risposta su tre errata: si esercitano anche i turni senza movimento.
    const action = state.phase === "question" && i % 3 === 0 ? ({ type: "answer", outcome: "wrong" } as const) : autoAction(game, state, i % 2 ? "piu-breve" : "piu-lungo");
    const result = applyAction(game.map, state, action);
    director.enqueue(result.events, result.state);
    const frames: RunFrame[] = [];
    for (let guard = 0; director.busy || guard === 0; guard++) {
      assert.ok(guard < 5000, "regia senza fine");
      frames.push(director.update(1 / 30));
    }
    log.push({ before: state, after: result.state, events: result.events, frames });
    state = result.state;
  }
  return { log, state };
}

test("regia della corsa: uscita dalla stanza, bivi, eventi e cambio di stanza solo se serve", () => {
  let forks = 0,
    events = 0,
    sameRoom = 0,
    hiddenArrivals = 0;
  for (const seed of ["regia-corsa-1", "regia-corsa-2", "regia-corsa-3"]) {
    const { game, layout } = city(seed);
    const { log, state } = play(game, layout, 400);
    assert.equal(state.phase, "ended");
    for (const { before, after, events: ev, frames } of log) {
      const last = frames.at(-1)!;
      // A regia ferma la scena è nella stanza del giocatore di turno, con chi vi si trova.
      const active = after.players[after.activeIndex]!;
      if (after.phase !== "ended") {
        if (after.phase === "fork") assert.equal(last.room.key, `bivio:${active.cellId}`, "scelta fuori dalla stanza del bivio");
        else assert.equal(last.room.key, active.cellId, "scena fuori dalla stanza del giocatore di turno");
        assert.equal(last.activePlayerId, active.id);
        assert.equal(last.runners[0], active.id);
        const here = after.players.filter((p) => p.cellId === (after.phase === "fork" ? null : active.cellId)).map((p) => p.id);
        if (after.phase !== "fork") assert.deepEqual([...last.runners].sort(), here.sort());
        assert.equal(last.fade, 0);
      }
      const rolled = ev.find((e) => e.type === "diceRolled");
      const arrived = ev.find((e) => e.type === "arrived");
      // La stanza d'arrivo senza evento non si vede mai.
      if (arrived && !arrived.special && arrived.cellId !== game.map.exitId) {
        const nextActive = after.players[after.activeIndex]!;
        const shownArrival = frames.some((f) => f.room.key === arrived.cellId && f.runners.includes(arrived.playerId) && nextActive.cellId !== arrived.cellId);
        assert.ok(!shownArrival, "stanza d'arrivo mostrata senza evento");
        hiddenArrivals++;
      }
      if (arrived?.special) {
        assert.ok(frames.some((f) => f.room.key === arrived.cellId && f.runners[0] === arrived.playerId), "evento all'arrivo non mostrato");
        events++;
      }
      if (rolled) assert.ok(frames.some((f) => f.advance > 0.9 && f.door === null), "uscita dalla stanza non mostrata");
      if (ev.some((e) => e.type === "branchChoiceRequested")) {
        assert.ok(last.room.kind === "bivio" && !last.running && last.approach === 0, "arresto davanti alle porte");
        forks++;
      }
      // Turno successivo nella stanza già mostrata: nessuna dissolvenza.
      const turn = ev.find((e) => e.type === "turnStarted");
      const detour = ev.some((e) => e.type === "branchChoiceRequested" || (e.type === "arrived" && e.special));
      if (turn && !detour && before.phase !== "fork" && before.players[before.activeIndex]!.cellId === active.cellId) {
        assert.ok(frames.every((f) => f.fade === 0), "dissolvenza senza cambio di stanza");
        sameRoom++;
      }
    }
  }
  assert.ok(forks > 0 && events > 0 && sameRoom > 0 && hiddenArrivals > 0, `casi: bivi ${forks}, eventi ${events}, stessa stanza ${sameRoom}, arrivi nascosti ${hiddenArrivals}`);
});

test("regia della corsa: movimento ridotto senza animazioni né dissolvenze, salto equivalente", () => {
  const { game, layout } = city("regia-corsa-4");
  const reduced = play(game, layout, 60, true);
  for (const { frames } of reduced.log) {
    assert.equal(frames.length, 1, "regia animata con il movimento ridotto");
    assert.equal(frames[0]!.fade, 0);
    assert.equal(frames[0]!.distance, 0, "la stanza scorre con il movimento ridotto");
  }
  // Saltare porta alla stessa scena della riproduzione completa.
  const director = new RunDirector(game.map, layout, game.state);
  const skipped = new RunDirector(game.map, layout, game.state);
  let state = game.state;
  for (let i = 0; i < 30 && state.phase !== "ended"; i++) {
    const result = applyAction(game.map, state, autoAction(game, state));
    director.enqueue(result.events, result.state);
    skipped.enqueue(result.events, result.state);
    while (director.busy) director.update(1 / 30);
    const a = director.getFrame(),
      b = skipped.skip();
    assert.deepEqual([a.room.key, a.runners, a.activePlayerId, a.fade, a.cells], [b.room.key, b.runners, b.activePlayerId, b.fade, b.cells]);
    state = result.state;
  }
  assert.ok(RUN_TIMING.cut > 0);
});

test("regia della corsa: una partita aperta (o ripresa) in attesa del bivio parte dalla stanza del bivio", () => {
  const { game, layout } = city("regia-corsa-5");
  let checked = 0;
  // Ogni scelta al bivio in attesa, raggiunta senza regia: la scena iniziale deve coincidere con quella a regia conclusa.
  const played = new RunDirector(game.map, layout, game.state, { reducedMotion: true });
  let state = game.state;
  for (let i = 0; i < 200 && state.phase !== "ended"; i++) {
    const result = applyAction(game.map, state, autoAction(game, state, i % 2 ? "piu-breve" : "piu-lungo"));
    played.enqueue(result.events, result.state);
    played.skip();
    state = result.state;
    if (state.phase !== "fork") continue;
    checked++;
    const active = state.players[state.activeIndex]!;
    const opened = new RunDirector(game.map, layout, state).getFrame();
    assert.equal(opened.room.key, `bivio:${active.cellId}`, "partita al bivio aperta fuori dalla stanza del bivio");
    assert.deepEqual(opened.runners, [active.id]);
    assert.equal(opened.running, false, "il corridore non è fermo davanti alle porte");
    assert.equal(opened.approach, 0);
    const reference = played.getFrame();
    assert.deepEqual([opened.room.key, opened.runners, opened.activePlayerId, opened.running], [reference.room.key, reference.runners, reference.activePlayerId, reference.running]);
  }
  assert.ok(checked >= 2, `bivi esercitati: ${checked}`);
});

test("regia della corsa: battute di Bafometto all'apertura, sui terminali e a fine partita, anche con il movimento ridotto", () => {
  for (const reducedMotion of [false, true]) {
    let terminals = 0;
    for (const seed of ["battute-1", "battute-2", "battute-3", "battute-4"]) {
      const { game, layout } = city(seed);
      const director = new RunDirector(game.map, layout, game.state, { reducedMotion });
      director.intro();
      while (director.busy) director.update(1 / 30);
      const spoken = director.takeAnnouncements().map((a) => a.moment);
      assert.deepEqual(spoken, ["intro"], "apertura senza battuta");
      let state = game.state;
      for (let i = 0; i < 400 && state.phase !== "ended"; i++) {
        const result = applyAction(game.map, state, autoAction(game, state));
        director.enqueue(result.events, result.state);
        while (director.busy) director.update(1 / 30);
        const said = director.takeAnnouncements();
        const terminal = result.events.some((e) => e.type === "arrived" && e.special === "terminale");
        assert.equal(said.some((a) => a.moment === "terminal"), terminal, "battuta del terminale fuori posto");
        if (terminal) terminals++;
        assert.equal(said.some((a) => a.moment === "end"), result.state.phase === "ended", "battuta finale fuori posto");
        for (const a of said) assert.equal(a.text, BAFOMETTO_LINES[a.moment]);
        state = result.state;
      }
      assert.equal(state.phase, "ended");
    }
    assert.ok(terminals > 0, "nessun terminale nelle partite di prova");
  }
});

test("composizione delle stanze: inquadratura coperta, percorso e corridori mai coperti, dominante che prevale, sovrapposizioni limitate, entro il budget", () => {
  let rooms = 0;
  const coverages = new Map<string, number[]>();
  for (const seed of ["composizione-1", "composizione-2", "composizione-3"]) {
    const { game, layout } = city(seed);
    for (const cell of Object.values(game.map.cells)) {
      const room = roomOf(game.map, layout, cell.id);
      const build = buildRoom(game.map.seed, room);
      if (!build.periodic) continue;
      rooms++;
      const c = build.composition!;
      assert.ok(c.pieces.length >= 3, `${room.kind}: solo ${c.pieces.length} pezzi`);
      assert.ok(isStructure(c.palette.dominant), `${room.kind}: accessorio dominante (${c.palette.dominant})`);
      // Accessori: una quota limitata dei pezzi, perché da soli lascerebbero la stanza vuota.
      const accessories = c.pieces.filter((p) => !isStructure(p.id)).length;
      assert.ok(accessories <= Math.ceil(ACCESSORY_SHARE * c.pieces.length) + 1, `${room.kind}: ${accessories} accessori su ${c.pieces.length} pezzi`);
      const ids = new Set(c.pieces.map((p) => p.id));
      assert.ok(ids.size <= 4 && [...ids].every((id) => id === c.palette.dominant || c.palette.secondary.includes(id)), `${room.kind}: pezzi fuori tavolozza`);
      const count = (id: string) => c.pieces.filter((p) => p.id === id).length;
      assert.ok([...ids].every((id) => count(c.palette.dominant) >= count(id)), `${room.kind}: il dominante non prevale`);
      assert.ok(c.primitives.length <= COMPOSITION.budget, `${room.kind}: ${c.primitives.length} primitive`);
      assert.ok(trianglesOf(c.primitives) <= COMPOSITION.triangles, `${room.kind}: ${trianglesOf(c.primitives)} triangoli`);
      // Davanti al percorso (dal lato della camera) solo pezzi che non lo toccano e non coprono percorso e corridori,
      // con tutte le posizioni del corridore e con la camera più vicina della domanda.
      const tan = Math.tan(build.angle);
      const path = build.primitives.slice(0, build.primitives.length - c.primitives.length).filter((p) => p.ref.key !== "lontano");
      const view = new RoomView(room.shot, STRIP.period, tan, path);
      const obstacles = path.map(primitiveBounds);
      for (const p of c.primitives) {
        const b = primitiveBounds(p);
        if (b.max.z <= COMPOSITION.maxZ) continue;
        assert.ok(!view.occludes([p]), `${room.kind}: un pezzo davanti copre il percorso`);
        for (const o of obstacles)
          for (const k of [-1, 0, 1]) {
            const dx = k * STRIP.period,
              dy = dx * tan;
            const touches = b.min.x < o.max.x + dx && b.max.x > o.min.x + dx && b.min.y < o.max.y + dy && b.max.y > o.min.y + dy && b.min.z < o.max.z && b.max.z > o.min.z;
            assert.ok(!touches, `${room.kind}: un pezzo attraversa il percorso`);
          }
      }
      // L'inquadratura è coperta: la stanza non resta vuota.
      view.cover(view.footprint(c.primitives));
      (coverages.get(room.kind) ?? coverages.set(room.kind, []).get(room.kind)!).push(view.coverage());
      // Sovrapposizioni limitate fra pezzi, anche con le copie vicine della striscia (più alte o più basse lungo la pendenza).
      const vol = (b: Bounds) => (b.max.x - b.min.x) * (b.max.y - b.min.y) * (b.max.z - b.min.z);
      for (let i = 0; i < c.pieces.length; i++) {
        for (let j = 0; j < i; j++) {
          const a = c.pieces[i]!.bounds,
            b = c.pieces[j]!.bounds;
          for (const k of [-1, 0, 1]) {
            const ix = Math.min(a.max.x, b.max.x + k * STRIP.period) - Math.max(a.min.x, b.min.x + k * STRIP.period);
            const iy = Math.min(a.max.y, b.max.y + k * STRIP.period * tan) - Math.max(a.min.y, b.min.y + k * STRIP.period * tan);
            const iz = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z);
            const inter = ix > 0 && iy > 0 && iz > 0 ? ix * iy * iz : 0;
            assert.ok(inter <= COMPOSITION.overlap * Math.min(vol(a), vol(b)) + 1e-6, `${room.kind}: pezzi sovrapposti oltre il limite`);
          }
        }
      }
    }
  }
  assert.ok(rooms > 30);
  for (const [kind, values] of coverages) {
    const sorted = [...values].sort((a, b) => a - b);
    assert.ok(sorted[0]! >= MIN_COVERAGE, `${kind}: inquadratura coperta solo al ${(100 * sorted[0]!).toFixed(0)}%`);
    const median = sorted[Math.floor((sorted.length - 1) / 2)]!;
    assert.ok(median >= MEDIAN_COVERAGE, `${kind}: inquadratura coperta in mediana al ${(100 * median).toFixed(0)}%`);
  }
});

test("strato lontano: sagome oltre la megastruttura composta, sempre alle spalle del percorso", () => {
  const { game, layout } = city("lontano-1");
  for (const cell of Object.values(game.map.cells)) {
    const room = roomOf(game.map, layout, cell.id);
    const build = buildRoom(game.map.seed, room);
    if (!build.periodic) continue;
    const far = build.primitives.filter((p) => p.ref.key === "lontano");
    assert.equal(far.length, FAR.items);
    // Materiale senza luci: le sagome coprono molta parte dello schermo.
    assert.ok(far.every((p) => p.material === "far"));
    for (const p of far) {
      const b = primitiveBounds(p);
      assert.ok(b.max.z < -40, `${room.kind}: sagoma lontana troppo vicina al percorso (z fino a ${b.max.z.toFixed(1)})`);
      assert.ok(p.position.z <= -FAR.near * Math.max(1, room.size) + 1e-9, `${room.kind}: sagoma più vicina dello strato lontano`);
    }
  }
});

test("inquadratura della composizione: proiezione uguale a quella di three.js", () => {
  const { game, layout } = city("proiezione-1");
  for (const cell of Object.values(game.map.cells).slice(0, 12)) {
    const room = roomOf(game.map, layout, cell.id);
    const pose = poseFor(room.shot);
    const shift = { x: 7, y: 1.5, z: 0 };
    const eye = eyeOf(pose, VIEW.aspect, shift);
    const camera = new THREE.PerspectiveCamera(pose.fov, VIEW.aspect, 0.3, 1000);
    camera.position.set(pose.position[0] + shift.x, pose.position[1] + shift.y, pose.position[2] + shift.z);
    camera.lookAt(pose.target[0] + shift.x, pose.target[1] + shift.y, pose.target[2] + shift.z);
    camera.updateMatrixWorld();
    for (const p of [{ x: 3, y: -4, z: -20 }, { x: -15, y: 10, z: -60 }, { x: 30, y: -40, z: 5 }]) {
      const ours = project(eye, p);
      const ndc = new THREE.Vector3(p.x, p.y, p.z).project(camera);
      assert.ok(Math.abs(ours.u - ndc.x) < 1e-6 && Math.abs(ours.v - ndc.y) < 1e-6, `${room.kind}: (${ours.u}, ${ours.v}) invece di (${ndc.x}, ${ndc.y})`);
    }
  }
});
