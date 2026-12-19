// Turns a SolveInput into an indexed optimisation problem:
// guests are grouped into atomic "units" (families that must sit together),
// and every unit/table combination gets a precomputed cost.

import {
  DEFAULT_WEIGHTS,
  type Guest,
  type SolveInput,
  type Weights,
} from './types';
import {
  BESIDE_HEATER,
  heaterPriority,
  isElderly,
  isToddler,
  seatUnits,
  coolness,
  tableClimate,
} from './warmth';

/** Penalty for one hard-constraint violation. Large compared with any soft move delta. */
export const HARD = 10_000;

export interface Unit {
  idx: number;
  guests: number[];
  size: number;
  wheelchair: boolean;
  family: string;
  /** difficulty used to order the greedy start */
  difficulty: number;
}

export type PairKind = 'apart' | 'knows' | 'split';

export interface Pair {
  a: number;
  b: number;
  kind: PairKind;
  w: number;
}

export interface Problem {
  input: SolveInput;
  weights: Weights;
  guests: Guest[];
  nT: number;
  nU: number;
  /** per table, −1 (cooler) .. +1 (heater) */
  climate: number[];
  cap: number[];
  accessible: boolean[];
  /** distance between tables in "table spacings" */
  dist: number[][];
  units: Unit[];
  guestUnit: number[];
  /** cost[u * nT + t] */
  cost: Float64Array;
  pairs: Pair[];
  unitPairs: Pair[][];
  /** guest index -> previous table index (or -1) */
  prevTable: number[];
}

export function guestCost(g: Guest, climate: number, zones: string[], w: Weights): number {
  const warm = Math.max(0, climate);
  let c = 0;
  if (g.heater === 'prefer') c += w.warmthPrefer * heaterPriority(g) * (1 - warm);
  else if (g.heater === 'avoid') c += w.warmthAvoid * warm + w.coolWish * (1 - coolness(climate));
  if (isElderly(g) && zones.includes('draughty')) c += w.draughtElderly;
  if (isElderly(g) && zones.includes('near_stage')) c += w.stageElderly;
  if (isToddler(g) && warm >= BESIDE_HEATER) c += w.childHeater;
  return c;
}

class UnionFind {
  p: number[];
  constructor(n: number) {
    this.p = Array.from({ length: n }, (_, i) => i);
  }
  find(x: number): number {
    while (this.p[x] !== x) {
      this.p[x] = this.p[this.p[x]];
      x = this.p[x];
    }
    return x;
  }
  union(a: number, b: number) {
    this.p[this.find(a)] = this.find(b);
  }
}

