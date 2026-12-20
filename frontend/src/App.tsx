import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { planToCsv } from '../../shared/csv';
import { FEATURES, nudgeDevice } from '../../shared/layout';
import { climateLabel, seatUnits, suggestDevice, tableClimate, type DeviceKind, type DeviceSuggestion, type Guest, type SolveInput, type SolveMode } from '../../shared/solver';
import { cloudEnabled, solve } from './api';
import { CanvasToolbar, Legend, VenueTools, ZoneLegend, type GridSettings } from './components/CanvasToolbar';
import { ageTag } from './components/AgeSelect';
import { ChangesPanel } from './components/ChangesPanel';
import { DetailPanel } from './components/DetailPanel';
import { FloorPlan, type Tool } from './components/FloorPlan';
import { GuestsPanel } from './components/GuestsPanel';
import { VenueInspector } from './components/VenueInspector';
import { newTableAt, VenuePanel } from './components/VenuePanel';
import { download, emptyWedding, isPlanStale, newId, sampleWedding, useWedding, type Wedding } from './store';

const SeatView3D = lazy(() => import('./components/SeatView3D'));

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
  // side panels can be collapsed to give the floor plan more room
  const [leftOpen, setLeftOpen] = useState(() => localStorage.getItem('shaadi-seating-solver:left') !== 'closed');
  const [rightOpen, setRightOpen] = useState(() => localStorage.getItem('seatora:right') !== 'closed');
  useEffect(() => localStorage.setItem('shaadi-seating-solver:left', leftOpen ? 'open' : 'closed'), [leftOpen]);
  useEffect(() => localStorage.setItem('seatora:right', rightOpen ? 'open' : 'closed'), [rightOpen]);
  // the plan fills whatever space is left
  const planBox = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ w: number; h: number } | undefined>();
  useEffect(() => {
    const el = planBox.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setFit({ w: Math.floor(e.contentRect.width) - 2, h: Math.floor(e.contentRect.height) - 2 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [view3d, setView3d] = useState<{ guestId?: string } | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('shaadi-seating-solver:theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => {
    if (selGuest || selTable || selDevice || selFeature) setRightOpen(true);
  }, [selGuest, selTable, selDevice, selFeature]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('shaadi-seating-solver:theme', theme);
  }, [theme]);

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
      setWedding((cur) => ({ ...cur, plan: output, planVersion: snapshotVersion, repairNoticeClosed: undefined }));
      if (fallbackReason) notify('warn', `AWS solve failed (${fallbackReason}). The plan was generated in the browser.`);
      else if (output.diagnostics.some((d) => d.level === 'error')) notify('error', 'A plan could not be generated. See the issues listed above the floor plan.');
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
    notify('info', `${g.name} marked as cancelled. Use Repair plan to update the seating.`);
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
    notify('info', `${gs.length} guest${gs.length === 1 ? '' : 's'} added. Use Repair plan to update the seating.`);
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
      if (view3d) return; // the 3D view handles its own keys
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
          <img className="logo" src="/logo.png" alt="" width="44" height="44" />
          <h1>Seatora</h1>
          <span className="brand-divider" aria-hidden="true" />
          <div className="brand-sub">
            <span className="tagline">Where Every Seat Finds Its Story</span>
            <input className="wedding-name" value={w.name} onChange={(e) => setWedding((x) => ({ ...x, name: e.target.value }))} aria-label="Wedding name" />
          </div>
        </div>

        <div className="actions">
          <button className={plan ? 'ghost' : 'primary alt'} disabled={!!busy} onClick={() => run('SOLVE')}>
            {busy === 'SOLVE' ? 'Solving…' : plan ? 'Re-solve' : 'Solve seating'}
            {plan && <Icon name="refresh" />}
          </button>
          <button className={stale && canRepair ? 'primary alt pulse' : 'ghost'} disabled={!!busy || !canRepair} onClick={() => run('REPAIR')} title={stale ? 'The guest list or venue has changed since this plan was generated' : 'Seat changes without moving other guests'}>
            {busy === 'REPAIR' ? 'Repairing…' : 'Repair plan'}
          </button>
          <button className="ghost" onClick={() => window.print()} disabled={!plan}>
            Print <Icon name="print" />
          </button>
          <button className="ghost icon-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} title={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
            {theme === 'dark' ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4.5" />
                <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
              </svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
                <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />
              </svg>
            )}
          </button>
          <details className="menu">
            <summary>⋯</summary>
            <div className="menu-body">
              <button disabled={!plan} onClick={() => plan && download('seating-plan.csv', planToCsv(w.guests, w.tables, plan.assignment))}>
                Export seating plan (CSV)
              </button>
              <button
                onClick={() => {
                  setWedding(sampleWedding());
                  setSelGuest(undefined);
                  setSelTable(undefined);
                  setSuggestion(undefined);
                }}
              >
                Load sample data (400 guests)
              </button>
              <button
                onClick={() => {
                  if (confirm('Start a new wedding? The current guest list and plan will be removed from this browser.')) setWedding(emptyWedding());
                }}
              >
                New wedding
              </button>
              {cloudEnabled && (
                <label className="check">
                  <input type="checkbox" checked={useCloud} onChange={(e) => setUseCloud(e.target.checked)} /> Solve on AWS
                </label>
              )}
            </div>
          </details>
          <span className={`mode ${useCloud && cloudEnabled ? 'aws' : 'local'}`} title={useCloud && cloudEnabled ? 'Plans are generated on AWS Step Functions and Lambda' : 'AWS backend not connected; plans are generated in the browser'}>
            {useCloud && cloudEnabled ? 'AWS Step Functions' : 'Browser solver'}
          </span>
        </div>
      </header>

      <section className="statsbar" hidden={!plan}>
        {stats && !errors.length ? (
          <>
            <Stat icon="people" label="Seats filled" value={`${w.guests.length - unseated}/${w.guests.length}`} />
            <Stat icon="shield" label="Rule violations" value={String(plan!.hardViolations)} tone={plan!.hardViolations ? 'bad' : 'good'} />
            <Stat icon="flame" label="Warm-seat requests met" value={`${stats.heaterMet}/${stats.heaterWanted}`} sub={`${stats.warmSeats} warm seats`} tone={stats.heaterMet === stats.heaterWanted ? 'good' : undefined} />
            <Stat icon="snow" label="Cool-seat requests met" value={`${stats.avoidMet}/${stats.avoidWanted}`} sub={stats.coolSeats ? `${stats.coolSeats} cool seats` : 'away from heaters'} />
            <Stat icon="star" label="Parties seated together" value={`${stats.familiesTogether}/${stats.families}`} />
            <Stat
              icon="chip"
              label="Solver"
              value={plan!.solvedBy === 'aws-step-functions' ? 'AWS Step Functions' : 'Browser'}
              sub={`${plan!.runs?.length ?? 1} runs${plan!.elapsedMs ? ` · ${(plan!.elapsedMs / 1000).toFixed(1)}s` : ''}`}
            />
          </>
        ) : (
          <p className="hint">
            {w.guests.length} guests · {w.tables.length} tables · {w.devices.filter((d) => d.kind === 'heater').length} heaters · {w.devices.filter((d) => d.kind === 'cooler').length} coolers
          </p>
        )}
      </section>

      {moved && !stale && w.repairNoticeClosed !== w.planVersion && (
        <div className="banner diff">
          <span>
            Repair complete: <b>{moved.added.length}</b> added, <b>{moved.moved.length}</b> moved, <b>{moved.removed.length}</b> removed, <b>{moved.unchanged}</b> unchanged.
          </span>
          <button className="icon dismiss" onClick={() => setWedding((x) => ({ ...x, repairNoticeClosed: x.planVersion }))} aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}
      {errors.map((d, i) => (
        <div key={i} className="banner error">
          <span>{d.message}</span>
        </div>
      ))}

      {!plan && (
        <div className="guide">
          <div className={`step ${w.guests.length ? 'done' : ''}`} onClick={() => setTab('guests')}>
            <b>1</b>
            <div>
              <strong>Guests</strong>
              <span>{w.guests.length ? `${w.guests.length} guests` : 'Import a guest list'}</span>
            </div>
          </div>
          <div className={`step ${w.tables.length ? 'done' : ''}`} onClick={() => setTab('venue')}>
            <b>2</b>
            <div>
              <strong>Venue</strong>
              <span>Layout, heaters and coolers</span>
            </div>
          </div>
          <div className="step go" onClick={() => run('SOLVE')}>
            <b>3</b>
            <div>
              <strong>Solve</strong>
              <span>Generate the seating plan</span>
            </div>
          </div>
        </div>
      )}

      <main
        className={`layout ${leftOpen ? '' : 'left-closed'} ${rightOpen ? '' : 'right-closed'}`}
        style={{ '--left': leftOpen ? '300px' : '0px', '--right': rightOpen ? '300px' : '0px' } as React.CSSProperties}
      >
        <aside className="sidebar" aria-hidden={!leftOpen}>
          <nav className="tabs">
            <button className={tab === 'guests' ? 'on' : ''} onClick={() => setTab('guests')}>
              Guests <span className="count">{w.guests.length}</span>
            </button>
            <button className={tab === 'venue' ? 'on' : ''} onClick={() => setTab('venue')}>
              Venue <span className="count">{w.tables.length}</span>
            </button>
            <button className={tab === 'changes' ? 'on' : ''} onClick={() => setTab('changes')}>
              Late RSVPs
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
                if (!guests.length) return notify('error', warnings[0] ?? 'No guests were found in the file.');
                edit(() => ({ guests, constraints: { keepApart, keepTogether: [] } }));
                setWedding((x) => ({ ...x, plan: undefined, planVersion: undefined }));
                notify(warnings.length ? 'warn' : 'info', `${guests.length} guests imported.${warnings.length ? ` ${warnings.length} warning(s): ${warnings.slice(0, 2).join(' ')}` : ''}`);
              }}
              onAddApart={(a, b) => edit((x) => ({ constraints: { ...x.constraints, keepApart: [...x.constraints.keepApart, [a, b]] } }))}
              onRemoveApart={(i) => edit((x) => ({ constraints: { ...x.constraints, keepApart: x.constraints.keepApart.filter((_, k) => k !== i) } }))}
            />
          )}
          {tab === 'venue' && <VenueTools tool={tool} setTool={setTool} grid={grid} setGrid={setGrid} />}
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
                notify('info', `${suggestion.kind === 'heater' ? 'Heater' : 'Cooler'} added. Use Repair plan to update the seating.`);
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
            zoom={zoom}
            setZoom={setZoom}
            showGlow={showGlow}
            setShowGlow={setShowGlow}
            leftOpen={leftOpen}
            rightOpen={rightOpen}
            toggleLeft={() => setLeftOpen((v) => !v)}
            toggleRight={() => setRightOpen((v) => !v)}
            onOpen3D={plan ? () => setView3d({}) : undefined}
          />
          {tab === 'venue' && tool !== 'select' && (
            <div className="placing-hint">
              Click the plan to place {tool === 'table' ? 'a table' : tool === 'heater' ? 'a heater' : tool === 'cooler' ? 'a cooler' : `the ${FEATURES[tool].label.toLowerCase()}`}.
               {' '}<button className="linkish" onClick={() => setTool('select')}>Done (Esc)</button>
            </div>
          )}
          {busy && (
            <div className="solving">
              <div className="spinner" />
              {useCloud && cloudEnabled ? 'Solving on AWS Step Functions…' : 'Solving…'}
            </div>
          )}
          <div className="plan-scroll" ref={planBox}>
          <FloorPlan
            wedding={w}
            fit={fit}
            editable={tab === 'venue'}
            tool={tab === 'venue' ? tool : 'select'}
            grid={grid}
            zoom={zoom}
            dark={theme === 'dark'}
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
          {!rightOpen && (tab === 'venue' ? <ZoneLegend /> : <Legend />)}
        </section>

        <aside className="details" aria-hidden={!rightOpen}>
          <button className="icon panel-close" onClick={() => setRightOpen(false)} aria-label="Close details panel" title="Close">
            ✕
          </button>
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
              onViewSeat={(id) => setView3d({ guestId: id })}
            />
          )}
          <div className="side-legend">
            <h3>Legend</h3>
            {tab === 'venue' ? <ZoneLegend /> : <Legend />}
          </div>
        </aside>
      </main>

      {view3d && (
        <Suspense fallback={<div className="seat-view loading">Loading 3D view…</div>}>
          <SeatView3D wedding={w} guestId={view3d.guestId} dark={theme === 'dark'} onClose={() => setView3d(null)} />
        </Suspense>
      )}
      <PrintView wedding={w} />

      {toast && (
        <div className={`toast ${toast.kind}`} onClick={() => setToast(null)}>
          {toast.text}
        </div>
      )}
    </div>
  );
}

