// Low-poly models for the 3D venue: people, chairs, tables, stage, buffet, heaters and coolers.
// Repeated parts are added to a Batch and merged into a few meshes so hundreds of guests stay fast.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type V3 = [number, number, number];

const U = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 14),
  cylLo: new THREE.CylinderGeometry(1, 1, 1, 8),
  sph: new THREE.SphereGeometry(1, 12, 9),
  sphLo: new THREE.SphereGeometry(1, 8, 6),
  hemi: new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
  cone: new THREE.ConeGeometry(1, 1, 18),
  pyramid: new THREE.ConeGeometry(1, 1, 4),
};
const capsules = new Map<string, THREE.CapsuleGeometry>();
function capsule(r: number, len: number) {
  const key = `${r.toFixed(3)}:${len.toFixed(2)}`;
  if (!capsules.has(key)) capsules.set(key, new THREE.CapsuleGeometry(r, Math.max(0.001, len), 2, 7));
  return capsules.get(key)!;
}

/** Transform from position, scale and rotation (radians, applied Y then X then Z). */
export function tr(x: number, y: number, z: number, sx = 1, sy = sx, sz = sx, ry = 0, rx = 0, rz = 0): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));
}

/** Collects coloured geometry and merges it into one mesh. */
export class Batch {
  private parts: THREE.BufferGeometry[] = [];
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.ColorRepresentation) {
    const g = geo.clone().applyMatrix4(m);
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      a[i * 3] = c.r;
      a[i * 3 + 1] = c.g;
      a[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    this.parts.push(g);
  }
  build(material: THREE.Material): THREE.Mesh | null {
    if (!this.parts.length) return null;
    const merged = mergeGeometries(this.parts);
    for (const p of this.parts) p.dispose();
    this.parts = [];
    return new THREE.Mesh(merged, material);
  }
}

