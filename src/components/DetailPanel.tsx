import { climateLabel, climateText, seatUnits, tableClimate, type HeaterPref } from '../../shared/solver';
import type { Wedding } from '../store';
import { seatColor } from './FloorPlan';
import { HEATER_LABEL } from './GuestsPanel';

interface Props {
  wedding: Wedding;
  selectedTable?: string;
  selectedGuest?: string;
  onSelectGuest: (id: string) => void;
  onSetHeater: (id: string, pref: HeaterPref) => void;
  onRemoveGuest: (id: string) => void;
}

export function DetailPanel(p: Props) {
  const { wedding: w } = p;
  const guest = w.guests.find((g) => g.id === p.selectedGuest);
  const tableId = p.selectedTable ?? (guest ? w.plan?.assignment[guest.id] : undefined);
  const table = w.tables.find((t) => t.id === tableId);
  const seated = table ? w.guests.filter((g) => w.plan?.assignment[g.id] === table.id) : [];
  const wv = table ? tableClimate(table, w.devices) : 0;

  if (!guest && !table) {
    return (
      <div className="panel detail empty">
        <h3>Click a seat or table</h3>
        <p className="hint">See who's sitting where, and why.</p>
        <Legend />
      </div>
    );
  }

  return (
    <div className="panel detail">
      {guest && (
        <div className="guest-card">
          <h2>
            {guest.name}
            <span className="muted">
              {guest.age !== undefined ? `, ${guest.age}` : ''}
              {guest.wheelchair ? ' ♿' : ''}
            </span>
          </h2>
          <div className="muted tiny">
            {guest.partyId} · {guest.side === 'bride' ? "Bride's side" : "Groom's side"}
          </div>
          <label className="field inline">
            Climate
            <select value={guest.heater} onChange={(e) => p.onSetHeater(guest.id, e.target.value as HeaterPref)}>
              {(Object.keys(HEATER_LABEL) as HeaterPref[]).map((k) => (
                <option key={k} value={k}>
                  {HEATER_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          <h4>Why here?</h4>
          <ul className="reasons">
            {(w.plan?.reasons[guest.id] ?? ['Not seated yet. Press Solve.']).map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
          <button className="danger small" onClick={() => p.onRemoveGuest(guest.id)}>
            Remove (cancelled)
          </button>
        </div>
      )}

      {table && (
        <div className="table-card">
          <h3>
            {table.name}{' '}
            <span className="muted">
              {seated.reduce((s, g) => s + seatUnits(g), 0)}/{table.capacity} seats
            </span>
          </h3>
          <div className="muted tiny">
            {climateText(wv)} ({climateLabel(wv)})
            {table.zones.length ? ` · ${table.zones.join(', ').replace('_', ' ')}` : ''}
          </div>
          <ul className="seated">
            {seated.map((g) => (
              <li key={g.id} className={p.selectedGuest === g.id ? 'sel' : ''} onClick={() => p.onSelectGuest(g.id)}>
                <span className="dot" style={{ background: seatColor(g, wv) }} />
                {g.name}
                <span className="muted">
                  {g.age !== undefined ? ` ${g.age}` : ''}
                  {g.wheelchair ? ' ♿' : ''}
                </span>
              </li>
            ))}
            {!seated.length && <li className="muted">Nobody seated here.</li>}
          </ul>
        </div>
      )}
      <Legend />
    </div>
  );
}

function Legend() {
  return (
    <div className="legend">
      <div>
        <span className="dot" style={{ background: '#ea580c' }} /> wanted warm, got a warm seat
      </div>
      <div>
        <span className="dot" style={{ background: '#2563eb' }} /> wanted warm, seated cooler
      </div>
      <div>
        <span className="dot" style={{ background: '#0891b2' }} /> wanted cool, right by a cooler
      </div>
      <div>
        <span className="dot" style={{ background: '#059669' }} /> wanted cool, kept away from heat
      </div>
      <div>
        <span className="dot" style={{ background: '#9333ea' }} /> wanted cool, seated warmer
      </div>
      <div>
        <span className="dot" style={{ background: '#a8a29e' }} /> no preference
      </div>
      <div>
        <span className="dot ring-moved" /> moved by repair · <span className="dot ring-added" /> new RSVP
      </div>
    </div>
  );
}
