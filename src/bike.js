// A road bike built from code. Units are metres, Y is up, the bike faces +X,
// the drivetrain is on +Z, and the tyres rest on y = 0.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2;
const v = (x, y, z = 0) => new THREE.Vector3(x, y, z);

// ---------- Dimensions ----------
const WHEEL_R = 0.34;
const PITCH = 0.0127; // half-inch chain
const RING_T = 44, COG_T = 18, LINKS = 96;
const RING_R = (RING_T * PITCH) / TAU, COG_R = (COG_T * PITCH) / TAU;
const CHAIN_Z = 0.046;
const CRANK = 0.17;
export const GEAR_RATIO = RING_T / COG_T;

const BB = v(0, 0.27);

// Chain length for a given ring-to-cog distance.
const wrapAngle = d => Math.acos((COG_R - RING_R) / d);
const chainLength = d => {
  const a = wrapAngle(d);
  return 2 * Math.sqrt(d * d - (RING_R - COG_R) ** 2) + 2 * a * RING_R + (TAU - 2 * a) * COG_R;
};
// Chainstay length that fits a whole number of links.
let lo = 0.3, hi = 0.6;
for (let i = 0; i < 50; i++) {
  const m = (lo + hi) / 2;
  if (chainLength(m) < LINKS * PITCH) lo = m; else hi = m;
}
const STAY = lo;
const REAR = v(-Math.sqrt(STAY ** 2 - (WHEEL_R - BB.y) ** 2), WHEEL_R);
const FRONT = v(0.59, WHEEL_R);

const SEAT_ANGLE = THREE.MathUtils.degToRad(73.5);
const HEAD_ANGLE = THREE.MathUtils.degToRad(73);
const seatDir = v(-Math.cos(SEAT_ANGLE), Math.sin(SEAT_ANGLE));
const headDir = v(-Math.cos(HEAD_ANGLE), Math.sin(HEAD_ANGLE));
const headFwd = v(headDir.y, -headDir.x);
const onSeat = t => BB.clone().addScaledVector(seatDir, t);
const headBase = FRONT.clone().addScaledVector(headFwd, -0.045); // 45 mm fork rake
const onHead = (t, fwd = 0, z = 0) =>
  headBase.clone().addScaledVector(headDir, t).addScaledVector(headFwd, fwd).setZ(z);

// ---------- Geometry helpers ----------
function rod(a, b, r1, r2 = r1, seg = 16) {
  const g = new THREE.CylinderGeometry(r2, r1, a.distanceTo(b), seg);
  const q = new THREE.Quaternion().setFromUnitVectors(v(0, 1), b.clone().sub(a).normalize());
  return g.applyQuaternion(q).translate(...a.clone().add(b).multiplyScalar(0.5).toArray());
}
// Cylinder along Z.
const disc = (c, r, z0, z1, seg = 24) => rod(v(c.x, c.y, z0), v(c.x, c.y, z1), r, r, seg);

function bend(points, r, { seg = 32, radial = 10, caps = true } = {}) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const parts = [new THREE.TubeGeometry(curve, seg, r, radial)];
  if (caps) for (const p of [points[0], points.at(-1)]) {
    parts.push(new THREE.SphereGeometry(r, radial, 6).translate(p.x, p.y, p.z));
  }
  return mergeGeometries(parts);
}
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

// Revolve an [radius, z] profile about the wheel axis.
const revolve = (profile, seg = 96) =>
  new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), seg).rotateX(Math.PI / 2);

function withIndex(g) {
  if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  return g;
}

