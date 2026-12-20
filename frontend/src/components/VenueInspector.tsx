import { useEffect, useState } from 'react';
import { FEATURES, fromMetres, toMetres, type VenueLayout } from '../../../shared/layout';
import { climateLabel, COOL_THRESHOLD, seatUnits, tableClimate, WARM_THRESHOLD, type Device, type Table, type Zone } from '../../../shared/solver';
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
  { z: 'accessible', label: 'Accessible' },
  { z: 'draughty', label: 'Draughty' },
  { z: 'near_stage', label: 'Loud' },
];

/** Right-hand panel on the Venue tab: edit whatever is selected on the plan, or see a venue summary. */
export function VenueInspector(p: Props) {
  const { wedding: w, edit } = p;
  const device = w.devices.find((d) => d.id === p.selectedDevice);
  const table = w.tables.find((t) => t.id === p.selectedTable);
  const feature = w.layout.features.find((f) => f.id === p.selectedFeature);

  const setLayout = (fn: (l: VenueLayout) => VenueLayout) => edit((x) => ({ layout: fn(x.layout) }));
  // when ticked, changes to the selected heater/cooler apply to every unit of the same kind
  const [applyAll, setApplyAll] = useState(false);
  const sameKind = device ? w.devices.filter((d) => d.kind === device.kind) : [];
  const kindName = device?.kind === 'cooler' ? 'coolers' : 'heaters';
  const setDevices = (patch: Partial<Device>) => {
    if (!device) return;
    const ids = new Set(applyAll ? sameKind.map((d) => d.id) : [device.id]);
    edit((x) => ({ devices: x.devices.map((d) => (ids.has(d.id) ? { ...d, ...patch } : d)) }));
  };
  const setTable = (id: string, patch: Partial<Table>) => edit((x) => ({ tables: x.tables.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));

  if (!device && !table && !feature) {
    const climates = w.tables.map((t) => tableClimate(t, w.devices));
    const count = (z: Zone) => w.tables.filter((t) => t.zones.includes(z)).length;
    return (
      <div className="panel detail empty">
        <h3>Venue</h3>
        <p className="hint">Select an item on the plan to edit it.</p>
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
            <span>warm tables</span>
          </div>
          <div>
            <b>{w.tables.filter((_, i) => climates[i] <= COOL_THRESHOLD).length}</b>
            <span>cool tables</span>
          </div>
          <div>
            <b>{count('accessible')}</b>
            <span>accessible</span>
          </div>
          <div>
            <b>{count('draughty')}</b>
            <span>draughty</span>
          </div>
          <div>
            <b>{count('near_stage')}</b>
            <span>loud</span>
          </div>
          <div>
            <b>{w.layout.features.length}</b>
            <span>features</span>
          </div>
        </div>
        <h4>Shortcuts</h4>
        <ul className="shortcuts">
          <li>
            <kbd>Esc</kbd> Deselect
          </li>
          <li>
            <kbd>Del</kbd> Remove selected item
          </li>
          <li>
            <kbd>G</kbd> Grid · <kbd>S</kbd> Snap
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
          <h3>{device.kind === 'heater' ? 'Heater' : 'Cooler'}</h3>
          <label className="field">
            Reach: {toMetres(device.radius)} m
            <input type="range" min={60} max={300} step={10} value={device.radius} onChange={(e) => setDevices({ radius: Number(e.target.value) })} />
          </label>
          {sameKind.length > 1 && (
            <>
              <label className="check apply-all">
                <input type="checkbox" checked={applyAll} onChange={(e) => setApplyAll(e.target.checked)} /> Apply changes to all {kindName} ({sameKind.length})
              </label>
              {!applyAll && sameKind.some((d) => d.radius !== device.radius) && (
                <button className="linkish small-gap" onClick={() => edit((x) => ({ devices: x.devices.map((d) => (d.kind === device.kind ? { ...d, radius: device.radius } : d)) }))}>
                  Use this reach for all {kindName}
                </button>
              )}
            </>
          )}
          <div className="row gap">
            <button onClick={() => setDevices({ kind: device.kind === 'heater' ? 'cooler' : 'heater' })}>
              Switch {applyAll && sameKind.length > 1 ? `all to ${device.kind === 'heater' ? 'coolers' : 'heaters'}` : `to ${device.kind === 'heater' ? 'cooler' : 'heater'}`}
            </button>
            <button
              className="danger"
              onClick={() => {
                if (applyAll && sameKind.length > 1) {
                  if (!confirm(`Remove all ${sameKind.length} ${kindName}?`)) return;
                  edit((x) => ({ devices: x.devices.filter((d) => d.kind !== device.kind) }));
                } else edit((x) => ({ devices: x.devices.filter((d) => d.id !== device.id) }));
                p.clearSelection();
              }}
            >
              {applyAll && sameKind.length > 1 ? `Remove all ${kindName}` : 'Remove'}
            </button>
          </div>
        </div>
      )}

      {feature && (
        <div className="editor">
          <h3>
            {FEATURES[feature.kind].label}
          </h3>
          <p className="hint">{FEATURES[feature.kind].help}</p>
          <label className="field">
            Label
            <input value={feature.label ?? ''} placeholder={FEATURES[feature.kind].label} onChange={(e) => setLayout((l) => ({ ...l, features: l.features.map((f) => (f.id === feature.id ? { ...f, label: e.target.value || undefined } : f)) }))} />
          </label>
          <FeatureSize key={feature.id} feature={feature} layout={w.layout} onApply={(fw, fh) => setLayout((l) => ({ ...l, features: l.features.map((f) => (f.id === feature.id ? { ...f, w: fw, h: fh, x: Math.min(Math.max(0, f.x), l.width - fw), y: Math.min(Math.max(0, f.y), l.height - fh) } : f)) }))} />
          <div className="row gap">
            <button onClick={() => setLayout((l) => ({ ...l, features: l.features.map((f) => (f.id === feature.id ? { ...f, w: f.h, h: f.w } : f)) }))}>Rotate</button>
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
          <TableFields key={table.id} table={table} tables={w.tables} seatedUnits={seatedHere.reduce((sum, g) => sum + seatUnits(g), 0)} onApply={(patch) => setTable(table.id, patch)} />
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
                Zones set manually.{' '}
                <button className="linkish" onClick={() => setTable(table.id, { manualZones: false })}>
                  Reset to automatic
                </button>
              </>
            ) : (
              'Zones are set automatically from the layout.'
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
          {seatedHere.length} guests ({seatedHere.reduce((s, g) => s + seatUnits(g), 0)}/{table.capacity} seats) · {climateLabel(tableClimate(table, w.devices))}
        </p>
      )}
    </div>
  );
}

