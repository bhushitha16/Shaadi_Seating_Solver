// Minimal CSV parsing/serialising for guest lists, tables and finished plans.

import type { Guest, HeaterPref, Side, Table, Zone } from './solver/types';
import { DEFAULT_AGE_GROUP, isElderly, parseAgeGroup } from './solver/warmth';

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

const esc = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(esc).join(',')).join('\n') + '\n';
}

const yes = (v: string | undefined) => /^(y|yes|true|1)$/i.test((v ?? '').trim());

export const GUEST_HEADER = ['id', 'name', 'party_id', 'side', 'age_group', 'wheelchair', 'heater', 'knows', 'keep_apart_from'];

/** Columns of a guest list to fill in and import; only `name` is required. */
export const TEMPLATE_HEADER = ['name', 'party_id', 'side', 'age_group', 'wheelchair', 'heater', 'knows', 'keep_apart_from'];

/** A guest-list template with example rows that show every allowed value. */
export function guestTemplateCsv(): string {
  return toCsv(TEMPLATE_HEADER, [
    ['Kamla Devi Sharma', 'SHARMA-1', 'bride', 'elderly', 'yes', '', '', ''],
    ['Rakesh Sharma', 'SHARMA-1', 'bride', 'middle-aged', 'no', 'prefer', 'Kamla Devi Sharma', 'Suresh Mathur'],
    ['Diya Sharma', 'SHARMA-1', 'bride', 'child', 'no', 'neutral', '', ''],
    ['Suresh Mathur', 'MATHUR-1', 'groom', 'senior citizen', 'no', 'avoid', '', ''],
    ['Kabir Mathur', 'MATHUR-2', 'groom', 'teenager', 'no', 'avoid', 'Suresh Mathur', ''],
  ]);
}

export interface ParsedGuests {
  guests: Guest[];
  keepApart: [string, string][];
  warnings: string[];
}

/**
 * Columns (case-insensitive, order doesn't matter): name (required), id, party_id, side,
 * age_group (toddler, child, teenager, adult, middle-aged, senior citizen, elderly 80+; an exact age also works),
 * wheelchair, heater (prefer/neutral/avoid; blank = prefer for senior citizens), knows (ids or names, `;`-separated),
 * keep_apart_from (ids or names, `;`-separated).
 */
export function parseGuestsCsv(text: string): ParsedGuests {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  const warnings: string[] = [];
  if (!rows.length) return { guests: [], keepApart: [], warnings: ['The file is empty.'] };
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  const col = (name: string) => {
    const i = head.indexOf(name);
    return i >= 0 || name !== 'heater' ? i : head.indexOf('climate');
  };
  const iName = col('name');
  if (iName < 0) return { guests: [], keepApart: [], warnings: ['The CSV needs a "name" column.'] };

  const get = (r: string[], name: string) => {
    const i = col(name);
    return i >= 0 ? (r[i] ?? '').trim() : '';
  };

  const guests: Guest[] = [];
  const rawKnows: string[] = [];
  const rawApart: string[] = [];
  rows.slice(1).forEach((r, k) => {
    const name = (r[iName] ?? '').trim();
    if (!name) return;
    const ageStr = get(r, 'age_group') || get(r, 'category') || get(r, 'age');
    let ageGroup = parseAgeGroup(ageStr);
    if (ageStr && !ageGroup) warnings.push(`Row ${k + 2}: age group "${ageStr}" not recognised. Using "Adult".`);
    if (!ageGroup) ageGroup = yes(get(r, 'child')) ? 'child' : DEFAULT_AGE_GROUP;
    const older = ageGroup === 'senior' || ageGroup === 'elderly';
    const sideRaw = get(r, 'side').toLowerCase();
    const side: Side = sideRaw.startsWith('g') ? 'groom' : 'bride';
    const heaterRaw = get(r, 'heater').toLowerCase();
    let heater: HeaterPref;
    if (heaterRaw.startsWith('p') || heaterRaw === 'yes' || heaterRaw === 'warm') heater = 'prefer';
    else if (heaterRaw.startsWith('a') || heaterRaw === 'no' || heaterRaw === 'cool') heater = 'avoid';
    else if (heaterRaw.startsWith('n')) heater = 'neutral';
    else heater = older ? 'prefer' : 'neutral';
    const id = get(r, 'id') || `g${String(guests.length + 1).padStart(3, '0')}`;
    guests.push({
      id,
      name,
      partyId: get(r, 'party_id') || `P-${id}`,
      side,
      ageGroup,
      wheelchair: yes(get(r, 'wheelchair')),
      heater,
      knows: [],
    });
    rawKnows.push(get(r, 'knows'));
    rawApart.push(get(r, 'keep_apart_from'));
  });

  const ids = new Set<string>();
  for (const g of guests) {
    if (ids.has(g.id)) warnings.push(`Duplicate id "${g.id}".`);
    ids.add(g.id);
  }
  const byName = new Map(guests.map((g) => [g.name.toLowerCase(), g.id]));
  const resolve = (ref: string) => (ids.has(ref) ? ref : byName.get(ref.toLowerCase()));
  const keepApart: [string, string][] = [];
  guests.forEach((g, i) => {
    for (const ref of rawKnows[i].split(';').map((s) => s.trim()).filter(Boolean)) {
      const id = resolve(ref);
      if (id && id !== g.id) g.knows.push(id);
      else if (!id) warnings.push(`${g.name}: "knows" refers to unknown guest "${ref}".`);
    }
    for (const ref of rawApart[i].split(';').map((s) => s.trim()).filter(Boolean)) {
      const id = resolve(ref);
      if (id && id !== g.id && !keepApart.some(([a, b]) => (a === id && b === g.id) || (a === g.id && b === id))) keepApart.push([g.id, id]);
      else if (!id) warnings.push(`${g.name}: "keep_apart_from" refers to unknown guest "${ref}".`);
    }
  });
  return { guests, keepApart, warnings };
}

