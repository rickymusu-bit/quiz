import assert from "node:assert/strict";
import * as THREE from "three";
import { test } from "node:test";
import { applyAction, type Game, type GameEvent, type GameState } from "../src/logic/index.ts";
import { BAFOMETTO_LINES } from "../src/bafometto.ts";
import { buildCityLayout } from "../src/layout/layout.ts";
import { applyOrbit, BEHIND, clampOrbit, maxDistance, MIN_SCREEN_FRACTION, ORBIT_PITCH, ORBIT_PIVOT, poseFor, RUNNER_HEIGHT, slopePose } from "../src/run/camera.ts";
import { junctionRoomOf, roomOf, slopeOf, type Room } from "../src/run/rooms.ts";
import { RUN_TIMING, RunDirector, type RunFrame } from "../src/run/runDirector.ts";
import { STRIDE } from "../src/run/runScene.ts";
import { buildRoom, roomAngle, STRIP } from "../src/run/strip.ts";
import { ARCADES } from "../src/run/arcades.ts";
import { primitiveBounds } from "../src/kit/bounds.ts";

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
    // Periodo: quello comune, o un suo multiplo nella stanza delle arcate (il passo del corridore lo divide comunque).
    assert.equal(build.period, room.kind === "ponte" ? ARCADES.period : STRIP.period);
    assert.ok(Number.isInteger(build.period / STRIP.period));
    // Ogni primitiva nel periodo.
    for (const p of build.primitives) assert.ok(p.position.x >= 0 && p.position.x < build.period, "centro fuori dal periodo");
    // Le stanze non ancora descritte (docs/HELLSCAPE_STANZE.md) sono vuote: solo percorso, piloni e, nella partenza, gli archi.
    if (room.kind !== "ponte") assert.ok(build.primitives.every((p) => p.ref.kind === "walkway" || p.ref.kind === "pillar" || (room.kind === "partenza" && p.ref.key === "archi")), `${room.kind}: stanza non vuota`);
    // Passerella continua, inclinata come la stanza.
    const deck = build.primitives.filter((p) => p.ref.kind === "walkway" && p.material === "concrete");
    assert.equal(deck.length, build.period / STRIP.module);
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

test("stanza delle arcate: pareti trasversali da attraversare, diverse fra loro, acquedotti paralleli più alti o più bassi, passaggio libero", () => {
  let rooms = 0;
  for (const seed of ["arcate-1", "arcate-2", "arcate-3"]) {
    const { game, layout } = city(seed);
    for (const cell of Object.values(game.map.cells)) {
      const room = roomOf(game.map, layout, cell.id);
      if (room.kind !== "ponte") continue;
      rooms++;
      const build = buildRoom(game.map.seed, room);
      const plan = build.arcades!;
      assert.equal(plan.walls.length, ARCADES.walls);
      const xs = plan.walls.map((w) => w.x).sort((a, b) => a - b);
      xs.forEach((x, i) => {
        const gap = ((xs[(i + 1) % xs.length]! - x + ARCADES.period) % ARCADES.period) || ARCADES.period;
        assert.ok(gap >= ARCADES.minSpacing - 1e-9, `pareti a ${gap.toFixed(1)} unità`);
      });
      plan.walls.forEach((w, i) => {
        // Fornice sul percorso: l'imposta lascia passare giocatore e camera, la chiave resta nell'inquadratura.
        assert.ok(w.spring >= ARCADES.spring[0] && w.spring <= ARCADES.spring[1]);
        assert.ok(w.span - w.pier > 2 * 6, "fornice troppo stretto per la camera girata di lato");
        // Ogni parete diversa dalla precedente: larga dopo stretta e viceversa.
        const prev = plan.walls[(i + plan.walls.length - 1) % plan.walls.length]!;
        assert.ok(Math.abs(w.span - prev.span) >= ARCADES.wideSpan[0] - ARCADES.narrowSpan[1] - 1e-9, "due pareti di seguito con archi uguali");
      });
      // Acquedotti paralleli su entrambi i lati, ognuno più alto o più basso di quello del giocatore.
      for (const side of [-1, 1]) assert.ok(plan.lateral.filter((l) => Math.sign(l.z) === side).length >= ARCADES.lateral[0]);
      assert.ok(plan.lateral.every((l) => Math.abs(l.deck) >= ARCADES.higher[0] && Math.abs(l.z) > 10));
      // Pareti fino a perdersi ai lati, e passaggio libero lungo il percorso (giocatore e camera alle spalle).
      const tan = Math.tan(build.angle);
      let reach = 0;
      for (const p of build.primitives) {
        if (p.ref.kind === "walkway") continue;
        // L'acquedotto del giocatore, sotto la passerella, ha fasce lunghe inclinate come la pendenza: il loro ingombro
        // allineato agli assi coprirebbe tutto il dislivello. Si controlla nelle stanze in piano, dove è esatto.
        if (p.ref.key === "acquedotto" && tan !== 0) continue;
        const b = primitiveBounds(p);
        if (p.ref.key.startsWith("parete-arcate")) reach = Math.max(reach, b.max.z);
        const floor = b.min.x * tan; // quota del piano di calpestio sotto la primitiva (le pendenze sono lievi)
        const blocks = b.min.z < 3 && b.max.z > -3 && b.max.y > Math.min(floor, b.max.x * tan) + 0.05 && b.min.y < Math.max(floor, b.max.x * tan) + 4;
        assert.ok(!blocks, `${room.kind}/${room.slope}: ${p.ref.key} sul percorso (y ${b.min.y.toFixed(1)}…${b.max.y.toFixed(1)}, z ${b.min.z.toFixed(1)}…${b.max.z.toFixed(1)})`);
      }
      assert.ok(reach >= 150, "pareti troppo corte ai lati");
    }
  }
  assert.ok(rooms > 10, `solo ${rooms} ponti`);
});

