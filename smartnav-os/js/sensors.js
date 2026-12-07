/**
 * Simulated positioning stack:
 * - noisy raw GPS (denied in tunnel)
 * - Kalman-smoothed estimate
 * - map-matched pose on route polyline
 */

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function pointOnSegment(a, b, t) {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function projectPointToSegment(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby || 1;
  let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2;
  t = Math.max(0, Math.min(1, t));
  const proj = { x: a.x + abx * t, y: a.y + aby * t };
  return { proj, t, d: dist(p, proj) };
}

export function createSensorState() {
  return {
    truePose: { x: 90, y: 420 },
    rawGps: { x: 90, y: 420, valid: true },
    kalman: { x: 90, y: 420, sigma: 4 },
    matched: { x: 90, y: 420, error: 0 },
    inTunnel: false,
    gnssLock: true,
    imuDrift: 0,
  };
}

/**
 * Advance vehicle along route polyline.
 * progress 0..1 along total route length in canvas px.
 */
export function advanceAlongRoute(polyline, progress) {
  if (!polyline.length) return null;
  if (polyline.length === 1) return { ...polyline[0], seg: 0, t: 0, inTunnelHint: false };

  const segs = [];
  let total = 0;
  for (let i = 0; i < polyline.length - 1; i++) {
    const len = dist(polyline[i], polyline[i + 1]);
    segs.push({ a: polyline[i], b: polyline[i + 1], len, i });
    total += len;
  }
  let remain = Math.max(0, Math.min(1, progress)) * total;
  for (const s of segs) {
    if (remain <= s.len || s.i === segs.length - 1) {
      const t = s.len ? remain / s.len : 0;
      const p = pointOnSegment(s.a, s.b, Math.min(1, t));
      return { ...p, seg: s.i, t: Math.min(1, t), total };
    }
    remain -= s.len;
  }
  const last = polyline[polyline.length - 1];
  return { ...last, seg: segs.length - 1, t: 1, total };
}

export function updateSensors(state, truePose, opts = {}) {
  if (!truePose || !Number.isFinite(truePose.x) || !Number.isFinite(truePose.y)) {
    return state;
  }
  const { tunnelEnabled, routeEdges, edgeIndex, privacyFuzz } = opts;
  const edge = routeEdges?.[edgeIndex];
  const inTunnel = !!(tunnelEnabled && edge?.tunnel);
  state.inTunnel = inTunnel;
  state.truePose = { x: truePose.x, y: truePose.y };

  // Raw GPS
  if (inTunnel) {
    state.rawGps.valid = false;
    state.gnssLock = false;
    // last fix holds; IMU dead reckoning continues with growing noise
    state.imuDrift += 0.35;
    const driftAngle = (truePose.x + truePose.y) * 0.01;
    state.rawGps = {
      x: state.kalman.x + Math.cos(driftAngle) * state.imuDrift * 0.4,
      y: state.kalman.y + Math.sin(driftAngle) * state.imuDrift * 0.4,
      valid: false,
    };
    // uncertainty grows
    state.kalman.sigma = Math.min(48, state.kalman.sigma + 0.55);
    const processNoise = state.kalman.sigma * 0.15;
    state.kalman.x += (Math.random() - 0.5) * processNoise + (truePose.x - state.kalman.x) * 0.08;
    state.kalman.y += (Math.random() - 0.5) * processNoise + (truePose.y - state.kalman.y) * 0.08;
  } else {
    state.gnssLock = true;
    state.imuDrift = Math.max(0, state.imuDrift * 0.85);
    const gpsNoise = 7 + Math.random() * 5;
    const ang = Math.random() * Math.PI * 2;
    state.rawGps = {
      x: truePose.x + Math.cos(ang) * gpsNoise,
      y: truePose.y + Math.sin(ang) * gpsNoise,
      valid: true,
    };
    // Kalman toward GPS + true (sim)
    const k = 0.35;
    state.kalman.x = state.kalman.x * (1 - k) + state.rawGps.x * k;
    state.kalman.y = state.kalman.y * (1 - k) + state.rawGps.y * k;
    // pull gently to truth for stable demo
    state.kalman.x = lerp(state.kalman.x, truePose.x, 0.25);
    state.kalman.y = lerp(state.kalman.y, truePose.y, 0.25);
    state.kalman.sigma = Math.max(3.5, state.kalman.sigma * 0.92);
  }

  // Map match onto route polyline if available
  const poly = opts.polyline || [];
  if (poly.length >= 2) {
    let best = null;
    for (let i = 0; i < poly.length - 1; i++) {
      const hit = projectPointToSegment(state.kalman, poly[i], poly[i + 1]);
      if (!best || hit.d < best.d) best = { ...hit, i };
    }
    state.matched = {
      x: best.proj.x,
      y: best.proj.y,
      error: best.d,
      seg: best.i,
    };
  } else {
    state.matched = {
      x: state.kalman.x,
      y: state.kalman.y,
      error: 0,
      seg: 0,
    };
  }

  // Privacy fuzz: coarsen reported matched pose for display badge demo
  if (privacyFuzz) {
    const cell = 28;
    state.matched.displayX = Math.round(state.matched.x / cell) * cell;
    state.matched.displayY = Math.round(state.matched.y / cell) * cell;
  } else {
    state.matched.displayX = state.matched.x;
    state.matched.displayY = state.matched.y;
  }

  return state;
}
