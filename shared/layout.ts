// Venue layout: the building's shape and fixed features, and the table zones they imply.
// Scale: 50 floor-plan units = 1 metre.

import type { Device, Table, Zone } from './solver/types';

export const UNITS_PER_METRE = 50;
export const toMetres = (u: number) => Math.round((u / UNITS_PER_METRE) * 10) / 10;
export const fromMetres = (m: number) => Math.round(m * UNITS_PER_METRE);

export type FeatureKind = 'stage' | 'entrance' | 'ramp' | 'dance_floor' | 'buffet' | 'pillar';

export interface Feature {
  id: string;
  kind: FeatureKind;
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
}

export interface VenueLayout {
  width: number;
  height: number;
  features: Feature[];
}

export interface FeatureInfo {
  label: string;
  icon: string;
  /** zone given to tables within `reach` units of the feature's edge */
  zone?: Zone;
  reach?: number;
  defaultSize: { w: number; h: number };
  help: string;
}

export const FEATURES: Record<FeatureKind, FeatureInfo> = {
  stage: { label: 'Stage / mandap', icon: '🎵', zone: 'near_stage', reach: 120, defaultSize: { w: 240, h: 60 }, help: 'Tables close to it are loud, so elders are kept away. Auto-arrange only puts tables in front of it, with a gap.' },
  entrance: { label: 'Entrance / open side', icon: '🚪', zone: 'draughty', reach: 180, defaultSize: { w: 200, h: 20 }, help: 'Tables close to it are draughty: colder, and elders are kept away. Auto-arrange keeps a 1.2 m walkway clear.' },
  ramp: { label: 'Ramp / step-free access', icon: '♿', zone: 'accessible', reach: 150, defaultSize: { w: 16, h: 200 }, help: 'Tables close to it are wheelchair accessible. Auto-arrange keeps a 0.8 m path clear and puts a row of tables beside it.' },
  dance_floor: { label: 'Dance floor / DJ', icon: '💃', zone: 'near_stage', reach: 110, defaultSize: { w: 200, h: 150 }, help: 'Tables close to it are loud. Auto-arrange keeps it clear.' },
  buffet: { label: 'Buffet counter', icon: '🍽️', defaultSize: { w: 220, h: 50 }, help: 'Auto-arrange leaves room to queue, and prefers seats whose view of the stage it doesn\'t block.' },
  pillar: { label: 'Pillar', icon: '▪️', defaultSize: { w: 30, h: 30 }, help: 'Auto-arrange avoids it, and prefers seats whose view of the stage it doesn\'t block.' },
};

/** Distance from a point to the nearest edge of a feature (0 if inside). */
export function distToFeature(x: number, y: number, f: Feature): number {
  const dx = Math.max(f.x - x, 0, x - (f.x + f.w));
  const dy = Math.max(f.y - y, 0, y - (f.y + f.h));
  return Math.hypot(dx, dy);
}

export function zonesFor(x: number, y: number, layout: VenueLayout): Zone[] {
  const zones = new Set<Zone>();
  for (const f of layout.features) {
    const info = FEATURES[f.kind];
    if (info?.zone && info.reach !== undefined && distToFeature(x, y, f) <= info.reach) zones.add(info.zone);
  }
  return [...zones];
}

/** Recompute zones of every table that hasn't been edited by hand. Returns the same array if nothing changed. */
export function applyAutoZones(tables: Table[], layout: VenueLayout): Table[] {
  let changed = false;
  const next = tables.map((t) => {
    if (t.manualZones) return t;
    const z = zonesFor(t.x, t.y, layout).sort();
    const cur = [...t.zones].sort();
    if (z.length === cur.length && z.every((v, i) => v === cur[i])) return t;
    changed = true;
    return { ...t, zones: z };
  });
  return changed ? next : tables;
}

const TABLE_CLEARANCE = 48; // table + seat ring radius

/** Extra clear space kept around each feature when auto-arranging (on top of the table's own radius). */
export const KEEP_CLEAR: Record<FeatureKind, number> = {
  stage: 50, // a gap in front of the mandap
  dance_floor: 15,
  buffet: 35, // room to queue
  pillar: 8,
  ramp: 40, // ~0.8 m wheelchair path
  entrance: 60, // ~1.2 m walkway
};

type Facing = 'up' | 'down' | 'left' | 'right';

