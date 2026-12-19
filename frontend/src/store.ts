import { useEffect, useRef, useState } from 'react';
import { applyAutoZones, shamianaLayout, type VenueLayout } from '../../shared/layout';
import { makeDevices, makeSampleWedding, makeTables } from '../../shared/sample';
import { ageGroupFromAge, type Constraints, type Device, type Guest, type SolveOutput, type Table } from '../../shared/solver';

export interface Wedding {
  name: string;
  guests: Guest[];
  layout: VenueLayout;
  tables: Table[];
  devices: Device[];
  constraints: Constraints;
  /** guests who cancelled their RSVP (kept so the change can be undone) */
  cancelled?: Guest[];
  plan?: SolveOutput;
  /** bumps on every change to guests/tables/devices/layout/constraints; compared with planVersion */
  version: number;
  planVersion?: number;
  /** planVersion whose repair summary banner was closed */
  repairNoticeClosed?: number;
}

const KEY = 'shaadi-seating-solver:v2';
const OLD_KEY = 'shaadi-seating-solver:v1';

export function sampleWedding(): Wedding {
  const s = makeSampleWedding();
  return { ...s, version: 1 };
}

export function emptyWedding(): Wedding {
  return {
    name: 'Our wedding',
    guests: [],
    layout: shamianaLayout(),
    tables: makeTables(),
    devices: makeDevices(),
    constraints: { keepApart: [], keepTogether: [] },
    version: 1,
  };
}

/** Upgrade a v1 save (heaters only, fixed venue) to the current shape. */
function migrate(raw: Record<string, unknown>): Wedding {
  const w = raw as unknown as Wedding & { heaters?: Omit<Device, 'kind'>[] };
  if (!w.devices) w.devices = (w.heaters ?? []).map((h) => ({ ...h, kind: 'heater' as const }));
  delete w.heaters;
  if (!w.layout) w.layout = shamianaLayout();
  w.tables = applyAutoZones(w.tables ?? [], w.layout);
  // older saves stored an exact age (and a child flag) instead of an age group
  const toGroup = (g: Guest & { age?: number; child?: boolean }): Guest => {
    if (g.ageGroup) return g;
    const { age, child, ...rest } = g;
    return { ...rest, ageGroup: age !== undefined ? ageGroupFromAge(age) : child ? 'child' : 'adult' };
  };
  w.guests = (w.guests ?? []).map(toGroup);
  if (w.cancelled) w.cancelled = w.cancelled.map(toGroup);
  if (w.plan && !('coolSeats' in w.plan.stats)) (w.plan.stats as { coolSeats: number }).coolSeats = 0;
  return w;
}

function load(): Wedding {
  try {
    const raw = localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY);
    if (raw) return migrate(JSON.parse(raw));
  } catch {
    /* ignore corrupt storage */
  }
  return sampleWedding();
}

/** Wedding state persisted to localStorage. */
export function useWedding() {
  const [wedding, setWeddingRaw] = useState<Wedding>(load);
  const timer = useRef<number>();
  useEffect(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => localStorage.setItem(KEY, JSON.stringify(wedding)), 300);
  }, [wedding]);

  const setWedding: typeof setWeddingRaw = (v) =>
    setWeddingRaw((cur) => {
      const next = typeof v === 'function' ? v(cur) : v;
      return { ...next, tables: applyAutoZones(next.tables, next.layout) };
    });

  /** Change the inputs (marks the plan out of date). Table zones follow the layout automatically. */
  const edit = (fn: (w: Wedding) => Partial<Wedding>) =>
    setWeddingRaw((w) => {
      const next = { ...w, ...fn(w), version: w.version + 1 };
      return { ...next, tables: applyAutoZones(next.tables, next.layout) };
    });

  return { wedding, setWedding, edit };
}

export function isPlanStale(w: Wedding): boolean {
  return Boolean(w.plan) && w.planVersion !== w.version;
}

export function nextGuestId(guests: { id: string }[]): number {
  let max = 0;
  for (const g of guests) {
    const n = Number(g.id.replace(/\D/g, ''));
    if (n > max) max = n;
  }
  return max + 1;
}

export function newId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
}

export function download(filename: string, text: string, type = 'text/csv;charset=utf-8') {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