/** Places parts relative to a local frame (the frame's -Z is "front"). */
export class Kit {
  matte = new Batch();
  metal = new Batch();
  steel = new Batch();
  frame = new THREE.Matrix4();
  at(frame: THREE.Matrix4) {
    this.frame = frame;
    return this;
  }
  put(b: Batch, geo: THREE.BufferGeometry, m: THREE.Matrix4, c: THREE.ColorRepresentation) {
    b.add(geo, this.frame.clone().multiply(m), c);
  }
  box(b: Batch, p: V3, s: V3, c: THREE.ColorRepresentation, ry = 0, rx = 0, rz = 0) {
    this.put(b, U.box, tr(p[0], p[1], p[2], s[0], s[1], s[2], ry, rx, rz), c);
  }
  cyl(b: Batch, p: V3, r: number, h: number, c: THREE.ColorRepresentation, lo = false) {
    this.put(b, lo ? U.cylLo : U.cyl, tr(p[0], p[1], p[2], r, h, r), c);
  }
  sphere(b: Batch, p: V3, r: number, c: THREE.ColorRepresentation, sy = 1, lo = false) {
    this.put(b, lo ? U.sphLo : U.sph, tr(p[0], p[1], p[2], r, r * sy, r), c);
  }
  hemi(b: Batch, p: V3, s: V3, c: THREE.ColorRepresentation, rx = 0) {
    this.put(b, U.hemi, tr(p[0], p[1], p[2], s[0], s[1], s[2], 0, rx), c);
  }
  cone(b: Batch, p: V3, r: number, h: number, c: THREE.ColorRepresentation, ry = 0, pyramid = false) {
    this.put(b, pyramid ? U.pyramid : U.cone, tr(p[0], p[1], p[2], r, h, r, ry), c);
  }
  torus(b: Batch, p: V3, geo: THREE.BufferGeometry, c: THREE.ColorRepresentation, ry = 0, rx = 0, sy = 1) {
    this.put(b, geo, tr(p[0], p[1], p[2], 1, sy, 1, ry, rx), c);
  }
  /** A thin band around the line from a to z, centred at a (bangles, cuffs). */
  ring(b: Batch, a: V3, z: V3, r: number, h: number, c: THREE.ColorRepresentation) {
    const d = new THREE.Vector3(...z).sub(new THREE.Vector3(...a)).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    this.put(b, U.cylLo, new THREE.Matrix4().compose(new THREE.Vector3(...a), q, new THREE.Vector3(r, h, r)), c);
  }
  /** A flat strip of cloth from a to z, w wide, lying roughly face-on to the front (-Z). */
  strip(b: Batch, a: V3, z: V3, w: number, c: THREE.ColorRepresentation, t = 0.014, face: V3 = [0, 0, -1]) {
    const va = new THREE.Vector3(...a);
    const vz = new THREE.Vector3(...z);
    const y = vz.clone().sub(va);
    const len = y.length();
    y.normalize();
    const f = new THREE.Vector3(...face);
    const n = f.addScaledVector(y, -f.dot(y)).normalize();
    const x = new THREE.Vector3().crossVectors(y, n).normalize();
    const basis = new THREE.Matrix4().makeBasis(x, y, n);
    basis.setPosition(va.add(vz).multiplyScalar(0.5));
    this.put(b, U.box, basis.multiply(new THREE.Matrix4().makeScale(w, len + w * 0.3, t)), c);
  }
  /** A rounded limb or rod between two points. */
  limb(b: Batch, a: V3, z: V3, r: number, c: THREE.ColorRepresentation) {
    const va = new THREE.Vector3(...a);
    const vz = new THREE.Vector3(...z);
    const d = vz.clone().sub(va);
    const len = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    const m = new THREE.Matrix4().compose(va.add(vz).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    this.put(b, capsule(r, len), m, c);
  }
}

/** Frame at (x, z) whose front (-Z) faces the point (fx, fz). */
export function facing(x: number, z: number, fx: number, fz: number, y = 0): THREE.Matrix4 {
  return tr(x, y, z, 1, 1, 1, Math.atan2(-(fx - x), -(fz - z)));
}

const GOLD = '#c9a45c';
const IVORY = '#f7f1e6';
const MARIGOLD = '#e8a33d';

export interface PersonLook {
  torso: string;
  legs: string;
  skin: string;
  hair: string;
  accent: string;
  /** Women wear a saree, lehenga or salwar kurta; men a kurta, Nehru jacket or suit. */
  longHair: boolean;
  child: boolean;
  older?: boolean;
  /** Picks the outfit, hairstyle and small details. */
  seed?: number;
}

const TINY = new THREE.SphereGeometry(1, 7, 5);
const RIM = new THREE.TorusGeometry(0.021, 0.0035, 5, 14);
const shade = (c: string, f: number) => '#' + new THREE.Color(c).multiplyScalar(f).getHexString();

// Head: an ellipsoid centred at HEAD with radii HR; the face looks along -Z.
const HEAD: V3 = [0, 1.2, 0.04];
const HR: V3 = [0.1, 0.112, 0.1];
/** Z of the face surface at (x, y), nudged out by `out`. */
function faceZ(x: number, y: number, out = 0) {
  const dy = (y - HEAD[1]) / HR[1];
  const dx = x / HR[0];
  return HEAD[2] - HR[2] * Math.sqrt(Math.max(0, 1 - dy * dy - dx * dx)) - out;
}

/** A seated person; the frame is the chair centre on the floor, facing the table. */
export function person(k: Kit, look: PersonLook) {
  if (look.child) k.frame = k.frame.clone().multiply(tr(0, 0.47, 0)).multiply(tr(0, 0, 0, 0.72)).multiply(tr(0, -0.47, 0));
  const m = k.matte;
  const { torso, legs, skin, hair, accent } = look;
  const female = look.longHair;
  const seed = look.seed ?? 0;
  const style = seed % 3;
  const ell = (b: Batch, p: V3, r: V3, c: string, geo: THREE.BufferGeometry = TINY) => k.put(b, geo, tr(p[0], p[1], p[2], r[0], r[1], r[2]), c);

  // ---- outfit
  const saree = female && style === 0;
  const lehenga = female && style === 1;
  const jacket = !female && style === 1;
  const suit = !female && style === 2 && !look.child;
  const outer = suit ? '#2b2f36' : jacket ? accent : torso;
  const sleeve = suit ? '#2b2f36' : torso;

  // legs and feet
  k.box(m, [0, 0.53, 0.03], [0.34, 0.13, 0.3], legs);
  for (const s of [-1, 1]) {
    k.limb(m, [s * 0.09, 0.54, 0.02], [s * 0.1, 0.54, -0.38], 0.068, legs); // thigh
    k.limb(m, [s * 0.1, 0.52, -0.4], [s * 0.1, 0.1, -0.44], 0.052, legs); // shin
    k.box(m, [s * 0.1, 0.04, -0.49], [0.1, 0.07, 0.22], female ? '#8a5a2b' : '#2a2420'); // shoe
  }
  if (saree || lehenga) {
    // skirt over the lap that falls to the floor in front of the shins
    k.box(m, [0, 0.57, -0.15], [0.38, 0.09, 0.48], legs);
    k.box(m, [0, 0.3, -0.47], [lehenga ? 0.44 : 0.36, 0.54, 0.09], legs);
    k.box(m, [0, 0.36, 0.0], [lehenga ? 0.46 : 0.4, 0.34, 0.34], legs);
    k.box(k.metal, [0, 0.06, -0.47], [lehenga ? 0.45 : 0.37, 0.05, 0.1], lehenga ? '#c9a45c' : accent); // border
  } else {
    // kurta or jacket hem over the lap
    k.box(m, [0, 0.6, -0.1], [0.37, 0.045, suit ? 0.16 : 0.3], outer);
  }

  // body
  k.limb(m, [0, 0.64, 0.05], [0, 0.93, 0.06], 0.155, torso);
  k.box(m, [0, 0.82, 0.05], [0.34, 0.3, 0.2], torso);
  k.limb(m, [-0.19, 1.0, 0.06], [0.19, 1.0, 0.06], 0.06, sleeve);
  if (jacket || suit) {
    k.limb(m, [0, 0.66, 0.05], [0, 0.92, 0.06], 0.162, outer);
    k.limb(m, [-0.19, 1.0, 0.06], [0.19, 1.0, 0.06], 0.064, outer);
  }
  if (suit) {
    k.box(m, [0, 0.93, -0.112], [0.075, 0.13, 0.012], '#f4f1ea'); // shirt
    k.box(m, [0, 0.86, -0.12], [0.026, 0.2, 0.01], accent); // tie
  } else if (!female) {
    k.box(m, [0, 0.87, -0.111], [0.034, 0.21, 0.01], jacket ? torso : accent); // placket
    for (const y of [0.95, 0.88, 0.81]) ell(k.metal, [0, y, -0.12], [0.009, 0.009, 0.006], '#c9a45c');
    k.cyl(m, [0, 1.05, 0.05], 0.056, 0.045, jacket ? accent : torso, true); // mandarin collar
  } else {
    k.box(m, [0, 0.995, -0.045], [0.2, 0.035, 0.05], shade(torso, 0.8)); // neckline trim
  }

  // arms: men have full sleeves, women short sleeves and bangles
  for (const s of [-1, 1]) {
    k.limb(m, [s * 0.2, 0.99, 0.06], [s * 0.23, 0.78, -0.05], 0.05, sleeve);
    k.limb(m, [s * 0.23, 0.78, -0.05], [s * 0.15, 0.8, -0.3], female ? 0.04 : 0.045, female ? skin : sleeve);
    k.sphere(m, [s * 0.14, 0.8, -0.33], 0.042, skin, 1, true);
    const wrist: V3 = [s * 0.156, 0.8, -0.27];
    const elbow: V3 = [s * 0.23, 0.78, -0.05];
    if (female) for (const o of [0, 0.014]) k.ring(k.metal, [wrist[0] + s * o * 0.3, 0.8, wrist[2] + o], elbow, 0.043, 0.008, '#c9a45c'); // bangles
    else k.ring(m, [s * 0.158, 0.8, -0.262], elbow, 0.047, 0.026, suit ? '#f4f1ea' : shade(sleeve, 0.9)); // cuff
  }

  // draped cloth follows the chest: a saree pallu over the left shoulder, or a dupatta across both
  const chestZ = (x: number) => 0.05 - Math.sqrt(Math.max(0, 0.155 * 0.155 - x * x)) - 0.012;
  const drape = (pts: [number, number][], w: number, c: string, b: Batch = m) => {
    const p3: V3[] = pts.map(([x, y]) => [x, y, chestZ(x)]);
    for (let i = 1; i < p3.length; i++) k.strip(b, p3[i - 1], p3[i], w, c);
  };
  const path = (n: number, f: (t: number) => [number, number]) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
  if (saree) {
    drape(path(5, (t) => [-0.12 + 0.19 * t, 1.03 - 0.33 * t]), 0.085, legs);
    k.limb(m, [-0.12, 1.03, -0.06], [-0.16, 1.07, 0.02], 0.032, legs); // over the shoulder
    k.limb(m, [-0.16, 1.07, 0.02], [-0.17, 1.065, 0.08], 0.032, legs);
    k.strip(m, [-0.17, 1.065, 0.08], [-0.19, 0.72, 0.22], 0.12, legs); // falls down the back
    drape(path(5, (t) => [-0.1 + 0.19 * t, 1.0 - 0.33 * t]).map(([x, y]) => [x, y + 0.03] as [number, number]), 0.016, accent);
  } else if (female) {
    drape(path(8, (t) => {
      const x = -0.15 + 0.3 * t;
      return [x, 0.885 + 0.17 * Math.pow(Math.abs(x) / 0.15, 1.6)];
    }), 0.06, accent);
    for (const s2 of [-1, 1]) {
      k.strip(m, [s2 * 0.16, 1.065, 0.07], [s2 * 0.15, 1.05, 0.0], 0.07, accent);
      k.strip(m, [s2 * 0.16, 1.065, 0.08], [s2 * 0.17, 0.74, 0.21], 0.09, accent);
    }
  }

  // ---- head
  k.cyl(m, [0, 1.08, 0.05], 0.046, 0.1, skin, true);
  ell(m, HEAD, HR, skin, U.sph);
  for (const s of [-1, 1]) {
    ell(m, [s * 0.098, 1.195, 0.05], [0.018, 0.03, 0.022], skin); // ear
    if (female) ell(k.metal, [s * 0.1, 1.16, 0.045], [0.008, 0.008, 0.008], '#d8b35c'); // earring
  }

  // face
  const lip = shade(skin, 0.68);
  for (const s of [-1, 1]) {
    const ex = s * 0.034;
    ell(m, [ex, 1.212, faceZ(ex, 1.212, -0.004)], [0.017, 0.011, 0.008], '#f6f1ea'); // eye white
    ell(m, [ex, 1.211, faceZ(ex, 1.211, 0.002)], [0.0085, 0.0085, 0.005], '#1d1410'); // iris
    k.box(m, [ex + s * 0.002, 1.238, faceZ(ex, 1.238, 0.003)], [0.036, 0.007, 0.008], look.older ? '#9a948b' : shade(hair, 0.9), 0, 0, s * 0.1); // brow
  }
  ell(m, [0, 1.185, faceZ(0, 1.185, 0.006)], [0.013, 0.024, 0.016], shade(skin, 0.93)); // nose
  k.box(m, [0, 1.148, faceZ(0, 1.148, 0.002)], [0.036, 0.008, 0.008], female ? '#a3474b' : lip); // mouth
  if (female) ell(m, [0, 1.262, faceZ(0, 1.262, 0.002)], [0.006, 0.006, 0.004], '#b3202c'); // bindi
  if (!female && !look.child && seed % 4 === 1) {
    k.box(m, [0, 1.165, faceZ(0, 1.165, 0.004)], [0.05, 0.011, 0.01], hair); // moustache
    ell(m, [0, 1.125, 0.03], [0.09, 0.055, 0.088], hair); // beard
  }
  if (look.older && seed % 2 === 0) {
    for (const s of [-1, 1]) k.put(m, RIM, tr(s * 0.034, 1.212, faceZ(s * 0.034, 1.212, 0.012)), '#2a2622');
    k.box(m, [0, 1.215, faceZ(0, 1.215, 0.012)], [0.026, 0.004, 0.004], '#2a2622');
  }

  // ---- hair: a cap that leaves the forehead and face clear, then the style
  ell(m, [0, 1.245, 0.06], [0.106, 0.09, 0.1], hair, U.sph);
  if (female) {
    if (style === 0) {
      ell(m, [0, 1.21, 0.165], [0.06, 0.055, 0.05], hair, U.sph); // bun
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        ell(m, [Math.cos(a) * 0.058, 1.21 + Math.sin(a) * 0.052, 0.17], [0.012, 0.012, 0.012], '#fbf6ea'); // gajra
      }
    } else if (style === 1) {
      k.limb(m, [0, 1.18, 0.15], [0, 0.98, 0.2], 0.034, hair); // braid
      k.limb(m, [0, 0.98, 0.2], [0, 0.8, 0.23], 0.028, hair);
    } else {
      ell(m, [0, 1.06, 0.12], [0.11, 0.17, 0.06], hair, U.sph); // open hair down the back
      for (const s of [-1, 1]) ell(m, [s * 0.088, 1.15, 0.08], [0.03, 0.1, 0.06], hair, U.sph);
    }
  } else if (!look.older || seed % 3) {
    ell(m, [0.015, 1.3, -0.025], [0.085, 0.03, 0.05], hair, U.sph); // swept front
  }
}