/** A stage faces away from the wall it stands against (wide stages face up/down, deep ones left/right). */
export function stageFacing(stage: Feature, layout: VenueLayout): Facing {
  if (stage.w >= stage.h) return stage.y + stage.h / 2 < layout.height / 2 ? 'down' : 'up';
  return stage.x + stage.w / 2 < layout.width / 2 ? 'right' : 'left';
}

function stageFront(stage: Feature, facing: Facing): { x: number; y: number } {
  switch (facing) {
    case 'down':
      return { x: stage.x + stage.w / 2, y: stage.y + stage.h };
    case 'up':
      return { x: stage.x + stage.w / 2, y: stage.y };
    case 'right':
      return { x: stage.x + stage.w, y: stage.y + stage.h / 2 };
    case 'left':
      return { x: stage.x, y: stage.y + stage.h / 2 };
  }
}

/** Is the point in front of the stage (not behind it or level with its sides)? */
export function inFrontOfStage(x: number, y: number, stage: Feature, layout: VenueLayout): boolean {
  switch (stageFacing(stage, layout)) {
    case 'down':
      return y >= stage.y + stage.h;
    case 'up':
      return y <= stage.y;
    case 'right':
      return x >= stage.x + stage.w;
    case 'left':
      return x <= stage.x;
  }
}

function segmentHitsRect(x1: number, y1: number, x2: number, y2: number, f: Feature, pad = 4): boolean {
  const steps = Math.max(2, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 8));
  for (let i = 1; i < steps; i++) {
    const x = x1 + ((x2 - x1) * i) / steps;
    const y = y1 + ((y2 - y1) * i) / steps;
    if (x >= f.x - pad && x <= f.x + f.w + pad && y >= f.y - pad && y <= f.y + f.h + pad) return true;
  }
  return false;
}

/** Can a guest at (x, y) see the front of the stage, or is a pillar/buffet in the way? */
export function hasStageView(x: number, y: number, layout: VenueLayout): boolean {
  const stage = layout.features.find((f) => f.kind === 'stage');
  if (!stage) return true;
  const front = stageFront(stage, stageFacing(stage, layout));
  return !layout.features.some((f) => (f.kind === 'pillar' || f.kind === 'buffet') && segmentHitsRect(x, y, front.x, front.y, f));
}

/** Where a table may stand: inside the walls, clear of every feature's keep-clear zone, and in front of the stage. */
export function canPlaceTable(x: number, y: number, layout: VenueLayout): boolean {
  const m = TABLE_CLEARANCE + 6;
  if (x < m || y < m || x > layout.width - m || y > layout.height - m) return false;
  for (const f of layout.features) {
    if (distToFeature(x, y, f) < TABLE_CLEARANCE + KEEP_CLEAR[f.kind]) return false;
    if (f.kind === 'stage' && !inFrontOfStage(x, y, f, layout)) return false;
  }
  return true;
}

/** A row of spots alongside each ramp, just outside its wheelchair path, so some tables are always accessible. */
function rampSpots(layout: VenueLayout, spacing: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const offset = TABLE_CLEARANCE + KEEP_CLEAR.ramp + 10;
  // extend past the ramp's ends while still within accessible reach
  const reach = FEATURES.ramp.reach ?? 150;
  const extend = Math.floor(Math.sqrt(Math.max(0, reach * reach - offset * offset))) - 5;
  for (const r of layout.features.filter((f) => f.kind === 'ramp')) {
    const vertical = r.h >= r.w;
    if (vertical) {
      const right = r.x + r.w / 2 < layout.width / 2;
      const x = right ? r.x + r.w + offset : r.x - offset;
      for (let y = r.y - extend; y <= r.y + r.h + extend; y += spacing) out.push({ x, y });
    } else {
      const below = r.y + r.h / 2 < layout.height / 2;
      const y = below ? r.y + r.h + offset : r.y - offset;
      for (let x = r.x - extend; x <= r.x + r.w + extend; x += spacing) out.push({ x, y });
    }
  }
  return out.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
}

export interface ArrangeOptions {
  /** how many tables to place along ramps first (default 6) */
  accessibleTables?: number;
}

