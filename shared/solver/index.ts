export * from './types';
export * from './warmth';
export { optimize, mulberry32 } from './optimize';
export { buildReport, computeDiff, hasErrors, MISSED_COOL, MISSED_WARM, pickBest, validate } from './report';

import { optimize } from './optimize';
import { buildReport, hasErrors, pickBest, validate } from './report';
import type { Device, DeviceKind, Guest, SolveInput, SolveOutput } from './types';
import { AVOID_OK, BESIDE_HEATER, COOL_THRESHOLD, tableClimate, WARM_THRESHOLD } from './warmth';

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
        coolSeats: 0,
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

export interface DeviceSuggestion {
  kind: DeviceKind;
  x: number;
  y: number;
  radius: number;
  /** net extra climate wishes met with the current seating */
  gain: number;
  changedTables: string[];
}
/** @deprecated use DeviceSuggestion */
export type HeaterSuggestion = DeviceSuggestion;

/** How many guests at a table have their climate wish met at climate c (toddlers beside a heater count −3). */
function tableScore(seated: Guest[], c: number): number {
  let s = 0;
  for (const g of seated) {
    if (g.heater === 'prefer' && c >= WARM_THRESHOLD) s++;
    else if (g.heater === 'avoid' && (c <= COOL_THRESHOLD || c < AVOID_OK)) s += c <= COOL_THRESHOLD ? 1.2 : 1;
    if (g.ageGroup === 'toddler' && c >= BESIDE_HEATER) s -= 3;
  }
  return s;
}

/**
 * Advisor: where would one more heater (or cooler) help most, given the current plan?
 * Tries points on a grid and scores the change in guests whose climate wish is met.
 * Guests who want warmth count when their table becomes warm; guests who want it cool count
 * when their table stops being warm, and a little extra when it becomes properly cool.
 */
export function suggestDevice(
  input: SolveInput,
  assignment: Record<string, string>,
  kind: DeviceKind = 'heater',
  radius = 160,
  venue = { width: 1000, height: 700 },
  step = 20,
): DeviceSuggestion | null {
  const { tables, devices, guests } = input;
  if (!tables.length) return null;
  const before = new Map(tables.map((t) => [t.id, tableClimate(t, devices)]));
  const byTable = new Map<string, Guest[]>();
  for (const g of guests) {
    const tid = assignment[g.id];
    if (tid) byTable.set(tid, [...(byTable.get(tid) ?? []), g]);
  }

  let best: DeviceSuggestion | null = null;
  for (let x = step; x < venue.width; x += step) {
    for (let y = step; y < venue.height; y += step) {
      // don't put a device on top of a table
      if (tables.some((t) => Math.hypot(t.x - x, t.y - y) < 62)) continue;
      const trial: Device[] = [...devices, { id: 'trial', kind, x, y, radius }];
      let gain = 0;
      const changed: string[] = [];
      for (const t of tables) {
        if (Math.hypot(t.x - x, t.y - y) >= radius) continue;
        const b = before.get(t.id) ?? 0;
        const a = tableClimate(t, trial);
        if (a === b) continue;
        const seated = byTable.get(t.id) ?? [];
        const d = tableScore(seated, a) - tableScore(seated, b);
        if (d !== 0) changed.push(t.id);
        gain += d;
      }
      gain = Math.round(gain);
      if (!best || gain > best.gain) best = { kind, x, y, radius, gain, changedTables: changed };
    }
  }
  return best && best.gain > 0 ? best : null;
}

/** Back-compat wrapper. */
export function suggestHeater(input: SolveInput, assignment: Record<string, string>, radius = 160, venue = { width: 1000, height: 700 }) {
  return suggestDevice(input, assignment, 'heater', radius, venue);
}