/** Gold chiavari chair; the frame is its centre on the floor, facing the table. */
export function chair(k: Kit) {
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) k.cyl(k.metal, [sx * 0.18, 0.225, sz * 0.18], 0.016, 0.45, GOLD, true);
  k.box(k.metal, [0, 0.45, 0], [0.42, 0.04, 0.42], GOLD);
  k.box(k.matte, [0, 0.49, 0], [0.39, 0.05, 0.39], '#f8f1e3');
  for (const s of [-1, 1]) k.cyl(k.metal, [s * 0.18, 0.72, 0.2], 0.018, 0.5, GOLD, true);
  for (const y of [0.6, 0.76, 0.94]) k.box(k.metal, [0, y, 0.2], [0.38, 0.025, 0.02], GOLD);
}

/** Round banquet table with cloth, place settings and a flower centrepiece. */
export function table(k: Kit, x: number, z: number, r: number, cloth: string, seatAngles: number[]) {
  k.at(tr(x, 0, z));
  k.matte.add(new THREE.CylinderGeometry(r + 0.02, r + 0.09, 0.74, 30), k.frame.clone().multiply(tr(0, 0.37, 0)), cloth);
  k.matte.add(new THREE.CylinderGeometry(r + 0.03, r + 0.03, 0.03, 30), k.frame.clone().multiply(tr(0, 0.755, 0)), '#fffcf5');
  for (const a of seatAngles) {
    const px = Math.cos(a) * (r - 0.17);
    const pz = Math.sin(a) * (r - 0.17);
    k.cyl(k.matte, [px, 0.776, pz], 0.105, 0.012, '#ffffff');
    k.cyl(k.metal, [px, 0.771, pz], 0.12, 0.004, GOLD);
    const ga = a + 0.32;
    k.cyl(k.matte, [Math.cos(ga) * (r - 0.12), 0.83, Math.sin(ga) * (r - 0.12)], 0.024, 0.1, '#eef5f7', true);
  }
  k.cyl(k.metal, [0, 0.79, 0], 0.08, 0.02, GOLD);
  k.cyl(k.metal, [0, 0.95, 0], 0.018, 0.32, GOLD, true);
  k.sphere(k.matte, [0, 1.15, 0], 0.085, MARIGOLD);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    k.sphere(k.matte, [Math.cos(a) * 0.08, 1.11, Math.sin(a) * 0.08], 0.055, i % 2 ? IVORY : '#f2c6b8', 1, true);
  }
}


