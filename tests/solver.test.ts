import { describe, expect, it } from 'vitest';
import { makeLateFamily, makeSampleWedding } from '../shared/sample';
import { guestsToCsv, parseGuestsCsv } from '../shared/csv';
import {
  BESIDE_HEATER,
  optimize,
  seatUnits,
  solveLocal,
  suggestHeater,
  tableWarmth,
  validate,
  type SolveInput,
} from '../shared/solver';

const sample = makeSampleWedding();
const baseInput = (): SolveInput => ({
  guests: sample.guests,
  tables: sample.tables,
  heaters: sample.heaters,
  constraints: sample.constraints,
  mode: 'SOLVE',
});

describe('sample wedding', () => {
  it('has the shape the demo promises', () => {
    const g = sample.guests;
    expect(g).toHaveLength(400);
    expect(sample.tables).toHaveLength(42);
    expect(sample.heaters).toHaveLength(6);
    expect(g.filter((x) => x.wheelchair)).toHaveLength(6);
    expect(g.filter((x) => (x.age ?? 0) >= 65).length).toBeGreaterThanOrEqual(52);
    const wanted = g.filter((x) => x.heater === 'prefer').length;
    const warmSeats = sample.tables.filter((t) => tableWarmth(t, sample.heaters) >= 0.5).reduce((s, t) => s + t.capacity, 0);
    expect(wanted).toBeGreaterThan(warmSeats); // demand for warmth deliberately exceeds supply
    expect(g.filter((x) => x.heater === 'avoid').length).toBeGreaterThanOrEqual(20);
  });
});

describe('warmth model', () => {
  it('falls off with distance and moving a heater changes it', () => {
    const t = { x: 100, y: 100, zones: [] as never[] };
    const near = tableWarmth(t, [{ id: 'h', x: 110, y: 100, radius: 100 }]);
    const far = tableWarmth(t, [{ id: 'h', x: 190, y: 100, radius: 100 }]);
    expect(near).toBeGreaterThan(far);
    expect(tableWarmth(t, [{ id: 'h', x: 400, y: 100, radius: 100 }])).toBe(0);
  });
  it('draughty tables are colder', () => {
    const h = [{ id: 'h', x: 110, y: 100, radius: 100 }];
    expect(tableWarmth({ x: 100, y: 100, zones: ['draughty'] }, h)).toBeLessThan(tableWarmth({ x: 100, y: 100, zones: [] }, h));
  });
});

describe('solve', () => {
  const out = solveLocal(baseInput(), [1, 2], 1200);
  const tableOf = (id: string) => out.assignment[id];

  it('seats everyone with zero hard violations', () => {
    expect(Object.keys(out.assignment)).toHaveLength(400);
    expect(out.hardViolations).toBe(0);
  });

  it('respects table capacity (wheelchair = 1.5 seats)', () => {
    for (const t of sample.tables) {
      const load = sample.guests.filter((g) => tableOf(g.id) === t.id).reduce((s, g) => s + seatUnits(g), 0);
      expect(load).toBeLessThanOrEqual(t.capacity);
    }
  });

  it('puts every wheelchair user at an accessible table', () => {
    for (const g of sample.guests.filter((x) => x.wheelchair)) {
      const t = sample.tables.find((x) => x.id === tableOf(g.id))!;
      expect(t.zones).toContain('accessible');
    }
  });

  it('gives every 80+ guest who wants a heater a warm table', () => {
    for (const g of sample.guests.filter((x) => (x.age ?? 0) >= 80 && x.heater === 'prefer')) {
      const t = sample.tables.find((x) => x.id === tableOf(g.id))!;
      expect(tableWarmth(t, sample.heaters)).toBeGreaterThanOrEqual(0.5);
    }
  });

  it('keeps toddlers off tables right beside a heater', () => {
    for (const g of sample.guests.filter((x) => x.child && (x.age ?? 99) < 5)) {
      const t = sample.tables.find((x) => x.id === tableOf(g.id))!;
      expect(tableWarmth(t, sample.heaters)).toBeLessThan(BESIDE_HEATER);
    }
  });

  it('explains every seat', () => {
    expect(Object.keys(out.reasons)).toHaveLength(400);
    const [a, b] = sample.constraints.keepApart[0];
    expect(out.reasons[a].some((r) => r.startsWith('Kept apart from'))).toBe(true);
    expect(out.reasons[b].some((r) => r.startsWith('Kept apart from'))).toBe(true);
  });
});

