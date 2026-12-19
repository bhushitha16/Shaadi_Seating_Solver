import type { Guest, Heater, Table } from './types';

/** A table at or above this warmth counts as a "warm seat". */
export const WARM_THRESHOLD = 0.5;
/** A table at or above this warmth is "right beside a heater". */
export const BESIDE_HEATER = 0.8;
/** A guest who wants to avoid heaters is happy below this warmth. */
export const AVOID_OK = 0.3;
/** How much a draughty spot (e.g. by the entrance) cools a table. */
export const DRAUGHT_CHILL = 0.3;

/**
 * Warmth of a table from 0 (cold) to 1 (toasty).
 * Each heater contributes linearly falling off to 0 at its radius; contributions add up, capped at 1.
 * Draughty tables lose DRAUGHT_CHILL.
 */
export function tableWarmth(table: Pick<Table, 'x' | 'y' | 'zones'>, heaters: Heater[]): number {
  let w = 0;
  for (const h of heaters) {
    const d = Math.hypot(table.x - h.x, table.y - h.y);
    w += Math.max(0, 1 - d / h.radius);
  }
  w = Math.min(1, w);
  if (table.zones.includes('draughty')) w -= DRAUGHT_CHILL;
  return Math.round(Math.max(0, Math.min(1, w)) * 100) / 100;
}

/** Warmth at an arbitrary point (for the heatmap overlay and the heater advisor). */
export function pointWarmth(x: number, y: number, heaters: Heater[]): number {
  return tableWarmth({ x, y, zones: [] }, heaters);
}

/** Seat units a guest occupies: a wheelchair needs a chair removed and extra space. */
export function seatUnits(g: Guest): number {
  return g.wheelchair ? 1.5 : 1;
}

export function isElderly(g: Guest): boolean {
  return (g.age ?? 0) >= 65;
}

export function isToddler(g: Guest): boolean {
  return g.child && g.age !== undefined && g.age < 5;
}

/** Who gets the warm seats first when there aren't enough: wheelchair & 80+ → 65+ → everyone else. */
export function heaterPriority(g: Guest): number {
  if (g.wheelchair || (g.age ?? 0) >= 80) return 3;
  if ((g.age ?? 0) >= 65) return 2;
  return 1;
}

export function warmthLabel(w: number): string {
  if (w >= BESIDE_HEATER) return 'right beside a heater';
  if (w >= WARM_THRESHOLD) return 'warm';
  if (w >= 0.2) return 'mild';
  return 'cool, away from heaters';
}
