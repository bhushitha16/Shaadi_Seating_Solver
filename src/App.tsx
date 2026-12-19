import { useEffect, useMemo, useState } from 'react';
import { planToCsv } from '../shared/csv';
import { FEATURES, nudgeDevice } from '../shared/layout';
import { suggestDevice, type DeviceKind, type DeviceSuggestion, type Guest, type SolveInput, type SolveMode } from '../shared/solver';
import { cloudEnabled, solve } from './api';
import { CanvasToolbar, Legend, ZoneLegend, type GridSettings } from './components/CanvasToolbar';
import { ChangesPanel } from './components/ChangesPanel';
import { DetailPanel } from './components/DetailPanel';
import { FloorPlan, type Tool } from './components/FloorPlan';
import { GuestsPanel } from './components/GuestsPanel';
import { VenueInspector } from './components/VenueInspector';
import { newTableAt, VenuePanel } from './components/VenuePanel';
import { download, emptyWedding, isPlanStale, newId, sampleWedding, useWedding, type Wedding } from './store';

type Tab = 'guests' | 'venue' | 'changes';

function toInput(w: Wedding, mode: SolveMode): SolveInput {
  return {
    guests: w.guests,
    tables: w.tables,
    devices: w.devices,
    // rules about cancelled guests stay stored (for undo) but aren't sent to the solver
    constraints: {
      ...w.constraints,
      keepApart: w.constraints.keepApart.filter(([a, b]) => w.guests.some((g) => g.id === a) && w.guests.some((g) => g.id === b)),
    },
    mode,
    previous: mode === 'REPAIR' ? w.plan?.assignment : undefined,
  };
}