/** Realistic seats per round banquet table. */
export const SEATS_MIN = 2;
export const SEATS_MAX = 16;

function Errors({ list }: { list: string[] }) {
  if (!list.length) return null;
  return (
    <ul className="form-errors" role="alert">
      {list.map((e) => (
        <li key={e}>{e}</li>
      ))}
    </ul>
  );
}

/** Table name and seat count: edited as a draft, checked and saved on Apply. */
function TableFields({ table, tables, seatedUnits, onApply }: { table: Table; tables: Table[]; seatedUnits: number; onApply: (patch: Partial<Table>) => void }) {
  const [name, setName] = useState(table.name);
  const [seats, setSeats] = useState(String(table.capacity));
  const [errors, setErrors] = useState<string[]>([]);
  const changed = name !== table.name || Number(seats) !== table.capacity;
  const apply = () => {
    const errs: string[] = [];
    const n = name.trim();
    const c = Number(seats);
    if (!n) errs.push('Enter a table name.');
    else if (n.length > 30) errs.push('The name can be at most 30 characters.');
    else if (tables.some((t) => t.id !== table.id && t.name.trim().toLowerCase() === n.toLowerCase())) errs.push(`Another table is already called "${n}".`);
    if (!seats.trim() || !Number.isInteger(c)) errs.push('Seats must be a whole number.');
    else if (c < SEATS_MIN || c > SEATS_MAX) errs.push(`Seats must be between ${SEATS_MIN} and ${SEATS_MAX}.`);
    else if (c < seatedUnits) errs.push(`${seatedUnits} seats are already taken at this table (a wheelchair counts as 1.5). Choose at least ${Math.ceil(seatedUnits)}, or re-solve first.`);
    setErrors(errs);
    if (errs.length) return;
    onApply({ name: n, capacity: c });
    setName(n);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <div className="row gap">
        <label className="field grow">
          Name
          <input value={name} onChange={(e) => (setName(e.target.value), setErrors([]))} />
        </label>
        <label className="field">
          Seats
          <input type="number" inputMode="numeric" step="any" value={seats} aria-invalid={errors.length > 0} onChange={(e) => (setSeats(e.target.value), setErrors([]))} />
        </label>
      </div>
      <Errors list={errors} />
      <div className="row gap">
        <button type="submit" className="primary" disabled={!changed}>
          Apply
        </button>
        <button type="button" className="ghost" disabled={!changed} onClick={() => (setName(table.name), setSeats(String(table.capacity)), setErrors([]))}>
          Reset
        </button>
      </div>
    </form>
  );
}

/** A venue feature's size: edited as a draft, checked and saved on Apply. */
function FeatureSize({ feature, layout, onApply }: { feature: VenueLayout['features'][number]; layout: VenueLayout; onApply: (w: number, h: number) => void }) {
  const [wm, setWm] = useState(String(toMetres(feature.w)));
  const [hm, setHm] = useState(String(toMetres(feature.h)));
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => {
    setWm(String(toMetres(feature.w)));
    setHm(String(toMetres(feature.h)));
  }, [feature.w, feature.h]);
  const changed = Number(wm) !== toMetres(feature.w) || Number(hm) !== toMetres(feature.h);
  const apply = () => {
    const errs: string[] = [];
    for (const [label, raw, max] of [['Width', wm, toMetres(layout.width)], ['Depth', hm, toMetres(layout.height)]] as const) {
      const v = Number(raw);
      if (!raw.trim() || !Number.isFinite(v)) errs.push(`${label} must be a number.`);
      else if (v < 0.2) errs.push(`${label} must be at least 0.2 m.`);
      else if (v > max) errs.push(`${label} can be at most ${max} m, the venue's ${label.toLowerCase()}.`);
    }
    setErrors(errs);
    if (!errs.length) onApply(fromMetres(Number(wm)), fromMetres(Number(hm)));
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <div className="row gap">
        <label className="field grow">
          Width (m)
          <input type="number" inputMode="decimal" step="any" value={wm} aria-invalid={errors.length > 0} onChange={(e) => (setWm(e.target.value), setErrors([]))} />
        </label>
        <label className="field grow">
          Depth (m)
          <input type="number" inputMode="decimal" step="any" value={hm} aria-invalid={errors.length > 0} onChange={(e) => (setHm(e.target.value), setErrors([]))} />
        </label>
      </div>
      <Errors list={errors} />
      <div className="row gap">
        <button type="submit" className="primary" disabled={!changed}>
          Apply size
        </button>
        <button type="button" className="ghost" disabled={!changed} onClick={() => (setWm(String(toMetres(feature.w))), setHm(String(toMetres(feature.h))), setErrors([]))}>
          Reset
        </button>
      </div>
    </form>
  );
}