const ICONS: Record<string, { d: string; fill?: boolean }> = {
  people: { d: 'M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm0 2c-2.7 0-8 1.3-8 4v3h16v-3c0-2.7-5.3-4-8-4zm8 0h-1.1c1.2.9 2.1 2.1 2.1 4v3h7v-3c0-2.7-5.3-4-8-4z', fill: true },
  shield: { d: 'M12 2 4 5v6c0 5 3.4 9.7 8 11 4.6-1.3 8-6 8-11V5l-8-3zm-1.2 14.2-3.5-3.5 1.4-1.4 2.1 2.1 4.6-4.6 1.4 1.4-6 6z', fill: true },
  flame: { d: 'M13.5 1s1 3.5-1.5 6c-1.6 1.6-4 3.4-4 7a4 4 0 0 0 8 0c0-1.3-.5-2.4-1-3 2 .5 3 2.6 3 4.5A6 6 0 0 1 12 22a7 7 0 0 1-7-7c0-6 8.5-8 8.5-14z', fill: true },
  snow: { d: 'M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17M9 4l3 2 3-2M9 20l3-2 3 2M3.5 10.5l3-.5-1-3M20.5 10.5l-3-.5 1-3M3.5 13.5l3 .5-1 3M20.5 13.5l-3 .5 1 3' },
  star: { d: 'M12 2l3 6.5 7 .9-5.1 4.8 1.3 7-6.2-3.5-6.2 3.5 1.3-7L2 9.4l7-.9z', fill: true },
  chip: { d: 'M7 7h10v10H7zM10 2v3M14 2v3M10 19v3M14 19v3M2 10h3M2 14h3M19 10h3M19 14h3M10 10h4v4h-4z' },
  refresh: { d: 'M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4' },
  print: { d: 'M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v7H7z' },
};

