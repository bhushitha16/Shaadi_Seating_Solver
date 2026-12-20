import { useEffect, useRef, useState } from 'react';
import { arrangeTables, FEATURES, fromMetres, placeHeaters, PRESETS, relocateDevices, snapTablesToGrid, toMetres, UNITS_PER_METRE, type VenueLayout } from '../../../shared/layout';
import { makeDevices, makeTables } from '../../../shared/sample';
import { COOL_THRESHOLD, tableClimate, WARM_THRESHOLD, type Device, type DeviceKind, type DeviceSuggestion, type Table } from '../../../shared/solver';
import { download, nextGuestId, type Wedding } from '../store';
import { SEAT_R } from '../seats';
import { SEATS_MAX, SEATS_MIN } from './VenueInspector';

/** Realistic limits for a wedding venue, in metres. */
const SIDE_MIN = 8;
const SIDE_MAX = 100;
const MAX_RATIO = 4;
/** Least floor per guest, aisles included, at this plan's table spacing (the presets use 0.6 to 0.9). */
const AREA_PER_GUEST = 0.6;
/** A table's chairs must stay this far inside the walls, in plan units. */
const TABLE_CLEARANCE = SEAT_R + 12;
const TABLES_MAX = 150;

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
  const [countText, setCountText] = useState(String(Math.max(1, w.tables.length)));
  const [seatsText, setSeatsText] = useState(String(w.tables[0]?.capacity ?? 10));
  const [arrangeErrors, setArrangeErrors] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);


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

  // ---- tables: count and size are a draft until "Apply and arrange"
  const arrange = () => {
    const count = Number(countText);
    const seats = Number(seatsText);
    const errors: string[] = [];
    if (!countText.trim() || !Number.isInteger(count)) errors.push('Tables must be a whole number.');
    else if (count < 1 || count > TABLES_MAX) errors.push(`Tables must be between 1 and ${TABLES_MAX}.`);
    if (!seatsText.trim() || !Number.isInteger(seats)) errors.push('Seats each must be a whole number.');
    else if (seats < SEATS_MIN || seats > SEATS_MAX) errors.push(`Seats each must be between ${SEATS_MIN} and ${SEATS_MAX}.`);
    if (!errors.length && count * seats < needSeats)
      errors.push(`${count} tables × ${seats} seats = ${count * seats} seats, but ${needSeats} are needed for ${w.guests.length} guests (a wheelchair counts as 1.5).`);
    if (errors.length) return setArrangeErrors(errors);
    const tables = arrangeTables(w.layout, count, seats);
    if (tables.length < count) return setArrangeErrors([`Only ${tables.length} of ${count} tables fit in this venue. Make the venue larger or use fewer, larger tables.`]);
    setArrangeErrors([]);
    p.clearSelection();
    setTablesMovingDevices(tables, `${tables.length} tables of ${seats} arranged.`);
  };

  // ---- venue size: edited as a draft, checked and applied only on "Apply"
  const [draft, setDraft] = useState({ width: String(toMetres(w.layout.width)), depth: String(toMetres(w.layout.height)) });
  const [sizeErrors, setSizeErrors] = useState<string[]>([]);
  useEffect(() => {
    setDraft({ width: String(toMetres(w.layout.width)), depth: String(toMetres(w.layout.height)) });
    setSizeErrors([]);
  }, [w.layout.width, w.layout.height]);
  const sizeChanged = Number(draft.width) !== toMetres(w.layout.width) || Number(draft.depth) !== toMetres(w.layout.height);
  const editDraft = (key: 'width' | 'depth', value: string) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setSizeErrors([]);
  };

  const applySize = () => {
    const wm = Number(draft.width);
    const dm = Number(draft.depth);
    const errors: string[] = [];
    for (const [name, v] of [['Width', wm], ['Depth', dm]] as const) {
      if (!draft[name === 'Width' ? 'width' : 'depth'].trim() || !Number.isFinite(v)) errors.push(`${name} must be a number.`);
      else if (v < SIDE_MIN || v > SIDE_MAX) errors.push(`${name} must be between ${SIDE_MIN} m and ${SIDE_MAX} m.`);
    }
    if (!errors.length) {
      if (Math.max(wm, dm) / Math.min(wm, dm) > MAX_RATIO) errors.push(`The longer side can be at most ${MAX_RATIO} times the shorter side.`);
      const need = Math.ceil(needSeats * AREA_PER_GUEST);
      if (wm * dm < need) errors.push(`${w.guests.length} guests need at least ${need} m² of floor; ${wm} × ${dm} m gives ${Math.round(wm * dm)} m².`);
      const width = fromMetres(wm);
      const height = fromMetres(dm);
      const tooBig = w.layout.features.filter((f) => f.w > width || f.h > height);
      if (tooBig.length) errors.push(`${tooBig.map((f) => f.label ?? FEATURES[f.kind].label).join(', ')} would not fit inside the venue.`);
    }
    if (errors.length) {
      setSizeErrors(errors);
      return;
    }

    const width = fromMetres(wm);
    const height = fromMetres(dm);
    const layout: VenueLayout = {
      width,
      height,
      // keep each feature inside the new walls
      features: w.layout.features.map((f) => ({ ...f, x: Math.min(Math.max(0, f.x), width - f.w), y: Math.min(Math.max(0, f.y), height - f.h) })),
    };
    const outside = w.tables.filter((t) => t.x < TABLE_CLEARANCE || t.y < TABLE_CLEARANCE || t.x > width - TABLE_CLEARANCE || t.y > height - TABLE_CLEARANCE);
    let tables = w.tables;
    if (outside.length) {
      const sizes = new Map<number, number>();
      for (const t of w.tables) sizes.set(t.capacity, (sizes.get(t.capacity) ?? 0) + 1);
      const capacity = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
      const arranged = arrangeTables(layout, w.tables.length, capacity);
      if (arranged.length < w.tables.length) {
        setSizeErrors([`Only ${arranged.length} of ${w.tables.length} tables fit in ${wm} × ${dm} m. Make the venue larger or use fewer tables.`]);
        return;
      }
      if (!confirm(`${outside.length} table${outside.length > 1 ? 's' : ''} would be outside the new walls. Re-arrange all tables to fit ${wm} × ${dm} m?`)) return;
      tables = arranged;
    }
    const { devices, moved } = relocateDevices(w.devices, tables, layout);
    edit(() => ({ layout, tables, devices }));
    p.clearSelection();
    const notes = [outside.length && 'tables re-arranged', moved.length && `${moved.length} heater${moved.length > 1 ? 's or coolers' : ' or cooler'} moved`].filter(Boolean);
    p.notify('info', `Venue set to ${wm} × ${dm} m${notes.length ? `; ${notes.join(', ')}` : ''}.`);
  };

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

      <form
        className="venue-size"
        onSubmit={(e) => {
          e.preventDefault();
          applySize();
        }}
      >
        <div className="row gap">
          <label className="field grow">
            Width (m)
            <input type="number" inputMode="decimal" step="any" value={draft.width} aria-invalid={sizeErrors.length > 0} onChange={(e) => editDraft('width', e.target.value)} />
          </label>
          <label className="field grow">
            Depth (m)
            <input type="number" inputMode="decimal" step="any" value={draft.depth} aria-invalid={sizeErrors.length > 0} onChange={(e) => editDraft('depth', e.target.value)} />
          </label>
        </div>
        <p className="hint">
          Each side {SIDE_MIN} to {SIDE_MAX} m. At least {Math.ceil(needSeats * AREA_PER_GUEST)} m² for {w.guests.length} guests.
        </p>
        {sizeErrors.length > 0 && (
          <ul className="form-errors" role="alert">
            {sizeErrors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        <div className="row gap">
          <button type="submit" className="primary" disabled={!sizeChanged}>
            Apply
          </button>
          <button type="button" className="ghost" disabled={!sizeChanged} onClick={() => setDraft({ width: String(toMetres(w.layout.width)), depth: String(toMetres(w.layout.height)) })}>
            Reset
          </button>
        </div>
      </form>

      </details>

      <details className="section">
      <summary>Tables</summary>
      <p className="hint">
        {w.tables.length} tables · {w.tables.reduce((s, t) => s + t.capacity, 0)} seats · {needSeats} required
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          arrange();
        }}
      >
        <div className="row gap">
          <label className="field">
            Tables
            <input type="number" inputMode="numeric" step="any" value={countText} aria-invalid={arrangeErrors.length > 0} onChange={(e) => (setCountText(e.target.value), setArrangeErrors([]))} />
          </label>
          <label className="field">
            Seats each
            <input type="number" inputMode="numeric" step="any" value={seatsText} aria-invalid={arrangeErrors.length > 0} onChange={(e) => (setSeatsText(e.target.value), setArrangeErrors([]))} />
          </label>
        </div>
        <p className="hint">
          1 to {TABLES_MAX} tables, {SEATS_MIN} to {SEATS_MAX} seats each. Apply replaces the current tables.
        </p>
        {arrangeErrors.length > 0 && (
          <ul className="form-errors" role="alert">
            {arrangeErrors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        <button type="submit" className="primary">
          Apply and arrange
        </button>
      </form>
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
