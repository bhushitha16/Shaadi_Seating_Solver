import { useState } from 'react';
import { makeLateFamily } from '../../shared/sample';
import type { Guest, HeaterPref, Side } from '../../shared/solver';
import { nextGuestId, type Wedding } from '../store';

interface Props {
  wedding: Wedding;
  onAddGuests: (g: Guest[]) => void;
}

interface Row {
  name: string;
  age: string;
  wheelchair: boolean;
  heater: HeaterPref;
}

const blank = (): Row => ({ name: '', age: '', wheelchair: false, heater: 'neutral' });

export function ChangesPanel({ wedding: w, onAddGuests }: Props) {
  const [family, setFamily] = useState('');
  const [side, setSide] = useState<Side>('groom');
  const [rows, setRows] = useState<Row[]>([blank(), blank()]);

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const valid = rows.filter((r) => r.name.trim());
  const hasGuptas = w.guests.some((g) => g.partyId === 'GUPTA-LATE');

  const add = () => {
    const start = nextGuestId(w.guests);
    const pid = `${(family.trim() || valid[0]?.name.split(' ').slice(-1)[0] || 'FAMILY').toUpperCase().replace(/\s+/g, '-')}-${start}`;
    onAddGuests(
      valid.map((r, i) => {
        const age = r.age ? Number(r.age) : undefined;
        return {
          id: `g${String(start + i).padStart(3, '0')}`,
          name: r.name.trim(),
          partyId: pid,
          side,
          age,
          wheelchair: r.wheelchair,
          child: (age ?? 99) < 13,
          heater: r.heater,
          knows: [],
        };
      }),
    );
    setFamily('');
    setRows([blank(), blank()]);
  };

  return (
    <div className="panel">
      <p className="hint">
        A family RSVP'd at the last minute, or someone cancelled? Make the change, then press <b>Repair plan</b>. Repair keeps almost everyone where they were, so place cards you've already printed stay valid.
      </p>

      {!hasGuptas && (
        <button className="demo" onClick={() => onAddGuests(makeLateFamily(nextGuestId(w.guests)))}>
          ✨ Demo: the Gupta family RSVPs late (6 people, one wheelchair)
        </button>
      )}

      <h3>Add a late family</h3>
      <div className="row gap">
        <input className="grow" placeholder="Family name (e.g. Gupta)" value={family} onChange={(e) => setFamily(e.target.value)} />
        <select value={side} onChange={(e) => setSide(e.target.value as Side)} aria-label="Side">
          <option value="bride">Bride's side</option>
          <option value="groom">Groom's side</option>
        </select>
      </div>
      {rows.map((r, i) => (
        <div className="row gap member" key={i}>
          <input className="grow" placeholder="Name" value={r.name} onChange={(e) => set(i, { name: e.target.value })} />
          <input className="age" placeholder="Age" inputMode="numeric" value={r.age} onChange={(e) => set(i, { age: e.target.value.replace(/\D/g, ''), heater: Number(e.target.value) >= 65 && r.heater === 'neutral' ? 'prefer' : r.heater })} />
          <label className="check" title="Uses a wheelchair">
            <input type="checkbox" checked={r.wheelchair} onChange={(e) => set(i, { wheelchair: e.target.checked })} />♿
          </label>
          <select value={r.heater} onChange={(e) => set(i, { heater: e.target.value as HeaterPref })} aria-label="Climate preference">
            <option value="prefer">🔥 Warm</option>
            <option value="neutral">· Any</option>
            <option value="avoid">❄️ Cool</option>
          </select>
        </div>
      ))}
      <div className="row gap">
        <button className="ghost" onClick={() => setRows((rs) => [...rs, blank()])}>
          + Person
        </button>
        <button disabled={!valid.length} onClick={add}>
          Add {valid.length || ''} guest{valid.length === 1 ? '' : 's'}
        </button>
      </div>
      <p className="hint">To remove a guest who cancelled, click them on the floor plan or in the guest list, then press “Remove (cancelled)”.</p>
    </div>
  );
}
