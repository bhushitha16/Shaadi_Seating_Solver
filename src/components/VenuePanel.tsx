import { useRef, useState } from 'react';
import { arrangeTables, FEATURES, fromMetres, placeHeaters, PRESETS, toMetres, type FeatureKind, type VenueLayout } from '../../shared/layout';
import { makeDevices, makeTables } from '../../shared/sample';
import { COOL_THRESHOLD, tableClimate, WARM_THRESHOLD, type Device, type DeviceKind, type DeviceSuggestion, type Table, type Zone } from '../../shared/solver';
import { download, nextGuestId, type Wedding } from '../store';
import type { Tool } from './FloorPlan';

interface Props {
  wedding: Wedding;
  edit: (fn: (w: Wedding) => Partial<Wedding>) => void;
  tool: Tool;
  setTool: (t: Tool) => void;
  selectedDevice?: string;
  selectedTable?: string;
  selectedFeature?: string;
  clearSelection: () => void;
  showGlow: boolean;
  setShowGlow: (v: boolean) => void;
  suggestion?: DeviceSuggestion | null;
  canSuggest: boolean;
  onSuggest: (kind: DeviceKind) => void;
  onAcceptSuggestion: () => void;
  notify: (kind: 'info' | 'warn' | 'error', text: string) => void;
}

const ZONES: { z: Zone; label: string }[] = [
  { z: 'accessible', label: '♿ Accessible' },
  { z: 'draughty', label: '🌬 Draughty' },
  { z: 'near_stage', label: '🎵 Loud' },
];

const FEATURE_ORDER: FeatureKind[] = ['stage', 'entrance', 'ramp', 'dance_floor', 'buffet', 'pillar'];

