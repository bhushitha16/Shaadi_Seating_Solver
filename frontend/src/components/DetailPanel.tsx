import { ageRank, MISSED_COOL, MISSED_WARM, climateLabel, seatUnits, tableClimate, type AgeGroup, type HeaterPref } from '../../../shared/solver';
import { AgeSelect, ageTag } from './AgeSelect';
import type { Wedding } from '../store';
import { seatColor } from './FloorPlan';
import { HEATER_LABEL } from './GuestsPanel';

interface Props {
  wedding: Wedding;
  selectedTable?: string;
  selectedGuest?: string;
  onSelectGuest: (id: string) => void;
  onSetHeater: (id: string, pref: HeaterPref) => void;
  onSetAgeGroup: (id: string, a: AgeGroup) => void;
  onRemoveGuest: (id: string) => void;
  /** only the Late RSVPs tab can cancel guests */
  allowRemove: boolean;
  /** open the 3D view from this guest's seat */
  onViewSeat?: (id: string) => void;
}

export function DetailPanel(p: Props) {
  const { wedding: w } = p;
  const guest = w.guests.find((g) => g.id === p.selectedGuest);
  const tableId = p.selectedTable ?? (guest ? w.plan?.assignment[guest.id] : undefined);
  const table = w.tables.find((t) => t.id === tableId);
  const seated = table ? w.guests.filter((g) => w.plan?.assignment[g.id] === table.id) : [];
  const wv = table ? tableClimate(table, w.devices) : 0;

  if (!guest && !table) {
    const missedWarm = w.plan ? w.guests.filter((g) => g.heater === 'prefer' && (w.plan!.reasons[g.id] ?? []).some((r) => r.startsWith(MISSED_WARM))) : [];
    const missedCool = w.plan ? w.guests.filter((g) => g.heater === 'avoid' && (w.plan!.reasons[g.id] ?? []).some((r) => r.startsWith(MISSED_COOL))) : [];
    missedWarm.sort((a, b) => ageRank(b) - ageRank(a));
    return (
      <div className="panel detail empty">
        <h3>Details</h3>
        <p className="hint">Select a seat or table.</p>
        {w.plan && (
          <div className="compromises">
            <h4>Unmet requests</h4>
            {!missedWarm.length && !missedCool.length && <p className="hint">All climate requests are met.</p>}
            {missedWarm.length > 0 && (
              <>
                <p className="hint">
                  <b>{missedWarm.length}</b> warm-seat requests not met.
                </p>
                <ul className="seated">
                  {missedWarm.slice(0, 8).map((g) => (
                    <li key={g.id} onClick={() => p.onSelectGuest(g.id)}>
                      <span className="dot" style={{ background: '#2563eb' }} />
                      {g.name}
                      <span className="muted">
                        {ageTag(g)}
                        {g.wheelchair ? ' ♿' : ''}
                      </span>
                    </li>
                  ))}
                  {missedWarm.length > 8 && <li className="muted">{missedWarm.length - 8} more</li>}
                </ul>
              </>
            )}
            {missedCool.length > 0 && (
              <p className="hint">
                <b>{missedCool.length}</b> cool-seat requests not met.
              </p>
            )}
          </div>
        )}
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
              {ageTag(guest)}
              {guest.wheelchair ? ' ♿' : ''}
            </span>
          </h2>
          <div className="muted tiny">
            {guest.partyId} · {guest.side === 'bride' ? "Bride's side" : "Groom's side"}
          </div>
          <label className="field inline">
            Age group
            <AgeSelect value={guest.ageGroup} onChange={(a) => p.onSetAgeGroup(guest.id, a)} />
          </label>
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
          {p.onViewSeat && w.plan?.assignment[guest.id] && (
            <button className="primary view-seat" onClick={() => p.onViewSeat!(guest.id)}>
              View in 3D
            </button>
          )}
          <h4>Seating notes</h4>
          <ul className="reasons">
            {(w.plan?.reasons[guest.id] ?? ['Not yet seated.']).map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
          {p.allowRemove && (
            <button className="danger small" onClick={() => p.onRemoveGuest(guest.id)}>
              Record cancellation
            </button>
          )}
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
            {climateLabel(wv)}
            {table.zones.length ? ` · ${table.zones.join(', ').replace('_', ' ')}` : ''}
          </div>
          <ul className="seated">
            {seated.map((g) => (
              <li key={g.id} className={p.selectedGuest === g.id ? 'sel' : ''} onClick={() => p.onSelectGuest(g.id)}>
                <span className="dot" style={{ background: seatColor(g, wv) }} />
                {g.name}
                <span className="muted">
                  {ageTag(g)}
                  {g.wheelchair ? ' ♿' : ''}
                </span>
              </li>
            ))}
            {!seated.length && <li className="muted">No guests seated.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
