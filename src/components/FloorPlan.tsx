import { useMemo, useRef, useState } from 'react';
import { ENTRANCE, RAMP, STAGE, VENUE } from '../../shared/sample';
import { AVOID_OK, seatUnits, tableWarmth, WARM_THRESHOLD, type Guest, type HeaterSuggestion } from '../../shared/solver';
import type { Wedding } from '../store';

export type Tool = 'select' | 'heater';

interface Props {
  wedding: Wedding;
  tool: Tool;
  selectedTable?: string;
  selectedGuest?: string;
  selectedHeater?: string;
  suggestion?: HeaterSuggestion | null;
  showGlow: boolean;
  onSelectTable: (id?: string) => void;
  onSelectGuest: (id?: string) => void;
  onSelectHeater: (id?: string) => void;
  onMoveTable: (id: string, x: number, y: number) => void;
  onMoveHeater: (id: string, x: number, y: number) => void;
  onAddHeater: (x: number, y: number) => void;
}

const TABLE_R = 27;
const SEAT_R = 39;

export function seatColor(g: Guest, warm: number): string {
  if (g.heater === 'prefer') return warm >= WARM_THRESHOLD ? '#ea580c' : '#2563eb';
  if (g.heater === 'avoid') return warm < AVOID_OK ? '#059669' : '#9333ea';
  return '#a8a29e';
}

/** cool slate → warm amber */
function tableFill(w: number): string {
  const c1 = [226, 232, 240];
  const c2 = [253, 186, 116];
  const m = c1.map((v, i) => Math.round(v + (c2[i] - v) * w));
  return `rgb(${m.join(',')})`;
}