/**
 * Lay out `count` round tables:
 *  1. a row of accessible tables beside the ramp(s);
 *  2. the rest on an even grid, only in front of the stage, keeping walkways clear
 *     (ramp path, entrance walkway, around the dance floor/buffet/pillars);
 *  3. when there are more spots than tables, fill from the front: clear view of the stage first, then closest.
 * Returns fewer tables than asked if they don't fit. Tables are numbered front-to-back, left-to-right.
 */
export function arrangeTables(layout: VenueLayout, count: number, capacity: number, startNumber = 1, opts: ArrangeOptions = {}): Table[] {
  const minSpacing = 2 * TABLE_CLEARANCE; // ~1.9 m centre to centre: seat rings just clear each other
  const stage = layout.features.find((f) => f.kind === 'stage');
  const facing = stage ? stageFacing(stage, layout) : undefined;
  const front = stage && facing ? stageFront(stage, facing) : { x: layout.width / 2, y: 0 };
  const score = (x: number, y: number) => (hasStageView(x, y, layout) ? 0 : 100_000) + Math.hypot(x - front.x, y - front.y);

  const wantAccessible = Math.min(count, opts.accessibleTables ?? 6);
  let best: { x: number; y: number }[] = [];

  // Comfortable 2.5 m spacing first, tightening to the minimum only if the tables don't fit.
  const spacings: number[] = [];
  for (let s = 125; s > minSpacing; s -= 3) spacings.push(s);
  spacings.push(minSpacing);
  for (const s of spacings) {
    // 1. accessible row along ramps
    const chosen: { x: number; y: number }[] = [];
    for (const p of rampSpots(layout, Math.max(minSpacing, s * 0.9))) {
      if (chosen.length >= wantAccessible) break;
      if (!canPlaceTable(p.x, p.y, layout)) continue;
      if (chosen.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < minSpacing)) continue;
      chosen.push(p);
    }
    // 2. grid, anchored so rows line up parallel to the stage front
    const m = TABLE_CLEARANCE + 6;
    const spots: { x: number; y: number }[] = [];
    for (let y = m; y <= layout.height - m; y += s)
      for (let x = m; x <= layout.width - m; x += s) {
        const px = Math.round(x);
        const py = Math.round(y);
        if (!canPlaceTable(px, py, layout)) continue;
        if (chosen.some((q) => Math.hypot(q.x - px, q.y - py) < minSpacing)) continue;
        spots.push({ x: px, y: py });
      }
    // 3. fill from the front
    spots.sort((a, b) => score(a.x, a.y) - score(b.x, b.y));
    const all = [...chosen, ...spots.slice(0, Math.max(0, count - chosen.length))];
    if (all.length > best.length) best = all;
    if (all.length >= count) break;
  }

  // number front-to-back, then left-to-right (relative to the stage)
  const along = (p: { x: number; y: number }) => {
    switch (facing) {
      case 'up':
        return [-p.y, p.x];
      case 'left':
        return [-p.x, p.y];
      case 'right':
        return [p.x, p.y];
      default:
        return [p.y, p.x];
    }
  };
  best.sort((a, b) => {
    const [a1, a2] = along(a);
    const [b1, b2] = along(b);
    return Math.abs(a1 - b1) > 20 ? a1 - b1 : a2 - b2;
  });
  return best.slice(0, count).map((p, i) => {
    const n = startNumber + i;
    return { id: `T${n}`, name: `Table ${n}`, capacity, zones: zonesFor(p.x, p.y, layout), x: p.x, y: p.y };
  });
}

// ---------------- Presets

export interface VenuePreset {
  id: string;
  name: string;
  description: string;
  layout: VenueLayout;
  /** heaters are placed automatically between tables (see placeHeaters) */
  heaters: number;
  coolers: Device[];
  tables: number;
}

/**
 * Put `count` heaters between pairs of neighbouring tables so each pair gets warm (≥ 0.5).
 * Skips draughty tables and tables a cooler reaches (either would cancel the heater), prefers accessible tables first
 * (wheelchair users get warm-seat priority) and spreads heaters out across the venue.
 */