test("inquadratura: dietro al giocatore in tutte le stanze, personaggio visibile anche girando la camera", () => {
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
      // Dietro al giocatore, che corre verso +X, e appena di lato.
      assert.ok(pose.position[0] < pose.target[0] - 0.9 * Math.hypot(pose.position[0] - pose.target[0], pose.position[2] - pose.target[2]), `${r.kind}: camera non alle spalle`);
      assert.deepEqual(r.shot, BEHIND);
      // Il personaggio, dai piedi alla testa, sta dentro l'inquadratura e lontano dalla camera, anche con la domanda aperta
      // e comunque il giocatore giri la camera. Nella stanza del bivio non ci sono domande: ci si passa solo durante l'avanzamento.
      const orbits = [{ yaw: 0, pitch: 0 }, ...[45, 90, 135, 180, 225, 270, 315].map((yaw) => ({ yaw, pitch: 0 })), clampOrbit({ yaw: 30, pitch: 90 }, poseFor(r.shot)), clampOrbit({ yaw: -60, pitch: -90 }, poseFor(r.shot))];
      for (const [question, orbit] of (r.kind === "bivio" ? [false] : [false, true]).flatMap((q) => orbits.map((o) => [q, o] as const))) {
        const p = applyOrbit(poseFor(r.shot, { question }), orbit);
        // In pendenza la linea di vista dalla camera al petto del personaggio resta sopra la passerella (piano a x·tan).
        const tan = Math.tan(roomAngle(r));
        const sloped = slopePose(p, tan);
        for (let k = 0; k <= 20; k++) {
          const u = k / 20;
          const x = sloped.position[0] * (1 - u),
            y = sloped.position[1] * (1 - u) + 1.2 * u;
          assert.ok(y - x * tan > 0.3 || u > 0.97, `${r.kind}/${r.slope}: la passerella copre il personaggio (${(y - x * tan).toFixed(2)} a ${(100 * u).toFixed(0)}%)`);
        }
        const camera = new THREE.PerspectiveCamera(p.fov, 16 / 9, 0.3, 400);
        camera.position.set(...p.position);
        camera.lookAt(...p.target);
        camera.updateMatrixWorld();
        for (const y of [0, 1.0, 1.9]) {
          const v = new THREE.Vector3(0, y, 0).project(camera);
          assert.ok(Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95 && v.z < 1, `${r.kind}: personaggio fuori dall'inquadratura (${v.x.toFixed(2)}, ${v.y.toFixed(2)})`);
        }
        assert.ok(Math.hypot(...p.position.map((c, i) => c - [0, 1, 0][i]!)) > 5, `${r.kind}: camera addosso al personaggio`);
        // Bivio: le porte, con i loro numeri, restano nell'inquadratura (con la camera di default).
        if (r.kind === "bivio" && orbit.yaw === 0 && orbit.pitch === 0) {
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
  assert.ok(byKind.size >= 6);
  assert.equal(MIN_SCREEN_FRACTION, 0.05);
});

test("orbita della camera: attorno al personaggio alla stessa distanza, giro completo, inclinazione entro i limiti", () => {
  const pose = poseFor(BEHIND);
  const [px, py, pz] = ORBIT_PIVOT;
  const d = (p: typeof pose) => Math.hypot(p.position[0] - px, p.position[1] - py, p.position[2] - pz);
  const elevation = (p: typeof pose) => (Math.asin((p.position[1] - py) / d(p)) * 180) / Math.PI;
  for (const yaw of [0, 33, 90, 180, 270]) {
    for (const pitch of [-200, -10, 0, 20, 200]) {
      const p = applyOrbit(pose, clampOrbit({ yaw, pitch }, pose));
      assert.ok(Math.abs(d(p) - d(pose)) < 1e-9);
      assert.ok(elevation(p) >= ORBIT_PITCH.min - 1e-9 && elevation(p) <= ORBIT_PITCH.max + 1e-9, `inclinazione ${elevation(p)}`);
    }
  }
  // Un giro completo riporta la camera dov'era; mezzo giro la porta davanti al giocatore, rivolta verso di lui.
  const full = applyOrbit(pose, { yaw: 360, pitch: 0 });
  full.position.forEach((c, i) => assert.ok(Math.abs(c - pose.position[i]!) < 1e-9));
  full.target.forEach((c, i) => assert.ok(Math.abs(c - pose.target[i]!) < 1e-9));
  const front = applyOrbit(pose, { yaw: 180, pitch: 0 });
  assert.ok(front.position[0] > px && front.target[0] < px);
  // Angolo normalizzato fra −180 e 180; l'inclinazione chiesta oltre il limite si ferma al limite.
  assert.equal(clampOrbit({ yaw: 540, pitch: 0 }, pose).yaw, -180);
  assert.ok(Math.abs(elevation(applyOrbit(pose, clampOrbit({ yaw: 0, pitch: 500 }, pose))) - ORBIT_PITCH.max) < 1e-9);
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