export function buildProblem(input: SolveInput): Problem {
  const weights: Weights = { ...DEFAULT_WEIGHTS, ...(input.weights ?? {}) };
  const { guests, tables, devices, constraints } = input;
  const nT = tables.length;
  const gIndex = new Map(guests.map((g, i) => [g.id, i]));
  const tIndex = new Map(tables.map((t, i) => [t.id, i]));

  const climate = tables.map((t) => tableClimate(t, devices));
  const cap = tables.map((t) => t.capacity);
  const accessible = tables.map((t) => t.zones.includes('accessible'));

  // Distances in table spacings (median nearest-neighbour distance = 1).
  const raw = tables.map((a) => tables.map((b) => Math.hypot(a.x - b.x, a.y - b.y)));
  const nn = raw
    .map((row, i) => Math.min(...row.filter((_, j) => j !== i)))
    .filter((d) => Number.isFinite(d) && d > 0)
    .sort((a, b) => a - b);
  const spacing = nn.length ? nn[Math.floor(nn.length / 2)] : 1;
  const dist = raw.map((row) => row.map((d) => d / spacing));

  // --- Units: union families + keepTogether groups, then split oversized / conflicting groups.
  const uf = new UnionFind(guests.length);
  const byParty = new Map<string, number>();
  guests.forEach((g, i) => {
    const first = byParty.get(g.partyId);
    if (first === undefined) byParty.set(g.partyId, i);
    else uf.union(first, i);
  });
  for (const group of constraints.keepTogether ?? []) {
    const ids = group.map((id) => gIndex.get(id)).filter((i): i is number => i !== undefined);
    for (let k = 1; k < ids.length; k++) uf.union(ids[0], ids[k]);
  }
  const apartOf = new Map<number, Set<number>>();
  for (const [x, y] of constraints.keepApart ?? []) {
    const a = gIndex.get(x);
    const b = gIndex.get(y);
    if (a === undefined || b === undefined || a === b) continue;
    if (!apartOf.has(a)) apartOf.set(a, new Set());
    if (!apartOf.has(b)) apartOf.set(b, new Set());
    apartOf.get(a)!.add(b);
    apartOf.get(b)!.add(a);
  }

  const components = new Map<number, number[]>();
  guests.forEach((_, i) => {
    const r = uf.find(i);
    if (!components.has(r)) components.set(r, []);
    components.get(r)!.push(i);
  });

  const maxCap = Math.max(1, ...cap);
  const units: Unit[] = [];
  const splitGroups: number[][] = [];
  for (const members of components.values()) {
    const size = members.reduce((s, i) => s + seatUnits(guests[i]), 0);
    const hasConflict = members.some((i) => members.some((j) => apartOf.get(i)?.has(j)));
    let chunks: number[][];
    if (size <= maxCap && !hasConflict) {
      chunks = [members];
    } else {
      // First-fit into chunks no bigger than a table, never putting a keep-apart pair together.
      chunks = [];
      const sizes: number[] = [];
      for (const i of members) {
        const s = seatUnits(guests[i]);
        let placed = false;
        for (let c = 0; c < chunks.length; c++) {
          if (sizes[c] + s > maxCap) continue;
          if (chunks[c].some((j) => apartOf.get(i)?.has(j))) continue;
          chunks[c].push(i);
          sizes[c] += s;
          placed = true;
          break;
        }
        if (!placed) {
          chunks.push([i]);
          sizes.push(s);
        }
      }
    }
    const ids: number[] = [];
    for (const chunk of chunks) {
      const g0 = guests[chunk[0]];
      const wheelchair = chunk.some((i) => guests[i].wheelchair);
      const maxPrio = Math.max(...chunk.map((i) => (guests[i].heater === 'prefer' ? heaterPriority(guests[i]) : 0)));
      const usize = chunk.reduce((s, i) => s + seatUnits(guests[i]), 0);
      ids.push(units.length);
      units.push({
        idx: units.length,
        guests: chunk,
        size: usize,
        wheelchair,
        family: g0.partyId,
        difficulty: (wheelchair ? 1000 : 0) + maxPrio * 100 + usize,
      });
    }
    if (ids.length > 1) splitGroups.push(ids);
  }

  const guestUnit = new Array<number>(guests.length);
  units.forEach((u) => u.guests.forEach((g) => (guestUnit[g] = u.idx)));

  // --- Previous plan (repair mode)
  const prevTable = guests.map((g) => {
    const tid = input.previous?.[g.id];
    return tid !== undefined ? tIndex.get(tid) ?? -1 : -1;
  });

  // --- Unit x table cost matrix
  const nU = units.length;
  const cost = new Float64Array(nU * nT);
  for (const u of units) {
    for (let t = 0; t < nT; t++) {
      let c = 0;
      for (const gi of u.guests) {
        const g = guests[gi];
        c += guestCost(g, climate[t], tables[t].zones, weights);
        if (g.wheelchair && !accessible[t]) c += HARD;
        if (input.mode === 'REPAIR' && prevTable[gi] >= 0 && prevTable[gi] !== t) c += weights.move;
      }
      cost[u.idx * nT + t] = c;
    }
  }

  // --- Pairwise unit interactions
  const pairMap = new Map<string, Pair>();
  const addPair = (a: number, b: number, kind: PairKind, w: number) => {
    if (a === b) return;
    const [x, y] = a < b ? [a, b] : [b, a];
    const key = `${x}:${y}:${kind}`;
    const p = pairMap.get(key);
    if (p) p.w += w;
    else pairMap.set(key, { a: x, b: y, kind, w });
  };
  for (const [a, set] of apartOf) {
    for (const b of set) if (a < b) addPair(guestUnit[a], guestUnit[b], 'apart', HARD);
  }
  guests.forEach((g, i) => {
    for (const k of g.knows ?? []) {
      const j = gIndex.get(k);
      if (j !== undefined && i < j) addPair(guestUnit[i], guestUnit[j], 'knows', weights.knows);
    }
  });
  for (const ids of splitGroups) {
    for (let x = 0; x < ids.length; x++)
      for (let y = x + 1; y < ids.length; y++) addPair(ids[x], ids[y], 'split', weights.familySplit);
  }
  const pairs = [...pairMap.values()];
  const unitPairs: Pair[][] = units.map(() => []);
  for (const p of pairs) {
    unitPairs[p.a].push(p);
    unitPairs[p.b].push(p);
  }

  return {
    input,
    weights,
    guests,
    nT,
    nU,
    climate,
    cap,
    accessible,
    dist,
    units,
    guestUnit,
    cost,
    pairs,
    unitPairs,
    prevTable,
  };
}

export function pairCost(p: Pair, ta: number, tb: number, dist: number[][]): number {
  switch (p.kind) {
    case 'apart':
      return ta === tb ? p.w : 0;
    case 'knows':
      return ta === tb ? 0 : p.w;
    case 'split':
      // Chunks of one family should be at the same or neighbouring tables.
      return ta === tb ? 0 : p.w * Math.max(0, dist[ta][tb] - 1);
  }
}