describe('keep-apart', () => {
  it('never seats the two uncles together, over many seeds', () => {
    const [a, b] = sample.constraints.keepApart[0];
    for (let seed = 1; seed <= 50; seed++) {
      const r = optimize(baseInput(), { seed, maxIterations: 3000, timeBudgetMs: 10_000 });
      expect(r.assignment[a]).not.toBe(r.assignment[b]);
    }
  });
});

describe('repair after a late RSVP', () => {
  it('seats the new family and moves few existing guests', () => {
    const first = solveLocal(baseInput(), [1], 1200);
    const late = makeLateFamily(401);
    const repaired = solveLocal(
      { ...baseInput(), guests: [...sample.guests, ...late], previous: first.assignment, mode: 'REPAIR' },
      [1, 2],
      1200,
    );
    expect(repaired.hardViolations).toBe(0);
    expect(repaired.diff!.added).toHaveLength(6);
    expect(repaired.diff!.moved.length).toBeLessThan(20);
    const shanti = late[0];
    const t = sample.tables.find((x) => x.id === repaired.assignment[shanti.id])!;
    expect(t.zones).toContain('accessible');
  });

  it('never leaves a hard violation, even with a very short search (15 seeds)', () => {
    const first = optimize(baseInput(), { seed: 1, maxIterations: 20_000, timeBudgetMs: 10_000 });
    const guests = [...sample.guests, ...makeLateFamily(401)];
    for (let seed = 1; seed <= 15; seed++) {
      const r = optimize({ ...baseInput(), guests, previous: first.assignment, mode: 'REPAIR' }, { seed, maxIterations: 500, timeBudgetMs: 10_000 });
      expect(r.hardViolations).toBe(0);
    }
  });

  it('handles removed guests', () => {
    const first = solveLocal(baseInput(), [1], 800);
    const fewer = sample.guests.slice(10);
    const repaired = solveLocal({ ...baseInput(), guests: fewer, previous: first.assignment, mode: 'REPAIR' }, [1], 800);
    expect(repaired.diff!.removed).toHaveLength(10);
    expect(repaired.diff!.moved.length).toBeLessThan(10);
  });
});

describe('infeasible input', () => {
  it('explains instead of crashing when accessible seats run out', () => {
    const many = sample.guests.map((g, i) => (i < 60 ? { ...g, wheelchair: true } : g));
    const input = { ...baseInput(), guests: many };
    const d = validate(input);
    expect(d.some((x) => x.level === 'error' && x.message.includes('accessible'))).toBe(true);
    const out = solveLocal(input, [1], 200);
    expect(out.diagnostics.some((x) => x.level === 'error')).toBe(true);
  });

  it('reports not enough seats', () => {
    const d = validate({ ...baseInput(), tables: sample.tables.slice(0, 10) });
    expect(d.some((x) => x.level === 'error' && x.message.includes('more table'))).toBe(true);
  });
});

describe('heater advisor', () => {
  it('finds a spot that meets more heater wishes', () => {
    const out = solveLocal(baseInput(), [1], 800);
    const s = suggestHeater(baseInput(), out.assignment);
    expect(s).not.toBeNull();
    expect(s!.gain).toBeGreaterThan(0);
  });
});

describe('csv', () => {
  it('round-trips guests and the keep-apart pair', () => {
    const csv = guestsToCsv(sample.guests, sample.constraints.keepApart);
    const parsed = parseGuestsCsv(csv);
    expect(parsed.guests).toHaveLength(400);
    expect(parsed.keepApart).toHaveLength(1);
    expect(parsed.guests.filter((g) => g.heater === 'prefer').length).toBe(sample.guests.filter((g) => g.heater === 'prefer').length);
    expect(parsed.warnings).toEqual([]);
  });

  it('accepts a minimal sheet with just names and ages', () => {
    const p = parseGuestsCsv('Name,Age\nKamla Devi,82\nRohan,25\n');
    expect(p.guests).toHaveLength(2);
    expect(p.guests[0].heater).toBe('prefer');
    expect(p.guests[1].heater).toBe('neutral');
  });
});
