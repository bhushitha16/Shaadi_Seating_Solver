import { useMemo, useRef, useState } from 'react';
import { deviceSpotFree, FEATURES, toMetres, UNITS_PER_METRE, type Feature, type FeatureKind } from '../../../shared/layout';
import type { GridSettings } from './CanvasToolbar';
import { ageTag } from './AgeSelect';
import { AVOID_OK, COOL_THRESHOLD, seatUnits, tableClimate, WARM_THRESHOLD, type DeviceSuggestion, type Guest } from '../../../shared/solver';
import type { Wedding } from '../store';
import { guestsByTable, SEAT_R, TABLE_R } from '../seats';

/** What a click on empty floor does. */
export type Tool = 'select' | 'heater' | 'cooler' | 'table' | FeatureKind;

interface Props {
  wedding: Wedding;
  /** true on the Venue tab: drag/place/resize. false: layout is locked; click seats and tables to inspect. */
  editable: boolean;
  tool: Tool;
  selectedTable?: string;
  selectedGuest?: string;
  selectedDevice?: string;
  selectedFeature?: string;
  suggestion?: DeviceSuggestion | null;
  showGlow: boolean;
  grid: GridSettings;
  zoom: number;
  /** dark theme: use darker table colours */
  dark?: boolean;
  /** space available for the plan (px); at 100% zoom the plan fits inside it */
  fit?: { w: number; h: number };
  /** static copy for printing: no animation, no selection */
  printMode?: boolean;
  onSelectTable: (id?: string) => void;
  onSelectGuest: (id?: string) => void;
  onSelectDevice: (id?: string) => void;
  onSelectFeature: (id?: string) => void;
  onMoveTable: (id: string, x: number, y: number) => void;
  onMoveDevice: (id: string, x: number, y: number) => void;
  /** a heater/cooler was let go: slide it off any table or feature it landed on */
  onDropDevice: (id: string) => void;
  onMoveFeature: (id: string, patch: Partial<Feature>) => void;
  onPlace: (tool: Exclude<Tool, 'select'>, x: number, y: number) => void;
}


export function seatColor(g: Guest, climate: number): string {
  const warm = Math.max(0, climate);
  if (g.heater === 'prefer') return warm >= WARM_THRESHOLD ? '#ea580c' : '#2563eb';
  if (g.heater === 'avoid') return climate <= COOL_THRESHOLD ? '#0891b2' : warm < AVOID_OK ? '#059669' : '#9333ea';
  return '#a8a29e';
}

/** cool blue ← slate → warm amber */
/** A closed ring with a sine-wave edge, centred on (cx, cy); used for the airflow animation. */
function wavyRing(cx: number, cy: number, r: number, waves: number, depth: number): string {
  const steps = waves * 8;
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const rr = r * (1 + depth * Math.sin(waves * t));
    d += `${i ? 'L' : 'M'}${(cx + rr * Math.cos(t)).toFixed(1)} ${(cy + rr * Math.sin(t)).toFixed(1)}`;
  }
  return d + 'Z';
}

export function tableFill(c: number, dark = false): string {
  const mid = dark ? [40, 40, 40] : [241, 233, 219];
  const end = c >= 0 ? (dark ? [176, 92, 30] : [246, 190, 138]) : dark ? [20, 96, 140] : [176, 216, 232];
  const k = Math.abs(c);
  return `rgb(${mid.map((v, i) => Math.round(v + (end[i] - v) * k)).join(',')})`;
}

type Drag =
  | { kind: 'table' | 'device'; id: string; ox: number; oy: number; moved: boolean }
  | { kind: 'feature'; id: string; ox: number; oy: number; moved: boolean }
  | { kind: 'resize'; id: string; fx: number; fy: number; moved: boolean };

