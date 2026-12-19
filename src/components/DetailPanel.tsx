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
    const missedWarm = w.plan ? w.guests.filter((g) => g.heater === 'prefer' && (w.plan!.reasons[g.id] ?? []).some((r) => r.startsWith('🥶'))) : [];
    const missedCool = w.plan ? w.guests.filter((g) => g.heater === 'avoid' && (w.plan!.reasons[g.id] ?? []).some((r) => r.startsWith('Wanted a cool spot, but'))) : [];
    missedWarm.sort((a, b) => (b.age ?? 0) - (a.age ?? 0));
    return (
      <div className="panel detail empty">
        <h3>Click a seat or table</h3>
        <p className="hint">See who's sitting where, and why.</p>
        {w.plan && (
          <div className="compromises">
            <h4>Compromises in this plan</h4>
            {!missedWarm.length && !missedCool.length && <p className="hint">None: every climate wish is met. 🎉</p>}
            {missedWarm.length > 0 && (
              <>
                <p className="hint">
                  🥶 <b>{missedWarm.length}</b> wanted a warm spot but didn't get one. Try the 💡 climate advisor.
                </p>
                <ul className="seated">
                  {missedWarm.slice(0, 8).map((g) => (
                    <li key={g.id} onClick={() => p.onSelectGuest(g.id)}>
                      <span className="dot" style={{ background: '#2563eb' }} />
                      {g.name}
                      <span className="muted">
                        {g.age !== undefined ? ` ${g.age}` : ''}
                        {g.wheelchair ? ' ♿' : ''}
                      </span>
                    </li>
                  ))}
                  {missedWarm.length > 8 && <li className="muted">…and {missedWarm.length - 8} more (filter the guest list by “Wanted warm, didn't get it”)</li>}
                </ul>
              </>
            )}
            {missedCool.length > 0 && (
              <p className="hint">
                🥵 <b>{missedCool.length}</b> wanted a cool spot but are seated warm.
              </p>
            )}
          </div>
        )}
        <h4>Shortcuts</h4>
        <ul className="shortcuts">
          <li>
            <kbd>Esc</kbd> back to select
          </li>
          <li>
            <kbd>Del</kbd> remove selected heater, cooler, table or feature
          </li>
          <li>
            <kbd>G</kbd> grid · <kbd>S</kbd> snap to grid
          </li>
        </ul>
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
    </div>
  );
}
