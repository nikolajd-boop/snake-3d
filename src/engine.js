// A twin-turbo DOHC V8 built from code, with every part group able to move apart.
// Geometry is written in millimetres and the root is scaled to metres.
// The crankshaft lies on the Z axis with the front of the engine at +Z; Y is up.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2, RAD = Math.PI / 180;
const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);

// ---------- Dimensions ----------
const BORE = 44, THROW = 43, ROD = 150, PITCH = 104, DECK = 225; // BORE is a radius
const PAIR_Z = [156, 52, -52, -156];        // centre of each crankpin
const MAIN_Z = [208, 104, 0, -104, -208];   // main bearings
const PIN_ANGLE = [0, 270, 90, 180];        // cross-plane crank
const HALF = 212;                           // half length of block and heads
const TILT = 14 * RAD, SEAT_X = 19, SEAT_Y = 232, STEM = 105, CAM_R = 19, LIFT = 8, CAM_HALF = 70 * RAD;
const CAM_X = SEAT_X + (STEM + CAM_R) * Math.sin(TILT), CAM_Y = SEAT_Y + (STEM + CAM_R) * Math.cos(TILT);

// Odd cylinders sit on the +X bank. This gives the firing order 1-8-7-2-6-5-4-3.
const FIRE = { 1: -45, 8: 45, 7: 135, 2: 225, 6: 315, 5: 405, 4: 495, 3: 585 };
const CYL = [1, 2, 3, 4, 5, 6, 7, 8].map(n => {
  const s = n % 2 ? 1 : -1, pair = (n - 1) >> 1;
  return { n, s, pair, z: PAIR_Z[pair] + s * 11, fire: FIRE[n] };
});

// ---------- Geometry helpers ----------
function rod(a, b, r1, r2 = r1, seg = 20) {
  const g = new THREE.CylinderGeometry(r2, r1, a.distanceTo(b), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1), b.clone().sub(a).normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
const disc = (x, y, r, z0, z1, seg = 32) => rod(V(x, y, z0), V(x, y, z1), r, r, seg);
const box = (x0, x1, y0, y1, z0, z1) =>
  new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
const latheY = (pts, seg = 32) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), seg);
const latheZ = (pts, seg = 48) => latheY(pts, seg).rotateX(Math.PI / 2);

function outline(pts, r = 0, T = THREE.Shape) {
  const s = new T(), n = pts.length;
  pts.forEach((p, i) => {
    const c = new THREE.Vector2(...p), a = new THREE.Vector2(...pts[(i + n - 1) % n]), b = new THREE.Vector2(...pts[(i + 1) % n]);
    const k = Array.isArray(r) ? r[i] : r;
    const p0 = c.clone().add(a.sub(c).clampLength(0, Math.min(k, a.length() / 2)));
    const p1 = c.clone().add(b.sub(c).clampLength(0, Math.min(k, b.length() / 2)));
    if (i) s.lineTo(p0.x, p0.y); else s.moveTo(p0.x, p0.y);
    // Four short sides per rounded corner keep the triangle count down.
    if (k) for (const t of [0.25, 0.5, 0.75, 1]) {
      const m = 1 - t;
      s.lineTo(m * m * p0.x + 2 * m * t * c.x + t * t * p1.x, m * m * p0.y + 2 * m * t * c.y + t * t * p1.y);
    }
  });
  s.closePath();
  return s;
}
const circle = (x, y, r) => new THREE.Path().absarc(x, y, r, 0, TAU, true);
const holes = (shape, ...h) => { shape.holes.push(...h); return shape; };
function extrude(shape, z0, z1, bevel = 1.5, seg = 20) {
  const b = Math.min(bevel, (z1 - z0) / 3);
  return new THREE.ExtrudeGeometry(shape, {
    depth: z1 - z0 - 2 * b, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: 1, curveSegments: seg,
  }).translate(0, 0, z0 + b);
}
// Extrude upwards; the shape is drawn in (x, -z).
const extrudeY = (shape, y0, y1, bevel, seg) => extrude(shape, y0, y1, bevel, seg).rotateX(-Math.PI / 2);

// Tube along a curve; r may be a function of position 0..1.
function tube(pts, r, { seg = 40, radial = 16, caps = true } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const g = new THREE.TubeGeometry(curve, seg, 1, radial);
  const P = g.attributes.position, N = g.attributes.normal, f = typeof r === 'function' ? r : () => r;
  for (let i = 0; i <= seg; i++) for (let j = 0; j <= radial; j++) {
    const k = i * (radial + 1) + j, d = f(i / seg) - 1;
    P.setXYZ(k, P.getX(k) + N.getX(k) * d, P.getY(k) + N.getY(k) * d, P.getZ(k) + N.getZ(k) * d);
  }
  if (!caps) return g;
  const end = (t, sgn) => {
    const c = curve.getPointAt(t), d = curve.getTangentAt(t).multiplyScalar(sgn);
    return rod(c.clone().addScaledVector(d, -1), c.clone().addScaledVector(d, 0.2), f(t), f(t), radial);
  };
  return join([g, end(0, -1), end(1, 1)]);
}
function clean(g) {
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  g.clearGroups();
  return g;
}
const join = gs => mergeGeometries(gs.map(clean));

const bolt = (x, y, z, r = 5, dir = 1) => join([disc(x, y, r, z, z + dir * r * 0.9, 6), disc(x, y, r * 1.35, z, z + dir * 1.4, 10)]);
const boltY = (x, y, z, r = 5) => bolt(0, 0, 0, r).rotateX(-Math.PI / 2).translate(x, y, z);

// Bank frame: local Y runs up the bore, local x * s points to the exhaust side.
const bankAngle = s => -s * Math.PI / 4;
const toBank = (g, s) => g.rotateZ(bankAngle(s));
const bankVec = (s, along, out = 0, z = 0) => V(s * out, along, z).applyAxisAngle(V(0, 0, 1), bankAngle(s));
const bankPt = (s, x, y, z = 0) => V(s * x, y, z).applyAxisAngle(V(0, 0, 1), bankAngle(s));

// ---------- Loops round pulleys (clockwise seen from the front) ----------
function loop(circles) {
  const cx = circles.reduce((a, c) => a + c.x, 0) / circles.length, cy = circles.reduce((a, c) => a + c.y, 0) / circles.length;
  const cs = [...circles].sort((a, b) => Math.atan2(b.y - cy, b.x - cx) - Math.atan2(a.y - cy, a.x - cx));
  const runs = cs.map((c, i) => {
    const n = cs[(i + 1) % cs.length], d = Math.hypot(n.x - c.x, n.y - c.y);
    const a = Math.atan2(n.y - c.y, n.x - c.x) + Math.acos((c.r - n.r) / d);
    return { a, len: Math.sqrt(d * d - (c.r - n.r) ** 2), c, n };
  });
  const segs = [];
  let s = 0;
  runs.forEach((run, i) => {
    segs.push({ at: s, ...run });
    s += run.len;
    const sweep = (((run.a - runs[(i + 1) % runs.length].a) % TAU) + TAU) % TAU;
    segs.push({ at: s, arc: run.n, a: run.a, len: sweep * run.n.r });
    s += sweep * run.n.r;
  });
  const on = (c, a) => V(c.x + Math.cos(a) * c.r, c.y + Math.sin(a) * c.r);
  return {
    length: s, segs,
    point(t) {
      t = ((t % s) + s) % s;
      const g = segs.findLast(q => q.at <= t), u = t - g.at;
      return g.arc ? on(g.arc, g.a - u / g.arc.r) : on(g.c, g.a).lerp(on(g.n, g.a), u / g.len);
    },
    // Angle at which a link pin sits on pulley c when the loop offset is zero.
    phase(c) { const g = segs.find(q => q.arc === c); return g.a + g.at / c.r; },
  };
}
function sprocketShape(teeth, r, phase, hole) {
  const pts = [], st = TAU / teeth;
  for (let i = 0; i < teeth; i++) for (const [f, d] of [[-0.14, -2.6], [0.14, -2.6], [0.4, 1.8], [0.6, 1.8]]) {
    const a = phase + (i + f) * st;
    pts.push([Math.cos(a) * (r + d), Math.sin(a) * (r + d)]);
  }
  return holes(outline(pts), circle(0, 0, hole));
}

