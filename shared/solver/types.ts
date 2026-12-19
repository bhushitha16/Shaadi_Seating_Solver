// Shared types for the Shaadi Seating Solver.
// Used by the React app, the Lambda functions and the tests.

export type Zone = 'draughty' | 'accessible' | 'near_stage';
/** Climate wish: 'prefer' = wants a warm spot, 'avoid' = wants a cool spot (away from heaters, near coolers). */
export type HeaterPref = 'prefer' | 'neutral' | 'avoid';
export type Side = 'bride' | 'groom';
export type AgeGroup = 'toddler' | 'child' | 'teen' | 'adult' | 'middle' | 'senior' | 'elderly';

export interface Guest {
  id: string;
  name: string;
  partyId: string;
  side: Side;
  ageGroup: AgeGroup;
  wheelchair: boolean;
  heater: HeaterPref;
  /** ids of other guests this guest would like to sit with */
  knows: string[];
}

export interface Table {
  id: string;
  name: string;
  capacity: number;
  zones: Zone[];
  x: number;
  y: number;
  /** true once the planner edits zones by hand; otherwise zones are derived from the venue layout */
  manualZones?: boolean;
}

export type DeviceKind = 'heater' | 'cooler';

/** A patio heater or an air cooler / fan on the floor plan. Units: 50 floor-plan units = 1 metre. */
export interface Device {
  id: string;
  kind: DeviceKind;
  x: number;
  y: number;
  radius: number;
}

export interface Constraints {
  keepApart: [string, string][];
  keepTogether: string[][];
}

export interface Weights {
  /** per (1 - warmth) for a guest who prefers the heater, multiplied by their priority */
  warmthPrefer: number;
  /** per warmth for a guest who wants a cool spot */
  warmthAvoid: number;
  /** per (1 - coolness) for a guest who wants a cool spot (only matters once coolers exist) */
  coolWish: number;
  /** elderly guest (65+) at a draughty table */
  draughtElderly: number;
  /** child under 5 at a table right beside a heater (safety) */
  childHeater: number;
  /** elderly guest at a table by the stage speakers */
  stageElderly: number;
  /** per unit of distance (in table spacings) between chunks of the same family */
  familySplit: number;
  /** per pair of guests who know each other but sit apart */
  knows: number;
  /** per guest moved away from their previous table (repair mode) */
  move: number;
}

export const DEFAULT_WEIGHTS: Weights = {
  warmthPrefer: 10,
  warmthAvoid: 8,
  coolWish: 5,
  draughtElderly: 25,
  childHeater: 60,
  stageElderly: 6,
  familySplit: 15,
  knows: 4,
  move: 12,
};

export type SolveMode = 'SOLVE' | 'REPAIR';

export interface SolveInput {
  guests: Guest[];
  tables: Table[];
  devices: Device[];
  constraints: Constraints;
  weights?: Partial<Weights>;
  /** guestId -> tableId from the plan being repaired */
  previous?: Record<string, string>;
  mode: SolveMode;
  seed?: number;
  timeBudgetMs?: number;
}

/** What one optimisation run returns. Compact so six of them fit in a Step Functions payload. */
export interface RunResult {
  seed: number;
  penalty: number;
  hardViolations: number;
  assignment: Record<string, string>;
}

export interface Diagnostic {
  level: 'error' | 'warning' | 'info';
  message: string;
}

export interface PlanStats {
  guests: number;
  seatsUsed: number;
  seatsTotal: number;
  warmSeats: number;
  coolSeats: number;
  heaterWanted: number;
  heaterMet: number;
  avoidWanted: number;
  avoidMet: number;
  familiesTogether: number;
  families: number;
}

export interface PlanDiff {
  moved: string[];
  added: string[];
  removed: string[];
  unchanged: number;
}

export interface SolveOutput extends RunResult {
  breakdown: Record<string, number>;
  reasons: Record<string, string[]>;
  stats: PlanStats;
  diagnostics: Diagnostic[];
  diff?: PlanDiff;
  runs?: { seed: number; penalty: number; hardViolations: number }[];
  solvedBy: 'aws-step-functions' | 'browser';
  elapsedMs?: number;
}
