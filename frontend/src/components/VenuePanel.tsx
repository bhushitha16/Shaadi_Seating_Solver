import { useRef, useState } from 'react';
import { arrangeTables, fromMetres, placeHeaters, PRESETS, relocateDevices, snapTablesToGrid, toMetres, UNITS_PER_METRE, type VenueLayout } from '../../../shared/layout';
import { makeDevices, makeTables } from '../../../shared/sample';
import { COOL_THRESHOLD, tableClimate, WARM_THRESHOLD, type Device, type DeviceKind, type DeviceSuggestion, type Table } from '../../../shared/solver';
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

  /** Swap in new tables and move any heater/cooler that ends up underneath them or on a feature. */
  const setTablesMovingDevices = (tables: Table[], done: string) => {
    const { devices, moved } = relocateDevices(w.devices, tables, w.layout);
    edit(() => ({ tables, devices }));
    const nH = moved.filter((id) => devices.find((d) => d.id === id)?.kind === 'heater').length;
    const nC = moved.length - nH;
    const parts = [nH && `${nH} heater${nH > 1 ? 's' : ''}`, nC && `${nC} cooler${nC > 1 ? 's' : ''}`].filter(Boolean);
    p.notify('info', parts.length ? `${done} Relocated ${parts.join(' and ')}.` : done);
  };

  const needSeats = w.guests.reduce((s, g) => s + (g.wheelchair ? 1.5 : 1), 0);

  return (
    <div className="panel">
      <div className="warm-meter">
        <div>
          Heaters <b>{nHeaters}</b> · Warm seats <b>{warmSeats}</b> · Requested <b>{wantWarm}</b>
          {wantWarm > warmSeats && <span className="short"> ({wantWarm - warmSeats} short)</span>}
        </div>
        <div>
          Coolers <b>{nCoolers}</b> · Cool seats <b>{coolSeats}</b> · Requested <b>{wantCool}</b>
        </div>
      </div>


      {/* ---------- advisor */}
      <details className="section">
      <summary>Climate advisor</summary>
      <p className="hint">Suggests the best position for one additional unit.</p>
      <div className="row gap wrap">
        <button onClick={() => p.onSuggest('heater')} disabled={!p.canSuggest}>
          Suggest heater position
        </button>
        <button onClick={() => p.onSuggest('cooler')} disabled={!p.canSuggest}>
          Suggest cooler position
        </button>
      </div>
      {!p.canSuggest && <p className="hint">Available once a plan has been generated.</p>}
      {p.suggestion === null && <p className="hint">No position would improve the current plan.</p>}
      {p.suggestion && (
        <div className="callout">
          The suggested position is shown on the plan. It meets <b>{p.suggestion.gain}</b> more climate requests ({p.suggestion.changedTables.length} tables affected).
          <div className="row gap">
            <button onClick={p.onAcceptSuggestion}>Add {p.suggestion.kind}</button>
          </div>
        </div>
      )}

      </details>

      {/* ---------- layout */}
      <details className="section">
      <summary>Venue layout</summary>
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
            if (!confirm(`Apply "${pr.name}"? Tables, heaters, coolers and venue features will be replaced. The guest list is kept.`)) return;
            const tables = pr.id === 'shamiana' ? makeTables() : arrangeTables(pr.layout, pr.tables, 10);
            const devices = pr.id === 'shamiana' ? makeDevices() : [...placeHeaters(tables, pr.heaters, pr.coolers), ...pr.coolers];
            edit(() => ({ layout: structuredClone(pr.layout), devices: structuredClone(devices), tables }));
            p.clearSelection();
            p.notify('info', `${pr.name} applied.`);
          }}
        >
          Apply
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

      <details className="section">
      <summary>Tables</summary>
      <p className="hint">
        {w.tables.length} tables · {w.tables.reduce((s, t) => s + t.capacity, 0)} seats · {needSeats} required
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
            p.clearSelection();
            if (tables.length < count) {
              edit(() => ({ tables, devices: relocateDevices(w.devices, tables, w.layout).devices }));
              p.notify('warn', `Only ${tables.length} tables fit in this venue. Increase the venue size or use fewer, larger tables.`);
            } else setTablesMovingDevices(tables, `${tables.length} tables arranged.`);
          }}
        >
          Auto-arrange
        </button>
      </div>
      <button
        className="ghost"
        onClick={() => {
          const g = p.gridSize * UNITS_PER_METRE;
          setTablesMovingDevices(snapTablesToGrid(w.tables, g, w.layout), `Tables aligned to the ${p.gridSize} m grid.`);
        }}
      >
        Align tables to {p.gridSize} m grid
      </button>

      <div className="row gap wrap">
        <button
          className="ghost"
          onClick={() => download('venue-layout.json', JSON.stringify({ layout: w.layout, tables: w.tables, devices: w.devices }, null, 2), 'application/json')}
        >
          Export layout
        </button>
        <button className="ghost" onClick={() => fileRef.current?.click()}>
          Import layout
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
              p.notify('error', `The layout file could not be read (${err instanceof Error ? err.message : err}).`);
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