// ---------- Kinematics ----------
const lift = x => { // x = cam angle from peak, radians
  x = Math.abs(((x + Math.PI) % TAU + TAU) % TAU - Math.PI);
  return x < CAM_HALF ? (LIFT / 2) * (1 + Math.cos((Math.PI * x) / CAM_HALF)) : 0;
};
// Cam outline that keeps a flat tappet in exact contact.
function lobeShape(peak) {
  const pts = [];
  for (let i = 0; i < 72; i++) {
    const x = (i / 72) * TAU - Math.PI, e = 1e-3;
    const h = CAM_R + lift(x), dh = (lift(x + e) - lift(x - e)) / (2 * e), a = peak + x;
    pts.push([h * Math.cos(a) - dh * Math.sin(a), h * Math.sin(a) + dh * Math.cos(a)]);
  }
  return outline(pts);
}

// ---------- Part catalogue: name, count, description, and when it leaves during disassembly ----------
export const PARTS = {
  belt: ['Kilerem', 1, 'Trækker vandpumpe, generator og klimakompressor fra krumtappen.', 0],
  chargepipes: ['Ladeluftrør', 2, 'Fører den komprimerede luft fra turboerne til gasspjældet.', 0],
  turbo: ['Turboladere', 2, 'Udstødningsgassen driver en turbine, som presser mere luft ind i cylindrene.', 0.06],
  pump: ['Vandpumpe', 1, 'Holder kølevæsken i omløb gennem blok og topstykker.', 0.06],
  alternator: ['Generator', 1, 'Laver strøm til tænding, elektronik og batteri.', 0.06],
  compressor: ['Klimakompressor', 1, 'Komprimerer kølemidlet til bilens klimaanlæg.', 0.06],
  headers: ['Udstødningsmanifolder', 2, 'Samler udstødningen fra fire cylindre og leder den til turboen.', 0.12],
  throttle: ['Gasspjæld', 1, 'Regulerer, hvor meget luft motoren får.', 0.1],
  intake: ['Indsugningsmanifold', 1, 'Fordeler luften til de otte cylindre gennem lige lange rør.', 0.16],
  pulley: ['Krumtapremskive', 1, 'Driver kileremmen og dæmper svingninger i krumtappen.', 0.14],
  coils: ['Tændspoler', 8, 'Laver batteriets 12 volt om til den højspænding, tændrørene kræver.', 0.16],
  plugs: ['Tændrør', 8, 'Antænder blandingen. Tændingsrækkefølgen er 1-8-7-2-6-5-4-3.', 0.22],
  covers: ['Ventildæksler', 2, 'Lukker topstykket og holder olien inde omkring knastakslerne.', 0.24],
  frontcover: ['Kædedæksel', 1, 'Beskytter styrekæderne foran på motoren.', 0.24],
  chains: ['Styrekæder', 2, 'Kobler krumtap og knastaksler sammen, så ventilerne åbner på det rigtige tidspunkt.', 0.32],
  camcaps: ['Knastaksellejer', 20, 'Spænder de fire knastaksler fast i topstykkerne.', 0.32],
  cams: ['Knastaksler', 4, 'Knasterne trykker ventilerne ned. De drejer med halv fart af krumtappen.', 0.36],
  springs: ['Ventilfjedre og løftere', 32, 'Fjedrene lukker ventilerne, når knasten slipper løfteren.', 0.4],
  heads: ['Topstykker', 2, 'Danner toppen af forbrændingskamrene og rummer kanaler og ventiler.', 0.42],
  valves: ['Ventiler', 32, 'To til indsugning og to til udstødning i hver cylinder.', 0.42],
  gaskets: ['Toppakninger', 2, 'Tætner mellem blok og topstykke mod gas, olie og kølevæske.', 0.48],
  pistons: ['Stempler', 8, 'Presses ned af forbrændingen. Tre ringe tætner mod cylindervæggen.', 0.54],
  rods: ['Plejlstænger', 8, 'Forbinder stemplerne med krumtappen. To stænger deler hver krumtapsøle.', 0.54],
  filter: ['Oliefilter', 1, 'Renser motorolien for partikler.', 0.12],
  pan: ['Bundkar', 1, 'Olien samler sig her, inden den suges op og pumpes rundt.', 0.28],
  pickup: ['Oliesugerør', 1, 'Suger olie op fra bundkarret gennem en si.', 0.38],
  clutch: ['Kobling', 1, 'Forbinder motoren med gearkassen og kan slippe forbindelsen.', 0.1],
  flywheel: ['Svinghjul', 1, 'Udjævner krumtappens rotation. Startmotoren griber i tandkransen.', 0.24],
  caps: ['Hovedlejer', 5, 'Holder krumtappen fast i blokken.', 0.46],
  crank: ['Krumtapaksel', 1, 'Laver stemplernes bevægelse op og ned om til rotation.', 0.54],
  block: ['Motorblok', 1, 'Motorens bærende støbning med otte cylindre i to rækker i 90 grader.', 1],
};
const LEAVE = 0.44; // share of the slider each part uses to travel

/**
 * Build the engine.
 * @param {object} [o]
 * @param {boolean} [o.bakeChains] static chain meshes instead of moving links (used for GLB export)
 * @returns {THREE.Group} with userData.run(crankRadians), userData.explode(0..1), userData.parts and userData.movers
 */