/** Patio heater (about 2.3 m tall). Returns the height of the burner. */
export function heater(k: Kit, x: number, z: number): number {
  k.at(tr(x, 0, z));
  const steel = '#a3a8aa';
  k.box(k.steel, [0, 0.02, 0], [0.46, 0.04, 0.46], '#3b3d3e');
  k.cyl(k.steel, [0, 0.39, 0], 0.2, 0.7, steel);
  k.cyl(k.steel, [0, 0.755, 0], 0.21, 0.03, '#7d8285');
  k.cyl(k.steel, [0, 1.32, 0], 0.035, 1.15, steel, true);
  k.cone(k.steel, [0, 2.22, 0], 0.46, 0.14, '#c3c7c9');
  k.sphere(k.steel, [0, 2.3, 0], 0.05, steel, 1, true);
  return 2.0;
}

/** Evaporative air cooler with louvres, honeycomb pads and castors; the frame faces the room. */
export function cooler(k: Kit) {
  const m = k.matte;
  k.box(m, [0, 0.12, 0], [0.6, 0.08, 0.45], '#d0d0ca');
  k.box(m, [0, 0.66, 0], [0.64, 1.0, 0.48], '#f3f3ef');
  k.box(m, [0, 1.19, 0], [0.66, 0.06, 0.5], '#e2e2dc');
  k.box(m, [0, 1.12, -0.245], [0.3, 0.04, 0.02], '#2f5440');
  k.box(m, [0, 0.78, -0.243], [0.5, 0.52, 0.01], '#2b2f30');
  for (let i = 0; i < 6; i++) k.box(m, [0, 0.56 + i * 0.085, -0.255], [0.5, 0.022, 0.035], '#c1c4c0', 0, -0.4);
  for (const s of [-1, 1]) k.box(m, [s * 0.325, 0.64, 0.02], [0.02, 0.7, 0.36], '#d8c39a');
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) k.box(m, [sx * 0.24, 0.04, sz * 0.17], [0.03, 0.08, 0.08], '#222222');
}

