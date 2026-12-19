import { tableWarmth, WARM_THRESHOLD, type HeaterSuggestion, type Zone } from '../../shared/solver';
import type { Wedding } from '../store';
import type { Tool } from './FloorPlan';

interface Props {
  wedding: Wedding;
  tool: Tool;
  setTool: (t: Tool) => void;
  selectedHeater?: string;
  selectedTable?: string;
  showGlow: boolean;
  setShowGlow: (v: boolean) => void;
  suggestion?: HeaterSuggestion | null;
  canSuggest: boolean;
  onSuggest: () => void;
  onAcceptSuggestion: () => void;
  onHeaterRadius: (id: string, r: number) => void;
  onRemoveHeater: (id: string) => void;
  onTableChange: (id: string, patch: { capacity?: number; zones?: Zone[] }) => void;
  onAddTable: () => void;
  onRemoveTable: (id: string) => void;
}

const ZONES: { z: Zone; label: string }[] = [
  { z: 'accessible', label: '♿ Accessible' },
  { z: 'draughty', label: '❄️ Draughty' },
  { z: 'near_stage', label: '🎵 By stage' },
];

export function VenuePanel(p: Props) {
  const { wedding: w } = p;
  const heater = w.heaters.find((h) => h.id === p.selectedHeater);
  const table = w.tables.find((t) => t.id === p.selectedTable);
  const warmTables = w.tables.filter((t) => tableWarmth(t, w.heaters) >= WARM_THRESHOLD);
  const warmSeats = warmTables.reduce((s, t) => s + t.capacity, 0);
  const wanted = w.guests.filter((g) => g.heater === 'prefer').length;

  return (
    <div className="panel">
      <div className="warm-meter">
        <div>
          <b>{w.heaters.length}</b> heaters → <b>{warmTables.length}</b> warm tables = <b>{warmSeats}</b> warm seats
        </div>
        <div>
          <b>{wanted}</b> guests want one {wanted > warmSeats ? <span className="badge warn">short by {wanted - warmSeats}</span> : <span className="badge ok">enough</span>}
        </div>
      </div>

      <div className="row gap wrap">
        <button className={p.tool === 'select' ? 'active' : ''} onClick={() => p.setTool('select')}>
          ✋ Move / select
        </button>
        <button className={p.tool === 'heater' ? 'active' : ''} onClick={() => p.setTool('heater')}>
          🔥 Place heater
        </button>
        <label className="check">
          <input type="checkbox" checked={p.showGlow} onChange={(e) => p.setShowGlow(e.target.checked)} /> Warmth glow
        </label>
      </div>
      <p className="hint">{p.tool === 'heater' ? 'Click anywhere on the floor plan to drop a heater.' : 'Drag heaters and tables to rearrange the venue. Click one to edit it.'}</p>

      <h3>Heater advisor</h3>
      <p className="hint">Renting one more heater? Find the spot that helps the most guests who want warmth, given the current seating.</p>
      <div className="row gap">
        <button onClick={p.onSuggest} disabled={!p.canSuggest}>
          💡 Where should one more heater go?
        </button>
      </div>
      {p.suggestion === null && <p className="hint">No spot would help right now: everyone who wants warmth is warm enough.</p>}
      {p.suggestion && (
        <div className="callout">
          Put it at the ghost 🔥: <b>{p.suggestion.gain} more guests</b> who want warmth get it ({p.suggestion.newlyWarmTables.length} tables warm up).
          <div className="row gap">
            <button onClick={p.onAcceptSuggestion}>Add this heater</button>
          </div>
        </div>
      )}

      {heater && (
        <>
          <h3>Heater {heater.id}</h3>
          <label className="field">
            Warmth radius: {heater.radius}
            <input type="range" min={60} max={260} step={10} value={heater.radius} onChange={(e) => p.onHeaterRadius(heater.id, Number(e.target.value))} />
          </label>
          <button className="danger" onClick={() => p.onRemoveHeater(heater.id)}>
            Remove heater
          </button>
        </>
      )}

      {table && (
        <>
          <h3>
            {table.name} <span className="muted">warmth {tableWarmth(table, w.heaters).toFixed(2)}</span>
          </h3>
          <label className="field">
            Seats
            <input type="number" min={2} max={20} value={table.capacity} onChange={(e) => p.onTableChange(table.id, { capacity: Math.max(2, Number(e.target.value) || 2) })} />
          </label>
          <div className="row gap wrap">
            {ZONES.map(({ z, label }) => (
              <label key={z} className="check">
                <input
                  type="checkbox"
                  checked={table.zones.includes(z)}
                  onChange={(e) => p.onTableChange(table.id, { zones: e.target.checked ? [...table.zones, z] : table.zones.filter((x) => x !== z) })}
                />{' '}
                {label}
              </label>
            ))}
          </div>
          <button className="danger" onClick={() => p.onRemoveTable(table.id)}>
            Remove table
          </button>
        </>
      )}

      <h3>Tables</h3>
      <p className="hint">
        {w.tables.length} tables · {w.tables.reduce((s, t) => s + t.capacity, 0)} seats
      </p>
      <button onClick={p.onAddTable}>+ Add table</button>
    </div>
  );
}