export function placeHeaters(tables: Table[], count: number, coolers: Device[] = []): Device[] {
  const nearCooler = (t: Table) => coolers.some((c) => c.kind === 'cooler' && Math.hypot(c.x - t.x, c.y - t.y) < c.radius + 40);
  const pairs: { a: Table; b: Table; d: number; score: number }[] = [];
  for (let i = 0; i < tables.length; i++)
    for (let j = i + 1; j < tables.length; j++) {
      const a = tables[i];
      const b = tables[j];
      if (a.zones.includes('draughty') || b.zones.includes('draughty') || nearCooler(a) || nearCooler(b)) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      pairs.push({ a, b, d, score: (a.zones.includes('accessible') ? 1 : 0) + (b.zones.includes('accessible') ? 1 : 0) });
    }
  if (!pairs.length) return [];
  const nearest = Math.min(...pairs.map((p) => p.d));
  const neighbours = pairs.filter((p) => p.d <= nearest * 1.15);
  const used = new Set<string>();
  const heaters: Device[] = [];
  for (let k = 0; k < count; k++) {
    let best: (typeof neighbours)[number] | undefined;
    let bestScore = -Infinity;
    for (const p of neighbours) {
      if (used.has(p.a.id) || used.has(p.b.id)) continue;
      const mx = (p.a.x + p.b.x) / 2;
      const my = (p.a.y + p.b.y) / 2;
      const spread = heaters.length ? Math.min(...heaters.map((h) => Math.hypot(h.x - mx, h.y - my))) : 1000;
      const score = (k === 0 ? p.score * 1000 : p.score * 150) + spread;
      if (score > bestScore) (bestScore = score), (best = p);
    }
    if (!best) break;
    used.add(best.a.id);
    used.add(best.b.id);
    heaters.push({ id: `H${k + 1}`, kind: 'heater', x: Math.round((best.a.x + best.b.x) / 2), y: Math.round((best.a.y + best.b.y) / 2), radius: Math.round(best.d * 1.05) });
  }
  return heaters;
}

/** Floor-plan sizes used to decide whether a heater/cooler is in the way. */
export const DEVICE_RADIUS = 14; // the drawn marker
const SEAT_RING = 45; // table centre → outer edge of the chairs
const DEVICE_GAP = 30; // centre-to-centre between two devices

/** Is a heater/cooler at (x, y) clear of tables, venue features, the walls and other devices? */
export function deviceSpotFree(x: number, y: number, tables: Pick<Table, 'x' | 'y'>[], layout: VenueLayout, others: Pick<Device, 'x' | 'y'>[] = [], slack = 0): boolean {
  const r = DEVICE_RADIUS;
  if (x < r || y < r || x > layout.width - r || y > layout.height - r) return false;
  if (tables.some((t) => Math.hypot(t.x - x, t.y - y) < SEAT_RING + r - slack)) return false;
  if (layout.features.some((f) => distToFeature(x, y, f) < r + 2)) return false;
  return !others.some((o) => Math.hypot(o.x - x, o.y - y) < DEVICE_GAP);
}

/**
 * After the tables or the venue change, move any heater/cooler that now sits on a table, a ramp,
 * the stage or another feature to the nearest free spot. Devices that aren't in the way stay put.
 */
export function relocateDevices(devices: Device[], tables: Pick<Table, 'x' | 'y'>[], layout: VenueLayout): { devices: Device[]; moved: string[] } {
  const moved: string[] = [];
  const placed: Device[] = [];
  // devices that are already fine keep their spot (and block it for the others)
  const fine = new Set(devices.filter((d, i) => deviceSpotFree(d.x, d.y, tables, layout, devices.filter((_, k) => k < i))).map((d) => d.id));
  for (const d of devices) if (fine.has(d.id)) placed.push(d);
  const step = 8;
  const out = devices.map((d) => {
    if (fine.has(d.id)) return d;
    let best: { x: number; y: number } | undefined;
    // try strict clearance first; squeeze a little if the hall is packed
    for (const slack of [0, 6, 12]) {
      let bestD = Infinity;
      for (let r = 1; r * step < Math.max(layout.width, layout.height) && !best; r++) {
        for (let dx = -r; dx <= r; dx++)
          for (let dy = -r; dy <= r; dy++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const x = Math.round(d.x + dx * step);
            const y = Math.round(d.y + dy * step);
            if (!deviceSpotFree(x, y, tables, layout, placed, slack)) continue;
            const dist = Math.hypot(x - d.x, y - d.y);
            if (dist < bestD) (bestD = dist), (best = { x, y });
          }
      }
      if (best) break;
    }
    const nd = best ? { ...d, ...best } : d;
    if (best) moved.push(d.id);
    placed.push(nd);
    return nd;
  });
  return { devices: out, moved };
}