export function createEngine({ bakeChains = false } = {}) {
  const mat = (name, color, roughness, metalness) => new THREE.MeshStandardMaterial({ name, color, roughness, metalness });
  const M = {
    alu: mat('Cast aluminium', 0xb4b8ba, 0.55, 0.65),
    iron: mat('Cast iron', 0x585d62, 0.6, 0.6),
    steel: mat('Machined steel', 0xd6d9dc, 0.24, 1),
    dark: mat('Dark steel', 0x55585c, 0.38, 1),
    red: mat('Red crackle paint', 0xd63420, 0.5, 0.1),
    black: mat('Black', 0x1b1c1e, 0.6, 0.2),
    rubber: mat('Rubber', 0x141416, 0.9, 0),
    copper: mat('Copper', 0xc87545, 0.35, 1),
    hot: mat('Heat-tinted steel', 0xa9805c, 0.36, 0.95),
    ceramic: mat('Ceramic', 0xf5f2ea, 0.3, 0),
    spring: mat('Spring steel', 0x4f86c6, 0.35, 0.6),
    gold: mat('Bronze', 0xc9a04a, 0.35, 0.9),
    hole: mat('Port', 0x0c0c0d, 1, 0),
  };

  const root = new THREE.Group();
  root.name = 'Engine';
  root.scale.setScalar(0.001);
  const parts = {}, movers = [];
  for (const key in PARTS) {
    const [name, count, text, start] = PARTS[key];
    parts[key] = { key, name, count, text, start, groups: [] };
  }
  const group = (parent, name) => { const g = new THREE.Group(); g.name = name; parent.add(g); return g; };
  // One group that travels by `move` when the engine comes apart.
  const part = (key, move = V(0, 0, 0)) => {
    const p = parts[key], g = group(root, key + (p.groups.length ? '_' + (p.groups.length + 1) : ''));
    p.groups.push({ node: g, move });
    g.userData.part = key;
    return g;
  };
  const mesh = (parent, material, geo) => {
    const m = new THREE.Mesh(Array.isArray(geo) ? join(geo) : geo.index && !geo.attributes.uv ? geo : clean(geo), M[material]);
    m.name = `${parent.name}_${material}`;
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const mover = (parent, name, update) => { const g = group(parent, name); movers.push({ node: g, update }); return g; };
  const spin = (parent, name, x, y, ratio) => {
    const g = mover(parent, name, (n, phi) => { n.rotation.z = -phi * ratio; });
    g.position.set(x, y, 0);
    return g;
  };

  // ===== Block =====
  {
    const g = part('block'), alu = [], steel = [], liner = [];
    for (const s of [1, -1]) {
      const cyls = CYL.filter(c => c.s === s);
      const slab = holes(outline([[-68, -HALF], [68, -HALF], [68, HALF], [-68, HALF]], 14), ...cyls.map(c => circle(0, -c.z, BORE + 3)));
      alu.push(toBank(extrudeY(slab, 97, DECK, 2, 28), s));
      for (const c of cyls) {
        liner.push(toBank(extrudeY(holes(new THREE.Shape().absarc(0, 0, BORE + 3, 0, TAU), circle(0, 0, BORE)), 95, DECK + 0.4, 0, 32).translate(0, 0, c.z), s));
        steel.push(toBank(rod(V(s * 67, 158, c.z), V(s * 70.5, 158, c.z), 17, 17, 28), s)); // core plugs
      }
      for (const z of MAIN_Z) alu.push(toBank(box(s > 0 ? 66 : -76, s > 0 ? 76 : -66, 104, 216, z * 0.97 - 5, z * 0.97 + 5), s));
      for (const y of [120, 196]) alu.push(toBank(box(s > 0 ? 66 : -73, s > 0 ? 73 : -66, y - 4, y + 4, -HALF + 8, HALF - 8), s));
      // Crankcase skirt, pan rail and engine mount
      alu.push(extrude(outline([[s * 94, -76], [s * 110, -76], [s * 121, 24], [s * 112, 38], [s * 97, 30]], 4), -HALF, HALF));
      alu.push(box(Math.min(s * 92, s * 122), Math.max(s * 92, s * 122), -76, -66, -HALF, HALF));
      alu.push(box(Math.min(s * 105, s * 134), Math.max(s * 105, s * 134), -48, 4, -30, 50));
      for (const z of [-18, 38]) steel.push(rod(V(s * 133, -22, z), V(s * 140, -22, z), 8, 8, 6));
    }
    alu.push(box(-46, 46, 106, 120, -HALF, HALF)); // valley floor
    for (let i = -3; i <= 3; i++) alu.push(box(-40, 40, 118, 127, i * 56 - 4, i * 56 + 4));
    const bulk = outline([[-112, -40], [-50, -40], [-50, 0], [-31, 0], [-22, 22], [0, 31], [22, 22], [31, 0], [50, 0], [50, -40], [112, -40], [108, 22], [92, 20], [34, 78], [26, 108], [-26, 108], [-34, 78], [-92, 20], [-108, 22]], 3);
    for (const z of MAIN_Z) alu.push(extrude(bulk, z - (Math.abs(z) > 200 ? 4 : 9), z + (Math.abs(z) > 200 ? 4 : 9)));
    mesh(g, 'alu', alu); mesh(g, 'steel', steel); mesh(g, 'dark', liner);
  }

  // ===== Crankshaft =====
  {
    const g = spin(part('crank', V(0, -250, 0)), 'crank_spin', 0, 0, 1), st = [], dk = [];
    for (const z of MAIN_Z) st.push(disc(0, 0, 30, z - 17, z + 17, 40));
    PAIR_Z.forEach((z, i) => {
      const a = PIN_ANGLE[i] * RAD, web = new THREE.Shape();
      web.absarc(THROW, 0, 31, -1.25, 1.25);
      web.absarc(0, 0, 73, Math.PI - 1.15, Math.PI + 1.15);
      st.push(disc(Math.cos(a) * THROW, Math.sin(a) * THROW, 24, z - 24, z + 24, 40));
      for (const d of [-1, 1]) st.push(extrude(web, -7, 7, 2).rotateZ(a).translate(0, 0, z + d * 30));
    });
    st.push(disc(0, 0, 20, 208, 318), disc(0, 0, 40, -236, -222, 40));
    mesh(g, 'steel', st);
    parts.crank.extra = { g, dk };
  }

  // ===== Main bearing caps =====
  {
    const g = part('caps', V(0, -390, 0)), dk = [], st = [], br = [];
    const cap = outline([[-48, -1], [-31, -1], [-22, -22], [0, -31], [22, -22], [31, -1], [48, -1], [48, -34], [32, -50], [-32, -50], [-48, -34]], 3);
    const ring = new THREE.Shape(); ring.absarc(0, 0, 32.5, Math.PI, TAU); ring.absarc(0, 0, 30.3, TAU, Math.PI, true);
    for (const z of MAIN_Z) {
      const w = Math.abs(z) > 200 ? 7 : 11;
      dk.push(extrude(cap, z - w, z + w, 2));
      br.push(extrude(ring, z - w + 1, z + w - 1, 0));
      for (const x of [-40, 40]) st.push(boltY(0, 0, 0, 6).rotateX(Math.PI).translate(x, -40, z));
    }
    mesh(g, 'dark', dk); mesh(g, 'steel', st); mesh(g, 'gold', br);
  }

  // ===== Pistons and connecting rods =====
  {
    const L = BORE - 0.6, groove = y => [[L, y - 1.3], [L - 3, y - 1.3], [L - 3, y + 1.3], [L, y + 1.3]];
    const crown = join([
      latheY([[L - 5, -22], [L, -22], ...groove(8), ...groove(15), ...groove(22), [L, 29], [L - 1.5, 30.5], [30, 30.5], [24, 27.5], [0, 26.5]], 56),
      latheY([[0, 14], [30, 14], [L - 5, 4], [L - 5, -22]], 56),
      ...[-1, 1].map(d => rod(V(0, 0, d * 16), V(0, 0, d * 36), 17, 17, 28)),
    ]);
    const rings = join([8, 15, 22].map(y => latheY([[L - 3, y - 1], [L + 0.5, y - 1], [L + 0.5, y + 1], [L - 3, y + 1]], 56)));
    const wrist = clean(disc(0, 0, 11, -37, 37));
    const beam = outline([[-13, 26], [13, 26], [8.5, 140], [-8.5, 140]]);
    const ringShape = (y, R, r) => holes(new THREE.Shape().absarc(0, y, R, 0, TAU), circle(0, y, r));
    const rodGeo = join([
      extrude(ringShape(0, 34, 25.5), -10, 10, 1.5, 32), extrude(ringShape(ROD, 17, 11.2), -10, 10, 1.5, 24), extrude(beam, -3, 3, 0.8),
      extrude(outline([[-17, 26], [-10, 26], [-7, 138], [-11, 138]]), -8, 8), extrude(outline([[17, 26], [11, 138], [7, 138], [10, 26]]), -8, 8),
      ...[-1, 1].map(d => box(d * 33 - 6, d * 33 + 6, -20, 16, -8, 8)),
    ]);
    const rodBolts = join([-1, 1].flatMap(d => [boltY(0, 0, 0, 5).translate(d * 33, 16, 0), boltY(0, 0, 0, 5).rotateX(Math.PI).translate(d * 33, -20, 0)]));
    const shell = clean(extrude(ringShape(0, 25.6, 24.2), -9.5, 9.5, 0, 32));
    for (const s of [1, -1]) {
      const pg = part('pistons', bankVec(s, 270)), rg = part('rods', bankVec(s, 130));
      for (const c of CYL.filter(q => q.s === s)) {
        const beta = Math.PI / 2 - s * Math.PI / 4;
        const pin = phi => { const d = PIN_ANGLE[c.pair] * RAD - phi - beta; return [THROW * Math.cos(d), -THROW * Math.sin(d)]; };
        const pf = group(pg, `piston_frame_${c.n}`), rf = group(rg, `rod_frame_${c.n}`);
        pf.rotation.z = rf.rotation.z = bankAngle(s);
        const p = mover(pf, `piston_${c.n}`, (n, phi) => { const [y, x] = pin(phi); n.position.set(0, y + Math.sqrt(ROD * ROD - x * x), c.z); });
        mesh(p, 'alu', crown); mesh(p, 'dark', rings); mesh(p, 'steel', wrist);
        const r = mover(rf, `rod_${c.n}`, (n, phi) => { const [y, x] = pin(phi); n.position.set(x, y, c.z); n.rotation.z = Math.asin(x / ROD); });
        mesh(r, 'steel', rodGeo); mesh(r, 'dark', rodBolts); mesh(r, 'gold', shell);
      }
    }
  }

  // ===== Heads, valves, cams, covers (per bank) =====
  const valveGeo = R => clean(latheY([[0, 0], [R - 1, 0], [R, 1], [R, 2.5], [R - 5, 6], [6, 13], [3.2, 24], [3.2, STEM - 3], [0, STEM - 3]], 28));
  const inlet = valveGeo(17), outlet = valveGeo(14.5);
  const bucket = clean(latheY([[14, STEM - 20], [15.5, STEM - 20], [15.5, STEM - 1], [14.5, STEM], [0, STEM]], 28));
  const coil = [];
  for (let i = 0; i <= 66; i++) { const a = (i / 66) * TAU * 5.5; coil.push(V(Math.cos(a) * 11, 1.5 + (i / 66) * 28, Math.sin(a) * 11)); }
  const springGeo = clean(tube(coil, 1.7, { seg: 88, radial: 5, caps: false }));
  const camPos = (s, exhaust) => bankPt(s, exhaust ? CAM_X : -CAM_X, CAM_Y);

  // Timing chains: solve the pitch so a whole number of links fits.
  const chainFor = s => {
    const make = p => {
      const k = { x: 0, y: 0, r: (18 * p) / TAU }, e = camPos(s, true), i = camPos(s, false), R = (36 * p) / TAU;
      const ex = { x: e.x, y: e.y, r: R }, inn = { x: i.x, y: i.y, r: R };
      return { p, k, ex, inn, loop: loop([k, ex, inn]) };
    };
    const n = 2 * Math.round(make(8).loop.length / 16);
    let lo = 7, hi = 9;
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (make(m).loop.length > n * m) lo = m; else hi = m; }
    return { ...make(lo), n, z: s > 0 ? 234 : 248 };
  };
  const chainMeshes = [];

  for (const s of [1, -1]) {
    const cyls = CYL.filter(c => c.s === s), B = gs => gs.map(g => toBank(g, s));
    const X = (a, b, ...r) => box(Math.min(s * a, s * b), Math.max(s * a, s * b), ...r);
    const towers = [...cyls.map(c => c.z + 52), cyls[3].z - 52].map(z => THREE.MathUtils.clamp(z, -HALF + 9, HALF - 9));

    // Gasket
    const plate = r => holes(outline([[-86, -HALF], [86, -HALF], [86, HALF], [-86, HALF]], 12),
      ...cyls.map(c => circle(0, -c.z, r)), ...towers.flatMap(z => [circle(-68, -z, 6), circle(68, -z, 6)]));
    mesh(part('gaskets', bankVec(s, 350)), 'copper', B([extrudeY(plate(BORE + 1), DECK + 0.5, DECK + 2.5, 0.3, 28)]));

    // Head casting
    const hg = part('heads', bankVec(s, 520)), alu = [], st = [], hole = [];
    alu.push(extrudeY(plate(BORE - 0.5), DECK + 2.5, 241, 1, 28));
    alu.push(extrude(outline([[-86, 239], [86, 239], [104, 252], [104, 300], [-104, 300], [-104, 252]], 5), -HALF, HALF));
    for (const x of [-1, 1]) alu.push(box(x > 0 ? 97 : -105, x > 0 ? 105 : -97, 298, 332, -HALF, HALF));
    alu.push(box(-104, 104, 298, 330, -HALF, -HALF + 7));
    for (const z of towers) for (const x of [-1, 1]) {
      const half = outline([[-25, 299 - CAM_Y], [25, 299 - CAM_Y], [25, 0], [14, 0], [10, -10], [0, -14], [-10, -10], [-14, 0], [-25, 0]], 2);
      alu.push(extrude(half, z - 7, z + 7).translate(x * CAM_X, CAM_Y, 0));
    }
    for (const c of cyls) {
      alu.push(rod(V(0, 299, c.z), V(0, 338, c.z), 15, 15, 28));
      for (const [x, y, r] of [[1, 268, 21], [-1, 274, 23]]) {
        alu.push(X(x * 100, x * 111, y - 27, y + 24, c.z - 38, c.z + 38));
        hole.push(rod(V(s * x * 110, y, c.z), V(s * x * 111.6, y, c.z), r, r, 32));
        for (const d of [-31, 31]) st.push(rod(V(s * x * 110, y, c.z + d), V(s * x * 116, y, c.z + d), 5, 5, 6));
      }
    }
    mesh(hg, 'alu', B(alu)); mesh(hg, 'steel', B(st)); mesh(hg, 'hole', B(hole));

    // Valves, springs and tappets
    const vg = part('valves', bankVec(s, 420)), sg = part('springs', bankVec(s, 610));
    for (const c of cyls) for (const ex of [true, false]) for (const dz of [-19, 19]) {
      const side = ex ? s : -s, id = `${c.n}${ex ? 'E' : 'I'}${dz > 0 ? 1 : 2}`;
      const peak = (c.fire + (ex ? 250 : 470)) * RAD, at = phi => lift((phi - peak) / 2);
      const frame = (parent, name) => {
        const f = group(group(parent, name + '_bank'), name + '_axis');
        f.parent.rotation.z = bankAngle(s);
        f.position.set(side * SEAT_X, SEAT_Y, c.z + dz);
        f.rotation.z = -side * TILT;
        return f;
      };
      const v = mover(frame(vg, 'valve_frame_' + id), 'valve_' + id, (n, phi) => { n.position.y = -at(phi); });
      mesh(v, ex ? 'hot' : 'steel', ex ? outlet : inlet);
      const f = frame(sg, 'spring_frame_' + id);
      const sp = mover(f, 'spring_' + id, (n, phi) => { n.scale.y = 1 - at(phi) / 31; });
      sp.position.y = STEM - 34;
      mesh(sp, 'spring', springGeo);
      mesh(mover(f, 'tappet_' + id, (n, phi) => { n.position.y = -at(phi); }), 'steel', bucket);
    }

    // Camshafts, with their sprockets
    const ch = chainFor(s);
    const cg = part('cams', bankVec(s, 705)), kg = part('camcaps', bankVec(s, 765)), capA = [], capB = [];
    for (const ex of [true, false]) {
      const side = ex ? s : -s, p = camPos(s, ex);
      const cam = spin(cg, `cam_${s > 0 ? 'A' : 'B'}_${ex ? 'exhaust' : 'intake'}`, p.x, p.y, 0.5);
      const geo = [disc(0, 0, 12, -HALF, ch.z + 6, 28)];
      const down = Math.atan2(-Math.cos(TILT), -side * Math.sin(TILT)) + bankAngle(s);
      for (const c of cyls) for (const dz of [-19, 19])
        geo.push(extrude(lobeShape(down + ((c.fire + (ex ? 250 : 470)) * RAD) / 2), c.z + dz - 7, c.z + dz + 7, 1));
      mesh(cam, 'steel', geo);
      const wheel = ex ? ch.ex : ch.inn, face = sprocketShape(36, wheel.r, ch.loop.phase(wheel), 11);
      for (let i = 0; i < 6; i++) face.holes.push(circle(Math.cos(i * TAU / 6) * 26, Math.sin(i * TAU / 6) * 26, 7.5));
      mesh(cam, 'dark', [extrude(face, ch.z - 2, ch.z + 2, 0.4), disc(0, 0, 17, ch.z - 5, ch.z + 6), bolt(0, 0, ch.z + 6, 8)]);
      for (const z of towers) {
        const x = (ex ? s : -s) * CAM_X;
        capA.push(extrude(outline([[-25, 0.5], [-14, 0.5], [-10, 10], [0, 14], [10, 10], [14, 0.5], [25, 0.5], [25, 11], [14, 22], [-14, 22], [-25, 11]], 2), z - 7, z + 7).translate(x, CAM_Y, 0));
        for (const d of [-20, 20]) capB.push(boltY(x + d, CAM_Y + 13, z, 4));
      }
    }
    mesh(kg, 'alu', B(capA)); mesh(kg, 'dark', B(capB));

    // Valve cover
    const vc = part('covers', bankVec(s, 870)), red = [], cs = [], bl = [];
    const outer = [[-107, 333], [-107, 384], [-72, 415], [72, 415], [107, 384], [107, 333]];
    const inner = [[101, 333], [101, 381], [70, 409], [-70, 409], [-101, 381], [-101, 333]];
    red.push(extrude(outline([...outer, ...inner], [0, 14, 14, 14, 14, 0, 0, 10, 10, 10, 10, 0]), -HALF + 3, HALF - 3));
    red.push(extrude(outline(outer, [0, 14, 14, 14, 14, 0]), -HALF, -HALF + 6));
    for (const x of [-1, 1]) red.push(box(x > 0 ? 100 : -114, x > 0 ? 114 : -100, 333, 340, -HALF, HALF));
    for (const x of [-56, -44, 44, 56]) red.push(box(x - 2.5, x + 2.5, 412, 420, -HALF + 22, HALF - 22));
    for (const c of cyls) red.push(rod(V(0, 412, c.z), V(0, 419, c.z), 21, 20, 32));
    for (const z of towers) for (const x of [-110, 110]) cs.push(boltY(x, 340, z * 0.96, 4.5));
    if (s > 0) bl.push(rod(V(50, 414, -104), V(50, 436, -104), 20, 18, 12));
    mesh(vc, 'red', B(red)); mesh(vc, 'steel', B(cs)); if (bl.length) mesh(vc, 'black', B(bl));

    // Plugs and coils
    const pl = part('plugs', bankVec(s, 950)), ck = part('coils', bankVec(s, 1040)), a = [], b = [], d = [], e = [];
    for (const c of cyls) {
      const at = (y0, y1, r, r2 = r, n = 20) => rod(V(0, y0, c.z), V(0, y1, c.z), r, r2, n);
      a.push(at(238, 258, 6), at(258, 262, 10), at(262, 273, 10.5, 10.5, 6), at(313, 319, 3), at(233, 238, 1.4), box(-1.5, 7, 229, 231, c.z - 1.5, c.z + 1.5), box(5, 7, 230, 239, c.z - 1.5, c.z + 1.5));
      b.push(at(273, 313, 6.5, 5));
      d.push(at(304, 419, 10.5), at(419, 424, 19, 19, 28), box(-17, 17, 424, 446, c.z - 15, c.z + 15), X(15, 32, 427, 440, c.z - 8, c.z + 8));
      e.push(boltY(-s * 13, 446, c.z - 10, 3.6));
    }
    mesh(pl, 'steel', B(a)); mesh(pl, 'ceramic', B(b)); mesh(ck, 'black', B(d)); mesh(ck, 'steel', B(e));

    // Timing chain
    const tg = part('chains', V(0, 0, 250));
    const link = outer => {
      const sh = new THREE.Shape(); sh.absarc(ch.p, 0, 3.3, -Math.PI / 2, Math.PI / 2); sh.absarc(0, 0, 3.3, Math.PI / 2, Math.PI * 1.5);
      const z = outer ? 4.6 : 3.2;
      return join([-1, 1].map(q => extrude(sh, q * z - 0.7, q * z + 0.7, 0, 3)).concat([0, ch.p].map(x => disc(x, 0, outer ? 1.4 : 2.4, outer ? -5.8 : -2.6, outer ? 5.8 : 2.6, 8))));
    };
    const geos = [link(true), link(false)], m4 = new THREE.Matrix4();
    const place = (k, off) => {
      const p = ch.loop.point(k * ch.p + off), q = ch.loop.point((k + 1) * ch.p + off);
      return m4.makeRotationZ(Math.atan2(q.y - p.y, q.x - p.x)).setPosition(p.x, p.y, ch.z);
    };
    if (bakeChains) mesh(tg, 'dark', Array.from({ length: ch.n }, (_, k) => geos[k % 2].clone().applyMatrix4(place(k, 0))));
    else geos.forEach((geo, i) => {
      const im = new THREE.InstancedMesh(geo, i ? M.gold : M.dark, ch.n / 2);
      im.castShadow = true; im.frustumCulled = false;
      tg.add(im);
      chainMeshes.push(phi => { for (let j = 0; j < ch.n / 2; j++) im.setMatrixAt(j, place(j * 2 + i, phi * ch.k.r)); im.instanceMatrix.needsUpdate = true; });
    });
    parts.crank.extra.dk.push(extrude(sprocketShape(18, ch.k.r, ch.loop.phase(ch.k), 10), ch.z - 2, ch.z + 2, 0.4));

    // Exhaust manifold, turbo and charge pipe
    const T = V(s * 322, -48, -40), eg = part('headers', bankVec(s, 520, 230)), hot = [], fl = [];
    for (const c of cyls) {
      const p = bankPt(s, 111, 268, c.z), out = bankVec(s, 0, 1);
      hot.push(tube([p, p.clone().addScaledVector(out, 32), V(s * 338, 62, c.z * 0.72 + T.z * 0.28), V(s * 341, 36, c.z * 0.25 + T.z * 0.75), V(s * 338, 14, T.z + c.z * 0.05)], 16.5, { seg: 36 }));
      fl.push(toBank(extrude(outline([[-37, -22], [37, -22], [37, 22], [-37, 22]], 12), 0, 7).rotateY(s * Math.PI / 2).translate(s * 111.5, 268, c.z), s));
    }
    fl.push(rod(V(s * 338, 18, T.z), V(s * 338, 6, T.z), 27, 27, 28));
    mesh(eg, 'hot', hot); mesh(eg, 'dark', fl);

    const ug = part('turbo', V(s * 520, 30, -60));
    const volute = (z, R) => {
      const pts = [];
      for (let i = 0; i <= 30; i++) { const q = (i / 30) * TAU * 0.96; pts.push(V(T.x + s * Math.cos(q) * R, T.y - Math.sin(q) * R, z)); }
      pts.reverse();
      return pts;
    };
    mesh(ug, 'iron', [tube([...volute(T.z, 38), V(T.x + s * 40, T.y + 14, T.z), V(T.x + s * 18, T.y + 52, T.z)], u => 9 + 13 * u, { seg: 90 }),
      latheZ([[24, -30], [32, -30], [32, -26], [40, -14], [40, 16], [20, 20]]).translate(T.x, T.y, T.z),
      disc(T.x, T.y, 27, T.z + 16, T.z + 58)]);
    mesh(ug, 'alu', [tube([...volute(T.z + 78, 40), V(T.x + s * 43, T.y + 18, T.z + 78), V(T.x + s * 45, T.y + 70, T.z + 78)], u => 9 + 13 * u, { seg: 90 }),
      latheZ([[42, -18], [42, 14], [34, 24], [34, 44], [28, 44], [27, 20]]).translate(T.x, T.y, T.z + 78), disc(T.x, T.y, 46, T.z + 54, T.z + 62)]);
    mesh(ug, 'steel', [T.z - 24, T.z + 57].flatMap(z => Array.from({ length: 8 }, (_, i) => bolt(T.x + Math.cos(i * TAU / 8) * (z < T.z ? 28 : 41), T.y + Math.sin(i * TAU / 8) * (z < T.z ? 28 : 41), z, 3, z < T.z ? -1 : 1))));
    const rotor = spin(ug, `turbo_rotor_${s > 0 ? 'A' : 'B'}`, T.x, T.y, 6), blades = [disc(0, 0, 5, T.z - 28, T.z + 112), latheZ([[24, T.z + 80], [9, T.z + 92], [6, T.z + 112]])];
    for (let i = 0; i < 10; i++) for (const [z0, z1, tw] of [[T.z + 82, T.z + 110, 0.5], [T.z - 28, T.z + 6, -0.5]])
      blades.push(new THREE.BoxGeometry(20, 1.4, z1 - z0).rotateX(tw).translate(15, 0, (z0 + z1) / 2).rotateZ(i * TAU / 10));
    mesh(rotor, 'steel', blades);

    const pg = part('chargepipes', V(s * 210, 330, 520));
    const path = [V(T.x + s * 45, T.y + 74, T.z + 78), V(s * 392, 95, 110), V(s * 425, 190, 215), V(s * 370, 320, 296), V(s * 240, 400, 322), V(s * 110, 408, 326), V(s * 26, 392, 318)];
    mesh(pg, 'steel', tube(path, 21, { seg: 70, radial: 20 }));
    mesh(pg, 'black', [tube([V(T.x + s * 45, T.y + 66, T.z + 78), V(T.x + s * 47, T.y + 96, T.z + 80)], 25), tube([V(s * 62, 400, 324), V(s * 22, 391, 317)], 25)]);
  }
  mesh(parts.crank.extra.g, 'dark', parts.crank.extra.dk);
  delete parts.crank.extra;

  // ===== Timing cover =====
  {
    const g = part('frontcover', V(0, 0, 430)), al = [], st = [];
    const right = [[104, -76], [116, 30], [318, 160], [376, 208], [330, 290], [290, 330], [208, 376], [160, 318]];
    const pts = [[-104, -76], ...right, [40, 176], [-40, 176], ...right.slice(1).reverse().map(([x, y]) => [-x, y])];
    const grow = (p, d) => { // move a polygon inwards by d
      const n = p.length;
      return p.map((c, i) => {
        const a = p[(i + n - 1) % n], b = p[(i + 1) % n], u = V(c[0] - a[0], c[1] - a[1]).normalize(), w = V(b[0] - c[0], b[1] - c[1]).normalize();
        const m = V(-u.y - w.y, u.x + w.x).normalize(), k = d / Math.max(0.5, m.dot(V(-u.y, u.x)));
        return [c[0] + m.x * k, c[1] + m.y * k];
      });
    };
    const hole = q => outline([...q].reverse(), 16, THREE.Path);
    al.push(extrude(holes(outline(pts, 20), hole(grow(pts, 7))), 214, 262), extrude(holes(outline(pts, 20), circle(0, 0, 24)), 260, 267, 2.5));
    al.push(disc(0, 0, 36, 266, 271, 40));
    for (const s of [1, -1]) for (const ex of [true, false]) { const p = camPos(s, ex); al.push(disc(p.x, p.y, 34, 266, 271, 40)); }
    for (const s of [1, -1]) for (const [x, y] of [[92, -60], [100, 24], [190, 88], [300, 162], [352, 212], [212, 352], [160, 296], [86, 218]]) st.push(bolt(s * x, y, 267, 5));
    mesh(g, 'alu', al); mesh(g, 'steel', st);
  }

  // ===== Accessory drive =====
  const PZ = 312;
  const P = { crank: { x: 0, y: 0, r: 72 }, pump: { x: 0, y: 168, r: 50 }, alternator: { x: 210, y: -34, r: 30 }, compressor: { x: -210, y: -34, r: 44 } };
  const beltLoop = loop(Object.values(P));
  const pulley = r => latheZ([[r - 9, -15], [r + 3, -15], [r + 3, -12], ...[-9, -4.5, 0, 4.5, 9].flatMap(z => [[r, z - 1.6], [r - 3, z], [r, z + 1.6]]), [r + 3, 12], [r + 3, 15], [r - 9, 15]], 64).translate(0, 0, PZ);
  const wheelFace = (r, n) => { const f = holes(new THREE.Shape().absarc(0, 0, r - 6, 0, TAU)); for (let i = 0; i < n; i++) f.holes.push(circle(Math.cos(i * TAU / n) * r * 0.55, Math.sin(i * TAU / n) * r * 0.55, r * 0.17)); return extrude(f, PZ - 5, PZ + 3, 1, 32); };
  {
    const g = spin(part('pulley', V(0, 0, 560)), 'pulley_spin', 0, 0, 1);
    mesh(g, 'dark', [pulley(72), wheelFace(72, 5), disc(0, 0, 26, PZ - 38, PZ + 8)]); mesh(g, 'steel', bolt(0, 0, PZ + 8, 12));

    const b = part('belt', V(0, 0, 800)), pts = [], n = 260;
    const pos = [], idx = [];
    for (let i = 0; i <= n; i++) {
      const c = beltLoop.point((i / n) * beltLoop.length), d = beltLoop.point((i / n) * beltLoop.length + 0.5).sub(c).normalize();
      for (const [o, z] of [[0, -11], [4.5, -11], [4.5, 11], [0, 11]]) pos.push(c.x - d.y * o, c.y + d.x * o, PZ + z);
      if (i < n) for (let j = 0; j < 4; j++) { const p = i * 4 + j, q = i * 4 + (j + 1) % 4; idx.push(p, p + 4, q, q, p + 4, q + 4); }
    }
    let bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setIndex(idx);
    bg = bg.toNonIndexed(); bg.computeVertexNormals();
    mesh(b, 'rubber', bg).material = Object.assign(M.rubber, { side: THREE.DoubleSide });
  }
  {
    const g = part('pump', V(0, 90, 620)), { x, y, r } = P.pump;
    mesh(g, 'alu', [latheZ([[0, 267], [52, 267], [52, 274], [40, 282], [22, 288], [22, 296], [0, 296]]).translate(x, y, 0), tube([V(x - 30, y + 4, 276), V(x - 74, y + 12, 280), V(x - 104, y + 34, 284)], 15)]);
    mesh(g, 'steel', Array.from({ length: 6 }, (_, i) => bolt(x + Math.cos(i * TAU / 6) * 46, y + Math.sin(i * TAU / 6) * 46, 274, 4)));
    const w = spin(g, 'pump_spin', x, y, 72 / r);
    mesh(w, 'dark', [pulley(r), wheelFace(r, 4), disc(0, 0, 14, PZ - 22, PZ + 6)]); mesh(w, 'steel', bolt(0, 0, PZ + 6, 8));
  }
  {
    const { x, y, r } = P.alternator, g = part('alternator', V(230, -40, 520));
    mesh(g, 'alu', [latheZ([[0, 192], [40, 192], [50, 200], [54, 214], [54, 232]]).translate(x, y, 0), latheZ([[54, 250], [54, 268], [46, 284], [20, 290], [0, 290]]).translate(x, y, 0),
      ...Array.from({ length: 20 }, (_, i) => box(47, 52.5, -2.5, 2.5, 204, 214).rotateZ(i * TAU / 20).translate(x, y, 0)), box(x - 92, x - 40, y - 8, y + 12, 238, 256)]);
    mesh(g, 'dark', disc(x, y, 51, 230, 252, 48)); mesh(g, 'copper', latheZ([[52, 234], [53.5, 237], [53.5, 245], [52, 248]]).translate(x, y, 0));
    const w = spin(g, 'alternator_spin', x, y, 72 / r);
    mesh(w, 'dark', [pulley(r), disc(0, 0, r - 5, PZ - 6, PZ + 4)]); mesh(w, 'steel', bolt(0, 0, PZ + 4, 10));
  }
  {
    const { x, y, r } = P.compressor, g = part('compressor', V(-230, -40, 520));
    mesh(g, 'alu', [latheZ([[0, 160], [44, 160], [50, 166], [50, 210], [46, 212], [46, 220], [50, 222], [50, 280], [40, 292], [0, 292]]).translate(x, y, 0), box(x + 38, x + 92, y - 8, y + 12, 225, 250), box(x - 22, x + 22, y + 40, y + 62, 180, 222)]);
    mesh(g, 'steel', Array.from({ length: 6 }, (_, i) => bolt(x + Math.cos(i * TAU / 6) * 38, y + Math.sin(i * TAU / 6) * 38, 160, 4, -1)));
    const w = spin(g, 'compressor_spin', x, y, 72 / r);
    mesh(w, 'black', [pulley(r), wheelFace(r, 3)]); mesh(w, 'steel', [disc(0, 0, 18, PZ - 4, PZ + 9), bolt(0, 0, PZ + 9, 7)]);
  }

  // ===== Intake and throttle =====
  {
    const g = part('intake', V(0, 640, 0)), al = [], st = [], bl = [];
    al.push(extrude(outline([[-46, 338], [46, 338], [54, 372], [38, 424], [-38, 424], [-54, 372]], 16), -200, 205, 6));
    for (let i = -4; i <= 4; i++) al.push(extrude(outline([[-41, 340], [41, 340], [57, 372], [41, 428], [-41, 428], [-57, 372]], 16), i * 45 - 3, i * 45 + 3, 1));
    for (const c of CYL) {
      const p = bankPt(c.s, -112, 274, c.z), o = bankVec(c.s, 0, -1);
      al.push(tube([p, p.clone().addScaledVector(o, 22), V(c.s * 93, 336, c.z), V(c.s * 108, 392, c.z), V(c.s * 84, 434, c.z), V(c.s * 30, 412, c.z)], 19.5, { seg: 40, radial: 20 }));
      bl.push(toBank(extrude(outline([[-37, -24], [37, -24], [37, 24], [-37, 24]], 12), 0, 8).rotateY(-c.s * Math.PI / 2).translate(-c.s * 111.5, 274, c.z), c.s));
      st.push(tube([V(c.s * 118, 300, c.z), V(c.s * 131, 322, c.z)], 7, { seg: 4 }));
    }
    for (const s of [1, -1]) st.push(rod(V(s * 131, 326, -190), V(s * 131, 326, 190), 8)); // fuel rails
    mesh(g, 'alu', al); mesh(g, 'dark', bl); mesh(g, 'gold', st);

    const t = part('throttle', V(0, 640, 210)), y = 384;
    mesh(t, 'alu', [latheZ([[33, 206], [48, 206], [48, 214], [40, 216], [40, 264], [45, 266], [45, 278], [33, 278], [33, 206]]).translate(0, y, 0), box(38, 66, y - 24, y + 22, 222, 258)]);
    mesh(t, 'black', [box(64, 72, y - 20, y + 18, 226, 254), latheZ([[34, 276], [47, 276], [47, 300], [40, 306], [40, 334], [0, 336]]).translate(0, y, 0)]);
    mesh(t, 'gold', new THREE.CylinderGeometry(32.5, 32.5, 2, 40).rotateX(Math.PI / 2 - 0.9).translate(0, y, 240));
  }

  // ===== Oil system =====
  {
    const g = part('pan', V(0, -640, 0)), al = [], st = [];
    const rail = [[-120, -HALF], [120, -HALF], [120, HALF], [-120, HALF]], inside = [[-94, -HALF + 14], [-94, HALF - 14], [94, HALF - 14], [94, -HALF + 14]];
    al.push(extrudeY(holes(outline(rail, 10), outline(inside, 10, THREE.Path)), -84, -76, 1));
    al.push(extrudeY(holes(outline([[-104, -HALF + 6], [104, -HALF + 6], [104, HALF - 6], [-104, HALF - 6]], 18), outline([[-97, -HALF + 13], [-97, HALF - 13], [97, HALF - 13], [97, -HALF + 13]], 14, THREE.Path)), -122, -83, 1));
    // Deep sump at the rear, shallow tray at the front
    al.push(extrudeY(outline([[-104, -HALF + 6], [104, -HALF + 6], [104, -20], [-104, -20]], 18), -126, -120, 1));
    al.push(extrudeY(holes(outline([[-104, 0], [104, 0], [104, HALF - 6], [-104, HALF - 6]], 22), outline([[-97, 7], [-97, HALF - 13], [97, HALF - 13], [97, 7]], 18, THREE.Path)), -190, -121, 1));
    al.push(extrudeY(outline([[-104, 0], [104, 0], [104, HALF - 6], [-104, HALF - 6]], 22), -196, -189, 2));
    for (let i = 0; i < 9; i++) al.push(box(-80 + i * 20 - 2, -80 + i * 20 + 2, -202, -194, -HALF + 24, -22));
    for (const s of [-1, 1]) for (let i = 0; i < 7; i++) st.push(boltY(0, 0, 0, 4).rotateX(Math.PI).translate(s * 112, -84, -190 + i * 63.3));
    st.push(rod(V(0, -160, -HALF + 6), V(0, -160, -HALF - 4), 11, 11, 6));
    mesh(g, 'alu', al); mesh(g, 'steel', st);

    const p = part('pickup', V(0, -500, 0));
    mesh(p, 'steel', [tube([V(30, -64, 176), V(34, -100, 160), V(30, -108, 60), V(10, -112, -40), V(0, -140, -100), V(0, -166, -108)], 9, { seg: 60 }), rod(V(0, -166, -108), V(0, -178, -108), 20, 36, 36), box(14, 48, -66, -60, 160, 192)]);
    mesh(p, 'gold', rod(V(0, -178, -108), V(0, -181, -108), 35, 35, 36));

    const f = part('filter', V(-330, -180, 0)), q = u => V(-116 - u * 0.9, -52 - u * 0.44, -120);
    mesh(f, 'red', [rod(q(8), q(88), 34, 34, 40), rod(q(88), q(94), 34, 27, 40)]); mesh(f, 'dark', [rod(q(-4), q(8), 30, 35, 40), rod(q(94), q(102), 13, 13, 6)]);
  }

  // ===== Flywheel and clutch =====
  {
    const teeth = [];
    for (let i = 0; i < 120; i++) for (const [f, r] of [[0, 142], [0.35, 142], [0.5, 147], [0.8, 147]]) { const a = ((i + f) / 120) * TAU; teeth.push([Math.cos(a) * r, Math.sin(a) * r]); }
    const g = spin(part('flywheel', V(0, 0, -260)), 'flywheel_spin', 0, 0, 1);
    mesh(g, 'dark', extrude(holes(outline(teeth), circle(0, 0, 134)), -256, -244, 0.6));
    const face = holes(new THREE.Shape().absarc(0, 0, 135, 0, TAU), circle(0, 0, 14)); for (let i = 0; i < 6; i++) face.holes.push(circle(Math.cos(i * TAU / 6) * 62, Math.sin(i * TAU / 6) * 62, 11));
    mesh(g, 'steel', [extrude(face, -258, -238, 2, 48), ...Array.from({ length: 8 }, (_, i) => bolt(Math.cos(i * TAU / 8) * 30, Math.sin(i * TAU / 8) * 30, -258, 6, -1))]);

    const c = part('clutch', V(0, 0, -430)), w = spin(c, 'clutch_spin', 0, 0, 1);
    const lining = holes(new THREE.Shape().absarc(0, 0, 112, 0, TAU), circle(0, 0, 72));
    mesh(w, 'copper', extrude(lining, -268, -260, 0.6, 48));
    mesh(w, 'dark', [extrude(holes(new THREE.Shape().absarc(0, 0, 76, 0, TAU), circle(0, 0, 13)), -266, -262, 0.4, 40), latheZ([[84, -302], [96, -302], [124, -290], [128, -268], [122, -268], [118, -286], [94, -296], [84, -298], [84, -302]])]);
    mesh(w, 'steel', [latheZ([[70, -284], [116, -284], [116, -270], [70, -270], [70, -284]]), ...Array.from({ length: 18 }, (_, i) => box(34, 92, -5, 5, -299, -296).rotateZ(i * TAU / 18)), ...Array.from({ length: 6 }, (_, i) => rod(V(50, -9, -264), V(50, 9, -264), 7, 7, 12).rotateZ(i * TAU / 6))]);
  }

  // ===== Motion =====
  const u = root.userData;
  u.parts = parts; u.movers = movers; u.materials = M;
  u.run = phi => { for (const m of movers) m.update(m.node, phi); for (const f of chainMeshes) f(phi); };
  u.explode = t => {
    for (const k in parts) {
      const e = THREE.MathUtils.smoothstep((t - parts[k].start * (1 - LEAVE) / 0.56) / LEAVE, 0, 1);
      for (const { node, move } of parts[k].groups) node.position.copy(move).multiplyScalar(e);
    }
  };
  // Gas state per cylinder: stroke 0 power, 1 exhaust, 2 intake, 3 compression.
  u.cylinders = CYL.map(c => ({
    ...c, bank: bankAngle(c.s), deck: DECK + 14,
    state(phi) {
      const a = (((phi / RAD - c.fire) % 720) + 720) % 720, d = PIN_ANGLE[c.pair] * RAD - phi - (Math.PI / 2 - c.s * Math.PI / 4);
      return { stroke: Math.floor(a / 180), angle: a, crown: THROW * Math.cos(d) + Math.sqrt(ROD * ROD - (THROW * Math.sin(d)) ** 2) + 30.5 };
    },
  }));
  u.bore = BORE;
  u.run(0.6); u.explode(0);
  return root;
}