export function FloorPlan(p: Props) {
  const { wedding: w, tool } = p;
  const { width: VW, height: VH } = w.layout;
  const svg = useRef<SVGSVGElement>(null);
  const gridUnits = p.grid.size * UNITS_PER_METRE;
  const snap = (v: number) => (p.grid.snap ? Math.round(v / gridUnits) * gridUnits : Math.round(v));
  const pad = p.grid.show ? 30 : 8;
  const [drag, setDrag] = useState<Drag | null>(null);
  const assignment = w.plan?.assignment ?? {};
  const diff = w.plan?.diff;
  const moved = useMemo(() => new Set(diff?.moved ?? []), [diff]);
  const added = useMemo(() => new Set(diff?.added ?? []), [diff]);

  const byTable = useMemo(() => guestsByTable(w.guests, w.tables, assignment), [w.guests, w.tables, assignment]);

  const climate = useMemo(() => new Map(w.tables.map((t) => [t.id, tableClimate(t, w.devices)])), [w.tables, w.devices]);

  const selectedGuestTable = p.selectedGuest ? assignment[p.selectedGuest] : undefined;
  const apartLines = useMemo(() => {
    if (!p.selectedGuest) return [];
    const tPos = new Map(w.tables.map((t) => [t.id, t]));
    return w.constraints.keepApart
      .filter(([a, b]) => a === p.selectedGuest || b === p.selectedGuest)
      .map(([a, b]) => [tPos.get(assignment[a]), tPos.get(assignment[b])])
      .filter((x): x is [NonNullable<(typeof x)[0]>, NonNullable<(typeof x)[1]>] => Boolean(x[0] && x[1]));
  }, [p.selectedGuest, w.constraints.keepApart, w.tables, assignment]);

  const toSvg = (e: React.PointerEvent | React.MouseEvent) => {
    const el = svg.current!;
    const pt = el.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const r = pt.matrixTransform(el.getScreenCTM()!.inverse());
    return { x: Math.round(Math.max(0, Math.min(VW, r.x))), y: Math.round(Math.max(0, Math.min(VH, r.y))) };
  };

  const startDrag = (e: React.PointerEvent, kind: 'table' | 'device' | 'feature', id: string, x: number, y: number) => {
    e.stopPropagation();
    if (!p.editable) {
      if (kind === 'table') p.onSelectTable(id);
      return;
    }
    if (tool !== 'select') return;
    const pt = toSvg(e);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDrag({ kind, id, ox: pt.x - x, oy: pt.y - y, moved: false });
  };

  const startResize = (e: React.PointerEvent, f: Feature) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDrag({ kind: 'resize', id: f.id, fx: f.x, fy: f.y, moved: false });
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const pt = toSvg(e);
    if (!drag.moved) setDrag({ ...drag, moved: true });
    if (drag.kind === 'resize') {
      p.onMoveFeature(drag.id, { w: Math.max(10, Math.round(pt.x) - drag.fx), h: Math.max(10, Math.round(pt.y) - drag.fy) });
      return;
    }
    if (drag.kind === 'device') {
      // heaters and coolers move freely; the grid is for tables and venue features
      p.onMoveDevice(drag.id, Math.round(pt.x - drag.ox), Math.round(pt.y - drag.oy));
      return;
    }
    if (drag.kind === 'table') p.onMoveTable(drag.id, snap(pt.x - drag.ox), snap(pt.y - drag.oy));
    else {
      // venue features move freely; the grid is for lining up tables
      const x = Math.round(pt.x - drag.ox);
      const y = Math.round(pt.y - drag.oy);
      const f = w.layout.features.find((ff) => ff.id === drag.id);
      if (f) p.onMoveFeature(drag.id, { x: Math.max(0, Math.min(VW - f.w, x)), y: Math.max(0, Math.min(VH - f.h, y)) });
    }
  };

  const endDrag = () => {
    if (drag && !drag.moved) {
      if (drag.kind === 'table') p.onSelectTable(drag.id);
      else if (drag.kind === 'device') p.onSelectDevice(drag.id);
      else if (drag.kind === 'feature') p.onSelectFeature(drag.id);
    }
    if (drag?.moved && drag.kind === 'device') p.onDropDevice(drag.id);
    setDrag(null);
  };

  const onBackgroundClick = (e: React.MouseEvent) => {
    if (tool !== 'select') {
      const pt = toSvg(e);
      if (tool === 'table') p.onPlace(tool, snap(pt.x), snap(pt.y));
      else p.onPlace(tool, Math.round(pt.x), Math.round(pt.y));
    } else {
      p.onSelectTable(undefined);
      p.onSelectGuest(undefined);
      p.onSelectDevice(undefined);
      p.onSelectFeature(undefined);
    }
  };

  return (
    <svg
      ref={svg}
      className={`floorplan ${tool === 'select' ? '' : 'placing'} ${p.editable ? 'editable' : 'locked'} ${p.printMode ? 'print-mode' : ''}`}
      viewBox={`${-pad} ${-pad} ${VW + pad + 8} ${VH + pad + 8}`}
      style={{ width: p.fit ? `${Math.max(240, Math.min(p.fit.w, p.fit.h * ((VW + pad + 8) / (VH + pad + 8)))) * p.zoom}px` : `${p.zoom * 100}%` }}
      onPointerMove={onMove}
      onPointerUp={endDrag}
      onPointerLeave={endDrag}
      role="img"
      aria-label="Venue floor plan"
    >
      <defs>
        <radialGradient id="glow-heater">
          <stop offset="0%" stopColor="#f97316" stopOpacity="0.45" />
          <stop offset="60%" stopColor="#fb923c" stopOpacity="0.15" />
          <stop offset="100%" stopColor="#fdba74" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="glow-cooler">
          <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.4" />
          <stop offset="60%" stopColor="#38bdf8" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#7dd3fc" stopOpacity="0" />
        </radialGradient>
        <pattern id="draught" width="24" height="12" patternUnits="userSpaceOnUse">
          <path d="M0 6 Q6 0 12 6 T24 6" fill="none" stroke="#7dd3fc" strokeWidth="1.5" />
        </pattern>
        <pattern id="grid-minor" width={gridUnits} height={gridUnits} patternUnits="userSpaceOnUse">
          <path d={`M ${gridUnits} 0 L 0 0 0 ${gridUnits}`} fill="none" className="grid-minor-line" strokeWidth="1" />
        </pattern>
        <pattern id="grid-major" width={5 * UNITS_PER_METRE} height={5 * UNITS_PER_METRE} patternUnits="userSpaceOnUse">
          <path d={`M ${5 * UNITS_PER_METRE} 0 L 0 0 0 ${5 * UNITS_PER_METRE}`} fill="none" className="grid-major-line" strokeWidth="1.4" />
        </pattern>
        <pattern id="dancefloor" width="20" height="20" patternUnits="userSpaceOnUse">
          <rect width="10" height="10" className="dance-tile" />
          <rect x="10" y="10" width="10" height="10" className="dance-tile" />
        </pattern>
      </defs>

      <rect className="venue-bg" x="0" y="0" width={VW} height={VH} onClick={onBackgroundClick} />

      {/* Grid + metre rulers */}
      {p.grid.show && (
        <g pointerEvents="none">
          <rect x="0" y="0" width={VW} height={VH} fill="url(#grid-minor)" />
          <rect x="0" y="0" width={VW} height={VH} fill="url(#grid-major)" />
          {Array.from({ length: Math.floor(VW / (5 * UNITS_PER_METRE)) + 1 }).map((_, i) => (
            <text key={`rx${i}`} x={i * 5 * UNITS_PER_METRE} y={-12} className="ruler" textAnchor="middle">
              {i * 5}m
            </text>
          ))}
          {Array.from({ length: Math.floor(VH / (5 * UNITS_PER_METRE)) + 1 }).map((_, i) =>
            i === 0 ? null : (
              <text key={`ry${i}`} x={-12} y={i * 5 * UNITS_PER_METRE + 4} className="ruler" textAnchor="end">
                {i * 5}m
              </text>
            ),
          )}
        </g>
      )}

      {/* Draught bands around entrances (show how far the cold reaches) */}
      <g pointerEvents="none">
        {w.layout.features
          .filter((f) => f.kind === 'entrance')
          .map((f) => {
            const r = (FEATURES.entrance.reach ?? 0) * 0.8;
            return <rect key={`d-${f.id}`} x={f.x - r} y={f.y - r} width={f.w + 2 * r} height={f.h + 2 * r} rx={r} fill="url(#draught)" opacity="0.55" />;
          })}
      </g>

      {/* Features */}
      {w.layout.features.map((f) => {
        const info = FEATURES[f.kind];
        const sel = p.selectedFeature === f.id;
        const vertical = f.h > f.w * 1.5;
        const cx = f.x + f.w / 2;
        const cy = f.y + f.h / 2;
        const small = f.w < 60 && f.h < 60;
        return (
          <g key={f.id} className={`feature feature-${f.kind} ${sel ? 'selected' : ''}`}>
            <rect
              x={f.x}
              y={f.y}
              width={f.w}
              height={f.h}
              rx={f.kind === 'pillar' ? 4 : 6}
              onPointerDown={(e) => startDrag(e, 'feature', f.id, f.x, f.y)}
              onClick={(e) => {
                if (tool === 'select') return;
                const pt = toSvg(e);
                if (tool === 'table') p.onPlace(tool, snap(pt.x), snap(pt.y));
                else p.onPlace(tool, Math.round(pt.x), Math.round(pt.y));
              }}
            >
              <title>{`${f.label || info.label} · ${toMetres(f.w)} × ${toMetres(f.h)} m · drag to move`}</title>
            </rect>
            {!small && (
              <text x={cx} y={cy} dy="5" textAnchor="middle" className="feature-label" transform={vertical ? `rotate(-90 ${cx} ${cy})` : undefined} pointerEvents="none">
                {info.icon} {f.label || info.label}
              </text>
            )}
            {sel && tool === 'select' && <rect x={f.x + f.w - 7} y={f.y + f.h - 7} width={14} height={14} className="resize-handle" onPointerDown={(e) => startResize(e, f)} />}
          </g>
        );
      })}

      {/* Device glow */}
      {p.showGlow && (
        <g pointerEvents="none">
          {w.devices.map((d) => (
            <g key={d.id}>
              <circle cx={d.x} cy={d.y} r={d.radius} fill={`url(#glow-${d.kind})`} className="glow-breathe" />
              {['d0', 'd1', 'd2'].map((k) => (
                <path key={k} d={wavyRing(d.x, d.y, d.radius, d.kind === 'heater' ? 10 : 14, d.kind === 'heater' ? 0.07 : 0.05)} className={`airflow airflow-${d.kind} ${k}`} />
              ))}
            </g>
          ))}
          {p.suggestion && <circle cx={p.suggestion.x} cy={p.suggestion.y} r={p.suggestion.radius} fill={`url(#glow-${p.suggestion.kind})`} opacity="0.6" />}
        </g>
      )}

      {/* Keep-apart line for the selected guest */}
      {apartLines.map(([a, b], i) => (
        <g key={i} pointerEvents="none">
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="apart-line" />
          <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 6} className="apart-label" textAnchor="middle">
            kept apart
          </text>
        </g>
      ))}

      {/* Tables & seats */}
      {w.tables.map((t) => {
        const guests = byTable.get(t.id) ?? [];
        const cv = climate.get(t.id) ?? 0;
        const load = guests.reduce((s, g) => s + seatUnits(g), 0);
        const selected = p.selectedTable === t.id || selectedGuestTable === t.id;
        const over = load > t.capacity;
        let slot = 0;
        return (
          <g key={t.id} className={`table ${selected ? 'selected' : ''}`} transform={`translate(${t.x},${t.y})`}>
            <circle r={TABLE_R} fill={tableFill(cv, p.dark)} className={`table-top ${over ? 'over' : ''}`} onPointerDown={(e) => startDrag(e, 'table', t.id, t.x, t.y)}>
              <title>{`${t.name} · climate ${cv.toFixed(2)} · ${load}/${t.capacity} seats${t.zones.length ? ' · ' + t.zones.join(', ') : ''}`}</title>
            </circle>
            <text className="table-num" textAnchor="middle" y="-3" pointerEvents="none">
              {t.id.replace(/^T/, '')}
            </text>
            <text className="table-icons" textAnchor="middle" y="11" pointerEvents="none">
              {t.zones.includes('accessible') ? '♿' : ''}
              {t.zones.includes('draughty') ? '🌬' : ''}
              {t.zones.includes('near_stage') ? '🎵' : ''}
            </text>
            {Array.from({ length: t.capacity }).map((_, i) => {
              const a = (i / t.capacity) * Math.PI * 2 - Math.PI / 2;
              return <circle key={`e${i}`} cx={Math.cos(a) * SEAT_R} cy={Math.sin(a) * SEAT_R} r={5} className="seat-empty" pointerEvents="none" />;
            })}
            {guests.map((g) => {
              const span = seatUnits(g);
              const mid = slot + (span - 1) / 2;
              slot += span;
              const a = (mid / t.capacity) * Math.PI * 2 - Math.PI / 2;
              const cls = ['seat', moved.has(g.id) ? 'moved' : '', added.has(g.id) ? 'added' : '', p.selectedGuest === g.id ? 'sel' : ''].join(' ');
              return (
                <circle
                  key={g.id}
                  cx={Math.cos(a) * SEAT_R}
                  cy={Math.sin(a) * SEAT_R}
                  r={g.wheelchair ? 8 : 6}
                  fill={seatColor(g, cv)}
                  className={cls}
                  pointerEvents={p.editable ? 'none' : undefined}
                  onClick={(e) => {
                    e.stopPropagation();
                    p.onSelectGuest(g.id);
                    p.onSelectTable(t.id);
                  }}
                >
                  <title>{`${g.name}${ageTag(g)}${g.wheelchair ? ' ♿' : ''} · Preference: ${g.heater === 'prefer' ? 'warm' : g.heater === 'avoid' ? 'cool' : 'none'}`}</title>
                </circle>
              );
            })}
          </g>
        );
      })}

      {/* Heaters & coolers */}
      {w.devices.map((d) => (
        <g
          key={d.id}
          className={`device device-${d.kind} ${p.selectedDevice === d.id ? 'selected' : ''} ${drag?.kind === 'device' && drag.id === d.id && !deviceSpotFree(d.x, d.y, w.tables, w.layout, w.devices.filter((o) => o.id !== d.id)) ? 'blocked' : ''}`} transform={`translate(${d.x},${d.y})`} onPointerDown={(e) => startDrag(e, 'device', d.id, d.x, d.y)}>
          <circle r="14" className="device-base" />
          <text textAnchor="middle" y="6" fontSize="16" className={d.kind === 'heater' ? 'flame-flicker' : 'fan-spin'}>
            {d.kind === 'heater' ? '🔥' : '❄️'}
          </text>
          <title>{`${d.kind === 'heater' ? 'Heater' : 'Cooler'} · reach ${toMetres(d.radius)} m · drag to move`}</title>
        </g>
      ))}

      {p.suggestion && (
        <g className={`device device-${p.suggestion.kind} ghost`} transform={`translate(${p.suggestion.x},${p.suggestion.y})`} pointerEvents="none">
          <circle r="16" className="device-base ghost" />
          <text textAnchor="middle" y="6" fontSize="16" opacity="0.7">
            {p.suggestion.kind === 'heater' ? '🔥' : '❄️'}
          </text>
          <text textAnchor="middle" y="34" className="ghost-label">
            +{p.suggestion.gain} wishes
          </text>
        </g>
      )}

      {/* Walls */}
      <rect x="0" y="0" width={VW} height={VH} className="walls" pointerEvents="none" />
    </svg>
  );
}