/** The default: an open-sided shamiana on a lawn, 20 m × 14 m. Matches the sample wedding's tables. */
export function shamianaLayout(): VenueLayout {
  return {
    width: 1000,
    height: 700,
    features: [
      { id: 'F-stage', kind: 'stage', x: 380, y: 20, w: 240, h: 60 },
      { id: 'F-entrance', kind: 'entrance', x: 400, y: 680, w: 200, h: 20 },
      { id: 'F-ramp', kind: 'ramp', x: 0, y: 150, w: 16, h: 475 },
    ],
  };
}

export const PRESETS: VenuePreset[] = [
  {
    id: 'shamiana',
    name: 'Shamiana on a lawn (20 × 14 m)',
    description: 'Open-sided tent: draughty entrance, stage at the top, step-free side.',
    layout: shamianaLayout(),
    heaters: 0, // the sample wedding supplies its own six heaters
    coolers: [],
    tables: 42,
  },
  {
    id: 'banquet',
    name: 'Banquet hall (30 × 12 m)',
    description: 'Long indoor hall: gets stuffy near the dance floor, so a couple of coolers help; entrance and ramp on one side.',
    layout: {
      width: 1500,
      height: 600,
      features: [
        { id: 'F-stage', kind: 'stage', x: 1380, y: 200, w: 90, h: 200 },
        { id: 'F-dance', kind: 'dance_floor', x: 1140, y: 200, w: 200, h: 200 },
        { id: 'F-entrance', kind: 'entrance', x: 0, y: 220, w: 20, h: 160 },
        { id: 'F-ramp', kind: 'ramp', x: 20, y: 400, w: 160, h: 16 },
        { id: 'F-buffet', kind: 'buffet', x: 450, y: 0, w: 400, h: 45 },
        { id: 'F-p1', kind: 'pillar', x: 500, y: 285, w: 30, h: 30 },
        { id: 'F-p2', kind: 'pillar', x: 850, y: 285, w: 30, h: 30 },
      ],
    },
    heaters: 4,
    coolers: [
      { id: 'C1', kind: 'cooler', x: 1080, y: 110, radius: 180 },
      { id: 'C2', kind: 'cooler', x: 1080, y: 490, radius: 180 },
    ],
    tables: 42,
  },
  {
    id: 'rooftop',
    name: 'Rooftop terrace (16 × 16 m)',
    description: 'Square, open on two sides (two draughty openings), stage in a corner.',
    layout: {
      width: 800,
      height: 800,
      features: [
        { id: 'F-stage', kind: 'stage', x: 600, y: 20, w: 180, h: 70 },
        { id: 'F-e1', kind: 'entrance', x: 0, y: 300, w: 20, h: 200 },
        { id: 'F-e2', kind: 'entrance', x: 300, y: 780, w: 200, h: 20 },
        { id: 'F-ramp', kind: 'ramp', x: 20, y: 20, w: 16, h: 270 },
      ],
    },
    heaters: 5,
    coolers: [],
    tables: 42,
  },
];

/**
 * Snap every table onto a grid (`g` units). If the nearest grid point is already taken
 * (another table within a table's width), use the closest free grid point instead.
 */
export function snapTablesToGrid(tables: Table[], g: number, layout?: VenueLayout): Table[] {
  const minGap = 2 * TABLE_CLEARANCE - 4;
  const placed: { x: number; y: number }[] = [];
  const inside = (x: number, y: number) => !layout || (x >= 0 && y >= 0 && x <= layout.width && y <= layout.height);
  return tables.map((t) => {
    const bx = Math.round(t.x / g) * g;
    const by = Math.round(t.y / g) * g;
    let best = { x: bx, y: by };
    let bestD = Infinity;
    for (let r = 0; r <= 6 && bestD === Infinity; r++) {
      for (let dx = -r; dx <= r; dx++)
        for (let dy = -r; dy <= r; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; // ring r only
          const x = bx + dx * g;
          const y = by + dy * g;
          if (!inside(x, y)) continue;
          if (placed.some((q) => Math.hypot(q.x - x, q.y - y) < minGap)) continue;
          const d = Math.hypot(x - t.x, y - t.y);
          if (d < bestD) (bestD = d), (best = { x, y });
        }
    }
    placed.push(best);
    return best.x === t.x && best.y === t.y ? t : { ...t, ...best };
  });
}
