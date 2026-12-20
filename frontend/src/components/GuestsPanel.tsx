import { useMemo, useRef, useState } from 'react';
import { ageTag } from './AgeSelect';
import { guestsToCsv, parseGuestsCsv } from '../../../shared/csv';
import { isChild, isElderly, MISSED_WARM } from '../../../shared/solver';
import type { Guest, HeaterPref } from '../../../shared/solver';
import { download, type Wedding } from '../store';

interface Props {
  wedding: Wedding;
  selectedGuest?: string;
  onSelectGuest: (id: string) => void;
  onSetHeater: (id: string, pref: HeaterPref) => void;
  onImport: (guests: Guest[], keepApart: [string, string][], warnings: string[]) => void;
  onAddApart: (a: string, b: string) => void;
  onRemoveApart: (i: number) => void;
}

type Filter = 'all' | 'prefer' | 'avoid' | 'wheelchair' | 'elderly' | 'children' | 'cold';

export const HEATER_LABEL: Record<HeaterPref, string> = {
  prefer: 'Warm (near a heater)',
  neutral: 'No preference',
  avoid: 'Cool (away from heaters)',
};

export function GuestsPanel(p: Props) {
  const { wedding: w } = p;
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [apartA, setApartA] = useState('');
  const [apartB, setApartB] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const reasons = w.plan?.reasons ?? {};
  const tableName = useMemo(() => new Map(w.tables.map((t) => [t.id, t.name])), [w.tables]);
  const byName = useMemo(() => new Map(w.guests.map((g) => [g.name.toLowerCase(), g.id])), [w.guests]);
  const byId = useMemo(
    () =>
      new Map<string, Guest>([
        ...(w.cancelled ?? []).map((g) => [g.id, { ...g, name: `${g.name} (cancelled)` }] as [string, Guest]),
        ...w.guests.map((g) => [g.id, g] as [string, Guest]),
      ]),
    [w.guests, w.cancelled],
  );

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return w.guests.filter((g) => {
      if (s && !g.name.toLowerCase().includes(s) && !g.partyId.toLowerCase().includes(s)) return false;
      switch (filter) {
        case 'prefer':
          return g.heater === 'prefer';
        case 'avoid':
          return g.heater === 'avoid';
        case 'wheelchair':
          return g.wheelchair;
        case 'elderly':
          return isElderly(g);
        case 'children':
          return isChild(g);
        case 'cold':
          return g.heater === 'prefer' && (reasons[g.id] ?? []).some((r) => r.startsWith(MISSED_WARM));
        default:
          return true;
      }
    });
  }, [w.guests, q, filter, reasons]);

  const onFile = async (f: File) => {
    const text = await f.text();
    const parsed = parseGuestsCsv(text);
    p.onImport(parsed.guests, parsed.keepApart, parsed.warnings);
  };

  const counts = {
    prefer: w.guests.filter((g) => g.heater === 'prefer').length,
    avoid: w.guests.filter((g) => g.heater === 'avoid').length,
  };

  return (
    <div className="panel">
      <div className="row gap">
        <input className="grow" type="search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="guest-filter" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label="Filter guests">
          <option value="all">All</option>
          <option value="prefer">Warm ({counts.prefer})</option>
          <option value="cold">Warm, not met</option>
          <option value="avoid">Cool ({counts.avoid})</option>
          <option value="elderly">Seniors and 80+</option>
          <option value="children">Children</option>
          <option value="wheelchair">Wheelchair</option>
        </select>
      </div>

      <ul className="guest-list">
        {list.slice(0, 300).map((g) => (
          <li key={g.id} className={p.selectedGuest === g.id ? 'sel' : ''} onClick={() => p.onSelectGuest(g.id)}>
            <div className="gname">
              <span className="gtitle">
                {g.name}
                {g.wheelchair ? <span className="muted"> ♿</span> : null}
              </span>
              <span className="muted tiny">
                {ageTag(g).replace(/^ · /, '')}
                {w.plan?.assignment[g.id] ? ` · ${tableName.get(w.plan.assignment[g.id]) ?? ''}` : ''}
              </span>
            </div>
            <select
              className={`pref pref-${g.heater}`}
              value={g.heater}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => p.onSetHeater(g.id, e.target.value as HeaterPref)}
              aria-label={`Climate preference for ${g.name}`}
            >
              <option value="prefer">Warm</option>
              <option value="neutral">Any</option>
              <option value="avoid">Cool</option>
            </select>
          </li>
        ))}
        {list.length > 300 && <li className="muted">{list.length - 300} more. Refine the search to see them.</li>}
        {!list.length && <li className="muted">No matching guests.</li>}
      </ul>

      <details className="section">
        <summary>
          Keep apart
          {w.constraints.keepApart.length ? ` (${w.constraints.keepApart.length})` : ''}
        </summary>
        <ul className="apart-list">
          {w.constraints.keepApart.map(([a, b], i) => (
            <li key={i}>
              <span>
                {byId.get(a)?.name ?? a} ⟷ {byId.get(b)?.name ?? b}
              </span>
              <button className="icon" onClick={() => p.onRemoveApart(i)} aria-label="Remove rule">
                ✕
              </button>
            </li>
          ))}
        </ul>
        <datalist id="guest-names">
          {w.guests.map((g) => (
            <option key={g.id} value={g.name} />
          ))}
        </datalist>
        <div className="row gap">
          <input className="grow" list="guest-names" placeholder="Guest A" value={apartA} onChange={(e) => setApartA(e.target.value)} />
          <input className="grow" list="guest-names" placeholder="Guest B" value={apartB} onChange={(e) => setApartB(e.target.value)} />
          <button
            disabled={!byName.get(apartA.toLowerCase()) || !byName.get(apartB.toLowerCase()) || apartA.toLowerCase() === apartB.toLowerCase()}
            onClick={() => {
              p.onAddApart(byName.get(apartA.toLowerCase())!, byName.get(apartB.toLowerCase())!);
              setApartA('');
              setApartB('');
            }}
          >
            Add
          </button>
        </div>
      </details>

      <details className="section">
        <summary>Import / export</summary>
        <div className="row gap wrap">
          <button onClick={() => fileRef.current?.click()}>Import CSV</button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          <button className="ghost" onClick={() => download('guests.csv', guestsToCsv(w.guests, w.constraints.keepApart))}>
            Export CSV
          </button>
          <a
            className="small-link"
            href="data:text/csv;charset=utf-8,name%2Cparty_id%2Cside%2Cage_group%2Cwheelchair%2Cheater%2Cknows%2Ckeep_apart_from%0AKamla%20Devi%20Sharma%2CSHARMA-1%2Cbride%2Celderly%2Cno%2C%2C%2C%0ARakesh%20Sharma%2CSHARMA-2%2Cbride%2Cmiddle-aged%2Cno%2Cavoid%2C%2CSuresh%20Mathur%0ASuresh%20Mathur%2CMATHUR-1%2Cgroom%2Cmiddle-aged%2Cno%2C%2C%2C%0A"
            download="guest-template.csv"
          >
            CSV template
          </a>
        </div>
      </details>
    </div>
  );
}
