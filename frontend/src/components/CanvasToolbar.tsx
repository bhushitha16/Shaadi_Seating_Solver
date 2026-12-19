import { FEATURES, type FeatureKind } from '../../../shared/layout';
import type { Tool } from './FloorPlan';

export interface GridSettings {
  show: boolean;
  snap: boolean;
  /** metres */
  size: number;
}

interface Props {
  /** Venue tab: show the building tools. Other tabs: view-only (reach + zoom). */
  editing: boolean;
  tool: Tool;
  setTool: (t: Tool) => void;
  grid: GridSettings;
  setGrid: (g: GridSettings) => void;
  zoom: number;
  setZoom: (z: number) => void;
  showGlow: boolean;
  setShowGlow: (v: boolean) => void;
  leftOpen: boolean;
  rightOpen: boolean;
  toggleLeft: () => void;
  toggleRight: () => void;
}

const FEATURE_ORDER: FeatureKind[] = ['stage', 'entrance', 'ramp', 'dance_floor', 'buffet', 'pillar'];

export function CanvasToolbar(p: Props) {
  const isFeature = (t: Tool): t is FeatureKind => t in FEATURES;
  const btn = (t: Tool, icon: string, label: string, key?: string) => (
    <button className={`tb ${p.tool === t ? 'on' : ''}`} onClick={() => p.setTool(p.tool === t && t !== 'select' ? 'select' : t)} title={`${label}${key ? ` (${key})` : ''}`} aria-pressed={p.tool === t}>
      {icon && <span className="tb-icon">{icon}</span>}
      <span className="tb-label">{label}</span>
    </button>
  );

  return (
    <div className="canvas-toolbar" role="toolbar" aria-label="Floor plan tools">
      <div className="tb-group">
        <button className={`tb ${p.leftOpen ? 'on' : ''}`} onClick={p.toggleLeft} title={p.leftOpen ? 'Hide side panel' : 'Show side panel'} aria-pressed={p.leftOpen}>
          <span className="tb-icon">◧</span>
          <span className="tb-label">Panel</span>
        </button>
      </div>
      {!p.editing && <span className="tb-note">Layout is locked. Edit it on the Venue tab.</span>}
      {p.editing && (
      <div className="tb-group">
        {btn('select', '', 'Select', 'Esc')}
        {btn('heater', '', 'Heater')}
        {btn('cooler', '', 'Cooler')}
        {btn('table', '', 'Table')}
        <select
          className={`tb-select ${isFeature(p.tool) ? 'on' : ''}`}
          value={isFeature(p.tool) ? p.tool : ''}
          onChange={(e) => p.setTool((e.target.value || 'select') as Tool)}
          aria-label="Add a venue feature"
        >
          <option value="">Add feature</option>
          {FEATURE_ORDER.map((k) => (
            <option key={k} value={k}>
              {FEATURES[k].label}
            </option>
          ))}
        </select>
      </div>
      )}

      {p.editing && (
      <div className="tb-group">
        <button className={`tb ${p.grid.show ? 'on' : ''}`} onClick={() => p.setGrid({ ...p.grid, show: !p.grid.show })} title="Show grid (G)" aria-pressed={p.grid.show}>
          <span className="tb-icon">▦</span>
          <span className="tb-label">Grid</span>
        </button>
        <button className={`tb ${p.grid.snap ? 'on' : ''}`} onClick={() => p.setGrid({ ...p.grid, snap: !p.grid.snap })} title="Snap to grid (S)" aria-pressed={p.grid.snap}>
          <span className="tb-icon">⌖</span>
          <span className="tb-label">Snap</span>
        </button>
        <select className="tb-select small" value={p.grid.size} onChange={(e) => p.setGrid({ ...p.grid, size: Number(e.target.value) })} aria-label="Grid size">
          <option value={0.5}>0.5 m</option>
          <option value={1}>1 m</option>
          <option value={2}>2 m</option>
        </select>
      </div>
      )}

      <div className="tb-group">
        <button className={`tb ${p.showGlow ? 'on' : ''}`} onClick={() => p.setShowGlow(!p.showGlow)} title="Show heater and cooler range" aria-pressed={p.showGlow}>
          <span className="tb-icon">◎</span>
          <span className="tb-label">Range</span>
        </button>
      </div>

      <div className="tb-group zoom">
        <button className={`tb ${p.rightOpen ? 'on' : ''}`} onClick={p.toggleRight} title={p.rightOpen ? 'Hide details' : 'Show details'} aria-pressed={p.rightOpen}>
          <span className="tb-icon">◨</span>
          <span className="tb-label">Details</span>
        </button>
        <button className="tb" onClick={() => p.setZoom(Math.max(0.6, Math.round((p.zoom - 0.2) * 10) / 10))} title="Zoom out" aria-label="Zoom out">
          −
        </button>
        <button className="tb zoom-value" onClick={() => p.setZoom(1)} title="Fit to width">
          {Math.round(p.zoom * 100)}%
        </button>
        <button className="tb" onClick={() => p.setZoom(Math.min(2.5, Math.round((p.zoom + 0.2) * 10) / 10))} title="Zoom in" aria-label="Zoom in">
          +
        </button>
      </div>
    </div>
  );
}

export function Legend() {
  return (
    <div className="legend-bar" aria-label="Legend">
      <span>
        <i className="dot" style={{ background: '#ea580c' }} /> Warm request met
      </span>
      <span>
        <i className="dot" style={{ background: '#2563eb' }} /> Warm request not met
      </span>
      <span>
        <i className="dot" style={{ background: '#0891b2' }} /> Cool request, near cooler
      </span>
      <span>
        <i className="dot" style={{ background: '#059669' }} /> Cool request, away from heaters
      </span>
      <span>
        <i className="dot" style={{ background: '#9333ea' }} /> Cool request not met
      </span>
      <span>
        <i className="dot" style={{ background: '#a8a29e' }} /> No preference
      </span>
      <span>
        <i className="dot big" style={{ background: '#a8a29e' }} /> Wheelchair user
      </span>
      <span>
        <i className="dot ring-moved" /> Moved by repair
      </span>
      <span>
        <i className="dot ring-added" /> Late RSVP
      </span>
    </div>
  );
}

export function ZoneLegend() {
  return (
    <div className="legend-bar" aria-label="Legend">
      <span>
        <i className="dot" style={{ background: 'rgb(253,186,116)' }} /> Warm table
      </span>
      <span>
        <i className="dot" style={{ background: 'rgb(147,210,245)' }} /> Cool table
      </span>
      <span>♿ Accessible</span>
      <span>🌬 Draughty</span>
      <span>🎵 Loud</span>
    </div>
  );
}
