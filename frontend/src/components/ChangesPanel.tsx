import { useMemo, useState } from 'react';
import { AgeSelect, ageTag } from './AgeSelect';
import { makeLateFamily } from '../../../shared/sample';
import type { AgeGroup, Guest, HeaterPref, Side } from '../../../shared/solver';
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
  ageGroup: AgeGroup;
  wheelchair: boolean;
  heater: HeaterPref;
}

const blank = (): Row => ({ name: '', ageGroup: 'adult', wheelchair: false, heater: 'neutral' });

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
        return {
          id: `g${String(start + i).padStart(3, '0')}`,
          name: r.name.trim(),
          partyId: pid,
          side,
          ageGroup: r.ageGroup,
          wheelchair: r.wheelchair,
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
          <strong>{!w.plan ? 'No plan yet' : pending ? `${pending} change${pending === 1 ? '' : 's'} since the last plan` : 'Plan is up to date'}</strong>
          <button className="primary alt small" disabled={!w.plan || !pending || busy} onClick={onRepair}>
            Repair plan
          </button>
        </div>
        {!w.plan && <p className="hint">Generate a seating plan first.</p>}
        {newSinceSolve.length > 0 && (
          <>
            <h4>New RSVPs ({newSinceSolve.length})</h4>
            <ul className="change-list">
              {newSinceSolve.map((g) => (
                <li key={g.id}>
                  <span className="clickable" onClick={() => onSelectGuest(g.id)}>
                    {g.name}
                    <span className="muted">
                      {ageTag(g)}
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
            <h4>Cancellations ({cancelledSinceSolve.length})</h4>
            <ul className="change-list">
              {cancelledSinceSolve.map((g) => (
                <li key={g.id}>
                  <span className="struck">{g.name}</span>
                  <button className="linkish" onClick={() => onRestoreGuest(g.id)}>
                    Undo
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {/* ---------- add */}
      <details className="section">
        <summary>Add late RSVP</summary>
        {!hasGuptas && (
          <button className="demo" onClick={() => onAddGuests(makeLateFamily(nextGuestId([...w.guests, ...(w.cancelled ?? [])])))}>
            Load example: Gupta family (6 guests)
          </button>
        )}
        <div className="rsvp-head">
          <input placeholder="Party name" value={family} onChange={(e) => setFamily(e.target.value)} aria-label="Party name" />
          <select value={side} onChange={(e) => setSide(e.target.value as Side)} aria-label="Side">
            <option value="bride">Bride's side</option>
            <option value="groom">Groom's side</option>
          </select>
        </div>
        {rows.map((r, i) => (
          <div className="rsvp-member" key={i}>
            <div className="rsvp-name">
              <input placeholder={`Guest ${i + 1} name`} value={r.name} onChange={(e) => set(i, { name: e.target.value })} aria-label={`Guest ${i + 1} name`} />
              {rows.length > 1 && (
                <button className="icon" onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))} aria-label={`Remove guest ${i + 1}`} title="Remove">
                  ✕
                </button>
              )}
            </div>
            <div className="rsvp-opts">
              <AgeSelect
                compact
                value={r.ageGroup}
                onChange={(a) => set(i, { ageGroup: a, heater: (a === 'senior' || a === 'elderly') && r.heater === 'neutral' ? 'prefer' : r.heater })}
              />
              <select value={r.heater} onChange={(e) => set(i, { heater: e.target.value as HeaterPref })} aria-label="Climate preference">
                <option value="prefer">Warm</option>
                <option value="neutral">Any</option>
                <option value="avoid">Cool</option>
              </select>
              <label className="check" title="Uses a wheelchair">
                <input type="checkbox" checked={r.wheelchair} onChange={(e) => set(i, { wheelchair: e.target.checked })} /> Wheelchair
              </label>
            </div>
          </div>
        ))}
        <div className="row gap rsvp-actions">
          <button className="ghost" onClick={() => setRows((rs) => [...rs, blank()])}>
            Add another guest
          </button>
          <button disabled={!valid.length} onClick={add}>
            Add {valid.length || ''} guest{valid.length === 1 ? '' : 's'}
          </button>
        </div>
      </details>

      {/* ---------- cancel */}
      <details className="section">
        <summary>Record cancellation</summary>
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
            Mark cancelled
          </button>
        </div>
        {olderCancelled.length > 0 && (
          <>
            <h4>Previously cancelled</h4>
            <ul className="change-list">
              {olderCancelled.map((g) => (
                <li key={g.id}>
                  <span className="struck">{g.name}</span>
                  <button className="linkish" onClick={() => onRestoreGuest(g.id)}>
                    Restore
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
