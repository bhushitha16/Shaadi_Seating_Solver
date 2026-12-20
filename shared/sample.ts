// Deterministic sample wedding: "Sharma–Verma Winter Shaadi, Jaipur".
// 400 guests, 42 tables of 10, 6 heaters, a draughty entrance, an accessible ramp, and two uncles who must not meet.

import { mulberry32 } from './solver/optimize';
import { ageGroupFromAge } from './solver/warmth';
import { shamianaLayout, zonesFor, type VenueLayout } from './layout';
import type { Constraints, Device, Guest, HeaterPref, Side, Table } from './solver/types';

export const MALE = ['Rakesh', 'Suresh', 'Mahesh', 'Ramesh', 'Anil', 'Sunil', 'Vijay', 'Ajay', 'Sanjay', 'Manoj', 'Deepak', 'Rajesh', 'Alok', 'Vivek', 'Rohit', 'Amit', 'Nikhil', 'Arjun', 'Kabir', 'Ishaan', 'Aarav', 'Vihaan', 'Rohan', 'Kunal', 'Yash', 'Harsh', 'Pranav', 'Gopal', 'Mohan', 'Shyam', 'Hari', 'Girish', 'Naveen', 'Tarun', 'Varun', 'Siddharth', 'Dev', 'Om', 'Krishna', 'Lakshman'];
export const FEMALE = ['Kamla', 'Savitri', 'Shanti', 'Sushila', 'Usha', 'Asha', 'Meena', 'Rekha', 'Sunita', 'Anita', 'Neha', 'Pooja', 'Priya', 'Kavita', 'Swati', 'Ritu', 'Shalini', 'Divya', 'Ananya', 'Diya', 'Myra', 'Aadhya', 'Saanvi', 'Isha', 'Tanvi', 'Riya', 'Sneha', 'Nisha', 'Geeta', 'Lata', 'Radha', 'Parvati', 'Lalita', 'Vandana', 'Jyoti', 'Mansi', 'Kiara', 'Anika', 'Pari', 'Tara'];

interface Clan {
  surname: string;
  side: Side;
  branches: number;
}

const CLANS: Clan[] = [
  { surname: 'Sharma', side: 'bride', branches: 4 },
  { surname: 'Joshi', side: 'bride', branches: 2 },
  { surname: 'Mehta', side: 'bride', branches: 2 },
  { surname: 'Khandelwal', side: 'bride', branches: 2 },
  { surname: 'Saxena', side: 'bride', branches: 2 },
  { surname: 'Verma', side: 'groom', branches: 4 },
  { surname: 'Mathur', side: 'groom', branches: 2 },
  { surname: 'Srivastava', side: 'groom', branches: 2 },
  { surname: 'Tiwari', side: 'groom', branches: 2 },
  { surname: 'Kapoor', side: 'groom', branches: 2 },
  { surname: 'Bhatia', side: 'groom', branches: 1 },
];

const FRIEND_SURNAMES = ['Iyer', 'Nair', 'Reddy', 'Das', 'Bose', 'Singh', 'Khan', 'Fernandes', 'Patel', 'Shah', 'Menon', 'Rao', 'Pillai', 'Ghosh', 'Kulkarni', 'Deshpande'];

export interface SampleWedding {
  name: string;
  guests: Guest[];
  layout: VenueLayout;
  tables: Table[];
  devices: Device[];
  constraints: Constraints;
}

export function makeTables(layout: VenueLayout = shamianaLayout()): Table[] {
  const tables: Table[] = [];
  const cols = 7;
  const rows = 6;
  let n = 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = 100 + c * 133;
      const y = 150 + r * 95;
      tables.push({ id: `T${n}`, name: `Table ${n}`, capacity: 10, zones: zonesFor(x, y, layout), x, y });
      n++;
    }
  }
  return tables;
}

