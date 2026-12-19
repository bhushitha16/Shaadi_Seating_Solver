// Validation, explanations, stats and diff for a finished seating plan.

import type { Diagnostic, Guest, PlanDiff, PlanStats, RunResult, SolveInput, SolveOutput, Table } from './types';
import {
  AVOID_OK,
  BESIDE_HEATER,
  heaterPriority,
  isElderly,
  isToddler,
  seatUnits,
  climateLabel,
  COOL_THRESHOLD,
  tableClimate,
  tableWarmth,
  WARM_THRESHOLD,
} from './warmth';

/** Reason prefixes for unmet climate requests (the UI filters on these). */
export const MISSED_WARM = 'Warm seat requested: not available';
export const MISSED_COOL = 'Cool seat requested: not available';

export function validate(input: SolveInput): Diagnostic[] {
  const d: Diagnostic[] = [];
  const { guests, tables, devices, constraints } = input;
  const heaters = devices.filter((d) => (d.kind ?? 'heater') === 'heater');
  if (!tables.length) d.push({ level: 'error', message: 'No tables have been added. Add tables on the Venue tab.' });
  if (!guests.length) d.push({ level: 'error', message: 'No guests have been added. Import a guest list to continue.' });

  const need = guests.reduce((s, g) => s + seatUnits(g), 0);
  const have = tables.reduce((s, t) => s + t.capacity, 0);
  if (tables.length && need > have) {
    const avg = have / tables.length || 10;
    d.push({
      level: 'error',
      message: `${need} seats are required (wheelchair users count as 1.5), but the tables hold ${have}. Add approximately ${Math.ceil((need - have) / avg)} more table(s).`,
    });
  }

  const wcNeed = guests.filter((g) => g.wheelchair).length * 1.5;
  const wcHave = tables.filter((t) => t.zones.includes('accessible')).reduce((s, t) => s + t.capacity, 0);
  if (wcNeed > 0 && wcHave === 0) {
    d.push({ level: 'error', message: 'Some guests use wheelchairs, but no table is marked accessible.' });
  } else if (wcNeed > wcHave) {
    d.push({ level: 'error', message: `Wheelchair users require ${wcNeed} seat units at accessible tables; ${wcHave} are available.` });
  }

  const byId = new Map(guests.map((g) => [g.id, g]));
  for (const [a, b] of constraints.keepApart ?? []) {
    const ga = byId.get(a);
    const gb = byId.get(b);
    if (!ga || !gb) {
      d.push({ level: 'warning', message: `A keep-apart rule refers to a guest who isn't on the list any more (${!ga ? a : b}).` });
    } else if (ga.partyId === gb.partyId) {
      d.push({ level: 'warning', message: `${ga.name} and ${gb.name} are in the same family but must be kept apart, so their family will be split over neighbouring tables.` });
    }
  }

  if (!heaters.length) {
    d.push({ level: 'warning', message: 'No heaters have been placed. Add heaters on the Venue tab.' });
  } else {
    const warmSeats = tables.filter((t) => tableWarmth(t, devices) >= WARM_THRESHOLD).reduce((s, t) => s + t.capacity, 0);
    const wanted = guests.filter((g) => g.heater === 'prefer').length;
    if (wanted > warmSeats) {
      d.push({
        level: 'info',
        message: `${wanted} guests requested a warm seat; ${warmSeats} are available. Priority is given to wheelchair users and guests aged 80+, then senior citizens.`,
      });
    }
  }
  return d;
}

export function hasErrors(d: Diagnostic[]): boolean {
  return d.some((x) => x.level === 'error');
}

/** Pick the best of several optimisation runs: fewest hard violations, then lowest penalty. */
export function pickBest(runs: RunResult[]): RunResult {
  return [...runs].sort((a, b) => a.hardViolations - b.hardViolations || a.penalty - b.penalty)[0];
}