export function VenuePanel(p: Props) {
  const { wedding: w, edit } = p;
  const device = w.devices.find((d) => d.id === p.selectedDevice);
  const table = w.tables.find((t) => t.id === p.selectedTable);
  const feature = w.layout.features.find((f) => f.id === p.selectedFeature);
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
  const setDevice = (id: string, patch: Partial<Device>) => edit((x) => ({ devices: x.devices.map((d) => (d.id === id ? { ...d, ...patch } : d)) }));
  const setTable = (id: string, patch: Partial<Table>) => edit((x) => ({ tables: x.tables.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));

  const needSeats = w.guests.reduce((s, g) => s + (g.wheelchair ? 1.5 : 1), 0);

  const toolButton = (t: Tool, label: string) => (
    <button key={t} className={p.tool === t ? 'active' : ''} onClick={() => p.setTool(p.tool === t ? 'select' : t)}>
      {label}
    </button>
  );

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

      <h3>Click on the plan to add…</h3>
      <div className="row gap wrap">
        {toolButton('select', '✋ Move / select')}
        {toolButton('heater', '🔥 Heater')}
        {toolButton('cooler', '❄️ Cooler')}
        {toolButton('table', '⭕ Table')}
      </div>
      <div className="row gap wrap palette">
        {FEATURE_ORDER.map((k) => toolButton(k, `${FEATURES[k].icon} ${FEATURES[k].label}`))}
      </div>
      <p className="hint">
        {p.tool === 'select' ? 'Drag anything to move it. Click a heater, table or feature to edit it; drag the corner handle of a feature to resize.' : `Click on the floor plan to place: ${p.tool === 'table' ? 'a table' : p.tool === 'heater' || p.tool === 'cooler' ? `a ${p.tool}` : FEATURES[p.tool as FeatureKind].label}. Click the button again to stop.`}
      </p>
      <label className="check">
        <input type="checkbox" checked={p.showGlow} onChange={(e) => p.setShowGlow(e.target.checked)} /> Show heater/cooler reach
      </label>

      {/* ---------- selection editors */}
      {device && (
        <div className="editor">
          <h3>{device.kind === 'heater' ? '🔥 Heater' : '❄️ Cooler'}</h3>
          <label className="field">
            Reach: {toMetres(device.radius)} m
            <input type="range" min={60} max={300} step={10} value={device.radius} onChange={(e) => setDevice(device.id, { radius: Number(e.target.value) })} />
          </label>
          <div className="row gap">
            <button onClick={() => setDevice(device.id, { kind: device.kind === 'heater' ? 'cooler' : 'heater' })}>Switch to {device.kind === 'heater' ? 'cooler' : 'heater'}</button>
            <button
              className="danger"
              onClick={() => {
                edit((x) => ({ devices: x.devices.filter((d) => d.id !== device.id) }));
                p.clearSelection();
              }}
            >
              Remove
            </button>
          </div>
        </div>
      )}

      {feature && (
        <div className="editor">
          <h3>
            {FEATURES[feature.kind].icon} {FEATURES[feature.kind].label}
          </h3>
          <p className="hint">{FEATURES[feature.kind].help}</p>
          <label className="field">
            Label
            <input value={feature.label ?? ''} placeholder={FEATURES[feature.kind].label} onChange={(e) => setLayout((l) => ({ ...l, features: l.features.map((f) => (f.id === feature.id ? { ...f, label: e.target.value || undefined } : f)) }))} />
          </label>
          <div className="row gap">
            <label className="field grow">
              Width (m)
              <input type="number" min={0.2} step={0.2} value={toMetres(feature.w)} onChange={(e) => setLayout((l) => ({ ...l, features: l.features.map((f) => (f.id === feature.id ? { ...f, w: Math.max(10, fromMetres(Number(e.target.value))) } : f)) }))} />
            </label>
            <label className="field grow">
              Depth (m)
              <input type="number" min={0.2} step={0.2} value={toMetres(feature.h)} onChange={(e) => setLayout((l) => ({ ...l, features: l.features.map((f) => (f.id === feature.id ? { ...f, h: Math.max(10, fromMetres(Number(e.target.value))) } : f)) }))} />
            </label>
          </div>
          <div className="row gap">
            <button onClick={() => setLayout((l) => ({ ...l, features: l.features.map((f) => (f.id === feature.id ? { ...f, w: f.h, h: f.w } : f)) }))}>↻ Rotate</button>
            <button
              className="danger"
              onClick={() => {
                setLayout((l) => ({ ...l, features: l.features.filter((f) => f.id !== feature.id) }));
                p.clearSelection();
              }}
            >
              Remove
            </button>
          </div>
        </div>
      )}

      {table && (
        <div className="editor">
          <h3>
            {table.name} <span className="muted">climate {tableClimate(table, w.devices).toFixed(2)}</span>
          </h3>
          <div className="row gap">
            <label className="field grow">
              Name
              <input value={table.name} onChange={(e) => setTable(table.id, { name: e.target.value })} />
            </label>
            <label className="field">
              Seats
              <input type="number" min={2} max={24} value={table.capacity} onChange={(e) => setTable(table.id, { capacity: Math.max(2, Math.min(24, Number(e.target.value) || 2)) })} />
            </label>
          </div>
          <div className="row gap wrap">
            {ZONES.map(({ z, label }) => (
              <label key={z} className="check">
                <input type="checkbox" checked={table.zones.includes(z)} onChange={(e) => setTable(table.id, { manualZones: true, zones: e.target.checked ? [...table.zones, z] : table.zones.filter((x) => x !== z) })} /> {label}
              </label>
            ))}
          </div>
          <p className="hint">
            {table.manualZones ? (
              <>
                Zones set by hand.{' '}
                <button className="linkish" onClick={() => setTable(table.id, { manualZones: false })}>
                  Go back to automatic
                </button>
              </>
            ) : (
              'Zones follow the layout automatically (near entrance = draughty, near ramp = accessible, near stage/dance floor = loud).'
            )}
          </p>
          <button
            className="danger"
            onClick={() => {
              edit((x) => ({ tables: x.tables.filter((t) => t.id !== table.id) }));
              p.clearSelection();
            }}
          >
            Remove table
          </button>
        </div>
      )}

      {/* ---------- advisor */}
      <h3>Climate advisor</h3>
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

      {/* ---------- layout */}
      <h3>Venue layout</h3>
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

      <h3>Tables</h3>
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
    </div>
  );
}

/** New table at a point (used when the "Table" tool is active). */
export function newTableAt(tables: Table[], x: number, y: number, capacity = 10): Table {
  const n = nextGuestId(tables);
  return { id: `T${n}`, name: `Table ${n}`, capacity, zones: [], x, y };
}