/** Wedding stage with a mandap, couple's sofa, backdrop, garlands and steps; the frame faces the guests. */
export function stage(k: Kit, width: number, depth: number) {
  const m = k.matte;
  k.box(m, [0, 0.3, 0], [width, 0.6, depth], '#2f4a39');
  k.box(k.metal, [0, 0.605, 0], [width, 0.02, depth], GOLD);
  k.box(m, [0, 0.62, 0], [width - 0.12, 0.02, depth - 0.12], '#24412f');
  // flower border along the front edge
  for (let x = -width / 2 + 0.1; x <= width / 2 - 0.1; x += 0.16) k.sphere(m, [x, 0.52, -depth / 2 - 0.03], 0.055, Math.round(x * 6) % 2 ? MARIGOLD : IVORY, 1, true);
  // steps
  k.box(m, [0, 0.1, -depth / 2 - 0.55], [Math.min(2, width * 0.3), 0.2, 0.35], IVORY);
  k.box(m, [0, 0.3, -depth / 2 - 0.2], [Math.min(2, width * 0.3), 0.6, 0.35], IVORY);
  // mandap
  const mw = Math.min(width - 0.5, 3.4) / 2;
  const md = depth / 2 - 0.22;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const px = sx * mw;
      const pz = sz * md;
      k.box(k.metal, [px, 0.68, pz], [0.24, 0.12, 0.24], GOLD);
      k.cyl(m, [px, 1.9, pz], 0.075, 2.5, IVORY);
      for (const y of [0.85, 1.9, 3.05]) k.cyl(k.metal, [px, y, pz], 0.095, 0.06, GOLD, true);
      k.box(m, [px + sx * 0.06, 2.0, pz], [0.04, 2.0, 0.32], '#f2d9cf'); // tied drape
    }
  for (const sz of [-1, 1]) k.box(k.metal, [0, 3.15, sz * md], [mw * 2 + 0.16, 0.1, 0.1], GOLD);
  for (const sx of [-1, 1]) k.box(k.metal, [sx * mw, 3.15, 0], [0.1, 0.1, md * 2 + 0.16], GOLD);
  k.cone(m, [0, 3.55, 0], Math.hypot(mw, md) + 0.15, 0.7, '#f5ecd7', Math.PI / 4, true);
  k.sphere(k.metal, [0, 3.95, 0], 0.08, GOLD);
  // garlands: an arc across the front and hanging strands
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    const x = -mw + t * mw * 2;
    k.sphere(m, [x, 3.0 - Math.sin(t * Math.PI) * 0.45, -md], 0.045, i % 2 ? MARIGOLD : IVORY, 1, true);
  }
  for (let x = -mw + 0.25; x < mw - 0.1; x += 0.3)
    for (let j = 0; j < 9; j++) k.sphere(m, [x, 3.05 - j * 0.08, md - 0.05], 0.035, j % 3 === 2 ? '#c2443c' : MARIGOLD, 1, true);
  // couple's sofa
  const sz = Math.min(md - 0.35, 0.2);
  k.box(m, [0, 0.82, sz], [1.5, 0.38, 0.62], '#7d2e3e');
  k.box(m, [0, 1.22, sz + 0.26], [1.5, 0.5, 0.14], '#7d2e3e');
  for (const s of [-1, 1]) k.box(m, [s * 0.75, 1.0, sz], [0.14, 0.42, 0.62], '#6b2635');
  k.box(k.metal, [0, 1.49, sz + 0.27], [1.56, 0.05, 0.16], GOLD);
  // backdrop
  const bw = Math.min(width * 0.85, 6);
  k.box(m, [0, 1.85, depth / 2 - 0.05], [bw, 2.5, 0.06], '#f5ecd7');
  k.box(k.metal, [0, 3.12, depth / 2 - 0.05], [bw + 0.1, 0.08, 0.08], GOLD);
  for (const s of [-1, 1]) k.box(k.metal, [s * (bw / 2 + 0.02), 1.85, depth / 2 - 0.05], [0.08, 2.5, 0.08], GOLD);
  const ring = new THREE.TorusGeometry(0.42, 0.04, 8, 32);
  for (const s of [-1, 0, 1]) k.torus(k.metal, [s * bw * 0.32, 2.15, depth / 2 - 0.1], ring, GOLD);
  // potted plants at the front corners
  for (const s of [-1, 1]) plant(k, s * (width / 2 + 0.4), -depth / 2 + 0.1);
}

