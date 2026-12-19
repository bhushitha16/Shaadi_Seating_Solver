import { useMemo, useState } from 'react';
import { planToCsv } from '../shared/csv';
import { suggestHeater, type Guest, type HeaterSuggestion, type SolveInput, type SolveMode } from '../shared/solver';
import { cloudEnabled, solve } from './api';
import { ChangesPanel } from './components/ChangesPanel';
import { DetailPanel } from './components/DetailPanel';
import { FloorPlan, type Tool } from './components/FloorPlan';
import { GuestsPanel } from './components/GuestsPanel';
import { VenuePanel } from './components/VenuePanel';
import { download, emptyWedding, isPlanStale, nextGuestId, sampleWedding, useWedding, type Wedding } from './store';

type Tab = 'guests' | 'venue' | 'changes';

function toInput(w: Wedding, mode: SolveMode): SolveInput {
  return {
    guests: w.guests,
    tables: w.tables,
    heaters: w.heaters,
    constraints: w.constraints,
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
  const [selHeater, setSelHeater] = useState<string>();
  const [busy, setBusy] = useState<SolveMode | null>(null);
  const [toast, setToast] = useState<{ kind: 'info' | 'warn' | 'error'; text: string } | null>(null);
  const [showGlow, setShowGlow] = useState(true);
  const [suggestion, setSuggestion] = useState<HeaterSuggestion | null | undefined>();
  const [useCloud, setUseCloud] = useState(cloudEnabled);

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
  const setHeaterPref = (id: string, heater: Guest['heater']) => edit((x) => ({ guests: x.guests.map((g) => (g.id === id ? { ...g, heater } : g)) }));
  const removeGuest = (id: string) => {
    edit((x) => ({
      guests: x.guests.filter((g) => g.id !== id),
      constraints: { ...x.constraints, keepApart: x.constraints.keepApart.filter(([a, b]) => a !== id && b !== id) },
    }));
    setSelGuest(undefined);
  };
  const addGuests = (gs: Guest[]) => {
    edit((x) => ({ guests: [...x.guests, ...gs] }));
    notify('info', `Added ${gs.length} guest${gs.length === 1 ? '' : 's'}. Press “Repair plan” to seat them without reshuffling everyone.`);
  };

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

      <section className="statsbar">
        {stats && !errors.length ? (
          <>
            <Stat label="Seated" value={`${w.guests.length - unseated}/${w.guests.length}`} />
            <Stat label="Hard rule breaks" value={String(plan!.hardViolations)} tone={plan!.hardViolations ? 'bad' : 'good'} />
            <Stat label="🔥 Heater wishes met" value={`${stats.heaterMet}/${stats.heaterWanted}`} sub={`${stats.warmSeats} warm seats`} tone={stats.heaterMet === stats.heaterWanted ? 'good' : undefined} />
            <Stat label="🌬️ Kept away from heat" value={`${stats.avoidMet}/${stats.avoidWanted}`} />
            <Stat label="Families together" value={`${stats.familiesTogether}/${stats.families}`} />
            <Stat
              label="Solved by"
              value={plan!.solvedBy === 'aws-step-functions' ? 'AWS Step Functions' : 'Browser'}
              sub={`${plan!.runs?.length ?? 1} parallel runs${plan!.elapsedMs ? ` · ${(plan!.elapsedMs / 1000).toFixed(1)}s` : ''}`}
            />
          </>
        ) : (
          <p className="hint">
            {w.guests.length} guests · {w.tables.length} tables · {w.heaters.length} heaters. Press <b>Solve seating</b> to make a plan.
          </p>
        )}
      </section>

      {stale && (
        <div className="banner warn">
          The guest list or venue changed since this plan was made. <b>Repair plan</b> seats the changes and keeps everyone else in place. <b>Re-solve</b> starts over.
        </div>
      )}
      {moved && !stale && (
        <div className="banner diff">
          🩹 Repair: <b>{moved.added.length}</b> added · <b>{moved.moved.length}</b> moved · <b>{moved.removed.length}</b> removed · <b>{moved.unchanged}</b> unchanged.{' '}
          {moved.moved.length === 0 ? 'Nobody had to move.' : 'Printed place cards for unchanged guests still work.'}
        </div>
      )}
      {plan?.diagnostics.map((d, i) => (
        <div key={i} className={`banner ${d.level}`}>
          {d.level === 'error' ? '⛔ ' : d.level === 'warning' ? '⚠️ ' : 'ℹ️ '}
          {d.message}
        </div>
      ))}

      <main className="layout">
        <aside className="sidebar">
          <nav className="tabs">
            <button className={tab === 'guests' ? 'on' : ''} onClick={() => setTab('guests')}>
              Guests
            </button>
            <button className={tab === 'venue' ? 'on' : ''} onClick={() => setTab('venue')}>
              Venue & heaters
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
              tool={tool}
              setTool={setTool}
              selectedHeater={selHeater}
              selectedTable={selTable}
              showGlow={showGlow}
              setShowGlow={setShowGlow}
              suggestion={suggestion}
              canSuggest={Boolean(plan)}
              onSuggest={() => setSuggestion(suggestHeater(toInput(w, 'SOLVE'), plan?.assignment ?? {}))}
              onAcceptSuggestion={() => {
                if (!suggestion) return;
                const id = `H${Date.now() % 100000}`;
                edit((x) => ({ heaters: [...x.heaters, { id, x: suggestion.x, y: suggestion.y, radius: 160 }] }));
                setSuggestion(undefined);
                notify('info', 'Heater added. Press “Repair plan” to update the plan: the guests it helps are already at the tables it warms.');
              }}
              onHeaterRadius={(id, r) => edit((x) => ({ heaters: x.heaters.map((h) => (h.id === id ? { ...h, radius: r } : h)) }))}
              onRemoveHeater={(id) => {
                edit((x) => ({ heaters: x.heaters.filter((h) => h.id !== id) }));
                setSelHeater(undefined);
              }}
              onTableChange={(id, patch) => edit((x) => ({ tables: x.tables.map((t) => (t.id === id ? { ...t, ...patch } : t)) }))}
              onAddTable={() =>
                edit((x) => {
                  const n = nextGuestId(x.tables.map((t) => ({ id: t.id }) as Guest));
                  return { tables: [...x.tables, { id: `T${n}`, name: `Table ${n}`, capacity: 10, zones: [], x: 940, y: 640 }] };
                })
              }
              onRemoveTable={(id) => {
                edit((x) => ({ tables: x.tables.filter((t) => t.id !== id) }));
                setSelTable(undefined);
              }}
            />
          )}
          {tab === 'changes' && <ChangesPanel wedding={w} onAddGuests={addGuests} />}
        </aside>

        <section className="canvas">
          {busy && (
            <div className="solving">
              <div className="spinner" />
              {useCloud && cloudEnabled ? 'Step Functions is running 6 solver attempts in parallel on Lambda…' : 'Solving in your browser…'}
            </div>
          )}
          <FloorPlan
            wedding={w}
            tool={tab === 'venue' ? tool : 'select'}
            selectedTable={selTable}
            selectedGuest={selGuest}
            selectedHeater={selHeater}
            suggestion={tab === 'venue' ? suggestion : undefined}
            showGlow={showGlow}
            onSelectTable={(id) => {
              setSelTable(id);
              if (!id) setSelGuest(undefined);
            }}
            onSelectGuest={setSelGuest}
            onSelectHeater={(id) => {
              setSelHeater(id);
              if (id) setTab('venue');
            }}
            onMoveTable={(id, x, y) => edit((wd) => ({ tables: wd.tables.map((t) => (t.id === id ? { ...t, x, y } : t)) }))}
            onMoveHeater={(id, x, y) => edit((wd) => ({ heaters: wd.heaters.map((h) => (h.id === id ? { ...h, x, y } : h)) }))}
            onAddHeater={(x, y) => {
              const id = `H${Date.now() % 100000}`;
              edit((wd) => ({ heaters: [...wd.heaters, { id, x, y, radius: 150 }] }));
              setSelHeater(id);
            }}
          />
        </section>

        <aside className="details">
          <DetailPanel wedding={w} selectedTable={selTable} selectedGuest={selGuest} onSelectGuest={setSelGuest} onSetHeater={setHeaterPref} onRemoveGuest={removeGuest} />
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
      <div className="stat-label">{label}</div>
      {sub && <div className="stat-sub">{sub}</div>}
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