export function computeDiff(guests: Guest[], previous: Record<string, string> | undefined, assignment: Record<string, string>): PlanDiff | undefined {
  if (!previous || !Object.keys(previous).length) return undefined;
  const now = new Set(guests.map((g) => g.id));
  const moved: string[] = [];
  const added: string[] = [];
  let unchanged = 0;
  for (const g of guests) {
    const before = previous[g.id];
    if (before === undefined) added.push(g.id);
    else if (before !== assignment[g.id]) moved.push(g.id);
    else unchanged++;
  }
  const removed = Object.keys(previous).filter((id) => !now.has(id));
  return { moved, added, removed, unchanged };
}

/** Full report for a plan: hard violations, soft-penalty breakdown, stats and a reason list per guest. */
export function buildReport(input: SolveInput, best: RunResult, runs?: RunResult[]): SolveOutput {
  const { guests, tables, devices, constraints } = input;
  const heaters = devices.filter((d) => (d.kind ?? 'heater') === 'heater');
  const tById = new Map<string, Table>(tables.map((t) => [t.id, t]));
  const gById = new Map(guests.map((g) => [g.id, g]));
  const clim = new Map(tables.map((t) => [t.id, tableClimate(t, devices)]));
  const warm = new Map([...clim].map(([id, c]) => [id, Math.max(0, c)]));
  const a = best.assignment;

  const breakdown: Record<string, number> = {
    overCapacity: 0,
    wheelchairNotAccessible: 0,
    keepApartBroken: 0,
    heaterWishMissed: 0,
    tooWarmForAvoiders: 0,
    elderlyInDraught: 0,
    toddlerBesideHeater: 0,
    elderlyByStage: 0,
    familySplit: 0,
    friendsApart: 0,
    moved: 0,
  };

  const load = new Map<string, number>();
  for (const g of guests) {
    const tid = a[g.id];
    if (tid) load.set(tid, (load.get(tid) ?? 0) + seatUnits(g));
  }
  for (const t of tables) if ((load.get(t.id) ?? 0) > t.capacity) breakdown.overCapacity++;

  const apartPartners = new Map<string, string[]>();
  for (const [x, y] of constraints.keepApart ?? []) {
    if (!gById.has(x) || !gById.has(y)) continue;
    apartPartners.set(x, [...(apartPartners.get(x) ?? []), y]);
    apartPartners.set(y, [...(apartPartners.get(y) ?? []), x]);
    if (a[x] && a[x] === a[y]) breakdown.keepApartBroken++;
  }

  const families = new Map<string, Guest[]>();
  for (const g of guests) families.set(g.partyId, [...(families.get(g.partyId) ?? []), g]);

  const diff = computeDiff(guests, input.previous, a);
  const movedSet = new Set(diff?.moved ?? []);
  const hasDraught = tables.some((t) => t.zones.includes('draughty'));

  const reasons: Record<string, string[]> = {};
  let heaterWanted = 0;
  let heaterMet = 0;
  let avoidWanted = 0;
  let avoidMet = 0;

  for (const g of guests) {
    const t = tById.get(a[g.id]);
    const r: string[] = [];
    if (!t) {
      reasons[g.id] = ['Not yet seated.'];
      continue;
    }
    const cv = clim.get(t.id) ?? 0;
    const wv = Math.max(0, cv);
    r.push(`${t.name} (${climateLabel(cv)}).`);

    if (g.heater === 'prefer') {
      heaterWanted++;
      if (wv >= WARM_THRESHOLD) {
        heaterMet++;
        r.push('Warm seat requested: seated near a heater.');
      } else {
        breakdown.heaterWishMissed++;
        const p = heaterPriority(g);
        r.push(
          p === 1
            ? `${MISSED_WARM}. Warm seats are allocated first to wheelchair users, guests aged 80+ and senior citizens.`
            : `${MISSED_WARM}. There are not enough warm seats for priority guests; an additional heater is recommended.`,
        );
      }
    } else if (g.heater === 'avoid') {
      avoidWanted++;
      if (cv <= COOL_THRESHOLD) {
        avoidMet++;
        r.push('Cool seat requested: seated near a cooler.');
      } else if (wv < AVOID_OK) {
        avoidMet++;
        r.push('Cool seat requested: seated away from heaters.');
      } else {
        breakdown.tooWarmForAvoiders++;
        r.push(`${MISSED_COOL}. Only warmer seats were available near their party.`);
      }
    }

    if (g.wheelchair) {
      r.push(t.zones.includes('accessible') ? 'Accessible table with wheelchair space.' : 'Warning: requires an accessible table.');
      if (!t.zones.includes('accessible')) breakdown.wheelchairNotAccessible++;
    }
    if (isElderly(g)) {
      if (t.zones.includes('draughty')) {
        breakdown.elderlyInDraught++;
        r.push('Warning: seated at a draughty table.');
      } else if (hasDraught) {
        r.push('Seated away from the entrance.');
      }
      if (t.zones.includes('near_stage')) breakdown.elderlyByStage++;
    }
    if (isToddler(g)) {
      if (wv >= BESIDE_HEATER) {
        breakdown.toddlerBesideHeater++;
        r.push('Warning: young child seated beside a heater.');
      } else if (heaters.length) {
        r.push('Seated away from heaters (child safety).');
      }
    }

    const fam = families.get(g.partyId) ?? [g];
    if (fam.length > 1) {
      const here = fam.filter((m) => a[m.id] === t.id).length;
      r.push(here === fam.length ? `Seated with their full party (${fam.length}).` : `${here} of ${fam.length} from their party at this table; the others are at an adjacent table.`);
    }

    for (const pid of apartPartners.get(g.id) ?? []) {
      const p = gById.get(pid)!;
      r.push(a[pid] === t.id ? `Warning: same table as ${p.name}.` : `Kept apart from ${p.name} (${tById.get(a[pid])?.name ?? 'another table'}).`);
    }

    if (movedSet.has(g.id)) {
      const from = tById.get(input.previous![g.id]);
      r.push(`Moved from ${from?.name ?? 'a removed table'} to accommodate changes.`);
      breakdown.moved++;
    } else if (diff?.added.includes(g.id)) {
      r.push('Late RSVP.');
    }
    reasons[g.id] = r;
  }

  let familiesTogether = 0;
  for (const fam of families.values()) {
    const ts = new Set(fam.map((m) => a[m.id]));
    if (ts.size === 1) familiesTogether++;
    else breakdown.familySplit++;
  }

  for (const g of guests) {
    for (const k of g.knows ?? []) if (gById.has(k) && g.id < k && a[g.id] !== a[k]) breakdown.friendsApart++;
  }

  const stats: PlanStats = {
    guests: guests.length,
    seatsUsed: guests.reduce((s, g) => s + seatUnits(g), 0),
    seatsTotal: tables.reduce((s, t) => s + t.capacity, 0),
    warmSeats: tables.filter((t) => (warm.get(t.id) ?? 0) >= WARM_THRESHOLD).reduce((s, t) => s + t.capacity, 0),
    coolSeats: tables.filter((t) => (clim.get(t.id) ?? 0) <= COOL_THRESHOLD).reduce((s, t) => s + t.capacity, 0),
    heaterWanted,
    heaterMet,
    avoidWanted,
    avoidMet,
    familiesTogether,
    families: families.size,
  };

  const hardViolations = breakdown.overCapacity + breakdown.wheelchairNotAccessible + breakdown.keepApartBroken;
  return {
    ...best,
    hardViolations,
    breakdown,
    reasons,
    stats,
    diagnostics: validate(input),
    diff,
    runs: runs?.map((r) => ({ seed: r.seed, penalty: r.penalty, hardViolations: r.hardViolations })),
    solvedBy: 'browser',
  };
}
