import { describe, expect, it } from 'vitest';
import { makeLateFamily, makeSampleWedding } from '../shared/sample';
import { guestsToCsv, guestTemplateCsv, parseGuestsCsv, TEMPLATE_HEADER } from '../shared/csv';
import { addTables, applyAutoZones, arrangeTables, rearrangeTables, deviceSpotFree, relocateDevices, distToFeature, hasStageView, inFrontOfStage, KEEP_CLEAR, placeHeaters, PRESETS, shamianaLayout, snapTablesToGrid } from '../shared/layout';
import {
  BESIDE_HEATER,
  COOL_THRESHOLD,
  suggestDevice,
  tableClimate,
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
  devices: sample.devices,
  constraints: sample.constraints,
  mode: 'SOLVE',
});

describe('sample wedding', () => {
  it('has the shape the demo promises', () => {
    const g = sample.guests;
    expect(g).toHaveLength(400);
    expect(sample.tables).toHaveLength(42);
    expect(sample.devices).toHaveLength(6);
    expect(g.filter((x) => x.wheelchair)).toHaveLength(6);
    expect(g.filter((x) => x.ageGroup === 'senior' || x.ageGroup === 'elderly').length).toBeGreaterThanOrEqual(52);
    const wanted = g.filter((x) => x.heater === 'prefer').length;
    const warmSeats = sample.tables.filter((t) => tableWarmth(t, sample.devices) >= 0.5).reduce((s, t) => s + t.capacity, 0);
    expect(wanted).toBeGreaterThan(warmSeats); // demand for warmth deliberately exceeds supply
    expect(g.filter((x) => x.heater === 'avoid').length).toBeGreaterThanOrEqual(20);
  });
});

describe('warmth model', () => {
  it('falls off with distance and moving a heater changes it', () => {
    const t = { x: 100, y: 100, zones: [] as never[] };
    const near = tableWarmth(t, [{ id: 'h', kind: 'heater', x: 110, y: 100, radius: 100 }]);
    const far = tableWarmth(t, [{ id: 'h', kind: 'heater', x: 190, y: 100, radius: 100 }]);
    expect(near).toBeGreaterThan(far);
    expect(tableWarmth(t, [{ id: 'h', kind: 'heater', x: 400, y: 100, radius: 100 }])).toBe(0);
  });
  it('draughty tables are colder', () => {
    const h = [{ id: 'h', kind: 'heater' as const, x: 110, y: 100, radius: 100 }];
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
    for (const g of sample.guests.filter((x) => x.ageGroup === 'elderly' && x.heater === 'prefer')) {
      const t = sample.tables.find((x) => x.id === tableOf(g.id))!;
      expect(tableWarmth(t, sample.devices)).toBeGreaterThanOrEqual(0.5);
    }
  });

  it('keeps toddlers off tables right beside a heater', () => {
    for (const g of sample.guests.filter((x) => x.ageGroup === 'toddler')) {
      const t = sample.tables.find((x) => x.id === tableOf(g.id))!;
      expect(tableWarmth(t, sample.devices)).toBeLessThan(BESIDE_HEATER);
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
  it('guest template has the import columns and imports cleanly', () => {
    const csv = guestTemplateCsv();
    expect(csv.split('\n')[0]).toBe(TEMPLATE_HEADER.join(','));
    const parsed = parseGuestsCsv(csv);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.guests).toHaveLength(5);
    expect(parsed.guests[0]).toMatchObject({ name: 'Kamla Devi Sharma', wheelchair: true, ageGroup: 'elderly', heater: 'prefer' });
    expect(parsed.guests.find((g) => g.name === 'Suresh Mathur')).toMatchObject({ heater: 'avoid', ageGroup: 'senior' });
    expect(parsed.keepApart).toHaveLength(1);
  });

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
    expect(p.guests.map((g) => g.ageGroup)).toEqual(['elderly', 'adult']);
  });

  it('reads age groups written as words', () => {
    const p = parseGuestsCsv('name,age_group\nA,Senior citizens\nB,kids\nC,Teenager\nD,mid aged adults\nE,toddler\nF,\nG,martian\n');
    expect(p.guests.map((g) => g.ageGroup)).toEqual(['senior', 'child', 'teen', 'middle', 'toddler', 'adult', 'adult']);
    expect(p.guests[0].heater).toBe('prefer');
    expect(p.warnings).toHaveLength(1);
  });
});