export default function App() {
  const { wedding: w, setWedding, edit } = useWedding();
  const [tab, setTab] = useState<Tab>('guests');
  const [tool, setTool] = useState<Tool>('select');
  const [selTable, setSelTable] = useState<string>();
  const [selGuest, setSelGuest] = useState<string>();
  const [selDevice, setSelDevice] = useState<string>();
  const [selFeature, setSelFeature] = useState<string>();
  const [busy, setBusy] = useState<SolveMode | null>(null);
  const [toast, setToast] = useState<{ kind: 'info' | 'warn' | 'error'; text: string } | null>(null);
  const [showGlow, setShowGlow] = useState(true);
  const [suggestion, setSuggestion] = useState<DeviceSuggestion | null | undefined>();
  const [useCloud, setUseCloud] = useState(cloudEnabled);
  const [grid, setGridState] = useState<GridSettings>(() => {
    try {
      return { show: false, snap: false, size: 1, ...JSON.parse(localStorage.getItem('shaadi-seating-solver:grid') ?? '{}') };
    } catch {
      return { show: false, snap: false, size: 1 };
    }
  });
  const setGrid = (g: GridSettings) => {
    setGridState(g);
    localStorage.setItem('shaadi-seating-solver:grid', JSON.stringify(g));
  };
  const [zoom, setZoom] = useState(1);
  const [dismissed, setDismissed] = useState<string[]>([]);

  const stale = isPlanStale(w);
  const plan = w.plan;
  const errors = plan?.diagnostics.filter((d) => d.level === 'error') ?? [];

  const notify = (kind: 'info' | 'warn' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast((t) => (t?.text === text ? null : t)), 7000);
  };

  const run = async (mode: SolveMode) => {
    setBusy(mode);
    setSuggestion(undefined);
    try {
      const snapshotVersion = w.version;
      const { output, fallbackReason } = await solve(toInput(w, mode), useCloud);
      setWedding((cur) => ({ ...cur, plan: output, planVersion: snapshotVersion }));
      if (fallbackReason) notify('warn', `AWS solve failed (${fallbackReason}). Solved in the browser instead.`);
      else if (output.diagnostics.some((d) => d.level === 'error')) notify('error', 'Could not make a plan. See the problems listed above the floor plan.');
      else if (mode === 'REPAIR' && output.diff)
        notify('info', `Repaired: ${output.diff.added.length} added, ${output.diff.moved.length} moved, ${output.diff.removed.length} removed, ${output.diff.unchanged} unchanged.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  // ---- edits
  const setAgeGroup = (id: string, ageGroup: Guest['ageGroup']) => edit((x) => ({ guests: x.guests.map((g) => (g.id === id ? { ...g, ageGroup } : g)) }));
  const setHeaterPref = (id: string, heater: Guest['heater']) => edit((x) => ({ guests: x.guests.map((g) => (g.id === id ? { ...g, heater } : g)) }));
  /** Cancelled RSVP: move the guest to the cancelled list (keep-apart rules are kept for undo). */
  const cancelGuest = (id: string) => {
    const g = w.guests.find((x) => x.id === id);
    if (!g) return;
    edit((x) => ({ guests: x.guests.filter((y) => y.id !== id), cancelled: [...(x.cancelled ?? []).filter((y) => y.id !== id), g] }));
    setSelGuest(undefined);
    notify('info', `${g.name} cancelled. Press “Repair plan” to free their seat without moving anyone else.`);
  };
  const restoreGuest = (id: string) => {
    const g = (w.cancelled ?? []).find((x) => x.id === id);
    if (!g) return;
    edit((x) => ({ guests: [...x.guests, g], cancelled: (x.cancelled ?? []).filter((y) => y.id !== id) }));
  };
  /** Remove a new RSVP that was never seated (a mistake, not a cancellation). */
  const removeAdded = (id: string) => edit((x) => ({ guests: x.guests.filter((g) => g.id !== id) }));
  const addGuests = (gs: Guest[]) => {
    edit((x) => ({ guests: [...x.guests, ...gs] }));
    notify('info', `Added ${gs.length} guest${gs.length === 1 ? '' : 's'}. Press “Repair plan” to seat them without reshuffling everyone.`);
  };

  const clearSelection = () => {
    setSelTable(undefined);
    setSelGuest(undefined);
    setSelDevice(undefined);
    setSelFeature(undefined);
  };

  const place = (t: Exclude<Tool, 'select'>, x: number, y: number) => {
    if (t === 'heater' || t === 'cooler') {
      const id = newId(t === 'heater' ? 'H' : 'C');
      edit((wd) => ({ devices: nudgeDevice([...wd.devices, { id, kind: t, x, y, radius: 150 }], id, wd.tables, wd.layout) }));
      clearSelection();
      setSelDevice(id);
    } else if (t === 'table') {
      const table = newTableAt(w.tables, x, y, w.tables[0]?.capacity ?? 10);
      edit((wd) => ({ tables: [...wd.tables, table] }));
      clearSelection();
      setSelTable(table.id);
    } else {
      const info = FEATURES[t];
      const id = newId('F');
      const { w: fw, h: fh } = info.defaultSize;
      edit((wd) => ({
        layout: {
          ...wd.layout,
          features: [...wd.layout.features, { id, kind: t, x: Math.max(0, Math.min(wd.layout.width - fw, x - fw / 2)), y: Math.max(0, Math.min(wd.layout.height - fh, y - fh / 2)), w: fw, h: fh }],
        },
      }));
      clearSelection();
      setSelFeature(id);
      setTool('select');
    }
  };

  const deleteSelected = () => {
    if (selDevice) edit((x) => ({ devices: x.devices.filter((d) => d.id !== selDevice) }));
    else if (selFeature) edit((x) => ({ layout: { ...x.layout, features: x.layout.features.filter((f) => f.id !== selFeature) } }));
    else if (selTable && !selGuest) edit((x) => ({ tables: x.tables.filter((t) => t.id !== selTable) }));
    else return;
    clearSelection();
  };

  // Keyboard: Esc = select tool / clear, Delete = remove selected item, G = grid, S = snap
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.key === 'Escape') {
        setTool('select');
        clearSelection();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && tab === 'venue') {
        deleteSelected();
      } else if (e.key.toLowerCase() === 'g' && !e.ctrlKey && !e.metaKey) {
        setGrid({ ...grid, show: !grid.show });
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
        setGrid({ ...grid, snap: !grid.snap });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Leaving the Venue tab: stop placing and drop venue-only selections
  useEffect(() => {
    if (tab !== 'venue') {
      setTool('select');
      setSelDevice(undefined);
      setSelFeature(undefined);
      setSuggestion(undefined);
    } else {
      setSelGuest(undefined);
    }
  }, [tab]);

  const canRepair = Boolean(plan && Object.keys(plan.assignment).length);
  const unseated = plan ? w.guests.filter((g) => !plan.assignment[g.id]).length : w.guests.length;

  const stats = plan?.stats;
  const moved = useMemo(() => plan?.diff, [plan]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">🔥</span>
          <div>
            <h1>Shaadi Seating Solver</h1>
            <input className="wedding-name" value={w.name} onChange={(e) => setWedding((x) => ({ ...x, name: e.target.value }))} aria-label="Wedding name" />
          </div>
        </div>

        <div className="actions">
          <button className="primary" disabled={!!busy} onClick={() => run('SOLVE')}>
            {busy === 'SOLVE' ? 'Solving…' : plan ? '↻ Re-solve from scratch' : '✨ Solve seating'}
          </button>
          <button className={`primary alt ${stale && canRepair ? 'pulse' : ''}`} disabled={!!busy || !canRepair} onClick={() => run('REPAIR')} title="Seat new or changed guests while keeping everyone else where they are">
            {busy === 'REPAIR' ? 'Repairing…' : '🩹 Repair plan'}
          </button>
          <button className="ghost" disabled={!plan} onClick={() => download('seating-plan.csv', planToCsv(w.guests, w.tables, plan!.assignment))}>
            ⬇ Plan CSV
          </button>
          <button className="ghost" onClick={() => window.print()} disabled={!plan}>
            🖨 Print
          </button>
          <details className="menu">
            <summary>⋯</summary>
            <div className="menu-body">
              <button
                onClick={() => {
                  setWedding(sampleWedding());
                  setSelGuest(undefined);
                  setSelTable(undefined);
                  setSuggestion(undefined);
                }}
              >
                Load sample wedding (400 guests)
              </button>
              <button
                onClick={() => {
                  if (confirm('Start a new wedding? This clears the current guest list and plan from this browser.')) setWedding(emptyWedding());
                }}
              >
                Start empty
              </button>
              {cloudEnabled && (
                <label className="check">
                  <input type="checkbox" checked={useCloud} onChange={(e) => setUseCloud(e.target.checked)} /> Solve on AWS
                </label>
              )}
            </div>
          </details>
          <span className={`mode ${useCloud && cloudEnabled ? 'aws' : 'local'}`} title={useCloud && cloudEnabled ? 'Solving runs on AWS Step Functions + Lambda' : 'AWS backend not connected: solving in your browser'}>
            {useCloud && cloudEnabled ? '☁️ AWS Step Functions' : '💻 Browser solver'}
          </span>
        </div>
      </header>

      <section className="statsbar" hidden={!plan}>
        {stats && !errors.length ? (
          <>
            <Stat label="Seated" value={`${w.guests.length - unseated}/${w.guests.length}`} />
            <Stat label="Hard rule breaks" value={String(plan!.hardViolations)} tone={plan!.hardViolations ? 'bad' : 'good'} />
            <Stat label="🔥 Warm-spot wishes met" value={`${stats.heaterMet}/${stats.heaterWanted}`} sub={`${stats.warmSeats} warm seats`} tone={stats.heaterMet === stats.heaterWanted ? 'good' : undefined} />
            <Stat label="❄️ Cool-spot wishes met" value={`${stats.avoidMet}/${stats.avoidWanted}`} sub={stats.coolSeats ? `${stats.coolSeats} seats by coolers` : 'kept away from heat'} />
            <Stat label="Families together" value={`${stats.familiesTogether}/${stats.families}`} />
            <Stat
              label="Solved by"
              value={plan!.solvedBy === 'aws-step-functions' ? 'AWS Step Functions' : 'Browser'}
              sub={`${plan!.runs?.length ?? 1} parallel runs${plan!.elapsedMs ? ` · ${(plan!.elapsedMs / 1000).toFixed(1)}s` : ''}`}
            />
          </>
        ) : (
          <p className="hint">
            {w.guests.length} guests · {w.tables.length} tables · {w.devices.filter((d) => d.kind === 'heater').length} heaters · {w.devices.filter((d) => d.kind === 'cooler').length} coolers. Press <b>Solve seating</b> to make a plan.
          </p>
        )}
      </section>

      {stale && (
        <div className="banner warn">
          <span>
            The guest list or venue changed since this plan was made. <b>Repair plan</b> seats the changes and keeps everyone else in place. <b>Re-solve</b> starts over.
          </span>
        </div>
      )}
      {moved && !stale && (
        <div className="banner diff">
          <span>
            🩹 Repair: <b>{moved.added.length}</b> added · <b>{moved.moved.length}</b> moved · <b>{moved.removed.length}</b> removed · <b>{moved.unchanged}</b> unchanged.{' '}
            {moved.moved.length === 0 ? 'Nobody had to move.' : 'Printed place cards for unchanged guests still work.'}
          </span>
        </div>
      )}
      {plan?.diagnostics
        .filter((d) => d.level === 'error' || !dismissed.includes(d.message))
        .map((d, i) => (
          <div key={i} className={`banner ${d.level}`}>
            <span>
              {d.level === 'error' ? '⛔ ' : d.level === 'warning' ? '⚠️ ' : 'ℹ️ '}
              {d.message}
            </span>
            {d.level !== 'error' && (
              <button className="icon dismiss" onClick={() => setDismissed((x) => [...x, d.message])} aria-label="Dismiss">
                ✕
              </button>
            )}
          </div>
        ))}

      {!plan && (
        <div className="guide">
          <div className={`step ${w.guests.length ? 'done' : ''}`} onClick={() => setTab('guests')}>
            <b>1</b>
            <div>
              <strong>Guests</strong>
              <span>{w.guests.length ? `${w.guests.length} guests loaded ✓` : 'Import your CSV, or load the sample from ⋯'}</span>
            </div>
          </div>
          <div className={`step ${w.tables.length ? 'done' : ''}`} onClick={() => setTab('venue')}>
            <b>2</b>
            <div>
              <strong>Venue & climate</strong>
              <span>Draw your hall, then add heaters 🔥 and coolers ❄️</span>
            </div>
          </div>
          <div className="step go" onClick={() => run('SOLVE')}>
            <b>3</b>
            <div>
              <strong>Solve</strong>
              <span>Everyone gets a seat, with a reason why</span>
            </div>
          </div>
        </div>
      )}

      <main className="layout">
        <aside className="sidebar">
          <nav className="tabs">
            <button className={tab === 'guests' ? 'on' : ''} onClick={() => setTab('guests')}>
              👥 Guests <span className="count">{w.guests.length}</span>
            </button>
            <button className={tab === 'venue' ? 'on' : ''} onClick={() => setTab('venue')}>
              🏛️ Venue <span className="count">{w.tables.length}</span>
            </button>
            <button className={tab === 'changes' ? 'on' : ''} onClick={() => setTab('changes')}>
              ✉️ Late RSVPs
            </button>
          </nav>
          {tab === 'guests' && (
            <GuestsPanel
              wedding={w}
              selectedGuest={selGuest}
              onSelectGuest={(id) => {
                setSelGuest(id);
                setSelTable(undefined);
              }}
              onSetHeater={setHeaterPref}
              onImport={(guests, keepApart, warnings) => {
                if (!guests.length) return notify('error', warnings[0] ?? 'No guests found in that file.');
                edit(() => ({ guests, constraints: { keepApart, keepTogether: [] } }));
                setWedding((x) => ({ ...x, plan: undefined, planVersion: undefined }));
                notify(warnings.length ? 'warn' : 'info', `Imported ${guests.length} guests.${warnings.length ? ` ${warnings.length} warning(s): ${warnings.slice(0, 2).join(' ')}` : ''}`);
              }}
              onAddApart={(a, b) => edit((x) => ({ constraints: { ...x.constraints, keepApart: [...x.constraints.keepApart, [a, b]] } }))}
              onRemoveApart={(i) => edit((x) => ({ constraints: { ...x.constraints, keepApart: x.constraints.keepApart.filter((_, k) => k !== i) } }))}
            />
          )}
          {tab === 'venue' && (
            <VenuePanel
              wedding={w}
              edit={edit}
              gridSize={grid.size}
              clearSelection={clearSelection}
              suggestion={suggestion}
              canSuggest={Boolean(plan)}
              onSuggest={(kind: DeviceKind) => setSuggestion(suggestDevice(toInput(w, 'SOLVE'), plan?.assignment ?? {}, kind, 160, { width: w.layout.width, height: w.layout.height }))}
              onAcceptSuggestion={() => {
                if (!suggestion) return;
                const id = newId(suggestion.kind === 'heater' ? 'H' : 'C');
                edit((x) => ({ devices: [...x.devices, { id, kind: suggestion.kind, x: suggestion.x, y: suggestion.y, radius: suggestion.radius }] }));
                setSuggestion(undefined);
                notify('info', `${suggestion.kind === 'heater' ? 'Heater' : 'Cooler'} added. Press “Repair plan” to update the plan: the guests it helps are already at the tables it reaches.`);
              }}
              notify={notify}
            />
          )}
          {tab === 'changes' && (
            <ChangesPanel
              wedding={w}
              busy={!!busy}
              onAddGuests={addGuests}
              onCancelGuest={cancelGuest}
              onRestoreGuest={restoreGuest}
              onRemoveAdded={removeAdded}
              onRepair={() => run('REPAIR')}
              onSelectGuest={(id) => {
                setSelGuest(id);
                setSelTable(undefined);
              }}
            />
          )}
        </aside>

        <section className="canvas">
          <CanvasToolbar
            editing={tab === 'venue'}
            tool={tool}
            setTool={setTool}
            grid={grid}
            setGrid={setGrid}
            zoom={zoom}
            setZoom={setZoom}
            showGlow={showGlow}
            setShowGlow={setShowGlow}
          />
          {tab === 'venue' && tool !== 'select' && (
            <div className="placing-hint">
              Click on the plan to place {tool === 'table' ? 'a table' : tool === 'heater' ? 'a heater 🔥' : tool === 'cooler' ? 'a cooler ❄️' : `the ${FEATURES[tool].label.toLowerCase()}`}
              {grid.snap ? ` (snapping to ${grid.size} m)` : ''} · <button className="linkish" onClick={() => setTool('select')}>done (Esc)</button>
            </div>
          )}
          {busy && (
            <div className="solving">
              <div className="spinner" />
              {useCloud && cloudEnabled ? 'Step Functions is running 6 solver attempts in parallel on Lambda…' : 'Solving in your browser…'}
            </div>
          )}
          <div className="plan-scroll">
          <FloorPlan
            wedding={w}
            editable={tab === 'venue'}
            tool={tab === 'venue' ? tool : 'select'}
            grid={grid}
            zoom={zoom}
            selectedTable={selTable}
            selectedGuest={selGuest}
            selectedDevice={selDevice}
            selectedFeature={selFeature}
            suggestion={tab === 'venue' ? suggestion : undefined}
            showGlow={showGlow}
            onSelectTable={(id) => {
              setSelTable(id);
              if (id) {
                setSelDevice(undefined);
                setSelFeature(undefined);
              } else setSelGuest(undefined);
            }}
            onSelectGuest={setSelGuest}
            onSelectDevice={(id) => {
              clearSelection();
              setSelDevice(id);
              if (id) setTab('venue');
            }}
            onSelectFeature={(id) => {
              clearSelection();
              setSelFeature(id);
              if (id) setTab('venue');
            }}
            onMoveTable={(id, x, y) => edit((wd) => ({ tables: wd.tables.map((t) => (t.id === id ? { ...t, x, y } : t)) }))}
            onMoveDevice={(id, x, y) => edit((wd) => ({ devices: wd.devices.map((d) => (d.id === id ? { ...d, x, y } : d)) }))}
            onDropDevice={(id) => edit((wd) => ({ devices: nudgeDevice(wd.devices, id, wd.tables, wd.layout) }))}
            onMoveFeature={(id, patch) => edit((wd) => ({ layout: { ...wd.layout, features: wd.layout.features.map((f) => (f.id === id ? { ...f, ...patch } : f)) } }))}
            onPlace={place}
          />
          </div>
          {tab === 'venue' ? <ZoneLegend /> : <Legend />}
        </section>

        <aside className="details">
          {tab === 'venue' ? (
            <VenueInspector wedding={w} edit={edit} selectedDevice={selDevice} selectedTable={selTable} selectedFeature={selFeature} clearSelection={clearSelection} />
          ) : (
            <DetailPanel
              wedding={w}
              selectedTable={selTable}
              selectedGuest={selGuest}
              onSelectGuest={setSelGuest}
              onSetHeater={setHeaterPref}
              onSetAgeGroup={setAgeGroup}
              onRemoveGuest={cancelGuest}
              allowRemove={tab === 'changes'}
            />
          )}
        </aside>
      </main>

      <PrintView wedding={w} />

      {toast && (
        <div className={`toast ${toast.kind}`} onClick={() => setToast(null)}>
          {toast.text}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className={`stat ${tone ?? ''}`}>
      <div className="stat-value">{value}</div>
      <div className="stat-text">
        <div className="stat-label">{label}</div>
        {sub && <div className="stat-sub">{sub}</div>}
      </div>
    </div>
  );
}

/** Printable table cards (only visible when printing). */
function PrintView({ wedding: w }: { wedding: Wedding }) {
  if (!w.plan) return null;
  const a = w.plan.assignment;
  return (
    <div className="print-only">
      <h1>{w.name}: seating plan</h1>
      <div className="print-grid">
        {w.tables.map((t) => {
          const gs = w.guests.filter((g) => a[g.id] === t.id);
          if (!gs.length) return null;
          return (
            <div key={t.id} className="print-card">
              <h2>{t.name}</h2>
              <ol>
                {gs.map((g) => (
                  <li key={g.id}>
                    {g.name}
                    {g.wheelchair ? ' ♿' : ''}
                  </li>
                ))}
              </ol>
            </div>
          );
        })}
      </div>
    </div>
  );
}
