export * from './types';
export * from './warmth';
export { optimize, mulberry32 } from './optimize';
export { buildReport, computeDiff, hasErrors, pickBest, validate } from './report';

import { optimize } from './optimize';
import { buildReport, hasErrors, pickBest, validate } from './report';
import type { Heater, SolveInput, SolveOutput } from './types';
import { AVOID_OK, BESIDE_HEATER, tableWarmth, WARM_THRESHOLD } from './warmth';

/**
 * Same pipeline as the Step Functions state machine, run in one process:
 * Validate → Optimize × seeds → PickBest → Report.
 * Used by the browser (fallback / offline mode) and the tests.
 */
export function solveLocal(input: SolveInput, seeds = [1, 2, 3, 4], timeBudgetMs = 1500): SolveOutput {
  const started = Date.now();
  const diagnostics = validate(input);
  if (hasErrors(diagnostics)) {
    return {
      seed: 0,
      penalty: 0,
      hardViolations: 0,
      assignment: input.previous ?? {},
      breakdown: {},
      reasons: {},
      stats: {
        guests: input.guests.length,
        seatsUsed: 0,
        seatsTotal: 0,
        warmSeats: 0,
        heaterWanted: 0,
        heaterMet: 0,
        avoidWanted: 0,
        avoidMet: 0,
        familiesTogether: 0,
        families: 0,
      },
      diagnostics,
      solvedBy: 'browser',
    };
  }
  const runs = seeds.map((seed) => optimize(input, { seed, timeBudgetMs }));
  const out = buildReport(input, pickBest(runs), runs);
  out.elapsedMs = Date.now() - started;
  return out;
}

export interface HeaterSuggestion {
  x: number;
  y: number;
  /** extra heater wishes met with the current seating */
  gain: number;
  newlyWarmTables: string[];
}

/**
 * Heater advisor: where would one more heater help most, given the current plan?
 * Tries points on a grid and scores: +1 per guest who wants warmth and newly gets it,
 * −1 per heater-avoider newly too warm, −3 per toddler newly right beside a heater.
 */
export function suggestHeater(
  input: SolveInput,
  assignment: Record<string, string>,
  radius = 160,
  venue = { width: 1000, height: 700 },
  step = 20,
): HeaterSuggestion | null {
  const { tables, heaters, guests } = input;
  if (!tables.length) return null;
  const before = new Map(tables.map((t) => [t.id, tableWarmth(t, heaters)]));
  const byTable = new Map<string, typeof guests>();
  for (const g of guests) {
    const tid = assignment[g.id];
    if (tid) byTable.set(tid, [...(byTable.get(tid) ?? []), g]);
  }

  let best: HeaterSuggestion | null = null;
  for (let x = step; x < venue.width; x += step) {
    for (let y = step; y < venue.height; y += step) {
      // don't put a heater on top of a table
      if (tables.some((t) => Math.hypot(t.x - x, t.y - y) < 45)) continue;
      const trial: Heater[] = [...heaters, { id: 'trial', x, y, radius }];
      let gain = 0;
      const newlyWarm: string[] = [];
      for (const t of tables) {
        const b = before.get(t.id) ?? 0;
        const a = tableWarmth(t, trial);
        if (a === b) continue;
        const seated = byTable.get(t.id) ?? [];
        if (b < WARM_THRESHOLD && a >= WARM_THRESHOLD) {
          newlyWarm.push(t.id);
          gain += seated.filter((g) => g.heater === 'prefer').length;
        }
        if (b < AVOID_OK && a >= AVOID_OK) gain -= seated.filter((g) => g.heater === 'avoid').length;
        if (b < BESIDE_HEATER && a >= BESIDE_HEATER) gain -= 3 * seated.filter((g) => g.child && (g.age ?? 99) < 5).length;
      }
      if (!best || gain > best.gain) best = { x, y, gain, newlyWarmTables: newlyWarm };
    }
  }
  return best && best.gain > 0 ? best : null;
}
