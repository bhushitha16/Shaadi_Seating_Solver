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
  /** tables can't be auto-placed on top of it */
  blocks: boolean;
}

export const FEATURES: Record<FeatureKind, FeatureInfo> = {
  stage: { label: 'Stage / mandap', icon: '🎵', zone: 'near_stage', reach: 120, defaultSize: { w: 240, h: 60 }, help: 'Tables close to it are loud: elders are kept away.', blocks: true },
  entrance: { label: 'Entrance / open side', icon: '🚪', zone: 'draughty', reach: 180, defaultSize: { w: 200, h: 20 }, help: 'Tables close to it are draughty: colder, and elders are kept away.', blocks: false },
  ramp: { label: 'Ramp / step-free access', icon: '♿', zone: 'accessible', reach: 150, defaultSize: { w: 16, h: 200 }, help: 'Tables close to it are wheelchair accessible.', blocks: false },
  dance_floor: { label: 'Dance floor / DJ', icon: '💃', zone: 'near_stage', reach: 110, defaultSize: { w: 200, h: 150 }, help: 'Tables close to it are loud.', blocks: true },
  buffet: { label: 'Buffet counter', icon: '🍽️', defaultSize: { w: 220, h: 50 }, help: 'Tables avoid it when you auto-arrange.', blocks: true },
  pillar: { label: 'Pillar', icon: '▪️', defaultSize: { w: 30, h: 30 }, help: 'Tables avoid it when you auto-arrange.', blocks: true },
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

/**
 * Lay out `count` round tables in a grid that fills the venue, skipping spots that overlap features.
 * Returns fewer tables than asked if they don't fit.
 */
export function arrangeTables(layout: VenueLayout, count: number, capacity: number, startNumber = 1): Table[] {
  const margin = 60;
  const W = layout.width - 2 * margin;
  const H = layout.height - 2 * margin;
  const minSpacing = 2 * TABLE_CLEARANCE; // ~1.9 m centre to centre: seat rings just clear each other
  const free = (x: number, y: number) =>
    layout.features.every((f) => (FEATURES[f.kind]?.blocks ? distToFeature(x, y, f) > TABLE_CLEARANCE : distToFeature(x, y, f) > 20));
  // Start roomy and tighten the grid until enough free spots exist.
  for (let s = Math.max(minSpacing, Math.sqrt((W * H) / Math.max(1, count))); s >= minSpacing; s -= 4) {
    const cols = Math.max(1, Math.floor(W / s) + 1);
    const rows = Math.max(1, Math.floor(H / s) + 1);
    const dx = cols > 1 ? W / (cols - 1) : 0;
    const dy = rows > 1 ? H / (rows - 1) : 0;
    const spots: { x: number; y: number }[] = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const x = Math.round(margin + c * dx);
        const y = Math.round(margin + r * dy);
        if (free(x, y)) spots.push({ x, y });
      }
    if (spots.length >= count || s - 4 < minSpacing) {
      return spots.slice(0, count).map((p, i) => {
        const n = startNumber + i;
        return { id: `T${n}`, name: `Table ${n}`, capacity, zones: zonesFor(p.x, p.y, layout), x: p.x, y: p.y };
      });
    }
  }
  return [];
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
        { id: 'F-ramp', kind: 'ramp', x: 20, y: 20, w: 16, h: 220 },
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