export function plant(k: Kit, x: number, z: number) {
  k.cyl(k.matte, [x, 0.22, z], 0.2, 0.44, '#b5653d');
  k.sphere(k.matte, [x, 0.75, z], 0.32, '#4f7a4a');
  k.sphere(k.matte, [x + 0.15, 0.95, z - 0.05], 0.22, '#5d8a56');
  k.sphere(k.matte, [x - 0.12, 1.0, z + 0.08], 0.2, '#466e42');
}

/** Buffet counter with chafing dishes; the frame faces the guests, length along X. */
export function buffet(k: Kit, length: number, depth: number) {
  const d = Math.min(depth, 0.8);
  k.box(k.matte, [0, 0.375, 0], [length, 0.75, d], '#fbf7ee');
  k.box(k.matte, [0, 0.36, -d / 2 - 0.006], [length, 0.7, 0.01], '#e8dcc8');
  k.box(k.metal, [0, 0.72, -d / 2 - 0.012], [length + 0.02, 0.07, 0.012], GOLD);
  const n = Math.max(1, Math.floor((length - 0.4) / 0.75));
  for (let i = 0; i < n; i++) {
    const x = -((n - 1) * 0.75) / 2 + i * 0.75;
    k.box(k.steel, [x, 0.8, 0], [0.5, 0.09, 0.32], '#9ea4a6');
    k.hemi(k.steel, [x, 0.845, 0], [0.24, 0.13, 0.16], '#c9cdcf');
    k.sphere(k.steel, [x, 0.99, 0], 0.025, '#7d8285', 1, true);
  }
}

