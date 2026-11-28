/**
 * Builders: macchine fuori controllo che costruiscono la megastruttura pezzo
 * per pezzo (omaggio di atmosfera a Blame!, specifica §6). Algoritmo alla
 * maniera dello screensaver dei tubi: ogni costruttore avanza di una cella alla
 * volta su una griglia 3D, ogni tanto svolta di 90°, non entra in celle già
 * occupate e si ferma quando resta bloccato o finisce i passi.
 *
 * La griglia si richiude su sé stessa lungo X (la direzione di corsa) con il
 * periodo della striscia: un costruttore che esce da un lato rientra
 * dall'altro, quindi la stanza è periodica per costruzione. I costruttori
 * lavorano solo alle spalle del percorso (z < 0): il lato della camera e il
 * percorso restano liberi senza bisogno di trasparenze.
 *
 * Puro e deterministico: dipende solo dal flusso pseudocasuale ricevuto.
 */
import type { Rng } from "../logic/rng.ts";

/** Cella della griglia: i lungo X (modulo `cellsX`), j in quota, k in profondità (negativo = alle spalle). */
export interface Cell {
  i: number;
  j: number;
  k: number;
}

export type Axis = "x" | "y" | "z";
/** Famiglia del costruttore: spessore e materiale di ciò che costruisce. */
export type Species = "pesante" | "media" | "leggera";

/** Tratto rettilineo costruito da un costruttore: `length` celle a partire da `start` nella direzione `axis`/`sign`. */
export interface Run {
  start: Cell;
  axis: Axis;
  sign: 1 | -1;
  length: number;
  species: Species;
}

/** Giunto (svolta) o blocco (costruttore fermo perché senza vie libere). */
export interface Node {
  cell: Cell;
  kind: "giunto" | "blocco";
  species: Species;
}

export interface BuilderParams {
  builders: number;
  steps: readonly [number, number];
  /** Probabilità di proseguire diritto quando si può. */
  straight: number;
  /** Peso di ciascun asse nella scelta delle direzioni. */
  bias: Readonly<Record<Axis, number>>;
  /** Celle in quota e in profondità consentite (estremi inclusi; k sempre negativo). */
  j: readonly [number, number];
  k: readonly [number, number];
  species: Readonly<Record<Species, number>>;
}

export interface BuilderWork {
  runs: Run[];
  nodes: Node[];
  /** Celle occupate, in ordine di costruzione. */
  cells: Cell[];
}

const AXES: readonly Axis[] = ["x", "y", "z"];

function pickWeighted<T extends string>(rng: Rng, weights: Readonly<Record<T, number>>): T {
  const entries = Object.entries(weights) as [T, number][];
  let roll = rng.next() * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [key, w] of entries) if ((roll -= w) < 0) return key;
  return entries.at(-1)![0];
}

/** Lavoro dei costruttori su una griglia periodica di `cellsX` celle lungo X. */
export function runBuilders(rng: Rng, params: BuilderParams, cellsX: number): BuilderWork {
  const occupied = new Set<string>();
  const key = (c: Cell): string => `${c.i},${c.j},${c.k}`;
  const inside = (c: Cell): boolean => c.j >= params.j[0] && c.j <= params.j[1] && c.k >= params.k[0] && c.k <= params.k[1];
  const free = (c: Cell): boolean => inside(c) && !occupied.has(key(c));
  const step = (c: Cell, axis: Axis, sign: 1 | -1): Cell => ({
    i: axis === "x" ? (((c.i + sign) % cellsX) + cellsX) % cellsX : c.i,
    j: axis === "y" ? c.j + sign : c.j,
    k: axis === "z" ? c.k + sign : c.k,
  });
  const work: BuilderWork = { runs: [], nodes: [], cells: [] };
  const occupy = (c: Cell): void => {
    occupied.add(key(c));
    work.cells.push(c);
  };

  for (let n = 0; n < params.builders; n++) {
    // Partenza in una cella libera a caso (pochi tentativi: se la griglia è piena il costruttore non parte).
    let cell: Cell | null = null;
    for (let attempt = 0; attempt < 20 && !cell; attempt++) {
      const c = { i: Math.floor(rng.next() * cellsX), j: params.j[0] + Math.floor(rng.next() * (params.j[1] - params.j[0] + 1)), k: params.k[0] + Math.floor(rng.next() * (params.k[1] - params.k[0] + 1)) };
      if (free(c)) cell = c;
    }
    if (!cell) continue;
    const species = pickWeighted(rng, params.species);
    let axis = pickWeighted(rng, params.bias);
    let sign: 1 | -1 = rng.next() < 0.5 ? 1 : -1;
    const steps = params.steps[0] + Math.floor(rng.next() * (params.steps[1] - params.steps[0] + 1));
    occupy(cell);
    let run: Run = { start: cell, axis, sign, length: 1, species };
    for (let s = 1; s < steps; s++) {
      const ahead = step(cell, axis, sign);
      let next: Cell | null = null;
      if (free(ahead) && rng.next() < params.straight) next = ahead;
      else {
        // Svolta di 90°: fra le direzioni perpendicolari libere, con il peso del loro asse.
        const options = AXES.filter((a) => a !== axis).flatMap((a) => ([1, -1] as const).map((sg) => ({ a, sg, c: step(cell!, a, sg) }))).filter((o) => free(o.c));
        if (options.length === 0) {
          if (free(ahead)) next = ahead;
          else {
            work.nodes.push({ cell, kind: "blocco", species });
            break;
          }
        } else {
          const weights = Object.fromEntries(options.map((o, index) => [String(index), params.bias[o.a]])) as Record<string, number>;
          const choice = options[Number(pickWeighted(rng, weights))]!;
          work.runs.push(run);
          work.nodes.push({ cell, kind: "giunto", species });
          axis = choice.a;
          sign = choice.sg;
          next = choice.c;
          run = { start: cell, axis, sign, length: 1, species };
        }
      }
      occupy(next);
      cell = next;
      run.length++;
    }
    work.runs.push(run);
  }
  return work;
}

/** Celle coperte da un tratto (estremi compresi), lungo X modulo `cellsX`. */
export function runCells(run: Run, cellsX: number): Cell[] {
  return Array.from({ length: run.length }, (_, n) => ({
    i: run.axis === "x" ? (((run.start.i + run.sign * n) % cellsX) + cellsX) % cellsX : run.start.i,
    j: run.axis === "y" ? run.start.j + run.sign * n : run.start.j,
    k: run.axis === "z" ? run.start.k + run.sign * n : run.start.k,
  }));
}