export function guestsToCsv(guests: Guest[], keepApart: [string, string][] = []): string {
  const apart = new Map<string, string[]>();
  for (const [a, b] of keepApart) apart.set(a, [...(apart.get(a) ?? []), b]);
  return toCsv(
    GUEST_HEADER,
    guests.map((g) => [
      g.id,
      g.name,
      g.partyId,
      g.side,
      g.ageGroup,
      g.wheelchair ? 'yes' : 'no',
      // blank = default (prefer for senior citizens), to show the default in the template
      isElderly(g) && g.heater === 'prefer' ? '' : g.heater,
      g.knows.join(';'),
      (apart.get(g.id) ?? []).join(';'),
    ]),
  );
}

export const TABLE_HEADER = ['id', 'name', 'capacity', 'zones', 'x', 'y'];

export function tablesToCsv(tables: Table[]): string {
  return toCsv(TABLE_HEADER, tables.map((t) => [t.id, t.name, t.capacity, t.zones.join(';'), t.x, t.y]));
}

export function parseTablesCsv(text: string): Table[] {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  const head = rows[0]?.map((h) => h.trim().toLowerCase()) ?? [];
  const at = (r: string[], n: string) => (r[head.indexOf(n)] ?? '').trim();
  return rows.slice(1).map((r, i) => ({
    id: at(r, 'id') || `T${i + 1}`,
    name: at(r, 'name') || `Table ${i + 1}`,
    capacity: Number(at(r, 'capacity')) || 10,
    zones: at(r, 'zones').split(';').map((z) => z.trim()).filter((z): z is Zone => ['draughty', 'accessible', 'near_stage'].includes(z)),
    x: Number(at(r, 'x')) || 100 + (i % 7) * 133,
    y: Number(at(r, 'y')) || 150 + Math.floor(i / 7) * 95,
  }));
}

export function planToCsv(guests: Guest[], tables: Table[], assignment: Record<string, string>): string {
  const name = new Map(tables.map((t) => [t.id, t.name]));
  const order = new Map(tables.map((t, i) => [t.id, i]));
  const rows = [...guests]
    .sort((a, b) => (order.get(assignment[a.id]) ?? 999) - (order.get(assignment[b.id]) ?? 999) || a.name.localeCompare(b.name))
    .map((g) => [name.get(assignment[g.id]) ?? 'Unseated', g.name, g.partyId, g.side, g.wheelchair ? 'yes' : '', g.heater]);
  return toCsv(['table', 'guest', 'party', 'side', 'wheelchair', 'heater'], rows);
}