export function FloorPlan(p: Props) {
  const { wedding: w, tool } = p;
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ kind: 'table' | 'heater'; id: string; ox: number; oy: number; moved: boolean } | null>(null);
  const assignment = w.plan?.assignment ?? {};
  const diff = w.plan?.diff;
  const moved = useMemo(() => new Set(diff?.moved ?? []), [diff]);
  const added = useMemo(() => new Set(diff?.added ?? []), [diff]);

  const byTable = useMemo(() => {
    const m = new Map<string, Guest[]>();
    const ids = new Set(w.tables.map((t) => t.id));
    for (const g of w.guests) {
      const t = assignment[g.id];
      if (t && ids.has(t)) m.set(t, [...(m.get(t) ?? []), g]);
    }
    for (const list of m.values()) list.sort((a, b) => a.partyId.localeCompare(b.partyId) || (b.age ?? 0) - (a.age ?? 0));
    return m;
  }, [w.guests, w.tables, assignment]);

  const warmth = useMemo(() => new Map(w.tables.map((t) => [t.id, tableWarmth(t, w.heaters)])), [w.tables, w.heaters]);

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
    return { x: Math.round(Math.max(10, Math.min(VENUE.width - 10, r.x))), y: Math.round(Math.max(10, Math.min(VENUE.height - 10, r.y))) };
  };

  const startDrag = (e: React.PointerEvent, kind: 'table' | 'heater', id: string, x: number, y: number) => {
    e.stopPropagation();
    if (tool !== 'select') return;
    const pt = toSvg(e);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDrag({ kind, id, ox: pt.x - x, oy: pt.y - y, moved: false });
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const pt = toSvg(e);
    const x = pt.x - drag.ox;
    const y = pt.y - drag.oy;
    if (!drag.moved) setDrag({ ...drag, moved: true });
    if (drag.kind === 'table') p.onMoveTable(drag.id, x, y);
    else p.onMoveHeater(drag.id, x, y);
  };

  const endDrag = () => {
    if (drag && !drag.moved) {
      if (drag.kind === 'table') p.onSelectTable(drag.id);
      else p.onSelectHeater(drag.id);
    }
    setDrag(null);
  };

  const onBackgroundClick = (e: React.MouseEvent) => {
    if (tool === 'heater') {
      const pt = toSvg(e);
      p.onAddHeater(pt.x, pt.y);
    } else {
      p.onSelectTable(undefined);
      p.onSelectGuest(undefined);
      p.onSelectHeater(undefined);
    }
  };

  return (
    <svg
      ref={svg}
      className={`floorplan tool-${tool}`}
      viewBox={`0 0 ${VENUE.width} ${VENUE.height}`}
      onPointerMove={onMove}
      onPointerUp={endDrag}
      onPointerLeave={endDrag}
      role="img"
      aria-label="Venue floor plan"
    >
      <defs>
        <radialGradient id="glow">
          <stop offset="0%" stopColor="#f97316" stopOpacity="0.45" />
          <stop offset="60%" stopColor="#fb923c" stopOpacity="0.15" />
          <stop offset="100%" stopColor="#fdba74" stopOpacity="0" />
        </radialGradient>
        <pattern id="draught" width="24" height="12" patternUnits="userSpaceOnUse">
          <path d="M0 6 Q6 0 12 6 T24 6" fill="none" stroke="#7dd3fc" strokeWidth="1.5" />
        </pattern>
      </defs>

      <rect className="venue-bg" x="0" y="0" width={VENUE.width} height={VENUE.height} onClick={onBackgroundClick} />

      {/* Venue features */}
      <g pointerEvents="none">
        <rect x={STAGE.x} y={STAGE.y} width={STAGE.w} height={STAGE.h} rx="8" className="stage" />
        <text x={STAGE.x + STAGE.w / 2} y={STAGE.y + 37} className="venue-label" textAnchor="middle">
          Mandap / Stage 🎵
        </text>
        <rect x={ENTRANCE.x - 140} y={560} width={ENTRANCE.w + 280} height={140} fill="url(#draught)" opacity="0.6" />
        <rect x={ENTRANCE.x} y={ENTRANCE.y} width={ENTRANCE.w} height={20} className="entrance" />
        <text x={ENTRANCE.x + ENTRANCE.w / 2} y={ENTRANCE.y + 14} className="venue-label small" textAnchor="middle">
          ❄️ Entrance (draughty)
        </text>
        <rect x={RAMP.x} y={RAMP.y} width={16} height={RAMP.h} className="ramp" />
        <text x={12} y={RAMP.y + RAMP.h / 2} className="venue-label small" textAnchor="middle" transform={`rotate(-90 12 ${RAMP.y + RAMP.h / 2})`} dy="4">
          ♿ Ramp
        </text>
      </g>

      {/* Heater warmth glow */}
      {p.showGlow && (
        <g pointerEvents="none">
          {w.heaters.map((h) => (
            <circle key={h.id} cx={h.x} cy={h.y} r={h.radius} fill="url(#glow)" />
          ))}
          {p.suggestion && <circle cx={p.suggestion.x} cy={p.suggestion.y} r={160} fill="url(#glow)" opacity="0.6" />}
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
        const wv = warmth.get(t.id) ?? 0;
        const load = guests.reduce((s, g) => s + seatUnits(g), 0);
        const selected = p.selectedTable === t.id || selectedGuestTable === t.id;
        const over = load > t.capacity;
        let slot = 0;
        return (
          <g key={t.id} className={`table ${selected ? 'selected' : ''}`} transform={`translate(${t.x},${t.y})`}>
            <circle
              r={TABLE_R}
              fill={tableFill(wv)}
              className={`table-top ${over ? 'over' : ''}`}
              onPointerDown={(e) => startDrag(e, 'table', t.id, t.x, t.y)}
            >
              <title>{`${t.name} · warmth ${wv.toFixed(2)} · ${load}/${t.capacity} seats${t.zones.length ? ' · ' + t.zones.join(', ') : ''}`}</title>
            </circle>
            <text className="table-num" textAnchor="middle" y="-3" pointerEvents="none">
              {t.id.replace(/^T/, '')}
            </text>
            <text className="table-icons" textAnchor="middle" y="11" pointerEvents="none">
              {t.zones.includes('accessible') ? '♿' : ''}
              {t.zones.includes('draughty') ? '❄️' : ''}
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
                  fill={seatColor(g, wv)}
                  className={cls}
                  onClick={(e) => {
                    e.stopPropagation();
                    p.onSelectGuest(g.id);
                    p.onSelectTable(t.id);
                  }}
                >
                  <title>{`${g.name}${g.age ? `, ${g.age}` : ''}${g.wheelchair ? ' ♿' : ''} · heater: ${g.heater}`}</title>
                </circle>
              );
            })}
          </g>
        );
      })}

      {/* Heaters */}
      {w.heaters.map((h) => (
        <g
          key={h.id}
          className={`heater ${p.selectedHeater === h.id ? 'selected' : ''}`}
          transform={`translate(${h.x},${h.y})`}
          onPointerDown={(e) => startDrag(e, 'heater', h.id, h.x, h.y)}
        >
          <circle r="14" className="heater-base" />
          <text textAnchor="middle" y="6" fontSize="16">
            🔥
          </text>
          <title>Heater · drag to move · radius {h.radius}</title>
        </g>
      ))}

      {p.suggestion && (
        <g className="heater ghost" transform={`translate(${p.suggestion.x},${p.suggestion.y})`} pointerEvents="none">
          <circle r="16" className="heater-base ghost" />
          <text textAnchor="middle" y="6" fontSize="16" opacity="0.7">
            🔥
          </text>
          <text textAnchor="middle" y="34" className="ghost-label">
            +{p.suggestion.gain} wishes
          </text>
        </g>
      )}
    </svg>
  );
}
