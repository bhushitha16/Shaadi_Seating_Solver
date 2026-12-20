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
  zoom: number;
  setZoom: (z: number) => void;
  showGlow: boolean;
  setShowGlow: (v: boolean) => void;
  leftOpen: boolean;
  rightOpen: boolean;
  toggleLeft: () => void;
  toggleRight: () => void;
  /** open the 3D view; absent until there is a plan */
  onOpen3D?: () => void;
}

const FEATURE_ORDER: FeatureKind[] = ['stage', 'entrance', 'ramp', 'dance_floor', 'buffet', 'pillar'];

export function CanvasToolbar(p: Props) {
  return (
    <div className="canvas-toolbar" role="toolbar" aria-label="Floor plan view">
      <button className={`tb ${p.leftOpen ? 'on' : ''}`} onClick={p.toggleLeft} title={p.leftOpen ? 'Hide side panel' : 'Show side panel'} aria-pressed={p.leftOpen}>
        <span className="tb-icon">◧</span>
        <span className="tb-label">Panel</span>
      </button>
      <span className="tb-note">{p.editing ? 'Editing layout. Drag items to move them.' : 'Layout is locked. Edit it on the Venue tab.'}</span>

      <div className="tb-right">
        {p.onOpen3D && (
          <button className="tb tb-3d" onClick={p.onOpen3D} title="Explore the venue in 3D">
            <span className="tb-label">3D view</span>
          </button>
        )}
        <button className={`tb ${p.showGlow ? 'on' : ''}`} onClick={() => p.setShowGlow(!p.showGlow)} title="Show heater and cooler range" aria-pressed={p.showGlow}>
          <span className="tb-icon">◎</span>
          <span className="tb-label">Range</span>
        </button>
        <button className={`tb ${p.rightOpen ? 'on' : ''}`} onClick={p.toggleRight} title={p.rightOpen ? 'Hide details' : 'Show details'} aria-pressed={p.rightOpen}>
          <span className="tb-icon">◨</span>
          <span className="tb-label">Details</span>
        </button>
        <div className="zoom-group" role="group" aria-label="Zoom">
          <button className="tb" onClick={() => p.setZoom(Math.max(0.6, Math.round((p.zoom - 0.2) * 10) / 10))} title="Zoom out" aria-label="Zoom out">
            −
          </button>
          <button className="tb zoom-value" onClick={() => p.setZoom(1)} title="Fit to window">
            {Math.round(p.zoom * 100)}%
          </button>
          <button className="tb" onClick={() => p.setZoom(Math.min(2.5, Math.round((p.zoom + 0.2) * 10) / 10))} title="Zoom in" aria-label="Zoom in">
            +
          </button>
        </div>
      </div>
    </div>
  );
}

/** Building tools for the Venue tab, shown in the side panel. */
export function VenueTools(p: { tool: Tool; setTool: (t: Tool) => void; grid: GridSettings; setGrid: (g: GridSettings) => void }) {
  const pick = (t: Tool) => p.setTool(p.tool === t && t !== 'select' ? 'select' : t);
  const tool = (t: Tool, label: string, key?: string) => (
    <button key={t} className={`vt ${p.tool === t ? 'on' : ''}`} onClick={() => pick(t)} aria-pressed={p.tool === t} title={key ? `${label} (${key})` : label}>
      {label}
    </button>
  );
  return (
    <div className="venue-tools">
      <h4>Add to plan</h4>
      <div className="vt-grid">
        {tool('select', 'Select', 'Esc')}
        {tool('table', 'Table')}
        {tool('heater', 'Heater')}
        {tool('cooler', 'Cooler')}
      </div>
      <h4>Venue features</h4>
      <div className="vt-grid">{FEATURE_ORDER.map((k) => tool(k, FEATURES[k].label))}</div>
      <h4>Grid</h4>
      <div className="vt-row">
        <label className="check">
          <input type="checkbox" checked={p.grid.show} onChange={() => p.setGrid({ ...p.grid, show: !p.grid.show })} /> Show
        </label>
        <label className="check">
          <input type="checkbox" checked={p.grid.snap} onChange={() => p.setGrid({ ...p.grid, snap: !p.grid.snap })} /> Snap tables
        </label>
        <select value={p.grid.size} onChange={(e) => p.setGrid({ ...p.grid, size: Number(e.target.value) })} aria-label="Grid size">
          <option value={0.5}>0.5 m</option>
          <option value={1}>1 m</option>
          <option value={2}>2 m</option>
        </select>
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