function sprocket(teeth, pitchR, phase, holeR, z) {
  const s = new THREE.Shape();
  const step = TAU / teeth;
  for (let i = 0; i < teeth; i++) {
    // phase points at a valley, where a chain roller sits
    for (const [f, dr] of [[-0.12, -0.0042], [0.12, -0.0042], [0.28, -0.001], [0.42, 0.003], [0.58, 0.003], [0.72, -0.001]]) {
      const a = phase + (i + f) * step, r = pitchR + dr;
      s[i === 0 && f === -0.12 ? 'moveTo' : 'lineTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
  }
  s.closePath();
  s.holes.push(new THREE.Path().absarc(0, 0, holeR, 0, TAU, true));
  return new THREE.ExtrudeGeometry(s, { depth: 0.0022, bevelEnabled: false, curveSegments: 32 }).translate(0, 0, z - 0.0011);
}

function saddle() {
  const U = 40, W = 28, pos = [], idx = [];
  const top = onSeat(0.735);
  for (let i = 0; i <= U; i++) {
    const u = i / U; // 0 = tail, 1 = nose
    const end = Math.sqrt(Math.max(0, 1 - Math.abs(2 * u - 1) ** 9));
    const t = THREE.MathUtils.smoothstep(u, 0.12, 0.72);
    const half = THREE.MathUtils.lerp(0.073, 0.02, t) * end;
    const x = top.x - 0.13 + 0.275 * u;
    const y = top.y + 0.007 * Math.cos(u * TAU) - 0.004 * u;
    for (let j = 0; j <= W; j++) {
      const a = (j / W) * TAU, c = Math.cos(a), s = Math.sin(a);
      const h = (s > 0 ? 0.018 : 0.02 - 0.006 * t) * end;
      pos.push(x, y + Math.sign(s) * Math.abs(s) ** 0.8 * h, Math.sign(c) * Math.abs(c) ** 0.8 * half);
      if (i < U && j < W) {
        const p = i * (W + 1) + j, q = p + W + 1;
        idx.push(p, q, p + 1, q, q + 1, p + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------- Chain ----------
const chainU = BB.clone().sub(REAR).normalize();
const chainBase = Math.atan2(chainU.y, chainU.x);
const WRAP = wrapAngle(STAY);
const RUN = Math.sqrt(STAY ** 2 - (RING_R - COG_R) ** 2);
const CHAIN_LEN = LINKS * PITCH;
const RING_PHASE = chainBase + WRAP + RUN / RING_R;
const COG_PHASE = chainBase - WRAP + (2 * RUN + 2 * WRAP * RING_R) / COG_R;

const polar = (c, r, a) => v(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, CHAIN_Z);
// Position along the loop: top run forward, round the ring, back along the bottom, round the cog.
function chainPoint(s) {
  s = ((s % CHAIN_LEN) + CHAIN_LEN) % CHAIN_LEN;
  const up = chainBase + WRAP, down = chainBase - WRAP;
  if (s < RUN) return polar(REAR, COG_R, up).lerp(polar(BB, RING_R, up), s / RUN);
  s -= RUN;
  if (s < 2 * WRAP * RING_R) return polar(BB, RING_R, up - s / RING_R);
  s -= 2 * WRAP * RING_R;
  if (s < RUN) return polar(BB, RING_R, down).lerp(polar(REAR, COG_R, down), s / RUN);
  return polar(REAR, COG_R, down - (s - RUN) / COG_R);
}
function linkMatrix(k, offset, m) {
  const a = chainPoint(k * PITCH + offset), b = chainPoint((k + 1) * PITCH + offset);
  return m.makeRotationZ(Math.atan2(b.y - a.y, b.x - a.x)).setPosition(a);
}
function linkGeometry(outer) {
  const s = new THREE.Shape();
  s.absarc(PITCH, 0, 0.0042, -Math.PI / 2, Math.PI / 2);
  s.absarc(0, 0, 0.0042, Math.PI / 2, Math.PI * 1.5);
  const z = outer ? 0.0032 : 0.0021;
  const parts = [-1, 1].map(side =>
    withIndex(new THREE.ExtrudeGeometry(s, { depth: 0.001, bevelEnabled: false, curveSegments: 5 }).translate(0, 0, side * z - 0.0005)));
  parts.push(disc(v(0, 0), outer ? 0.0018 : 0.0038, outer ? -0.0044 : -0.002, outer ? 0.0044 : 0.002, 8));
  parts.push(disc(v(PITCH, 0), outer ? 0.0018 : 0.0038, outer ? -0.0044 : -0.002, outer ? 0.0044 : 0.002, 8));
  return mergeGeometries(parts);
}

/**
 * Build the bike.
 * @param {object} [o]
 * @param {number|string} [o.color] frame paint
 * @param {number|string} [o.trim] saddle and bar tape
 * @param {boolean} [o.bakeChain] one static chain mesh instead of moving links (used for GLB export)
 * @returns {THREE.Group} with userData.ride(crankRadians) and userData.steer(radians)
 */
export function createBike({ color = 0x1746a2, trim = 0x9a5a2c, bakeChain = false } = {}) {
  const std = (name, color, roughness, metalness, extra) =>
    Object.assign(new THREE.MeshStandardMaterial({ name, color, roughness, metalness, ...extra }));
  const M = {
    paint: std('Paint', color, 0.28, 0.15),
    cream: std('Cream', 0xf6ead0, 0.4, 0),
    trim: std('Leather', trim, 0.65, 0),
    metal: std('Polished metal', 0xd9dbde, 0.22, 1),
    steel: std('Chain steel', 0x8d8f93, 0.35, 1),
    rubber: std('Rubber', 0x17171a, 0.85, 0),
    wall: std('Tan sidewall', 0xc48a4e, 0.8, 0),
    glass: std('Bottle', 0xf4f4f0, 0.45, 0),
  };

  const group = (name, parent, pos) => {
    const g = new THREE.Group();
    g.name = name;
    if (pos) g.position.copy(pos);
    parent?.add(g);
    return g;
  };
  const bike = group('Bike');
  const frame = group('Frame', bike);
  const steerPivot = group('SteeringAxis', bike, onHead(0.385));
  steerPivot.rotation.z = Math.PI / 2 - HEAD_ANGLE;
  const steering = group('Steering', steerPivot);
  bike.updateMatrixWorld(true);
  const frontWheel = group('FrontWheel', steering, steering.worldToLocal(FRONT.clone()));
  const rearWheel = group('RearWheel', bike, REAR);
  const crankset = group('Crankset', bike, BB);
  const pedalR = group('PedalRight', crankset, v(CRANK, 0, 0.105));
  const pedalL = group('PedalLeft', crankset, v(-CRANK, 0, -0.105));
  bike.updateMatrixWorld(true);

  // Parts are collected per group and material, then merged to keep draw calls low.
  const buckets = new Map();
  const put = (grp, mat, ...geos) => {
    const key = grp.name + '|' + mat;
    if (!buckets.has(key)) buckets.set(key, { grp, mat, geos: [] });
    buckets.get(key).geos.push(...geos.map(withIndex));
  };
  // Same, for geometry written in whole-bike coordinates.
  const putWorld = (grp, mat, ...geos) => {
    const inv = grp.matrixWorld.clone().invert();
    put(grp, mat, ...geos.map(g => g.applyMatrix4(inv)));
  };

  // ----- Frame -----
  const seatTop = onSeat(0.52), headLow = onHead(0.385), headHigh = onHead(0.53);
  const downEnd = onHead(0.42), topStart = onSeat(0.495), topEnd = onHead(0.505);
  putWorld(frame, 'paint',
    rod(BB, seatTop, 0.0145), rod(topStart, topEnd, 0.0135), rod(BB, downEnd, 0.0165),
    rod(headLow, headHigh, 0.0185, 0.0185, 24), disc(BB, 0.021, -0.036, 0.036));
  // Lugs
  const lug = (a, b, len, r) => rod(a, a.clone().add(b.clone().sub(a).setLength(len)), r, r - 0.0015);
  putWorld(frame, 'paint',
    lug(downEnd, BB, 0.065, 0.0195), lug(topEnd, topStart, 0.055, 0.0165), lug(topStart, topEnd, 0.045, 0.0165),
    lug(BB, downEnd, 0.06, 0.0195), lug(BB, seatTop, 0.06, 0.0175), rod(onSeat(0.465), onSeat(0.525), 0.0172));
  // Cream bands on the seat and down tubes
  const along = (a, b, t) => a.clone().lerp(b, t);
  putWorld(frame, 'cream',
    rod(onSeat(0.3), onSeat(0.38), 0.0155),
    rod(along(BB, downEnd, 0.74), along(BB, downEnd, 0.84), 0.0175));
  putWorld(frame, 'metal',
    rod(onHead(0.375), onHead(0.387), 0.021, 0.021, 24), rod(onHead(0.528), onHead(0.542), 0.021, 0.0175, 24),
    disc(BB, 0.0175, -0.04, 0.04));

  const stayTop = onSeat(0.485), bridge = REAR.clone().lerp(stayTop, 0.372 / REAR.distanceTo(stayTop));
  for (const s of [-1, 1]) {
    const axle = v(REAR.x, REAR.y, s * 0.066);
    putWorld(frame, 'paint',
      rod(v(BB.x - 0.012, BB.y, s * 0.027), axle, 0.0105, 0.0065),
      rod(v(stayTop.x, stayTop.y, s * 0.014), axle, 0.0075, 0.0058));
    putWorld(frame, 'metal', disc(axle, 0.013, s * 0.066 - 0.003, s * 0.066 + 0.003));
  }
  putWorld(frame, 'paint', rod(v(bridge.x, bridge.y, -0.027), v(bridge.x, bridge.y, 0.027), 0.005));

  // Seatpost, clamp and saddle
  putWorld(frame, 'metal',
    rod(onSeat(0.5), onSeat(0.695), 0.0128), rod(onSeat(0.518), onSeat(0.532), 0.0185),
    disc(onSeat(0.695), 0.013, -0.027, 0.027));
  const sp = onSeat(0.7);
  for (const s of [-1, 1]) putWorld(frame, 'metal', bend([
    v(sp.x - 0.105, sp.y + 0.025, s * 0.036), v(sp.x - 0.05, sp.y + 0.002, s * 0.023), v(sp.x, sp.y, s * 0.021),
    v(sp.x + 0.06, sp.y + 0.003, s * 0.018), v(sp.x + 0.125, sp.y + 0.026, s * 0.008)], 0.0035, { radial: 8 }));
  putWorld(frame, 'trim', saddle());

  // Bottle and cage on the down tube
  const dt = downEnd.clone().sub(BB).normalize(), dn = v(-dt.y, dt.x);
  const onBottle = (t, n = 0.063, z = 0) => BB.clone().addScaledVector(dt, t).addScaledVector(dn, n).setZ(z);
  putWorld(frame, 'glass', rod(onBottle(0.15), onBottle(0.255), 0.036, 0.036, 28), rod(onBottle(0.255), onBottle(0.275), 0.036, 0.029, 28));
  putWorld(frame, 'rubber', rod(onBottle(0.275), onBottle(0.29), 0.031, 0.029, 28), rod(onBottle(0.29), onBottle(0.312), 0.011, 0.008));
  for (const t of [0.165, 0.235]) {
    const ring = new THREE.TorusGeometry(0.0385, 0.0025, 8, 36);
    ring.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v(0, 0, 1), dt)).translate(...onBottle(t).toArray());
    putWorld(frame, 'metal', ring);
  }
  putWorld(frame, 'metal', rod(onBottle(0.14, 0.0205), onBottle(0.25, 0.0205), 0.0045),
    rod(onBottle(0.143), onBottle(0.149), 0.034, 0.034, 28));

  // ----- Brakes: a caliper hangs from `mount` towards the wheel axle -----
  const caliper = (grp, mount, axle, out) => {
    const inn = axle.clone().sub(mount).normalize();
    const at = (d, o, z) => mount.clone().addScaledVector(inn, d).addScaledVector(out, o).setZ(z);
    const pad = mount.distanceTo(axle) - 0.307;
    for (const s of [-1, 1]) {
      putWorld(grp, 'metal', bend([at(-0.012, 0.018, -s * 0.012), at(0.0, 0.02, s * 0.018), at(pad * 0.5, 0.018, s * 0.034), at(pad, 0.014, s * 0.024)], 0.0048, { radial: 8, seg: 20 }));
      const c = at(pad, 0.004, s * 0.0165);
      const tan = v(-inn.y, inn.x).multiplyScalar(0.023);
      putWorld(grp, 'rubber', rod(c.clone().sub(tan), c.clone().add(tan), 0.0045));
    }
    putWorld(grp, 'metal', rod(at(0, 0, 0), at(0, 0.028, 0), 0.006));
    return at(-0.014, 0.018, 0.012);
  };
  const stayOut = v(-(stayTop.y - REAR.y), stayTop.x - REAR.x).normalize();
  const rearCal = caliper(frame, bridge, REAR, stayOut);
  putWorld(frame, 'rubber', bend([along(topStart, topEnd, 0.12).add(v(0, -0.01, 0.006)), v(topStart.x + 0.02, topStart.y - 0.035, 0.026),
    v(topStart.x - 0.04, topStart.y - 0.03, 0.03), v(rearCal.x + 0.005, rearCal.y + 0.05, 0.016), rearCal], 0.0022, { radial: 6 }));

  // ----- Fork, stem and bars -----
  const crown = 0.368;
  putWorld(steering, 'paint', rod(onHead(crown, 0, -0.033), onHead(crown, 0, 0.033), 0.0125), rod(onHead(crown - 0.008), onHead(0.378), 0.0185, 0.019, 24));
  for (const s of [-1, 1]) {
    putWorld(steering, 'paint', new THREE.SphereGeometry(0.0125, 14, 10).translate(...onHead(crown, 0, s * 0.033).toArray()),
      bend([onHead(crown, 0, s * 0.033), onHead(0.24, 0, s * 0.038), onHead(0.12, 0.005, s * 0.044), onHead(0.05, 0.02, s * 0.049), onHead(0, 0.045, s * 0.052)], 0.0092, { radial: 12 }));
    putWorld(steering, 'metal', disc(FRONT, 0.0125, s * 0.052 - 0.003, s * 0.052 + 0.003));
  }
  const stemTop = onHead(0.572), clamp = stemTop.clone().add(v(0.095, 0.012));
  putWorld(steering, 'metal',
    rod(onHead(0.54), onHead(0.592), 0.0165, 0.0165, 20), rod(onHead(0.592), onHead(0.597), 0.0165, 0.013, 20),
    rod(stemTop, clamp, 0.0135, 0.0125), disc(clamp, 0.0195, -0.021, 0.021), disc(clamp, 0.013, -0.075, 0.075));
  const B = (x, y, z) => clamp.clone().add(v(x, y, z));
  for (const s of [-1, 1]) {
    const bar = [B(0, 0, s * 0.07), B(0, 0, s * 0.15), B(0.008, 0, s * 0.19), B(0.04, -0.002, s * 0.208), B(0.075, -0.012, s * 0.21),
      B(0.092, -0.045, s * 0.211), B(0.084, -0.088, s * 0.212), B(0.05, -0.12, s * 0.213), B(0, -0.13, s * 0.214), B(-0.04, -0.132, s * 0.215)];
    putWorld(steering, 'trim', bend(bar, 0.0143, { seg: 72, radial: 14 }));
    putWorld(steering, 'metal', disc(B(0, 0, 0), 0.0162, s * 0.066, s * 0.074), rod(B(-0.05, -0.1325, s * 0.215), B(-0.057, -0.133, s * 0.215), 0.014, 0.01));
    // Hood and lever
    putWorld(steering, 'rubber', rod(B(0.066, 0.002, s * 0.21), B(0.115, 0.018, s * 0.208), 0.017, 0.0145),
      new THREE.SphereGeometry(0.0155, 14, 10).translate(...B(0.118, 0.022, s * 0.208).toArray()));
    putWorld(steering, 'metal', bend([B(0.118, 0.01, s * 0.208), B(0.134, -0.025, s * 0.209), B(0.128, -0.075, s * 0.212), B(0.112, -0.115, s * 0.216)], 0.0055, { radial: 8 }));
  }
  const frontCal = caliper(steering, onHead(crown), FRONT, headFwd);
  putWorld(steering, 'rubber',
    bend([B(0.02, -0.014, -0.18), B(0.045, -0.02, -0.1), B(0.055, -0.06, -0.02), frontCal.clone().add(v(0.02, 0.06, 0)), frontCal], 0.0022, { radial: 6 }),
    bend([B(0.02, -0.014, 0.18), B(0.045, -0.025, 0.1), B(0.02, -0.055, 0.045), onHead(0.51, 0.014, 0.012)], 0.0022, { radial: 6 }));

  // ----- Wheels -----
  const wheel = (g, flange, axleHalf) => {
    const arc = (a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => {
      const a = a0 + ((a1 - a0) * i) / n;
      return [WHEEL_R - 0.016 + Math.cos(a) * 0.016, Math.sin(a) * 0.016];
    });
    put(g, 'rubber', revolve(arc(-0.95, 0.95, 10)));
    put(g, 'wall', revolve(arc(0.95, 2.6, 7)), revolve(arc(-2.6, -0.95, 7)));
    put(g, 'metal', revolve([[0.294, 0], [0.298, 0.006], [0.303, 0.0105], [0.316, 0.0115], [0.316, -0.0115], [0.303, -0.0105], [0.298, -0.006], [0.294, 0]].reverse()));
    const O = v(0, 0);
    put(g, 'metal', disc(O, 0.012, -flange, flange), disc(O, 0.0055, -axleHalf, axleHalf, 12), disc(O, 0.009, axleHalf - 0.006, axleHalf, 16), disc(O, 0.009, -axleHalf, -axleHalf + 0.006, 16));
    for (const s of [-1, 1]) put(g, 'metal', disc(O, 0.024, s * flange - 0.0015, s * flange + 0.0015, 32));
    for (let i = 0; i < 32; i++) {
      const side = i % 2 ? 1 : -1, lean = (i >> 1) % 2 ? 1.15 : -1.15, a = (i / 32) * TAU, h = a + lean;
      put(g, 'metal', rod(v(Math.cos(h) * 0.021, Math.sin(h) * 0.021, side * flange), v(Math.cos(a) * 0.297, Math.sin(a) * 0.297, side * 0.002), 0.0011, 0.0011, 5));
    }
    const va = TAU / 64;
    put(g, 'steel', rod(v(Math.cos(va) * 0.258, Math.sin(va) * 0.258), v(Math.cos(va) * 0.297, Math.sin(va) * 0.297), 0.0028, 0.0028, 8));
  };
  wheel(frontWheel, 0.031, 0.06);
  wheel(rearWheel, 0.03, 0.074);
  put(rearWheel, 'steel', sprocket(COG_T, COG_R, COG_PHASE, 0.014, CHAIN_Z), disc(v(0, 0), 0.0175, 0.03, 0.053, 24));

  // ----- Cranks and pedals (right crank points forward at rest) -----
  put(crankset, 'metal', sprocket(RING_T, RING_R, RING_PHASE, 0.071, CHAIN_Z), disc(v(0, 0), 0.0075, -0.07, 0.07, 16));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU;
    put(crankset, 'metal', rod(v(0, 0, 0.055), v(Math.cos(a) * 0.075, Math.sin(a) * 0.075, 0.0495), 0.0085, 0.0055, 10));
    put(crankset, 'steel', disc(v(Math.cos(a) * 0.075, Math.sin(a) * 0.075), 0.0045, 0.044, 0.056, 6));
  }
  for (const s of [-1, 1]) {
    const arm = rod(v(0, 0, 0), v(s * CRANK, 0, 0), 0.0135, 0.01, 18);
    arm.scale(1, 1, 0.62).translate(0, 0, s * 0.067);
    put(crankset, 'metal', arm, disc(v(0, 0), 0.0175, s * 0.067 - 0.0085, s * 0.067 + 0.0085), disc(v(s * CRANK, 0), 0.0135, s * 0.067 - 0.0065, s * 0.067 + 0.0065));
    put(crankset, 'steel', disc(v(0, 0), 0.0085, s * 0.075, s * 0.0775, 6));
    const p = s > 0 ? pedalR : pedalL;
    put(p, 'metal', disc(v(0, 0), 0.0045, s > 0 ? -0.036 : -0.036, 0.036, 12));
    put(p, 'rubber', disc(v(0, 0), 0.0115, -0.026, 0.026, 16));
    for (const x of [-0.04, 0.04]) put(p, 'metal', box(0.004, 0.017, 0.066, x, 0, 0));
    for (const z of [-0.031, 0.031]) put(p, 'metal', box(0.08, 0.011, 0.004, 0, 0, z));
    for (const x of [-0.026, 0.026]) put(p, 'rubber', box(0.018, 0.02, 0.056, x, 0, 0));
  }

  for (const { grp, mat, geos } of buckets.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(geos), M[mat]);
    mesh.name = `${grp.name}_${M[mat].name.replace(/ /g, '')}`;
    mesh.castShadow = mesh.receiveShadow = true;
    grp.add(mesh);
  }

  // ----- Chain -----
  const START = 0.4; // crank angle of the resting pose
  const m4 = new THREE.Matrix4();
  const linkGeos = [linkGeometry(true), linkGeometry(false)];
  let links = [];
  if (bakeChain) {
    const all = [];
    for (let k = 0; k < LINKS; k++) all.push(linkGeos[k % 2].clone().applyMatrix4(linkMatrix(k, START * RING_R, m4)));
    const mesh = new THREE.Mesh(mergeGeometries(all), M.steel);
    mesh.name = 'Chain';
    bike.add(mesh);
  } else {
    links = linkGeos.map((g, i) => {
      const mesh = new THREE.InstancedMesh(g, M.steel, LINKS / 2);
      mesh.name = i ? 'ChainInner' : 'ChainOuter';
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      bike.add(mesh);
      return mesh;
    });
  }

  /** Pose the drivetrain and wheels. `angle` is crank rotation in radians; positive rides forward. */
  bike.userData.ride = angle => {
    crankset.rotation.z = -angle;
    pedalR.rotation.z = pedalL.rotation.z = angle;
    rearWheel.rotation.z = frontWheel.rotation.z = -angle * GEAR_RATIO;
    links.forEach((mesh, i) => {
      for (let j = 0; j < LINKS / 2; j++) mesh.setMatrixAt(j, linkMatrix(j * 2 + i, angle * RING_R, m4));
      mesh.instanceMatrix.needsUpdate = true;
    });
  };
  /** Turn the bars. Positive steers left. */
  bike.userData.steer = angle => { steering.rotation.y = angle; };
  bike.userData.materials = M;
  bike.userData.ride(START);
  return bike;
}

/** Looping clip: 9 crank turns = 22 wheel turns, so it repeats without a jump. */
export function createRideClip(duration = 7.2) {
  const track = (name, turns, sign) => {
    const n = turns * 4, times = [], values = [], q = new THREE.Quaternion(), z = v(0, 0, 1);
    for (let i = 0; i <= n; i++) {
      times.push((i / n) * duration);
      const start = name === 'RearWheel' || name === 'FrontWheel' ? 0.4 * GEAR_RATIO : 0.4;
      q.setFromAxisAngle(z, sign * (start + (i / n) * turns * TAU));
      values.push(q.x, q.y, q.z, q.w);
    }
    return new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, times, values);
  };
  return new THREE.AnimationClip('Ride', duration, [
    track('RearWheel', 22, -1), track('FrontWheel', 22, -1), track('Crankset', 9, -1),
    track('PedalRight', 9, 1), track('PedalLeft', 9, 1)]);
}
