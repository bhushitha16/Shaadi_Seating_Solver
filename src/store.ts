import { useEffect, useRef, useState } from 'react';
import { makeSampleWedding } from '../shared/sample';
import type { Constraints, Guest, Heater, SolveOutput, Table } from '../shared/solver';

export interface Wedding {
  name: string;
  guests: Guest[];
  tables: Table[];
  heaters: Heater[];
  constraints: Constraints;
  plan?: SolveOutput;
  /** bumps on every change to guests/tables/heaters/constraints; compared with planVersion */
  version: number;
  planVersion?: number;
}

const KEY = 'shaadi-seating-solver:v1';

export function sampleWedding(): Wedding {
  const s = makeSampleWedding();
  return { ...s, version: 1 };
}

export function emptyWedding(): Wedding {
  const s = makeSampleWedding();
  return { name: 'Our wedding', guests: [], tables: s.tables, heaters: s.heaters, constraints: { keepApart: [], keepTogether: [] }, version: 1 };
}

function load(): Wedding {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Wedding;
  } catch {
    /* ignore corrupt storage */
  }
  return sampleWedding();
}

/** Wedding state persisted to localStorage. */
export function useWedding() {
  const [wedding, setWedding] = useState<Wedding>(load);
  const timer = useRef<number>();
  useEffect(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => localStorage.setItem(KEY, JSON.stringify(wedding)), 300);
  }, [wedding]);

  /** Change the inputs (marks the plan out of date). */
  const edit = (fn: (w: Wedding) => Partial<Wedding>) => setWedding((w) => ({ ...w, ...fn(w), version: w.version + 1 }));

  return { wedding, setWedding, edit };
}

export function isPlanStale(w: Wedding): boolean {
  return Boolean(w.plan) && w.planVersion !== w.version;
}

export function nextGuestId(guests: Guest[]): number {
  let max = 0;
  for (const g of guests) {
    const n = Number(g.id.replace(/\D/g, ''));
    if (n > max) max = n;
  }
  return max + 1;
}

export function download(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
