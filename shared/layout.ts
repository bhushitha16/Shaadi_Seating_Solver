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
  stage: { label: 'Stage / mandap', icon: '🎵', zone: 'near_stage', reach: 120, defaultSize: { w: 240, h: 60 }, help: 'Nearby tables are marked loud.' },
  entrance: { label: 'Entrance / open side', icon: '🚪', zone: 'draughty', reach: 180, defaultSize: { w: 200, h: 20 }, help: 'Nearby tables are marked draughty.' },
  ramp: { label: 'Ramp / step-free access', icon: '♿', zone: 'accessible', reach: 150, defaultSize: { w: 16, h: 200 }, help: 'Nearby tables are marked accessible.' },
  dance_floor: { label: 'Dance floor / DJ', icon: '💃', zone: 'near_stage', reach: 110, defaultSize: { w: 200, h: 150 }, help: 'Nearby tables are marked loud.' },
  buffet: { label: 'Buffet counter', icon: '🍽️', defaultSize: { w: 220, h: 50 }, help: 'Queuing space is kept clear.' },
  pillar: { label: 'Pillar', icon: '▪️', defaultSize: { w: 30, h: 30 }, help: 'Seats with an obstructed view are filled last.' },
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

export interface ArrangeOptions {
  /** how many tables to place along ramps first (default 6) */
  accessibleTables?: number;
}

/**
 * Lay out `count` round tables:
 *  1. an even grid whose first row starts right in front of the stage (keeping a small gap) and whose columns
 *     line up with the ramp, so the ramp-side column is accessible and there's no dead space beside it;
 *  2. only in front of the stage, keeping walkways clear (ramp path, entrance, around the dance floor/buffet/pillars);
 *  3. fill from the front: the accessible tables by the ramp first, then the clearest view and the
 *     shallowest rows, so empty space ends up at the back rather than by the stage.
 * Returns fewer tables than asked if they don't fit. Tables are numbered front-to-back, left-to-right.
 */
