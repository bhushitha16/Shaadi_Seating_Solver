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
  climateText,
  COOL_THRESHOLD,
  tableClimate,
  tableWarmth,
  WARM_THRESHOLD,
} from './warmth';

export function validate(input: SolveInput): Diagnostic[] {
  const d: Diagnostic[] = [];
  const { guests, tables, devices, constraints } = input;
  const heaters = devices.filter((d) => (d.kind ?? 'heater') === 'heater');
  if (!tables.length) d.push({ level: 'error', message: 'There are no tables yet. Add tables on the Venue tab.' });
  if (!guests.length) d.push({ level: 'error', message: 'There are no guests yet. Import a CSV or load the sample wedding.' });

  const need = guests.reduce((s, g) => s + seatUnits(g), 0);
  const have = tables.reduce((s, t) => s + t.capacity, 0);
  if (tables.length && need > have) {
    const avg = have / tables.length || 10;
    d.push({
      level: 'error',
      message: `Need ${need} seats (each wheelchair takes 1.5), but tables only hold ${have}. Add about ${Math.ceil((need - have) / avg)} more table(s).`,
    });
  }

  const wcNeed = guests.filter((g) => g.wheelchair).length * 1.5;
  const wcHave = tables.filter((t) => t.zones.includes('accessible')).reduce((s, t) => s + t.capacity, 0);
  if (wcNeed > 0 && wcHave === 0) {
    d.push({ level: 'error', message: 'Some guests use wheelchairs but no table is marked accessible.' });
  } else if (wcNeed > wcHave) {
    d.push({ level: 'error', message: `Wheelchair users need ${wcNeed} seat-units at accessible tables, only ${wcHave} available.` });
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
    d.push({ level: 'warning', message: 'No heaters placed. Add heaters on the Venue tab so the solver knows which tables are warm.' });
  } else {
    const warmSeats = tables.filter((t) => tableWarmth(t, devices) >= WARM_THRESHOLD).reduce((s, t) => s + t.capacity, 0);
    const wanted = guests.filter((g) => g.heater === 'prefer').length;
    if (wanted > warmSeats) {
      d.push({
        level: 'info',
        message: `${wanted} guests want to sit near a heater but there are only ${warmSeats} warm seats. Priority: wheelchair users and the elderly (80+), then senior citizens, then everyone else.`,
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
      reasons[g.id] = ['Not seated yet. Click Solve.'];
      continue;
    }
    const cv = clim.get(t.id) ?? 0;
    const wv = Math.max(0, cv);
    r.push(`${t.name} · ${climateText(cv)} (${climateLabel(cv)})`);

    if (g.heater === 'prefer') {
      heaterWanted++;
      if (wv >= WARM_THRESHOLD) {
        heaterMet++;
        r.push('🔥 Wanted a warm spot: got a seat near a heater');
      } else {
        breakdown.heaterWishMissed++;
        const p = heaterPriority(g);
        r.push(
          p === 1
            ? '🥶 Wanted a warm spot, but warm seats went first to wheelchair users, the elderly (80+) and senior citizens'
            : '🥶 Wanted a warm spot, but there weren\'t enough warm seats even for priority guests. Consider adding a heater.',
        );
      }
    } else if (g.heater === 'avoid') {
      avoidWanted++;
      if (cv <= COOL_THRESHOLD) {
        avoidMet++;
        r.push('❄️ Wanted a cool spot: right by a cooler');
      } else if (wv < AVOID_OK) {
        avoidMet++;
        r.push('❄️ Wanted a cool spot: kept away from the heaters');
      } else {
        breakdown.tooWarmForAvoiders++;
        r.push('Wanted a cool spot, but only warmer seats were left near their family');
      }
    }

    if (g.wheelchair) {
      r.push(t.zones.includes('accessible') ? '♿ Accessible table with space for the wheelchair' : '⚠️ Needs an accessible table');
      if (!t.zones.includes('accessible')) breakdown.wheelchairNotAccessible++;
    }
    if (isElderly(g)) {
      if (t.zones.includes('draughty')) {
        breakdown.elderlyInDraught++;
        r.push('⚠️ At a draughty table');
      } else if (hasDraught) {
        r.push('Away from the draughty entrance');
      }
      if (t.zones.includes('near_stage')) breakdown.elderlyByStage++;
    }
    if (isToddler(g)) {
      if (wv >= BESIDE_HEATER) {
        breakdown.toddlerBesideHeater++;
        r.push('⚠️ Small child right beside a heater');
      } else if (heaters.length) {
        r.push('Not right beside a heater (child safety)');
      }
    }

    const fam = families.get(g.partyId) ?? [g];
    if (fam.length > 1) {
      const here = fam.filter((m) => a[m.id] === t.id).length;
      r.push(here === fam.length ? `With their whole family (${fam.length})` : `With ${here} of ${fam.length} from their family; the rest are at a neighbouring table`);
    }

    for (const pid of apartPartners.get(g.id) ?? []) {
      const p = gById.get(pid)!;
      r.push(a[pid] === t.id ? `⚠️ Same table as ${p.name}` : `Kept apart from ${p.name} (${tById.get(a[pid])?.name ?? 'elsewhere'})`);
    }

    if (movedSet.has(g.id)) {
      const from = tById.get(input.previous![g.id]);
      r.push(`↪ Moved from ${from?.name ?? 'a removed table'} to make room for changes`);
      breakdown.moved++;
    } else if (diff?.added.includes(g.id)) {
      r.push('✨ Newly added (late RSVP)');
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
