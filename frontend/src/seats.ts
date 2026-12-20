import { ageRank, seatUnits, type Guest, type Table } from '../../shared/solver';

/** Radius of a table top and of the ring of chairs around it, in plan units. */
export const TABLE_R = 27;
export const SEAT_R = 39;

/** Guests at each table, in the order they sit round it (parties together, eldest first). */
export function guestsByTable(guests: Guest[], tables: Table[], assignment: Record<string, string>): Map<string, Guest[]> {
  const m = new Map<string, Guest[]>();
  const ids = new Set(tables.map((t) => t.id));
  for (const g of guests) {
    const t = assignment[g.id];
    if (t && ids.has(t)) m.set(t, [...(m.get(t) ?? []), g]);
  }
  for (const list of m.values()) list.sort((a, b) => a.partyId.localeCompare(b.partyId) || ageRank(b) - ageRank(a));
  return m;
}

/** Angle (radians, 0 = east, clockwise in plan coordinates) of every chair, and which guest sits there. */
export function seatAngles(t: Table, seated: Guest[]): { angle: number; guest?: Guest }[] {
  const out: { angle: number; guest?: Guest }[] = [];
  let slot = 0;
  for (const g of seated) {
    const span = seatUnits(g);
    const mid = slot + (span - 1) / 2;
    out.push({ angle: (mid / t.capacity) * Math.PI * 2 - Math.PI / 2, guest: g });
    slot += span;
  }
  for (let i = Math.ceil(slot); i < t.capacity; i++) out.push({ angle: (i / t.capacity) * Math.PI * 2 - Math.PI / 2 });
  return out;
}