describe('coolers', () => {
  it('a cooler makes nearby tables cool and cancels a heater', () => {
    const t = { x: 100, y: 100, zones: [] as never[] };
    expect(tableClimate(t, [{ id: 'c', kind: 'cooler', x: 110, y: 100, radius: 100 }])).toBeLessThan(COOL_THRESHOLD);
    const both = tableClimate(t, [
      { id: 'h', kind: 'heater', x: 110, y: 100, radius: 100 },
      { id: 'c', kind: 'cooler', x: 110, y: 100, radius: 100 },
    ]);
    expect(both).toBe(0);
  });

  it('guests who want it cool end up by the cooler; guests who want warmth avoid it', () => {
    const cooler = { id: 'C1', kind: 'cooler' as const, x: 960, y: 530, radius: 170 };
    const input = { ...baseInput(), devices: [...sample.devices, cooler] };
    const out = solveLocal(input, [1, 2], 1200);
    expect(out.hardViolations).toBe(0);
    expect(out.stats.coolSeats).toBeGreaterThan(0);
    const coolTables = new Set(sample.tables.filter((t) => tableClimate(t, input.devices) <= COOL_THRESHOLD).map((t) => t.id));
    const atCool = sample.guests.filter((g) => coolTables.has(out.assignment[g.id]));
    const coolFans = atCool.filter((g) => g.heater === 'avoid').length;
    const warmFans = atCool.filter((g) => g.heater === 'prefer').length;
    expect(coolFans).toBeGreaterThan(warmFans);
  });

  it('the advisor can suggest a cooler', () => {
    const out = solveLocal(baseInput(), [1], 800);
    const s = suggestDevice(baseInput(), out.assignment, 'cooler');
    // either it finds a helpful spot or reports none; it must never suggest a harmful one
    if (s) expect(s.gain).toBeGreaterThan(0);
  });
});

describe('venue layout', () => {
  it('derives zones from features and updates them when a feature moves', () => {
    const layout = shamianaLayout();
    const tables = applyAutoZones(sample.tables, layout);
    expect(tables).toBe(sample.tables); // sample zones already match the layout
    const moved = { ...layout, features: layout.features.map((f) => (f.kind === 'entrance' ? { ...f, x: 0, y: 150, w: 20, h: 100 } : f)) };
    const re = applyAutoZones(sample.tables, moved);
    expect(re.find((t) => t.id === 'T1')!.zones).toContain('draughty');
    expect(re.find((t) => t.id === 'T39')!.zones).not.toContain('draughty');
  });

  it('keeps hand-edited zones', () => {
    const layout = shamianaLayout();
    const tables = sample.tables.map((t) => (t.id === 'T20' ? { ...t, zones: ['accessible' as const], manualZones: true } : t));
    expect(applyAutoZones(tables, layout).find((t) => t.id === 'T20')!.zones).toEqual(['accessible']);
  });

  for (const preset of PRESETS) {
    it(`preset "${preset.name}" fits ${preset.tables} tables that can seat the sample`, () => {
      const tables = arrangeTables(preset.layout, preset.tables, 10);
      expect(tables).toHaveLength(preset.tables);
      expect(tables.some((t) => t.zones.includes('accessible'))).toBe(true);
      const devices = preset.heaters ? [...placeHeaters(tables, preset.heaters, preset.coolers), ...preset.coolers] : sample.devices;
      if (preset.heaters) {
        // every auto-placed heater makes at least two tables warm
        const warm = tables.filter((t) => tableClimate(t, devices) >= 0.5).length;
        expect(warm).toBeGreaterThanOrEqual(2 * preset.heaters);
      }
      const out = solveLocal({ ...baseInput(), tables, devices }, [1], 600);
      expect(out.hardViolations).toBe(0);
    });
  }
});

describe('grid', () => {
  for (const metres of [0.5, 1, 2]) {
    it(`tidying onto a ${metres} m grid puts every table on the grid without overlaps`, () => {
      const g = metres * 50;
      const snapped = snapTablesToGrid(sample.tables, g, shamianaLayout());
      for (const t of snapped) {
        expect(t.x % g).toBe(0);
        expect(t.y % g).toBe(0);
      }
      for (let i = 0; i < snapped.length; i++)
        for (let j = i + 1; j < snapped.length; j++) expect(Math.hypot(snapped[i].x - snapped[j].x, snapped[i].y - snapped[j].y)).toBeGreaterThanOrEqual(90);
    });
  }
});

describe('auto-arrange rules', () => {
  for (const preset of PRESETS) {
    const tables = arrangeTables(preset.layout, preset.tables, 10);
    const L = preset.layout;
    it(`${preset.name}: every table is in front of the stage`, () => {
      const stage = L.features.find((f) => f.kind === 'stage')!;
      for (const t of tables) expect(inFrontOfStage(t.x, t.y, stage, L)).toBe(true);
    });
    it(`${preset.name}: ramp path, entrance walkway, dance floor and buffet stay clear`, () => {
      for (const t of tables)
        for (const f of L.features) expect(distToFeature(t.x, t.y, f)).toBeGreaterThanOrEqual(48 + KEEP_CLEAR[f.kind] - 1);
    });
    it(`${preset.name}: at least 4 accessible tables beside the ramp`, () => {
      expect(tables.filter((t) => t.zones.includes('accessible')).length).toBeGreaterThanOrEqual(4);
    });
  }

  it('fills from the front, and uses seats behind a pillar only when it has to', () => {
    const L = PRESETS.find((p) => p.id === 'banquet')!.layout;
    const few = arrangeTables(L, 12, 10, 1, { accessibleTables: 0 });
    expect(few.every((t) => hasStageView(t.x, t.y, L))).toBe(true);
    const stage = L.features.find((f) => f.kind === 'stage')!;
    const avgDist = (ts: typeof few) => ts.reduce((s, t) => s + Math.abs(stage.x - t.x), 0) / ts.length;
    expect(avgDist(few)).toBeLessThan(avgDist(arrangeTables(L, 42, 10, 1, { accessibleTables: 0 })));
  });
});