function Icon({ name, size = 16 }: { name: string; size?: number }) {
  const i = ICONS[name];
  return (
    <svg className="ico" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={i.fill ? 'currentColor' : 'none'} stroke={i.fill ? 'none' : 'currentColor'} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d={i.d} />
    </svg>
  );
}

function Stat({ icon, label, value, sub, tone }: { icon?: string; label: string; value: string; sub?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className={`stat ${tone ?? ''}`}>
      {icon && (
        <span className="stat-icon">
          <Icon name={icon} size={24} />
        </span>
      )}
      <div className="stat-value">{value}</div>
      <div className="stat-text">
        <div className="stat-label">{label}</div>
        {sub && <div className="stat-sub">{sub}</div>}
      </div>
    </div>
  );
}

/** Printable table cards (only visible when printing). */
/** Printed plan: page 1 is the floor plan, the following pages list every table. */
function PrintView({ wedding: w }: { wedding: Wedding }) {
  if (!w.plan) return null;
  const a = w.plan.assignment;
  const seatedCount = w.guests.filter((g) => a[g.id]).length;
  const noop = () => undefined;
  const prefLabel = { prefer: 'warm', avoid: 'cool', neutral: '' } as const;
  return (
    <div className="print-only">
      <section className="print-page">
        <header className="print-head">
          <h1>{w.name}</h1>
          <p>
            Seating plan · {w.tables.length} tables · {seatedCount} of {w.guests.length} guests seated
          </p>
        </header>
        <div className="print-plan">
          <FloorPlan
            wedding={w}
            editable={false}
            tool="select"
            grid={{ show: false, snap: false, size: 1 }}
            zoom={1}
            showGlow={false}
            printMode
            onSelectTable={noop}
            onSelectGuest={noop}
            onSelectDevice={noop}
            onSelectFeature={noop}
            onMoveTable={noop}
            onMoveDevice={noop}
            onDropDevice={noop}
            onMoveFeature={noop}
            onPlace={noop}
          />
        </div>
        <Legend />
      </section>

      <section className="print-page">
        <header className="print-head">
          <h1>Table details</h1>
          <p>{w.name}</p>
        </header>
        <div className="print-grid">
          {w.tables.map((t) => {
            const gs = w.guests.filter((g) => a[g.id] === t.id);
            const c = tableClimate(t, w.devices);
            return (
              <div key={t.id} className="print-card">
                <h2>
                  {t.name}
                  <span>
                    {gs.reduce((s, g) => s + seatUnits(g), 0)}/{t.capacity} seats · {climateLabel(c)}
                  </span>
                </h2>
                {gs.length ? (
                  <ol>
                    {gs.map((g) => (
                      <li key={g.id}>
                        {g.name}
                        <span className="print-meta">
                          {ageTag(g)}
                          {g.wheelchair ? ' · wheelchair' : ''}
                          {prefLabel[g.heater] ? ` · ${prefLabel[g.heater]}` : ''}
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="print-meta">No guests seated.</p>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