// ---------- Clips for GLB ----------
function sample(name, nodes, steps, duration, pose) {
  const times = Array.from({ length: steps + 1 }, (_, i) => (i / steps) * duration), data = nodes.map(() => ({ position: [], quaternion: [], scale: [] }));
  for (let i = 0; i <= steps; i++) { pose(i / steps); nodes.forEach((n, k) => { for (const p in data[k]) data[k][p].push(...n[p].toArray()); }); }
  const tracks = [];
  nodes.forEach((n, k) => {
    for (const [p, T, w] of [['position', THREE.VectorKeyframeTrack, 3], ['quaternion', THREE.QuaternionKeyframeTrack, 4], ['scale', THREE.VectorKeyframeTrack, 3]]) {
      const a = data[k][p];
      if (a.some((x, i) => Math.abs(x - a[i % w]) > 1e-6)) tracks.push(new T(`${n.name}.${p}`, times, a));
    }
  });
  return new THREE.AnimationClip(name, duration, tracks);
}
/** "Run" is one full four-stroke cycle (two crank turns); "Explode" goes from assembled to apart. */
export function createEngineClips(engine) {
  const { movers, parts, run, explode } = engine.userData;
  const clips = [
    sample('Run', movers.map(m => m.node), 72, 4, t => run(t * 2 * TAU)),
    sample('Explode', Object.values(parts).flatMap(p => p.groups.map(g => g.node)), 48, 4, explode),
  ];
  run(0); explode(0);
  return clips;
}
