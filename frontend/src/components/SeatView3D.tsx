import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { distToFeature, FEATURES, UNITS_PER_METRE, type Feature } from '../../../shared/layout';
import { ageGroupInfo, climateLabel, seatUnits, tableClimate } from '../../../shared/solver';
import { FEMALE, MALE } from '../../../shared/sample';
import type { Wedding } from '../store';
import { guestsByTable, seatAngles, SEAT_R, TABLE_R } from '../seats';
import { HEATER_LABEL } from './GuestsPanel';
import { buffet, chair, column, cooler, entrance, facing, heater, Kit, person, plant, ramp, stage as stageModel, table as tableModel, tr } from './venue3d';

interface Props {
  wedding: Wedding;
  /** guest to highlight when the view opens */
  guestId?: string;
  dark: boolean;
  onClose: () => void;
}

type Pick = { type: 'guest' | 'table' | 'device'; id: string };
type Sel = Pick | null;
type Mode = 'orbit' | 'seat';

const M = (u: number) => u / UNITS_PER_METRE; // plan units to metres (furniture sizes, real distances)
const SPREAD = 1.5; // the 3D room is laid out 1.5x wider than the plan so it does not feel cramped
const P = (u: number) => M(u) * SPREAD; // plan positions in the 3D room
const EYE = 1.19; // seated eye height, metres
const WALL = 3.4;

const C = {
  green: '#24412f',
  gold: '#c9a45c',
  ivory: '#f7f1e6',
  cream: '#efe7da',
  sage: '#cfdac8',
  heater: '#f08a3c',
  cooler: '#4fa9d6',
};
const CLOTHES = ['#24412f', '#3d6b50', '#7a9a7e', '#c9a45c', '#d9b56e', '#8a6a3f', '#7d2e3e', '#a8475a', '#efe2c4', '#4a5d52', '#2f4f6b', '#b5653d'];
const TROUSERS = ['#2b2a24', '#3b3a33', '#4a3b2a', '#ece4d4'];
const SKIN = ['#8d5a3b', '#a8704a', '#c48a5c', '#d9a77c', '#b5835a', '#7a4a2e'];
const HAIR = ['#1b1612', '#2a1d14', '#3b2a1e'];

const MALE_NAMES = new Set([...MALE, 'Ravi', 'Aditya', 'Surya', 'Shiva', 'Rahul', 'Ankit', 'Mohit', 'Sumit', 'Rishi', 'Ravindra', 'Abhishek'].map((n) => n.toLowerCase()));
const FEMALE_NAMES = new Set(FEMALE.map((n) => n.toLowerCase()));
/** Guests have no gender field, so guess from the first name to dress the 3D figure. */
function looksFemale(name: string, h: number): boolean {
  const first = name.trim().split(/\s+/)[0].toLowerCase();
  if (FEMALE_NAMES.has(first)) return true;
  if (MALE_NAMES.has(first)) return false;
  if (/(a|i|ee|ya)$/.test(first)) return true;
  if (/[bcdfghjklmnpqrstvwxz]$/.test(first)) return false;
  return h % 2 === 0;
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Tablecloth: ivory, tinted peach for warm tables and sage-blue for cool ones. */
function clothColour(c: number): string {
  const ivory = [246, 239, 226];
  const end = c >= 0 ? [240, 196, 150] : [178, 210, 204];
  const k = Math.min(1, Math.abs(c) * 1.2);
  return `rgb(${ivory.map((v, i) => Math.round(v + (end[i] - v) * k)).join(',')})`;
}

/** A text label that always faces the camera and keeps one size on screen. */
function label(text: string, height: number, opts: { bg?: string; fg?: string } = {}): THREE.Sprite {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const font = '600 64px "Segoe UI", system-ui, sans-serif';
  ctx.font = font;
  const w = Math.max(104, Math.ceil(ctx.measureText(text).width) + 56);
  c.width = w;
  c.height = 104;
  ctx.font = font;
  ctx.fillStyle = opts.bg ?? 'rgba(255, 253, 249, 0.94)';
  ctx.beginPath();
  ctx.roundRect(0, 0, w, 104, 52);
  ctx.fill();
  ctx.fillStyle = opts.fg ?? C.green;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text, w / 2, 55);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, sizeAttenuation: false }));
  s.scale.set((w / 104) * height, height, 1);
  s.renderOrder = 2;
  return s;
}

