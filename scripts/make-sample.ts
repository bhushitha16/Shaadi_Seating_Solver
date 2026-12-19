// Writes sample-data/guests.csv and sample-data/tables.csv from the deterministic sample wedding,
// and prints a short summary. Run: npm run sample
import { mkdirSync, writeFileSync } from 'node:fs';
import { guestsToCsv, tablesToCsv } from '../shared/csv';
import { makeSampleWedding } from '../shared/sample';
import { tableWarmth, WARM_THRESHOLD } from '../shared/solver';

const w = makeSampleWedding();
mkdirSync('sample-data', { recursive: true });
writeFileSync('sample-data/guests.csv', guestsToCsv(w.guests, w.constraints.keepApart));
writeFileSync('sample-data/tables.csv', tablesToCsv(w.tables));

const warm = w.tables.map((t) => ({ id: t.id, w: tableWarmth(t, w.devices) }));
const byId = new Map(w.guests.map((g) => [g.id, g]));
console.log(w.name);
console.log(`guests: ${w.guests.length}, families: ${new Set(w.guests.map((g) => g.partyId)).size}`);
console.log(`elderly 65+: ${w.guests.filter((g) => (g.age ?? 0) >= 65).length}, 80+: ${w.guests.filter((g) => (g.age ?? 0) >= 80).length}`);
console.log(`wheelchairs: ${w.guests.filter((g) => g.wheelchair).length}, children: ${w.guests.filter((g) => g.child).length}, under 5: ${w.guests.filter((g) => g.child && (g.age ?? 9) < 5).length}`);
console.log(`heater prefer: ${w.guests.filter((g) => g.heater === 'prefer').length}, avoid: ${w.guests.filter((g) => g.heater === 'avoid').length}`);
console.log(`draughty: ${w.tables.filter((t) => t.zones.includes('draughty')).map((t) => t.id).join(' ')} | accessible: ${w.tables.filter((t) => t.zones.includes('accessible')).map((t) => t.id).join(' ')} | stage: ${w.tables.filter((t) => t.zones.includes('near_stage')).map((t) => t.id).join(' ')}`);
console.log(`warm tables (>= ${WARM_THRESHOLD}): ${warm.filter((x) => x.w >= WARM_THRESHOLD).map((x) => `${x.id}:${x.w}`).join(' ')}`);
console.log(`keep apart: ${w.constraints.keepApart.map(([a, b]) => `${byId.get(a)!.name} <-> ${byId.get(b)!.name}`).join(', ')}`);
