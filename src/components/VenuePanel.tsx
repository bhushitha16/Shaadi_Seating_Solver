import { useRef, useState } from 'react';
import { arrangeTables, fromMetres, placeHeaters, PRESETS, snapTablesToGrid, toMetres, UNITS_PER_METRE, type VenueLayout } from '../../shared/layout';
import { makeDevices, makeTables } from '../../shared/sample';
import { COOL_THRESHOLD, tableClimate, WARM_THRESHOLD, type Device, type DeviceKind, type DeviceSuggestion, type Table } from '../../shared/solver';
import { download, nextGuestId, type Wedding } from '../store';

interface Props {
  wedding: Wedding;
  edit: (fn: (w: Wedding) => Partial<Wedding>) => void;
  /** grid size in metres, for "tidy onto grid" */
  gridSize: number;
  clearSelection: () => void;
  suggestion?: DeviceSuggestion | null;
  canSuggest: boolean;
  onSuggest: (kind: DeviceKind) => void;
  onAcceptSuggestion: () => void;
  notify: (kind: 'info' | 'warn' | 'error', text: string) => void;
}

export function VenuePanel(p: Props) {
  const { wedding: w, edit } = p;
  const climates = w.tables.map((t) => tableClimate(t, w.devices));
  const warmSeats = w.tables.filter((_, i) => climates[i] >= WARM_THRESHOLD).reduce((s, t) => s + t.capacity, 0);
  const coolSeats = w.tables.filter((_, i) => climates[i] <= COOL_THRESHOLD).reduce((s, t) => s + t.capacity, 0);
  const wantWarm = w.guests.filter((g) => g.heater === 'prefer').length;
  const wantCool = w.guests.filter((g) => g.heater === 'avoid').length;
  const nHeaters = w.devices.filter((d) => d.kind === 'heater').length;
  const nCoolers = w.devices.length - nHeaters;

  const [preset, setPreset] = useState(PRESETS[0].id);
  const [count, setCount] = useState(Math.max(1, w.tables.length));
  const [seats, setSeats] = useState(w.tables[0]?.capacity ?? 10);
  const fileRef = useRef<HTMLInputElement>(null);

  const setLayout = (fn: (l: VenueLayout) => VenueLayout) => edit((x) => ({ layout: fn(x.layout) }));

  const needSeats = w.guests.reduce((s, g) => s + (g.wheelchair ? 1.5 : 1), 0);

  return (
    <div className="panel">
      <div className="warm-meter">
        <div>
          🔥 <b>{nHeaters}</b> heaters → <b>{warmSeats}</b> warm seats · <b>{wantWarm}</b> want one{' '}
          {wantWarm > warmSeats ? <span className="badge warn">short by {wantWarm - warmSeats}</span> : <span className="badge ok">enough</span>}
        </div>
        <div>
          ❄️ <b>{nCoolers}</b> coolers → <b>{coolSeats}</b> cool seats · <b>{wantCool}</b> want it cool
        </div>
      </div>


      {/* ---------- advisor */}
      <details className="section" open>
      <summary>💡 Climate advisor</summary>
      <p className="hint">Renting one more? Find the spot that helps the most guests with the current seating.</p>
      <div className="row gap wrap">
        <button onClick={() => p.onSuggest('heater')} disabled={!p.canSuggest}>
          💡 Where should a 🔥 heater go?
        </button>
        <button onClick={() => p.onSuggest('cooler')} disabled={!p.canSuggest}>
          💡 …a ❄️ cooler?
        </button>
      </div>
      {!p.canSuggest && <p className="hint">Solve the seating first.</p>}
      {p.suggestion === null && <p className="hint">No spot would help right now.</p>}
      {p.suggestion && (
        <div className="callout">
          Put the {p.suggestion.kind} at the ghost {p.suggestion.kind === 'heater' ? '🔥' : '❄️'}: <b>{p.suggestion.gain} more guests</b> get the climate they asked for ({p.suggestion.changedTables.length} tables change).
          <div className="row gap">
            <button onClick={p.onAcceptSuggestion}>Add this {p.suggestion.kind}</button>
          </div>
        </div>
      )}

      </details>

      {/* ---------- layout */}
      <details className="section" open>
      <summary>🏛️ Venue layout</summary>
      <p className="hint">Every building is different. Start from a preset, set the size, then drag things where they really are.</p>
      <div className="row gap">
        <select className="grow" value={preset} onChange={(e) => setPreset(e.target.value)} aria-label="Venue preset">
          {PRESETS.map((pr) => (
            <option key={pr.id} value={pr.id}>
              {pr.name}
            </option>
          ))}
        </select>
        <button
          onClick={() => {
            const pr = PRESETS.find((x) => x.id === preset)!;
            if (!confirm(`Switch to "${pr.name}"? This replaces the tables, heaters/coolers and venue features. Your guest list is kept.`)) return;
            const tables = pr.id === 'shamiana' ? makeTables() : arrangeTables(pr.layout, pr.tables, 10);
            const devices = pr.id === 'shamiana' ? makeDevices() : [...placeHeaters(tables, pr.heaters, pr.coolers), ...pr.coolers];
            edit(() => ({ layout: structuredClone(pr.layout), devices: structuredClone(devices), tables }));
            p.clearSelection();
            p.notify('info', `${pr.name}: ${pr.description}`);
          }}
        >
          Use
        </button>
      </div>

      <div className="row gap">
        <label className="field grow">
          Width (m)
          <input type="number" min={6} max={80} step={1} value={toMetres(w.layout.width)} onChange={(e) => setLayout((l) => ({ ...l, width: Math.max(300, fromMetres(Number(e.target.value) || 6)) }))} />
        </label>
        <label className="field grow">
          Depth (m)
          <input type="number" min={6} max={80} step={1} value={toMetres(w.layout.height)} onChange={(e) => setLayout((l) => ({ ...l, height: Math.max(300, fromMetres(Number(e.target.value) || 6)) }))} />
        </label>
      </div>

      </details>

      <details className="section" open>
      <summary>⭕ Tables</summary>
      <p className="hint">
        {w.tables.length} tables · {w.tables.reduce((s, t) => s + t.capacity, 0)} seats for {needSeats} needed (wheelchairs count 1.5)
      </p>
      <div className="row gap">
        <label className="field">
          Tables
          <input type="number" min={1} max={150} value={count} onChange={(e) => setCount(Math.max(1, Number(e.target.value) || 1))} />
        </label>
        <label className="field">
          Seats each
          <input type="number" min={2} max={24} value={seats} onChange={(e) => setSeats(Math.max(2, Number(e.target.value) || 2))} />
        </label>
        <button
          className="self-end"
          onClick={() => {
            const tables = arrangeTables(w.layout, count, seats);
            if (tables.length < count) p.notify('warn', `Only ${tables.length} tables fit in this venue. Make it bigger or use fewer, larger tables.`);
            edit(() => ({ tables }));
            p.clearSelection();
          }}
        >
          Auto-arrange
        </button>
      </div>
      <p className="hint">Auto-arrange lays tables out in an even grid around the stage, dance floor, buffet and pillars. Fine-tune by dragging.</p>
      <button
        className="ghost"
        onClick={() => {
          const g = p.gridSize * UNITS_PER_METRE;
          edit((x) => ({ tables: snapTablesToGrid(x.tables, g, x.layout) }));
          p.notify('info', `Tables snapped onto the ${p.gridSize} m grid.`);
        }}
      >
        ▦ Tidy tables onto the {p.gridSize} m grid
      </button>

      <div className="row gap wrap">
        <button
          className="ghost"
          onClick={() => download('venue-layout.json', JSON.stringify({ layout: w.layout, tables: w.tables, devices: w.devices }, null, 2), 'application/json')}
        >
          ⬇ Export layout
        </button>
        <button className="ghost" onClick={() => fileRef.current?.click()}>
          ⬆ Import layout
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              const data = JSON.parse(await f.text()) as { layout?: VenueLayout; tables?: Table[]; devices?: Device[] };
              if (!data.layout?.width || !Array.isArray(data.layout.features)) throw new Error('missing "layout"');
              edit((x) => ({ layout: data.layout!, tables: data.tables ?? x.tables, devices: (data.devices ?? x.devices).map((d) => ({ ...d, kind: d.kind ?? 'heater' })) }));
              p.clearSelection();
              p.notify('info', 'Layout imported.');
            } catch (err) {
              p.notify('error', `Couldn't read that layout file (${err instanceof Error ? err.message : err}).`);
            }
            e.target.value = '';
          }}
        />
      </div>
      </details>
    </div>
  );
}

/** New table at a point (used when the "Table" tool is active). */
export function newTableAt(tables: Table[], x: number, y: number, capacity = 10): Table {
  const n = nextGuestId(tables);
  return { id: `T${n}`, name: `Table ${n}`, capacity, zones: [], x, y };
}
