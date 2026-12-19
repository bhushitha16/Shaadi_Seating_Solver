import { FEATURES, fromMetres, toMetres, type VenueLayout } from '../../shared/layout';
import { climateLabel, climateText, COOL_THRESHOLD, seatUnits, tableClimate, WARM_THRESHOLD, type Device, type Table, type Zone } from '../../shared/solver';
import type { Wedding } from '../store';

interface Props {
  wedding: Wedding;
  edit: (fn: (w: Wedding) => Partial<Wedding>) => void;
  selectedDevice?: string;
  selectedTable?: string;
  selectedFeature?: string;
  clearSelection: () => void;
}

const ZONES: { z: Zone; label: string }[] = [
  { z: 'accessible', label: '♿ Accessible' },
  { z: 'draughty', label: '🌬 Draughty' },
  { z: 'near_stage', label: '🎵 Loud' },
];

/** Right-hand panel on the Venue tab: edit whatever is selected on the plan, or see a venue summary. */
export function VenueInspector(p: Props) {
  const { wedding: w, edit } = p;
  const device = w.devices.find((d) => d.id === p.selectedDevice);
  const table = w.tables.find((t) => t.id === p.selectedTable);
  const feature = w.layout.features.find((f) => f.id === p.selectedFeature);

  const setLayout = (fn: (l: VenueLayout) => VenueLayout) => edit((x) => ({ layout: fn(x.layout) }));
  const setDevice = (id: string, patch: Partial<Device>) => edit((x) => ({ devices: x.devices.map((d) => (d.id === id ? { ...d, ...patch } : d)) }));
  const setTable = (id: string, patch: Partial<Table>) => edit((x) => ({ tables: x.tables.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));

  if (!device && !table && !feature) {
    const climates = w.tables.map((t) => tableClimate(t, w.devices));
    const count = (z: Zone) => w.tables.filter((t) => t.zones.includes(z)).length;
    return (
      <div className="panel detail empty">
        <h3>Edit the venue</h3>
        <p className="hint">Click a table, heater, cooler or venue feature on the plan to edit it here. Use the toolbar above the plan to add new ones.</p>
        <div className="summary-grid">
          <div>
            <b>{w.tables.length}</b>
            <span>tables</span>
          </div>
          <div>
            <b>{w.tables.reduce((s, t) => s + t.capacity, 0)}</b>
            <span>seats</span>
          </div>
          <div>
            <b>{w.tables.filter((_, i) => climates[i] >= WARM_THRESHOLD).length}</b>
            <span>🔥 warm tables</span>
          </div>
          <div>
            <b>{w.tables.filter((_, i) => climates[i] <= COOL_THRESHOLD).length}</b>
            <span>❄️ cool tables</span>
          </div>
          <div>
            <b>{count('accessible')}</b>
            <span>♿ accessible</span>
          </div>
          <div>
            <b>{count('draughty')}</b>
            <span>🌬 draughty</span>
          </div>
          <div>
            <b>{count('near_stage')}</b>
            <span>🎵 loud</span>
          </div>
          <div>
            <b>{w.layout.features.length}</b>
            <span>features</span>
          </div>
        </div>
        <h4>Shortcuts</h4>
        <ul className="shortcuts">
          <li>
            <kbd>Esc</kbd> stop placing / deselect
          </li>
          <li>
            <kbd>Del</kbd> remove the selected item
          </li>
          <li>
            <kbd>G</kbd> grid · <kbd>S</kbd> snap to grid
          </li>
        </ul>
      </div>
    );
  }

  const seatedHere = table ? w.guests.filter((g) => w.plan?.assignment[g.id] === table.id) : [];

  return (
    <div className="panel detail">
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

      {table && w.plan && (
        <p className="hint">
          {seatedHere.length} guests seated here ({seatedHere.reduce((s, g) => s + seatUnits(g), 0)}/{table.capacity} seats) · {climateText(tableClimate(table, w.devices))} ({climateLabel(tableClimate(table, w.devices))}). Switch to the Guests tab to see who.
        </p>
      )}
    </div>
  );
}