export function makeDevices(): Device[] {
  return [
    { id: 'H1', kind: 'heater', x: 45, y: 292, radius: 165 }, // by the ramp, warms two accessible tables
    { id: 'H2', kind: 'heater', x: 300, y: 245, radius: 140 },
    { id: 'H3', kind: 'heater', x: 699, y: 245, radius: 140 },
    { id: 'H4', kind: 'heater', x: 960, y: 197, radius: 165 },
    { id: 'H5', kind: 'heater', x: 300, y: 690, radius: 140 }, // fighting the draught at the entrance
    { id: 'H6', kind: 'heater', x: 700, y: 690, radius: 140 },
  ];
}

export function makeSampleWedding(): SampleWedding {
  const rand = mulberry32(20261220);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const between = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
  const guests: Guest[] = [];
  let gid = 1;
  const usedNames = new Set<string>();
  // exact ages are only used while generating; guests store an age group
  const ages = new Map<Guest, number>();
  const ageOf = (g: Guest) => ages.get(g) ?? 0;

  const person = (first: string[], surname: string, partyId: string, side: Side, age: number, extra: Partial<Guest> = {}): Guest => {
    let name = `${pick(first)} ${surname}`;
    for (let k = 0; usedNames.has(name) && k < 20; k++) name = `${pick(first)} ${surname}`;
    if (usedNames.has(name)) name = `${name} ${String.fromCharCode(65 + (gid % 26))}.`;
    usedNames.add(name);
    const g: Guest = {
      id: `g${String(gid++).padStart(3, '0')}`,
      name,
      partyId,
      side,
      ageGroup: ageGroupFromAge(age),
      wheelchair: false,
      heater: 'neutral',
      knows: [],
      ...extra,
    };
    ages.set(g, age);
    guests.push(g);
    return g;
  };

  let party = 1;
  const newParty = (surname: string) => `${surname.toUpperCase()}-${party++}`;

  // --- Families: each branch = grandparents' household + 2–3 children's households
  for (const clan of CLANS) {
    for (let b = 0; b < clan.branches; b++) {
      const gp = newParty(clan.surname);
      const elders: Guest[] = [];
      const old = between(66, 79);
      elders.push(person(MALE, clan.surname, gp, clan.side, old));
      if (rand() < 0.8) elders.push(person(FEMALE, clan.surname, gp, clan.side, old - between(2, 6)));
      const kids = between(2, 3);
      for (let k = 0; k < kids; k++) {
        const hh = newParty(clan.surname);
        const pAge = between(36, 56);
        const adults = [person(MALE, clan.surname, hh, clan.side, pAge), person(FEMALE, clan.surname, hh, clan.side, pAge - between(1, 5))];
        const nKids = between(0, 3);
        for (let c = 0; c < nKids; c++) person(c % 2 ? MALE : FEMALE, clan.surname, hh, clan.side, between(1, 24));
        for (const a of adults) a.knows.push(elders[0].id);
      }
    }
  }

  // --- The Agarwal joint family: 14 people under one roof, too big for one table
  {
    const jf = newParty('Agarwal');
    person(MALE, 'Agarwal', jf, 'bride', 83);
    person(FEMALE, 'Agarwal', jf, 'bride', 78);
    for (let k = 0; k < 4; k++) person(k % 2 ? FEMALE : MALE, 'Agarwal', jf, 'bride', between(45, 58));
    for (let k = 0; k < 8; k++) person(k % 2 ? FEMALE : MALE, 'Agarwal', jf, 'bride', between(2, 26));
  }

  // --- Extra elders: great-aunts/uncles (some 80+), mostly in pairs
  const elderSurnames = ['Sharma', 'Verma', 'Mathur', 'Joshi', 'Tiwari', 'Saxena', 'Kapoor', 'Mehta'];
  while (guests.filter((g) => ageOf(g) >= 65).length < 52) {
    const s = pick(elderSurnames);
    const side: Side = ['Sharma', 'Joshi', 'Saxena', 'Mehta'].includes(s) ? 'bride' : 'groom';
    const p = newParty(s);
    const age = between(70, 88);
    person(rand() < 0.5 ? MALE : FEMALE, s, p, side, age);
    if (rand() < 0.5) person(rand() < 0.5 ? MALE : FEMALE, s, p, side, age - between(1, 5));
  }

  // --- Friends & colleagues fill the rest (small groups who know each other)
  while (guests.length < 400) {
    const side: Side = rand() < 0.5 ? 'bride' : 'groom';
    const size = Math.min(400 - guests.length, between(1, 4));
    const groupKey = `${side === 'bride' ? 'BRIDE' : 'GROOM'}-FRIENDS`;
    const members: Guest[] = [];
    const isCouple = size === 2 && rand() < 0.5;
    const p = newParty(groupKey);
    for (let k = 0; k < size; k++) {
      const s = pick(FRIEND_SURNAMES);
      const g = person(rand() < 0.5 ? MALE : FEMALE, s, isCouple || size === 1 ? p : `${p}-${k}`, side, between(23, 34));
      members.push(g);
    }
    for (const m of members) m.knows.push(...members.filter((o) => o !== m).map((o) => o.id));
  }

  // --- Wheelchairs: four elders and two others
  const elders = guests.filter((g) => ageOf(g) >= 72);
  for (const g of [elders[1], elders[6], elders[11], elders[17]]) if (g) g.wheelchair = true;
  const midAge = guests.filter((g) => ageOf(g) >= 40 && ageOf(g) < 60);
  for (const g of [midAge[9], midAge[33]]) if (g) g.wheelchair = true;

  // --- Heater preferences: elders prefer by default; some others feel the cold; young cousins avoid
  for (const g of guests) if (ageOf(g) >= 65) g.heater = 'prefer';
  const adults = guests.filter((g) => ageOf(g) >= 30 && ageOf(g) < 65 && !g.wheelchair);
  const shuffled = [...adults].sort(() => rand() - 0.5);
  for (const g of shuffled.slice(0, 60)) g.heater = 'prefer';
  for (const g of guests.filter((g) => g.wheelchair)) g.heater = 'prefer';
  const young = guests.filter((g) => ageOf(g) >= 16 && ageOf(g) <= 30).sort(() => rand() - 0.5);
  for (const g of young.slice(0, 25)) g.heater = 'avoid';

  // --- The two uncles
  const rakesh = guests.find((g) => g.name.endsWith('Sharma') && ageOf(g) >= 45 && ageOf(g) < 65 && g.knows.length && !g.wheelchair)!;
  rakesh.name = 'Rakesh Sharma';
  const suresh = guests.find((g) => g.name.endsWith('Mathur') && ageOf(g) >= 45 && ageOf(g) < 65 && g.knows.length && !g.wheelchair)!;
  suresh.name = 'Suresh Mathur';

  return {
    name: 'Sharma–Verma Winter Shaadi, Jaipur',
    guests,
    layout: shamianaLayout(),
    tables: makeTables(),
    devices: makeDevices(),
    constraints: { keepApart: [[rakesh.id, suresh.id]], keepTogether: [] },
  };
}

/** The late-RSVP family used in the demo: six Guptas, one in a wheelchair. */
export function makeLateFamily(startId: number): Guest[] {
  const p = 'GUPTA-LATE';
  const mk = (n: number, name: string, age: number, heater: HeaterPref, extra: Partial<Guest> = {}): Guest => ({
    id: `g${String(startId + n).padStart(3, '0')}`,
    name,
    partyId: p,
    side: 'groom',
    ageGroup: ageGroupFromAge(age),
    wheelchair: false,
    heater,
    knows: [],
    ...extra,
  });
  return [
    mk(0, 'Shanti Gupta', 81, 'prefer', { wheelchair: true }),
    mk(1, 'Mohan Gupta', 54, 'neutral'),
    mk(2, 'Rekha Gupta', 50, 'prefer'),
    mk(3, 'Kunal Gupta', 24, 'avoid'),
    mk(4, 'Diya Gupta', 19, 'neutral'),
    mk(5, 'Pari Gupta', 3, 'neutral'),
  ];
}
