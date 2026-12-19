// Greedy construction + simulated annealing over family units.

import { buildProblem, HARD, pairCost, type Problem } from './model';
import type { RunResult, SolveInput } from './types';

/** Small, fast, seedable PRNG so every run is reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const over = (load: number, cap: number) => Math.max(0, load - cap);

class State {
  ut: Int32Array;
  load: Float64Array;
  constructor(private P: Problem) {
    this.ut = new Int32Array(P.nU).fill(-1);
    this.load = new Float64Array(P.nT);
  }

  total(): number {
    const P = this.P;
    let s = 0;
    for (let u = 0; u < P.nU; u++) if (this.ut[u] >= 0) s += P.cost[u * P.nT + this.ut[u]];
    for (const p of P.pairs) if (this.ut[p.a] >= 0 && this.ut[p.b] >= 0) s += pairCost(p, this.ut[p.a], this.ut[p.b], P.dist);
    for (let t = 0; t < P.nT; t++) s += HARD * over(this.load[t], P.cap[t]);
    return s;
  }

  hardViolations(): number {
    const P = this.P;
    let h = 0;
    for (let t = 0; t < P.nT; t++) if (this.load[t] > P.cap[t] + 1e-9) h++;
    for (const u of P.units)
      for (const gi of u.guests) if (P.guests[gi].wheelchair && !P.accessible[this.ut[u.idx]]) h++;
    for (const p of P.pairs) if (p.kind === 'apart' && this.ut[p.a] === this.ut[p.b]) h++;
    return h;
  }

  /** Cost change if unit u moves to table b. Pairs with `ignore` are skipped (used for swaps). */
  pairDelta(u: number, b: number, ignore = -1): number {
    const P = this.P;
    const a = this.ut[u];
    let d = 0;
    for (const p of P.unitPairs[u]) {
      const other = p.a === u ? p.b : p.a;
      if (other === ignore) continue;
      const to = this.ut[other];
      if (to < 0) continue;
      d += pairCost(p, b, to, P.dist) - (a < 0 ? 0 : pairCost(p, a, to, P.dist));
    }
    return d;
  }

  moveDelta(u: number, b: number): number {
    const P = this.P;
    const a = this.ut[u];
    const s = P.units[u].size;
    let d = P.cost[u * P.nT + b] - (a < 0 ? 0 : P.cost[u * P.nT + a]);
    if (a >= 0) d += HARD * (over(this.load[a] - s, P.cap[a]) - over(this.load[a], P.cap[a]));
    d += HARD * (over(this.load[b] + s, P.cap[b]) - over(this.load[b], P.cap[b]));
    return d + this.pairDelta(u, b);
  }

  swapDelta(u: number, v: number): number {
    const P = this.P;
    const a = this.ut[u];
    const b = this.ut[v];
    const su = P.units[u].size;
    const sv = P.units[v].size;
    let d = P.cost[u * P.nT + b] - P.cost[u * P.nT + a] + P.cost[v * P.nT + a] - P.cost[v * P.nT + b];
    d += HARD * (over(this.load[a] - su + sv, P.cap[a]) - over(this.load[a], P.cap[a]));
    d += HARD * (over(this.load[b] - sv + su, P.cap[b]) - over(this.load[b], P.cap[b]));
    // u's pairs with v at its old table (b) still — compute u moving first, then v with u already at b.
    d += this.pairDelta(u, b, v);
    d += this.pairDelta(v, a, u);
    return d;
  }

  place(u: number, b: number) {
    const a = this.ut[u];
    const s = this.P.units[u].size;
    if (a >= 0) this.load[a] -= s;
    this.ut[u] = b;
    this.load[b] += s;
  }

  clone(): State {
    const c = new State(this.P);
    c.ut = this.ut.slice();
    c.load = this.load.slice();
    return c;
  }

  copyFrom(o: State) {
    this.ut = o.ut.slice();
    this.load = o.load.slice();
  }

  /** Does unit u currently break a hard rule (overfull table, wheelchair not accessible, keep-apart)? */
  unitIsHard(u: number): boolean {
    const P = this.P;
    const t = this.ut[u];
    if (t < 0) return true;
    if (this.load[t] > P.cap[t] + 1e-9) return true;
    if (P.units[u].wheelchair && !P.accessible[t]) return true;
    return P.unitPairs[u].some((p) => p.kind === 'apart' && this.ut[p.a === u ? p.b : p.a] === t);
  }
}

/**
 * Ejection placement: put unit u at the table where it fits best after moving the smallest
 * other units off that table to wherever they fit. Escapes the local minimum where a family
 * (e.g. a late RSVP with a wheelchair) can't fit anywhere without first making room.
 */