describe('heaters and coolers after auto-arrange', () => {
  it('moves devices that end up under a table or on the ramp, leaves the rest alone', () => {
    const L = shamianaLayout();
    const tables = arrangeTables(L, 42, 10);
    const devices = [
      { id: 'onTable', kind: 'heater' as const, x: tables[5].x + 5, y: tables[5].y, radius: 140 },
      { id: 'onRamp', kind: 'cooler' as const, x: 8, y: 300, radius: 120 },
      { id: 'fine', kind: 'heater' as const, x: 0, y: 0, radius: 140 },
    ];
    // find a genuinely free spot for the "fine" one
    outer: for (let x = 20; x < L.width; x += 10)
      for (let y = 20; y < L.height; y += 10)
        if (deviceSpotFree(x, y, tables, L)) {
          devices[2].x = x;
          devices[2].y = y;
          break outer;
        }
    const { devices: out, moved } = relocateDevices(devices, tables, L);
    expect(moved.sort()).toEqual(['onRamp', 'onTable']);
    expect(out[2]).toEqual(devices[2]);
    out.forEach((d, i) => expect(deviceSpotFree(d.x, d.y, tables, L, out.filter((_, k) => k !== i))).toBe(true));
    // moved to somewhere close, not across the hall
    expect(Math.hypot(out[0].x - devices[0].x, out[0].y - devices[0].y)).toBeLessThan(80);
  });

  it('every preset: re-arranging tables leaves no device in the way', () => {
    for (const pr of PRESETS) {
      const sample = makeSampleWedding();
      const tables = arrangeTables(pr.layout, 42, 10);
      const { devices } = relocateDevices(sample.devices, tables, pr.layout);
      devices.forEach((d, i) => expect(deviceSpotFree(d.x, d.y, tables, pr.layout, devices.filter((_, k) => k !== i), 12)).toBe(true));
    }
  });
});

describe('auto-arrange packs towards the stage', () => {
  it('the row in front of the stage is as close as the walkway allows, and empty space ends up at the back', () => {
    const L = shamianaLayout();
    const stage = L.features.find((f) => f.kind === 'stage')!;
    const tables = arrangeTables(L, 20, 10);
    const stageBottom = stage.y + stage.h;
    const firstRow = Math.min(...tables.filter((t) => t.x > stage.x && t.x < stage.x + stage.w).map((t) => t.y - stageBottom));
    expect(firstRow).toBeLessThanOrEqual(48 + KEEP_CLEAR.stage + 2);
    // apart from the wheelchair tables along the ramp, nothing in the back third when only 20 tables are needed
    expect(tables.filter((t) => !t.zones.includes('accessible')).every((t) => t.y < L.height * 0.7)).toBe(true);
  });
});

describe('table count changes', () => {
  const layout = shamianaLayout();
  it('adds tables in free spots without moving existing ones', () => {
    const base = arrangeTables(layout, 30, 10);
    const added = addTables(base, layout, 5, 10);
    expect(added).toHaveLength(5);
    expect(added.map((t) => t.id)).toEqual(['T31', 'T32', 'T33', 'T34', 'T35']);
    for (const a of added) for (const t of base) expect(Math.hypot(a.x - t.x, a.y - t.y)).toBeGreaterThanOrEqual(96);
  });
  it('reports when there is no room for more tables', () => {
    const packed = arrangeTables(layout, 400, 10);
    const full = [...packed, ...addTables(packed, layout, 200, 10)];
    expect(addTables(full, layout, 3, 10)).toHaveLength(0);
  });
  it('re-arranges tables keeping ids, names and seats', () => {
    const base = arrangeTables(layout, 20, 10).map((t, i) => ({ ...t, x: 300 + i, y: 300, capacity: i % 2 ? 8 : 10, name: `Custom ${i}` }));
    const out = rearrangeTables(base, layout)!;
    expect(out.map((t) => [t.id, t.name, t.capacity])).toEqual(base.map((t) => [t.id, t.name, t.capacity]));
    const spots = new Set(out.map((t) => `${t.x},${t.y}`));
    expect(spots.size).toBe(20);
  });
});
