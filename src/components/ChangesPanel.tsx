import { useMemo, useState } from 'react';
import { makeLateFamily } from '../../shared/sample';
import type { Guest, HeaterPref, Side } from '../../shared/solver';
import { nextGuestId, type Wedding } from '../store';

interface Props {
  wedding: Wedding;
  busy: boolean;
  onAddGuests: (g: Guest[]) => void;
  onCancelGuest: (id: string) => void;
  onRestoreGuest: (id: string) => void;
  onRemoveAdded: (id: string) => void;
  onRepair: () => void;
  onSelectGuest: (id: string) => void;
}

interface Row {
  name: string;
  age: string;
  wheelchair: boolean;
  heater: HeaterPref;
}

const blank = (): Row => ({ name: '', age: '', wheelchair: false, heater: 'neutral' });

export function ChangesPanel({ wedding: w, busy, onAddGuests, onCancelGuest, onRestoreGuest, onRemoveAdded, onRepair, onSelectGuest }: Props) {
  const [family, setFamily] = useState('');
  const [side, setSide] = useState<Side>('groom');
  const [rows, setRows] = useState<Row[]>([blank(), blank()]);
  const [cancelName, setCancelName] = useState('');

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const valid = rows.filter((r) => r.name.trim());
  const hasGuptas = w.guests.some((g) => g.partyId === 'GUPTA-LATE');
  const byName = useMemo(() => new Map(w.guests.map((g) => [g.name.toLowerCase(), g.id])), [w.guests]);

  // Changes since the last plan
  const seated = w.plan?.assignment ?? {};
  const newSinceSolve = w.plan ? w.guests.filter((g) => !seated[g.id]) : [];
  const cancelledSinceSolve = (w.cancelled ?? []).filter((g) => seated[g.id]);
  const olderCancelled = (w.cancelled ?? []).filter((g) => !seated[g.id]);
  const pending = newSinceSolve.length + cancelledSinceSolve.length;

  const add = () => {
    const start = nextGuestId([...w.guests, ...(w.cancelled ?? [])]);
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
      {/* ---------- pending changes */}
      <div className={`pending ${pending ? 'has' : ''}`}>
        <div className="row gap" style={{ justifyContent: 'space-between' }}>
          <strong>{!w.plan ? 'No plan yet' : pending ? `${pending} change${pending === 1 ? '' : 's'} since the last plan` : 'Plan is up to date ✓'}</strong>
          <button className="primary alt small" disabled={!w.plan || !pending || busy} onClick={onRepair}>
            🩹 Repair plan
          </button>
        </div>
        {!w.plan && <p className="hint">Solve the seating first (top right). Then late RSVPs and cancellations can be repaired here without reshuffling everyone.</p>}
        {newSinceSolve.length > 0 && (
          <>
            <h4>✨ New RSVPs ({newSinceSolve.length})</h4>
            <ul className="change-list">
              {newSinceSolve.map((g) => (
                <li key={g.id}>
                  <span className="clickable" onClick={() => onSelectGuest(g.id)}>
                    {g.name}
                    <span className="muted">
                      {g.age !== undefined ? ` ${g.age}` : ''}
                      {g.wheelchair ? ' ♿' : ''}
                    </span>
                  </span>
                  <button className="icon" title="Remove this RSVP" onClick={() => onRemoveAdded(g.id)}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {cancelledSinceSolve.length > 0 && (
          <>
            <h4>✕ Cancelled ({cancelledSinceSolve.length})</h4>
            <ul className="change-list">
              {cancelledSinceSolve.map((g) => (
                <li key={g.id}>
                  <span className="struck">{g.name}</span>
                  <button className="linkish" onClick={() => onRestoreGuest(g.id)}>
                    undo
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {w.plan && pending > 0 && <p className="hint">Repair seats these changes and keeps everyone else where they are, so printed place cards stay valid.</p>}
      </div>

      {/* ---------- add */}
      <details className="section" open>
        <summary>✨ A family RSVP'd late</summary>
        {!hasGuptas && (
          <button className="demo" onClick={() => onAddGuests(makeLateFamily(nextGuestId([...w.guests, ...(w.cancelled ?? [])])))}>
            Demo: the Gupta family (6 people, one wheelchair)
          </button>
        )}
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
            <input
              className="age"
              placeholder="Age"
              inputMode="numeric"
              value={r.age}
              onChange={(e) => set(i, { age: e.target.value.replace(/\D/g, ''), heater: Number(e.target.value) >= 65 && r.heater === 'neutral' ? 'prefer' : r.heater })}
            />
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
      </details>

      {/* ---------- cancel */}
      <details className="section" open>
        <summary>✕ Someone cancelled</summary>
        <p className="hint">Find the guest, or click their seat on the plan and use “Cancelled their RSVP”.</p>
        <datalist id="cancel-names">
          {w.guests.map((g) => (
            <option key={g.id} value={g.name} />
          ))}
        </datalist>
        <div className="row gap">
          <input className="grow" list="cancel-names" placeholder="Guest name" value={cancelName} onChange={(e) => setCancelName(e.target.value)} />
          <button
            className="danger-solid"
            disabled={!byName.get(cancelName.toLowerCase())}
            onClick={() => {
              onCancelGuest(byName.get(cancelName.toLowerCase())!);
              setCancelName('');
            }}
          >
            Cancel RSVP
          </button>
        </div>
        {olderCancelled.length > 0 && (
          <>
            <h4>Cancelled earlier</h4>
            <ul className="change-list">
              {olderCancelled.map((g) => (
                <li key={g.id}>
                  <span className="struck">{g.name}</span>
                  <button className="linkish" onClick={() => onRestoreGuest(g.id)}>
                    restore
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </details>
    </div>
  );
}