export function arrangeTables(layout: VenueLayout, count: number, capacity: number, startNumber = 1, opts: ArrangeOptions = {}): Table[] {
  const minSpacing = 2 * TABLE_CLEARANCE; // ~1.9 m centre to centre: seat rings just clear each other
  const m = TABLE_CLEARANCE + 6;
  const stage = layout.features.find((f) => f.kind === 'stage');
  const facing: Facing = stage ? stageFacing(stage, layout) : 'down';
  const front = stage ? stageFront(stage, facing) : { x: layout.width / 2, y: 0 };
  const across = facing === 'up' || facing === 'down'; // rows run left-right
  const lateralLen = across ? layout.width : layout.height;
  const centre = across ? front.x : front.y;
  // depth = distance from the stage front into the room
  const depthOf = (x: number, y: number) => (facing === 'down' ? y - front.y : facing === 'up' ? front.y - y : facing === 'right' ? x - front.x : front.x - x);
  const toXY = (u: number, v: number) =>
    facing === 'down' ? { x: u, y: front.y + v } : facing === 'up' ? { x: u, y: front.y - v } : facing === 'right' ? { x: front.x + v, y: u } : { x: front.x - v, y: u };
  const maxDepth = (facing === 'down' ? layout.height - front.y : facing === 'up' ? front.y : facing === 'right' ? layout.width - front.x : front.x) - m;
  const firstRow = stage ? TABLE_CLEARANCE + KEEP_CLEAR.stage : m - (facing === 'down' ? front.y : 0);

  const score = (x: number, y: number) => (hasStageView(x, y, layout) ? 0 : 100_000) + depthOf(x, y) + 0.35 * Math.abs((across ? x : y) - centre);
  const wantAccessible = Math.min(count, opts.accessibleTables ?? 6);
  const ramps = layout.features.filter((f) => f.kind === 'ramp');
  const rampReach = FEATURES.ramp.reach ?? 150;
  const nearRamp = (x: number, y: number) => ramps.some((r) => distToFeature(x, y, r) <= rampReach);

  // lateral positions of a column hugging each ramp (just outside its wheelchair path)
  const rampLanes: number[] = [];
  const laneGap = TABLE_CLEARANCE + KEEP_CLEAR.ramp + 2;
  for (const r of ramps) {
    if (across) rampLanes.push(r.x + r.w + laneGap, r.x - laneGap);
    else rampLanes.push(r.y + r.h + laneGap, r.y - laneGap);
  }

  type P = { x: number; y: number };
  // every free spot within reach of a ramp, best first (fallback when the grid doesn't give enough)
  const fineRampSpots: P[] = [];
  for (const r of ramps)
    for (let x = Math.max(m, r.x - rampReach); x <= Math.min(layout.width - m, r.x + r.w + rampReach); x += 8)
      for (let y = Math.max(m, r.y - rampReach); y <= Math.min(layout.height - m, r.y + r.h + rampReach); y += 8)
        if (nearRamp(x, y) && canPlaceTable(x, y, layout)) fineRampSpots.push({ x, y });
  fineRampSpots.sort((a, b) => score(a.x, a.y) - score(b.x, b.y));
  const layoutFor = (s: number, offset: number, rowShift: number): P[] => {
    const spots: P[] = [];
    for (let v = firstRow + rowShift; v <= maxDepth; v += s)
      for (let u = m + offset; u <= lateralLen - m; u += s) {
        const p = toXY(Math.round(u), Math.round(v));
        if (canPlaceTable(p.x, p.y, layout)) spots.push(p);
      }
    // accessible tables first, then fill from the front
    const acc = spots.filter((p) => nearRamp(p.x, p.y)).sort((a, b) => score(a.x, a.y) - score(b.x, b.y));
    let chosen = acc.slice(0, wantAccessible);
    // not enough on the grid (short ramp, or one parallel to the stage): squeeze extra spots in beside it
    if (chosen.length < wantAccessible) {
      for (const q of fineRampSpots) {
        if (chosen.length >= wantAccessible) break;
        if (chosen.some((c) => Math.hypot(c.x - q.x, c.y - q.y) < minSpacing)) continue;
        chosen.push(q);
      }
    }
    const rest = spots
      .filter((p) => !chosen.includes(p) && !chosen.some((c) => Math.hypot(c.x - p.x, c.y - p.y) < minSpacing))
      .sort((a, b) => score(a.x, a.y) - score(b.x, b.y));
    chosen = [...chosen, ...rest.slice(0, Math.max(0, count - chosen.length))];
    return chosen;
  };
  const cost = (ps: P[]) =>
    (count - Math.min(count, ps.length)) * 1e7 +
    Math.max(0, wantAccessible - ps.filter((p) => nearRamp(p.x, p.y)).length) * 1e5 +
    ps.reduce((t, p) => t + score(p.x, p.y), 0);

  let best: P[] = [];
  // Comfortable ~2.3 m spacing first, tightening to the minimum only if the tables don't fit.
  const spacings: number[] = [];
  for (let s = 115; s > minSpacing; s -= 3) spacings.push(s);
  spacings.push(minSpacing);
  for (const s of spacings) {
    const mod = (a: number) => ((a % s) + s) % s;
    const offsets = new Set<number>([mod(centre - m), ...rampLanes.map((l) => mod(l - m))].map(Math.round));
    for (let k = 0; k < 6; k++) offsets.add(Math.round((s * k) / 6));
    let bestHere: P[] = [];
    for (const o of offsets)
      for (const rs of [0, Math.round(s / 3)]) {
        const ps = layoutFor(s, o, rs);
        if (!bestHere.length || cost(ps) < cost(bestHere)) bestHere = ps;
      }
    if (bestHere.length > best.length) best = bestHere;
    if (bestHere.length >= count) {
      best = bestHere;
      break;
    }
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

const tableNumber = (t: Table) => Number(t.id.replace(/\D/g, '')) || 0;

/**
 * Add `extra` tables in free spots without moving the existing ones. Spots come from a full auto-arrangement
 * (so new tables line up with the room's rows), best first, skipping any that would crowd an existing table.
 * Returns fewer than asked if there isn't room.
 */
export function addTables(existing: Table[], layout: VenueLayout, extra: number, capacity: number): Table[] {
  if (extra <= 0) return [];
  const minGap = 2 * TABLE_CLEARANCE;
  const placed = existing.map((t) => ({ x: t.x, y: t.y }));
  let next = Math.max(0, ...existing.map(tableNumber)) + 1;
  const out: Table[] = [];
  // grid spots first (they line up with auto-arranged rows), then a fine scan of the floor, nearest the stage first
  const stage = layout.features.find((f) => f.kind === 'stage');
  const sx = stage ? stage.x + stage.w / 2 : layout.width / 2;
  const sy = stage ? stage.y + stage.h / 2 : 0;
  const fine: { x: number; y: number }[] = [];
  for (let y = 0; y <= layout.height; y += 8)
    for (let x = 0; x <= layout.width; x += 8) if (canPlaceTable(x, y, layout)) fine.push({ x, y });
  fine.sort((a, b) => (hasStageView(a.x, a.y, layout) ? 0 : 1e5) - (hasStageView(b.x, b.y, layout) ? 0 : 1e5) || Math.hypot(a.x - sx, a.y - sy) - Math.hypot(b.x - sx, b.y - sy));
  const candidates = [...arrangeTables(layout, existing.length + extra, capacity), ...arrangeTables(layout, 400, capacity), ...fine];
  for (const spot of candidates) {
    if (out.length >= extra) break;
    if (placed.some((q) => Math.hypot(q.x - spot.x, q.y - spot.y) < minGap)) continue;
    placed.push({ x: spot.x, y: spot.y });
    out.push({ id: `T${next}`, name: `Table ${next}`, capacity, zones: zonesFor(spot.x, spot.y, layout), x: spot.x, y: spot.y });
    next++;
  }
  return out;
}

/** Re-lay out the existing tables neatly, keeping each table's id, name and seats. Null if they don't all fit. */
export function rearrangeTables(tables: Table[], layout: VenueLayout): Table[] | null {
  const capacity = Math.max(2, ...tables.map((t) => t.capacity));
  const spots = arrangeTables(layout, tables.length, capacity);
  if (spots.length < tables.length) return null;
  const ordered = [...tables].sort((a, b) => tableNumber(a) - tableNumber(b));
  const pos = new Map(ordered.map((t, i) => [t.id, spots[i]]));
  return tables.map((t) => ({ ...t, x: pos.get(t.id)!.x, y: pos.get(t.id)!.y }));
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

/** Nearest spot to (x, y) where a heater/cooler is clear of everything; squeezes a little if the hall is packed. */
export function nearestFreeDeviceSpot(x: number, y: number, tables: Pick<Table, 'x' | 'y'>[], layout: VenueLayout, others: Pick<Device, 'x' | 'y'>[] = []): { x: number; y: number } | undefined {
  const step = 6;
  for (const slack of [0, 6, 12]) {
    if (deviceSpotFree(x, y, tables, layout, others, slack)) return { x, y };
    let best: { x: number; y: number } | undefined;
    let bestD = Infinity;
    for (let r = 1; r * step < Math.max(layout.width, layout.height) && !best; r++) {
      for (let dx = -r; dx <= r; dx++)
        for (let dy = -r; dy <= r; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const nx = Math.round(x + dx * step);
          const ny = Math.round(y + dy * step);
          if (!deviceSpotFree(nx, ny, tables, layout, others, slack)) continue;
          const dist = Math.hypot(nx - x, ny - y);
          if (dist < bestD) (bestD = dist), (best = { x: nx, y: ny });
        }
    }
    if (best) return best;
  }
  return undefined;
}

/** Slide one heater/cooler to the nearest free spot if it was dropped on a table, a feature or another device. */
export function nudgeDevice(devices: Device[], id: string, tables: Pick<Table, 'x' | 'y'>[], layout: VenueLayout): Device[] {
  const d = devices.find((x) => x.id === id);
  if (!d) return devices;
  const spot = nearestFreeDeviceSpot(d.x, d.y, tables, layout, devices.filter((x) => x.id !== id));
  if (!spot || (spot.x === d.x && spot.y === d.y)) return devices;
  return devices.map((x) => (x.id === id ? { ...x, ...spot } : x));
}

/**
 * After the tables or the venue change, move any heater/cooler that now sits on a table, a ramp,
 * the stage or another feature to the nearest free spot. Devices that aren't in the way stay put.
 */
export function relocateDevices(devices: Device[], tables: Pick<Table, 'x' | 'y'>[], layout: VenueLayout): { devices: Device[]; moved: string[] } {
  const moved: string[] = [];
  // devices that are already fine keep their spot (and block it for the others)
  const fine = new Set(devices.filter((d, i) => deviceSpotFree(d.x, d.y, tables, layout, devices.filter((_, k) => k < i))).map((d) => d.id));
  const placed: Device[] = devices.filter((d) => fine.has(d.id));
  const out = devices.map((d) => {
    if (fine.has(d.id)) return d;
    const spot = nearestFreeDeviceSpot(d.x, d.y, tables, layout, placed);
    const nd = spot ? { ...d, ...spot } : d;
    if (spot) moved.push(d.id);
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