/** Entrance arch with a marigold garland; the frame faces into the room, width along X. */
export function entrance(k: Kit, width: number) {
  const w = Math.min(width, 4);
  for (const s of [-1, 1]) {
    k.cyl(k.matte, [s * w / 2, 1.3, 0], 0.11, 2.6, IVORY);
    for (const y of [0.1, 1.3, 2.55]) k.cyl(k.metal, [s * w / 2, y, 0], 0.14, 0.08, GOLD, true);
    plant(k, s * (w / 2 + 0.55), -0.4);
  }
  const arc = new THREE.TorusGeometry(w / 2, 0.08, 8, 40, Math.PI);
  k.torus(k.metal, [0, 2.6, 0], arc, GOLD, 0, 0, 0.42);
  for (let i = 0; i <= 36; i++) {
    const a = (i / 36) * Math.PI;
    k.sphere(k.matte, [Math.cos(a) * (w / 2), 2.6 + Math.sin(a) * (w / 2) * 0.42 - 0.12, -0.08], 0.06, i % 2 ? MARIGOLD : IVORY, 1, true);
  }
  k.box(k.matte, [0, 0.008, -1.6], [Math.min(1.6, w * 0.45), 0.016, 3.2], '#7d2e3e');
}

/** Ramp walkway with handrails; length along Z. */
export function ramp(k: Kit, width: number, length: number) {
  k.box(k.matte, [0, 0.04, 0], [width, 0.08, length], '#cfd3e3');
  const steel = '#a3a8aa';
  for (const s of [-1, 1]) {
    const x = s * (width / 2 + 0.02);
    for (let z = -length / 2; z <= length / 2 + 0.01; z += Math.max(0.8, length / Math.ceil(length / 1.2))) k.cyl(k.steel, [x, 0.5, z], 0.02, 0.9, steel, true);
    k.limb(k.steel, [x, 0.92, -length / 2], [x, 0.92, length / 2], 0.022, steel);
  }
}

/** Round column with base and capital. */
export function column(k: Kit, r: number, h: number) {
  k.box(k.matte, [0, 0.1, 0], [r * 2.4, 0.2, r * 2.4], '#e8dfcd');
  k.cyl(k.matte, [0, h / 2, 0], r, h, IVORY);
  k.cyl(k.metal, [0, 1.2, 0], r * 1.06, 0.06, GOLD, true);
  k.box(k.matte, [0, h - 0.1, 0], [r * 2.4, 0.2, r * 2.4], '#e8dfcd');
}