function pattern(draw: (ctx: CanvasRenderingContext2D) => void, w: number, h: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

interface Api {
  overview: () => void;
  select: (s: Sel, fly?: boolean) => void;
  sit: (guestId: string) => void;
}

export default function SeatView3D({ wedding: w, guestId, dark, onClose }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const [sel, setSel] = useState<Sel>(guestId ? { type: 'guest', id: guestId } : null);
  const [sitting, setSitting] = useState<string | undefined>();
  const [hover, setHover] = useState<{ text: string; x: number; y: number } | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const selRef = useRef(sel);
  selRef.current = sel;

  const assignment = w.plan?.assignment ?? {};
  const byTable = guestsByTable(w.guests, w.tables, assignment);
  const stage = w.layout.features.find((f) => f.kind === 'stage');

  useEffect(() => {
    const el = host.current;
    if (!el) return;

    const W = P(w.layout.width);
    const H = P(w.layout.height);
    const cx = W / 2;
    const cz = H / 2;
    const bg = dark ? '#0b0f0c' : C.cream;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = dark ? 1.2 : 1.05;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(bg);
    scene.fog = new THREE.Fog(bg, 45, 130);

    const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 400);
    const pos = new THREE.Vector3();
    const tgt = new THREE.Vector3();
    let curMode: Mode = 'orbit';

    // ---- light
    scene.add(new THREE.HemisphereLight(dark ? '#b3a894' : '#fff8ec', dark ? '#1d2a20' : '#b8ad94', dark ? 0.9 : 1.15));
    const sun = new THREE.DirectionalLight('#fff4de', dark ? 0.25 : 0.95);
    sun.position.set(W * 0.3, 18, -H * 0.2);
    scene.add(sun);
    const fill = new THREE.DirectionalLight('#f3efe6', dark ? 0.1 : 0.35);
    fill.position.set(-W * 0.2, 10, H * 1.2);
    scene.add(fill);

    const plain = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      scene.add(mesh);
      return mesh;
    };
    /** Invisible shape that makes something clickable. */
    const proxy = (geo: THREE.BufferGeometry, x: number, y: number, z: number, pick: Pick, hoverText: string) => {
      const m = add(geo, new THREE.MeshBasicMaterial({ visible: false }), x, y, z);
      m.userData = { pick, hoverText };
      return m;
    };

    // ---- floor, lawn, walls, canopy
    const carpet = pattern(
      (ctx) => {
        ctx.fillStyle = dark ? '#2c2a24' : '#ece3d0';
        ctx.fillRect(0, 0, 64, 64);
        ctx.strokeStyle = dark ? '#34312a' : '#e3d8c2';
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, 62, 62);
      },
      64,
      64,
    );
    carpet.repeat.set(W / 1.5, H / 1.5);
    const floor = add(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: carpet, roughness: 0.95 }), cx, 0, cz);
    floor.rotation.x = -Math.PI / 2;
    const lawn = add(new THREE.PlaneGeometry(W + 160, H + 160), plain(dark ? '#0f1a13' : '#a9b89a'), cx, -0.01, cz);
    lawn.rotation.x = -Math.PI / 2;

    const wallMat = plain(dark ? '#2e3a30' : C.ivory, { transparent: true, opacity: 0.95 });
    const entrances = w.layout.features.filter((f) => f.kind === 'entrance');
    const wallSegments = (axis: 'x' | 'z', fixed: number, length: number) => {
      const gaps = entrances
        .map((f) => (axis === 'x' ? { near: Math.abs(P(f.y + f.h / 2) - fixed) < 1.2, a: P(f.x), b: P(f.x + f.w) } : { near: Math.abs(P(f.x + f.w / 2) - fixed) < 1.2, a: P(f.y), b: P(f.y + f.h) }))
        .filter((g) => g.near)
        .sort((p, q) => p.a - q.a);
      let start = 0;
      for (const g of [...gaps, { a: length, b: length }]) {
        const len = g.a - start;
        if (len > 0.05) {
          const mid = start + len / 2;
          if (axis === 'x') add(new THREE.BoxGeometry(len, WALL, 0.12), wallMat, mid, WALL / 2, fixed);
          else add(new THREE.BoxGeometry(0.12, WALL, len), wallMat, fixed, WALL / 2, mid);
        }
        start = Math.max(start, g.b);
      }
    };
    wallSegments('x', 0, W);
    wallSegments('x', H, W);
    wallSegments('z', 0, H);
    wallSegments('z', W, H);

    const canopyTex = pattern(
      (ctx) => {
        for (let i = 0; i < 8; i++) {
          ctx.fillStyle = i % 2 ? (dark ? '#1f3326' : '#dfe7d6') : dark ? '#2a2619' : '#fbf6ec';
          ctx.fillRect(i * 32, 0, 32, 16);
        }
      },
      256,
      16,
    );
    canopyTex.repeat.set(W / 3, 1);
    const canopy = add(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: canopyTex, side: THREE.DoubleSide, roughness: 1 }), cx, WALL + 0.5, cz);
    canopy.rotation.x = Math.PI / 2;

    // fairy lights along the top of the walls
    const bulbs: THREE.Vector3[] = [];
    const sag = (v: number) => WALL - 0.15 - 0.12 * Math.abs(Math.sin(v * 1.1));
    for (let x = 0.25; x < W; x += 0.5) bulbs.push(new THREE.Vector3(x, sag(x), 0.1), new THREE.Vector3(x, sag(x), H - 0.1));
    for (let z = 0.25; z < H; z += 0.5) bulbs.push(new THREE.Vector3(0.1, sag(z), z), new THREE.Vector3(W - 0.1, sag(z), z));
    const bulbMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffd98a' }), bulbs.length);
    const tmp = new THREE.Object3D();
    bulbs.forEach((p, i) => {
      tmp.position.copy(p);
      tmp.updateMatrix();
      bulbMesh.setMatrixAt(i, tmp.matrix);
    });
    scene.add(bulbMesh);

    if (dark) {
      const lampMat = new THREE.MeshBasicMaterial({ color: '#ffe0a8' });
      for (let i = 1; i <= 3; i++)
        for (let j = 1; j <= 2; j++) {
          const lamp = new THREE.PointLight('#ffd08a', 22, 24, 1.4);
          lamp.position.set((W * i) / 4, WALL - 0.3, (H * j) / 3);
          scene.add(lamp);
          add(new THREE.SphereGeometry(0.18, 16, 12), lampMat, lamp.position.x, lamp.position.y, lamp.position.z);
        }
    }

    const kit = new Kit();
    const signs: { text: string; x: number; y: number; z: number }[] = [];

    // ---- venue features
    /** Frame for a feature, facing into the room along its short side. */
    const featureFrame = (f: Feature) => {
      const x = P(f.x + f.w / 2);
      const z = P(f.y + f.h / 2);
      const wide = f.w >= f.h;
      const fr = wide ? facing(x, z, x, z + Math.sign(cz - z || 1)) : facing(x, z, x + Math.sign(cx - x || 1), z);
      return { x, z, fr, long: P(wide ? f.w : f.h), short: P(wide ? f.h : f.w) };
    };
    for (const f of w.layout.features) {
      const { x, z, fr, long, short } = featureFrame(f);
      const name = f.label ?? FEATURES[f.kind].label;
      switch (f.kind) {
        case 'stage':
          stageModel(kit.at(fr), long, Math.max(short, 2.6));
          signs.push({ text: name, x, y: 4.4, z });
          break;
        case 'entrance':
          entrance(kit.at(fr), long);
          signs.push({ text: name, x, y: 3.9, z });
          break;
        case 'buffet':
          buffet(kit.at(fr), long, short);
          signs.push({ text: name, x, y: 1.7, z });
          break;
        case 'ramp':
          ramp(kit.at(tr(x, 0, z, 1, 1, 1, f.h >= f.w ? 0 : Math.PI / 2)), short, long);
          signs.push({ text: 'Ramp', x, y: 1.4, z });
          break;
        case 'pillar':
          column(kit.at(tr(x, 0, z)), Math.max(0.15, P(Math.min(f.w, f.h)) / 2), WALL + 0.5);
          break;
        case 'dance_floor': {
          const t = pattern(
            (ctx) => {
              for (let i = 0; i < 2; i++)
                for (let j = 0; j < 2; j++) {
                  ctx.fillStyle = (i + j) % 2 ? (dark ? '#22332a' : C.sage) : dark ? '#121a15' : '#fbf6ec';
                  ctx.fillRect(i * 32, j * 32, 32, 32);
                }
            },
            64,
            64,
          );
          const fw = P(f.w);
          const fd = P(f.h);
          t.repeat.set(fw / 0.8, fd / 0.8);
          add(new THREE.BoxGeometry(fw, 0.04, fd), new THREE.MeshStandardMaterial({ map: t, roughness: 0.18, metalness: 0.15 }), x, 0.02, z);
          kit.at(tr(x, 0, z));
          for (const s of [-1, 1]) {
            kit.box(kit.metal, [0, 0.03, (s * fd) / 2], [fw + 0.06, 0.05, 0.05], C.gold);
            kit.box(kit.metal, [(s * fw) / 2, 0.03, 0], [0.05, 0.05, fd], C.gold);
          }
          signs.push({ text: name, x, y: 0.9, z });
          break;
        }
      }
    }
    // potted plants in the corners of the room
    for (const [px, pz] of [
      [0.6, 0.6],
      [W - 0.6, 0.6],
      [0.6, H - 0.6],
      [W - 0.6, H - 0.6],
    ])
      plant(kit.at(new THREE.Matrix4()), px, pz);

    // ---- tables, chairs and guests
    const people = new Map<string, { head: THREE.Vector3; chair: THREE.Vector3; eye: THREE.Vector3; tableId: string }>();
    const tables = new Map<string, THREE.Vector3>();
    const tableR = M(TABLE_R);
    const seatR = M(SEAT_R) + 0.05;
    const guestProxy = new THREE.CylinderGeometry(0.24, 0.24, 1.35, 8);
    const tableProxy = new THREE.CylinderGeometry(tableR + 0.1, tableR + 0.1, 1.2, 16);
    for (const t of w.tables) {
      const tx = P(t.x);
      const tz = P(t.y);
      tables.set(t.id, new THREE.Vector3(tx, 0.8, tz));
      const seated = byTable.get(t.id) ?? [];
      const chairs = seatAngles(t, seated);
      tableModel(kit, tx, tz, tableR, clothColour(tableClimate(t, w.devices)), chairs.map((c) => c.angle));
      proxy(tableProxy, tx, 0.6, tz, { type: 'table', id: t.id }, `${t.name} · ${seated.length} guests`);
      const badge = label(t.id.replace(/^T/, ''), 0.026, { bg: 'rgba(36, 65, 47, 0.88)', fg: '#f5ecd7' });
      badge.position.set(tx, 1.75, tz);
      badge.userData = { pick: { type: 'table', id: t.id }, hoverText: t.name };
      scene.add(badge);

      for (const c of chairs) {
        const x = tx + Math.cos(c.angle) * seatR;
        const z = tz + Math.sin(c.angle) * seatR;
        const fr = facing(x, z, tx, tz);
        chair(kit.at(fr));
        if (!c.guest) continue;
        const g = c.guest;
        const h = hash(g.id);
        const female = looksFemale(g.name, h);
        const older = g.ageGroup === 'senior' || g.ageGroup === 'elderly';
        const torso = CLOTHES[h % CLOTHES.length];
        person(kit.at(fr), {
          torso,
          legs: female ? CLOTHES[(h >> 3) % CLOTHES.length] : TROUSERS[(h >> 2) % TROUSERS.length],
          skin: SKIN[(h >> 4) % SKIN.length],
          hair: older ? '#b9b4ab' : HAIR[(h >> 5) % HAIR.length],
          accent: female ? CLOTHES[(h + 5) % CLOTHES.length] : torso === '#efe2c4' ? '#c9a45c' : '#efe2c4',
          longHair: female,
          child: g.ageGroup === 'toddler' || g.ageGroup === 'child',
          older,
          seed: h >> 6,
        });
        const small = g.ageGroup === 'toddler' || g.ageGroup === 'child';
        const inward = new THREE.Vector3(tx - x, 0, tz - z).normalize();
        proxy(guestProxy, x, small ? 0.6 : 0.68, z, { type: 'guest', id: g.id }, g.name);
        people.set(g.id, {
          chair: new THREE.Vector3(x, 0, z),
          head: new THREE.Vector3(x - inward.x * 0.04, small ? 0.47 + (1.2 - 0.47) * 0.72 : 1.2, z - inward.z * 0.04),
          eye: new THREE.Vector3(x + inward.x * 0.08, small ? 0.47 + (EYE - 0.47) * 0.72 : EYE, z + inward.z * 0.08),
          tableId: t.id,
        });
      }
    }

    // ---- heaters and coolers, with their reach drawn on the floor
    const flames: { light: THREE.PointLight; mesh: THREE.Mesh; seed: number }[] = [];
    const ripples: { mesh: THREE.Mesh; r: number; phase: number; speed: number }[] = [];
    const devices = new Map<string, THREE.Vector3>();
    const ringGeo = new THREE.RingGeometry(0.95, 1, 72);
    const glowMat = new THREE.MeshStandardMaterial({ color: '#ff8a3a', emissive: '#ff5a00', emissiveIntensity: 2.4 });
    for (const d of w.devices) {
      const x = P(d.x);
      const z = P(d.y);
      const r = P(d.radius);
      const isHeater = d.kind === 'heater';
      devices.set(d.id, new THREE.Vector3(x, 1.2, z));
      if (isHeater) {
        const y = heater(kit, x, z);
        const glow = add(new THREE.CylinderGeometry(0.1, 0.12, 0.3, 16), glowMat.clone(), x, y, z);
        const light = new THREE.PointLight('#ff9a4d', dark ? 7 : 4, r * 1.4, 1.5);
        light.position.set(x, y, z);
        scene.add(light);
        flames.push({ light, mesh: glow, seed: hash(d.id) % 100 });
        proxy(new THREE.CylinderGeometry(0.45, 0.3, 2.4, 10), x, 1.2, z, { type: 'device', id: d.id }, `Heater · reach ${r.toFixed(1)} m`);
      } else {
        cooler(kit.at(facing(x, z, cx, cz)));
        const light = new THREE.PointLight('#8fd3f5', dark ? 3 : 1.4, r * 1.1, 2);
        light.position.set(x, 1, z);
        scene.add(light);
        proxy(new THREE.BoxGeometry(0.8, 1.4, 0.7), x, 0.7, z, { type: 'device', id: d.id }, `Cooler · reach ${r.toFixed(1)} m`);
      }
      const colour = isHeater ? C.heater : C.cooler;
      const disc = add(new THREE.CircleGeometry(r, 72), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: dark ? 0.14 : 0.11, depthWrite: false }), x, 0.015, z);
      disc.rotation.x = -Math.PI / 2;
      for (let i = 0; i < 3; i++) {
        const ring = add(ringGeo, new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }), x, 0.02 + i * 0.001, z);
        ring.rotation.x = -Math.PI / 2;
        ripples.push({ mesh: ring, r, phase: i / 3, speed: isHeater ? 0.12 : 0.15 });
      }
    }

    // merge everything that was built into a handful of meshes
    const built = [
      kit.matte.build(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 })),
      kit.metal.build(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.6, roughness: 0.32 })),
      kit.steel.build(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.75, roughness: 0.28 })),
    ];
    for (const b of built) if (b) scene.add(b);

    for (const s of signs) {
      const l = label(s.text, 0.024);
      l.position.set(s.x, s.y, s.z);
      scene.add(l);
    }

    // ---- selection highlight and name tag
    const hl = add(new THREE.RingGeometry(0.86, 1, 64), new THREE.MeshBasicMaterial({ color: C.gold, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }), 0, 0.03, 0);
    hl.rotation.x = -Math.PI / 2;
    hl.visible = false;
    let nameTag: THREE.Sprite | null = null;

    // ---- camera moves
    let anim: { fp: THREE.Vector3; ft: THREE.Vector3; tp: THREE.Vector3; tt: THREE.Vector3; t: number; dur: number } | null = null;
    const fly = (toPos: THREE.Vector3, toTgt: THREE.Vector3, dur = 1.2) => {
      anim = { fp: pos.clone(), ft: tgt.clone(), tp: toPos, tt: toTgt, t: 0, dur };
    };
    const setModeBoth = (m: Mode) => {
      curMode = m;
      camera.fov = m === 'orbit' ? 55 : 72;
    };
    const span = Math.max(W, H);
    const overviewPos = () => new THREE.Vector3(cx, span * 0.78, cz + span * 0.6);
    const centre = new THREE.Vector3(cx, 0, cz - H * 0.04);
    pos.copy(overviewPos());
    tgt.copy(centre);

    const flyAround = (c: THREE.Vector3, dist: number, height: number) => {
      const dir = new THREE.Vector3(pos.x - c.x, 0, pos.z - c.z);
      if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
      dir.normalize();
      setSitting(undefined);
      setModeBoth('orbit');
      fly(new THREE.Vector3(c.x + dir.x * dist, height, c.z + dir.z * dist), c.clone());
    };

    const select = (s: Sel, doFly = true) => {
      hl.visible = false;
      setHover(null);
      if (nameTag) {
        scene.remove(nameTag);
        nameTag.material.map?.dispose();
        nameTag.material.dispose();
        nameTag = null;
      }
      setSel(s);
      if (!s) return;
      const ring = (x: number, z: number, r: number) => {
        hl.visible = true;
        hl.scale.setScalar(r);
        hl.position.set(x, 0.03, z);
      };
      if (s.type === 'guest') {
        const p = people.get(s.id);
        const g = w.guests.find((x) => x.id === s.id);
        if (!p || !g) return;
        ring(p.chair.x, p.chair.z, 0.42);
        nameTag = label(g.name, 0.032, { bg: 'rgba(36, 65, 47, 0.92)', fg: '#fdf6e6' });
        nameTag.position.set(p.head.x, p.head.y + 0.32, p.head.z);
        scene.add(nameTag);
        if (!doFly) return;
        const c = tables.get(p.tableId)!;
        const toward = new THREE.Vector3(c.x - p.head.x, 0, c.z - p.head.z).normalize();
        const side = new THREE.Vector3(-toward.z, 0, toward.x).multiplyScalar(0.35);
        setSitting(undefined);
        setModeBoth('orbit');
        // look at the guest from above the middle of their table
        fly(p.head.clone().add(toward.multiplyScalar(1.2)).add(side).add(new THREE.Vector3(0, 0.95, 0)), p.head.clone().add(new THREE.Vector3(0, -0.15, 0)));
      } else if (s.type === 'table') {
        const c = tables.get(s.id);
        if (!c) return;
        ring(c.x, c.z, seatR + 0.55);
        if (doFly) flyAround(c, 3.6, 3.2);
      } else {
        const c = devices.get(s.id);
        const d = w.devices.find((x) => x.id === s.id);
        if (!c || !d) return;
        ring(c.x, c.z, P(d.radius));
        if (doFly) flyAround(new THREE.Vector3(c.x, 0.9, c.z), 5.5, 4.4);
      }
    };

    api.current = {
      overview: () => {
        setSitting(undefined);
        setModeBoth('orbit');
        fly(overviewPos(), centre.clone(), 1.4);
      },
      select,
      sit: (id) => {
        const p = people.get(id);
        if (!p) return;
        select({ type: 'guest', id }, false);
        if (nameTag) nameTag.visible = false;
        setSitting(id);
        setModeBoth('seat');
        const look = stage ? new THREE.Vector3(P(stage.x + stage.w / 2), 1.4, P(stage.y + stage.h / 2)) : tables.get(p.tableId)!.clone();
        fly(p.eye.clone(), p.eye.clone().add(look.sub(p.eye).normalize()), 1.6);
      },
    };
    if (guestId) select({ type: 'guest', id: guestId }, false);

    // ---- pointer: drag to orbit or look, right-drag to pan, click to select
    const ray = new THREE.Raycaster();
    ray.camera = camera;
    const ndc = new THREE.Vector2();
    const pick = (e: PointerEvent): { pick: Pick; hoverText: string } | null => {
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      for (const hit of ray.intersectObjects(scene.children, false)) if (hit.object.userData.pick) return hit.object.userData as { pick: Pick; hoverText: string };
      return null;
    };
    let drag: { x: number; y: number; sx: number; sy: number; pan: boolean } | null = null;
    const c = renderer.domElement;
    // two fingers pinch to zoom on touch screens
    const touches = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const spread = () => {
      const [a, b] = [...touches.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const zoomBy = (factor: number) => {
      if (curMode === 'seat') camera.fov = Math.max(30, Math.min(95, camera.fov * factor));
      else {
        const off = pos.clone().sub(tgt);
        pos.copy(tgt).add(off.setLength(Math.max(1.2, Math.min(span * 2.2, off.length() * factor))));
      }
    };
    const down = (e: PointerEvent) => {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        pinch = spread();
        drag = null;
        anim = null;
        return;
      }
      drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, pan: e.button === 2 || e.shiftKey };
      anim = null;
      c.setPointerCapture(e.pointerId);
    };
    let hoverQueued = false;
    const move = (e: PointerEvent) => {
      if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2 && pinch) {
        const d = spread();
        if (d > 0) zoomBy(pinch / d);
        pinch = d;
        return;
      }
      if (!drag) {
        if (e.pointerType === 'touch') return;
        if (hoverQueued) return;
        hoverQueued = true;
        requestAnimationFrame(() => {
          hoverQueued = false;
          const h = pick(e);
          c.style.cursor = h ? 'pointer' : 'grab';
          const r = c.getBoundingClientRect();
          setHover(h ? { text: h.hoverText, x: e.clientX - r.left, y: e.clientY - r.top } : null);
        });
        return;
      }
      setHover(null);
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (curMode === 'seat') {
        const s = new THREE.Spherical().setFromVector3(tgt.clone().sub(pos));
        const k = camera.fov / 72;
        s.theta += dx * 0.0045 * k;
        s.phi = Math.max(0.35, Math.min(2.8, s.phi + dy * 0.0045 * k));
        tgt.copy(pos).add(new THREE.Vector3().setFromSpherical(s));
      } else if (drag.pan) {
        const dist = pos.distanceTo(tgt);
        const fwd = new THREE.Vector3().subVectors(tgt, pos).setY(0).normalize();
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
        const shift = right.multiplyScalar(-dx * dist * 0.0016).add(fwd.multiplyScalar(dy * dist * 0.0016));
        pos.add(shift);
        tgt.add(shift);
      } else {
        const s = new THREE.Spherical().setFromVector3(pos.clone().sub(tgt));
        s.theta -= dx * 0.006;
        s.phi = Math.max(0.12, Math.min(1.48, s.phi - dy * 0.006));
        pos.copy(tgt).add(new THREE.Vector3().setFromSpherical(s));
      }
    };
    const up = (e: PointerEvent) => {
      touches.delete(e.pointerId);
      if (touches.size < 2) pinch = 0;
      if (drag && e.button === 0 && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) {
        const h = pick(e);
        if (h) select(h.pick);
      }
      drag = null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      anim = null;
      if (curMode === 'seat') {
        camera.fov = Math.max(30, Math.min(95, camera.fov + e.deltaY * 0.03));
        return;
      }
      const off = pos.clone().sub(tgt);
      pos.copy(tgt).add(off.setLength(Math.max(1.2, Math.min(span * 2.2, off.length() * (1 + e.deltaY * 0.0012)))));
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (curMode === 'seat') api.current?.overview();
      else if (selRef.current) select(null);
      else closeRef.current();
    };
    const cancel = (e: PointerEvent) => {
      touches.delete(e.pointerId);
      pinch = 0;
      drag = null;
    };
    const leave = () => setHover(null);
    const noMenu = (e: Event) => e.preventDefault();
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', cancel);
    c.addEventListener('pointerleave', leave);
    c.addEventListener('wheel', wheel, { passive: false });
    c.addEventListener('contextmenu', noMenu);
    window.addEventListener('keydown', key);

    const resize = () => {
      const r = el.getBoundingClientRect();
      renderer.setSize(r.width, r.height);
      camera.aspect = r.width / Math.max(1, r.height);
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let raf = 0;
    const clock = new THREE.Clock();
    const loop = () => {
      const raw = clock.getDelta();
      const t = clock.elapsedTime;
      if (anim) {
        anim.t = Math.min(1, anim.t + Math.min(0.3, raw) / anim.dur); // real time, so slow machines still arrive on time
        const k = ease(anim.t);
        pos.lerpVectors(anim.fp, anim.tp, k);
        tgt.lerpVectors(anim.ft, anim.tt, k);
        if (anim.t >= 1) anim = null;
      }
      camera.position.copy(pos);
      camera.lookAt(tgt);
      camera.updateProjectionMatrix();
      // seen from above, the canopy disappears and the walls turn see-through
      const above = pos.y > WALL + 0.4;
      canopy.visible = !above;
      wallMat.opacity = above ? 0.35 : 0.95;
      for (const f of flames) {
        const k = 0.85 + 0.15 * Math.sin(t * 7 + f.seed) * Math.sin(t * 3.3 + f.seed);
        f.light.intensity = (dark ? 7 : 4) * k;
        (f.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 2.4 * k;
      }
      for (const r of ripples) {
        const p = (t * r.speed + r.phase) % 1;
        r.mesh.scale.setScalar(Math.max(0.05, p) * r.r);
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - p);
      }
      if (hl.visible) (hl.material as THREE.MeshBasicMaterial).opacity = 0.7 + 0.3 * Math.sin(t * 4);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('keydown', key);
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        const ms = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const m of ms) {
          (m as THREE.MeshStandardMaterial).map?.dispose();
          m.dispose();
        }
      });
      renderer.dispose();
      c.remove();
      api.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, dark]);

  // ---- details card for the selected guest, table, heater or cooler
  const card = (() => {
    if (!sel) return null;
    if (sel.type === 'guest') {
      const g = w.guests.find((x) => x.id === sel.id);
      const t = g ? w.tables.find((x) => x.id === assignment[g.id]) : undefined;
      if (!g || !t) return null;
      const mates = byTable.get(t.id) ?? [];
      const seatNo = mates.findIndex((x) => x.id === g.id) + 1;
      const party = mates.filter((x) => x.partyId === g.partyId && x.id !== g.id);
      const a = seatAngles(t, mates).find((c) => c.guest?.id === g.id)?.angle ?? 0;
      const stageDist = stage ? M(distToFeature(t.x + Math.cos(a) * SEAT_R, t.y + Math.sin(a) * SEAT_R, stage)) : undefined;
      const notes = w.plan?.reasons[g.id] ?? [];
      return (
        <>
          <h3>{g.name}</h3>
          <p className="sv-sub">
            {g.side === 'bride' ? "Bride's side" : "Groom's side"} · {g.partyId}
          </p>
          <dl>
            <dt>Age group</dt>
            <dd>{ageGroupInfo(g.ageGroup).label}</dd>
            <dt>Seat</dt>
            <dd>
              <button className="linkish" onClick={() => api.current?.select({ type: 'table', id: t.id })}>
                {t.name}
              </button>
              , seat {seatNo} of {t.capacity}
            </dd>
            <dt>Climate</dt>
            <dd>
              {HEATER_LABEL[g.heater]}. Table is {climateLabel(tableClimate(t, w.devices))}.
            </dd>
            {g.wheelchair && (
              <>
                <dt>Access</dt>
                <dd>Wheelchair user</dd>
              </>
            )}
            {stageDist !== undefined && (
              <>
                <dt>Stage</dt>
                <dd>{stageDist.toFixed(1)} m away</dd>
              </>
            )}
            {party.length > 0 && (
              <>
                <dt>With</dt>
                <dd>{party.map((x) => x.name.split(' ')[0]).join(', ')}</dd>
              </>
            )}
          </dl>
          {notes.length > 0 && (
            <ul className="sv-notes">
              {notes.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          )}
          <div className="sv-actions">
            {sitting === g.id ? (
              <button className="primary" onClick={() => api.current?.overview()}>
                Stand up
              </button>
            ) : (
              <button className="primary" onClick={() => api.current?.sit(g.id)}>
                Sit here (360° view)
              </button>
            )}
          </div>
        </>
      );
    }
    if (sel.type === 'table') {
      const t = w.tables.find((x) => x.id === sel.id);
      if (!t) return null;
      const mates = byTable.get(t.id) ?? [];
      const used = mates.reduce((s, g) => s + seatUnits(g), 0);
      return (
        <>
          <h3>{t.name}</h3>
          <p className="sv-sub">
            {used} of {t.capacity} seats used · {climateLabel(tableClimate(t, w.devices))}
            {t.zones.length ? ` · ${t.zones.map((z) => (z === 'near_stage' ? 'loud' : z)).join(', ')}` : ''}
          </p>
          <ul className="sv-guests">
            {mates.map((g) => (
              <li key={g.id}>
                <button className="linkish" onClick={() => api.current?.select({ type: 'guest', id: g.id })}>
                  {g.name}
                </button>
                <span>
                  {ageGroupInfo(g.ageGroup).short}
                  {g.wheelchair ? ' · wheelchair' : ''}
                  {g.heater !== 'neutral' ? ` · ${g.heater === 'prefer' ? 'warm' : 'cool'}` : ''}
                </span>
              </li>
            ))}
            {!mates.length && <li className="muted">No guests seated here.</li>}
          </ul>
        </>
      );
    }
    const d = w.devices.find((x) => x.id === sel.id);
    if (!d) return null;
    const near = w.tables.filter((t) => Math.hypot(t.x - d.x, t.y - d.y) <= d.radius + TABLE_R);
    return (
      <>
        <h3>{d.kind === 'heater' ? 'Heater' : 'Cooler'}</h3>
        <p className="sv-sub">Reach {M(d.radius).toFixed(1)} m</p>
        <p className="sv-sub">{near.length ? `Reaches ${near.map((t) => t.name).join(', ')}.` : 'No tables within reach.'}</p>
      </>
    );
  })();

  const sitter = sitting ? w.guests.find((g) => g.id === sitting) : undefined;

  return (
    <div className="seat-view" role="dialog" aria-modal="true" aria-label="3D view">
      <div className="sv-canvas" ref={host} />
      {hover && (
        <div className="sv-tip" style={{ left: hover.x + 14, top: hover.y + 12 }}>
          {hover.text}
        </div>
      )}
      <div className="sv-top">
        <div>
          <h2>{sitter ? `View from ${sitter.name}'s seat` : '3D view'}</h2>
          <p>{sitter ? 'Drag to look around. Scroll to zoom. Esc to stand up.' : 'Select a guest, table, heater or cooler. Drag to rotate, right-drag to pan, scroll to zoom.'}</p>
        </div>
        <div className="sv-top-actions">
          <button onClick={() => api.current?.overview()}>Overview</button>
          <button onClick={onClose} aria-label="Close 3D view">
            Close
          </button>
        </div>
      </div>
      {card && (
        <aside className="sv-card">
          <button className="icon sv-card-close" onClick={() => api.current?.select(null)} aria-label="Close details">
            ✕
          </button>
          {card}
        </aside>
      )}
    </div>
  );
}