function placeWithEjection(P: Problem, S: State, u: number): void {
  const size = P.units[u].size;
  let best: State | null = null;
  let bestTotal = Infinity;
  for (let t = 0; t < P.nT; t++) {
    if (P.units[u].wheelchair && !P.accessible[t]) continue;
    if (size > P.cap[t]) continue;
    const trial = S.clone();
    if (trial.ut[u] >= 0) {
      trial.load[trial.ut[u]] -= size;
      trial.ut[u] = -1;
    }
    let need = trial.load[t] + size - P.cap[t];
    if (need > 1e-9) {
      const here = P.units.filter((v) => v.idx !== u && trial.ut[v.idx] === t).sort((x, y) => x.size - y.size);
      for (const v of here) {
        if (need <= 1e-9) break;
        let bestB = -1;
        let bestD = Infinity;
        for (let b = 0; b < P.nT; b++) {
          if (b === t) continue;
          const d = trial.moveDelta(v.idx, b);
          if (d < bestD) (bestD = d), (bestB = b);
        }
        if (bestB < 0 || bestD >= HARD) continue; // nowhere legal to put it
        trial.place(v.idx, bestB);
        need -= v.size;
      }
      if (need > 1e-9) continue;
    }
    trial.place(u, t);
    const total = trial.total();
    if (total < bestTotal) (bestTotal = total), (best = trial);
  }
  // (if u is unplaced, S.total() isn't defined yet, so take the best trial)
  if (best && (S.ut[u] < 0 || bestTotal < S.total())) S.copyFrom(best);
}

function greedyStart(P: Problem, S: State, rand: () => number) {
  const order = [...P.units].sort((x, y) => y.difficulty - x.difficulty || rand() - 0.5);

  if (P.input.mode === 'REPAIR') {
    // Keep everyone where they were: unit goes to the table most of its guests used.
    for (const u of P.units) {
      const votes = new Map<number, number>();
      for (const gi of u.guests) {
        const t = P.prevTable[gi];
        if (t >= 0) votes.set(t, (votes.get(t) ?? 0) + 1);
      }
      let best = -1;
      let bestVotes = 0;
      for (const [t, v] of votes) if (v > bestVotes) (best = t), (bestVotes = v);
      if (best >= 0) S.place(u.idx, best);
    }
  }

  for (const u of order) {
    if (S.ut[u.idx] >= 0) continue;
    let bestT = 0;
    let bestD = Infinity;
    for (let t = 0; t < P.nT; t++) {
      // tiny noise so different seeds explore different starts
      const d = S.moveDelta(u.idx, t) + rand() * 0.5;
      if (d < bestD) (bestD = d), (bestT = t);
    }
    if (bestD >= HARD) placeWithEjection(P, S, u.idx);
    if (S.ut[u.idx] < 0) S.place(u.idx, bestT);
  }
}

export interface OptimizeOptions {
  seed?: number;
  timeBudgetMs?: number;
  /** hard cap on iterations (useful for deterministic tests) */
  maxIterations?: number;
}

export function optimize(input: SolveInput, opts: OptimizeOptions = {}): RunResult {
  const seed = opts.seed ?? input.seed ?? 1;
  const budget = opts.timeBudgetMs ?? input.timeBudgetMs ?? 2000;
  const maxIter = opts.maxIterations ?? Infinity;
  const P = buildProblem(input);
  const rand = mulberry32(seed * 2654435761);
  const S = new State(P);

  if (P.nT === 0 || P.nU === 0) {
    return { seed, penalty: 0, hardViolations: P.nU ? P.nU : 0, assignment: {} };
  }

  greedyStart(P, S, rand);
  let cur = S.total();
  let best = cur;
  let bestUt = S.ut.slice();

  const repair = input.mode === 'REPAIR';
  const T0 = repair ? 4 : 30;
  const Tend = 0.05;
  const start = Date.now();
  let T = T0;
  let iter = 0;

  while (iter < maxIter) {
    if ((iter & 255) === 0) {
      const elapsed = Date.now() - start;
      if (elapsed >= budget) break;
      const progress = Number.isFinite(maxIter) ? iter / maxIter : elapsed / budget;
      T = T0 * Math.pow(Tend / T0, progress);
    }
    iter++;

    if (rand() < 0.55) {
      const u = Math.floor(rand() * P.nU);
      const b = Math.floor(rand() * P.nT);
      if (b === S.ut[u]) continue;
      const d = S.moveDelta(u, b);
      if (d <= 0 || rand() < Math.exp(-d / T)) {
        S.place(u, b);
        cur += d;
      }
    } else {
      const u = Math.floor(rand() * P.nU);
      const v = Math.floor(rand() * P.nU);
      const a = S.ut[u];
      const b = S.ut[v];
      if (a === b) continue;
      const d = S.swapDelta(u, v);
      if (d <= 0 || rand() < Math.exp(-d / T)) {
        S.place(u, b);
        S.place(v, a);
        cur += d;
      }
    }

    if (cur < best - 1e-9) {
      best = cur;
      bestUt = S.ut.slice();
    }
  }

  // Restore best and recompute exactly (guards against float drift).
  for (let u = 0; u < P.nU; u++) S.place(u, bestUt[u]);

  // Last resort for anything still breaking a hard rule: make room by ejecting smaller units.
  for (let pass = 0; pass < 3 && S.hardViolations() > 0; pass++) {
    for (let u = 0; u < P.nU; u++) if (S.unitIsHard(u)) placeWithEjection(P, S, u);
  }
  const penalty = Math.round(S.total() * 100) / 100;

  const assignment: Record<string, string> = {};
  const tables = input.tables;
  P.units.forEach((u) => {
    for (const gi of u.guests) assignment[P.guests[gi].id] = tables[S.ut[u.idx]].id;
  });

  return { seed, penalty, hardViolations: S.hardViolations(), assignment };
}
