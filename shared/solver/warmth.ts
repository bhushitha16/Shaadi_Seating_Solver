import type { Device, Guest, Table } from './types';

/** A table at or above this warmth counts as a "warm seat". */
export const WARM_THRESHOLD = 0.5;
/** A table at or below this climate (−1..1) counts as a "cool seat" (right by a cooler). */
export const COOL_THRESHOLD = -0.5;
/** A table at or above this warmth is "right beside a heater". */
export const BESIDE_HEATER = 0.8;
/** A guest who wants it cool is at least kept away from heat below this warmth. */
export const AVOID_OK = 0.3;
/** How much a draughty spot (e.g. by the entrance) cools a table. */
export const DRAUGHT_CHILL = 0.3;

function falloff(x: number, y: number, devices: Device[], kind: Device['kind']): number {
  let s = 0;
  for (const d of devices) {
    if ((d.kind ?? 'heater') !== kind) continue;
    s += Math.max(0, 1 - Math.hypot(x - d.x, y - d.y) / d.radius);
  }
  return Math.min(1, s);
}

/**
 * Climate of a table from −1 (right by a cooler) through 0 (neutral) to +1 (right by a heater).
 * Each device falls off linearly to 0 at its radius; devices of the same kind add up (capped at 1).
 * Draughty tables lose DRAUGHT_CHILL.
 */
export function tableClimate(table: Pick<Table, 'x' | 'y' | 'zones'>, devices: Device[]): number {
  let c = falloff(table.x, table.y, devices, 'heater') - falloff(table.x, table.y, devices, 'cooler');
  if (table.zones.includes('draughty')) c -= DRAUGHT_CHILL;
  return Math.round(Math.max(-1, Math.min(1, c)) * 100) / 100;
}

/** Warmth 0..1 (the positive side of the climate). */
export function tableWarmth(table: Pick<Table, 'x' | 'y' | 'zones'>, devices: Device[]): number {
  return Math.max(0, tableClimate(table, devices));
}

/** Coolness 0..1 (the negative side of the climate). */
export function coolness(climate: number): number {
  return Math.max(0, -climate);
}

/** Climate at an arbitrary point (for the heater/cooler advisor). */
export function pointClimate(x: number, y: number, devices: Device[]): number {
  return tableClimate({ x, y, zones: [] }, devices);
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

export function climateLabel(c: number): string {
  if (c >= BESIDE_HEATER) return 'right beside a heater';
  if (c >= WARM_THRESHOLD) return 'warm';
  if (c >= 0.2) return 'mild';
  if (c > -0.2) return 'neutral';
  if (c > COOL_THRESHOLD) return 'cool';
  return 'right by a cooler';
}

/** "warmth 0.6" / "cool 0.7" / "neutral" */
export function climateText(c: number): string {
  if (c >= 0.05) return `warmth ${c.toFixed(1)}`;
  if (c <= -0.05) return `cool ${(-c).toFixed(1)}`;
  return 'neutral';
}
