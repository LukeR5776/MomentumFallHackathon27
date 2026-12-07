import { NODES, nodeList, chargers } from './graph.js';

const COLORS = {
  paper: '#e7eef3',
  road: '#8aa0b0',
  roadDark: '#5f7384',
  route: '#0f766e',
  routeGlow: 'rgba(15, 118, 110, 0.25)',
  gps: '#b42318',
  fused: '#157a3b',
  ink: '#15202b',
  muted: '#6b7c8a',
  hazard: '#b45309',
  tunnel: '#3a4a58',
  charge: '#0b6e7a',
  vehicle: '#08545d',
  trafficPulse: 'rgba(180, 83, 9, 0.35)',
};

export function resizeCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = Math.max(320, rect.width || canvas.clientWidth || 640);
  const cssH = Math.max(360, (rect.width || cssW) * 0.62);
  const needW = Math.round(cssW * dpr);
  const needH = Math.round(cssH * dpr);
  // Only reset the bitmap when size actually changes — avoids per-frame flicker/jank.
  if (canvas.width !== needW || canvas.height !== needH) {
    canvas.width = needW;
    canvas.height = needH;
    canvas.style.height = `${cssH}px`;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width: cssW, height: cssH };
}

function mapScale(width, height) {
  // Design space ~ 860x540 with padding
  const pad = 36;
  const sx = (width - pad * 2) / 860;
  const sy = (height - pad * 2) / 540;
  const s = Math.min(sx, sy);
  const ox = (width - 860 * s) / 2;
  const oy = (height - 540 * s) / 2 + 8;
  return {
    tx(x, y) {
      return { x: ox + x * s, y: oy + y * s };
    },
    s,
  };
}

export function drawScene(canvas, model) {
  const { ctx, width, height } = resizeCanvas(canvas);
  const m = mapScale(width, height);
  const { edges, route, sensors, driveProgress, congestionPulse, spat } = model;

  ctx.clearRect(0, 0, width, height);

  // soft map plate
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  roundRect(ctx, 8, 8, width - 16, height - 16, 10);
  ctx.fill();

  // roads (draw each physical link once)
  const drawn = new Set();
  for (const e of edges) {
    const undirected = [e.from, e.to].sort().join('|');
    if (drawn.has(undirected)) continue;
    drawn.add(undirected);
    const a = m.tx(NODES[e.from].x, NODES[e.from].y);
    const b = m.tx(NODES[e.to].x, NODES[e.to].y);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    if (e.tunnel) {
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = COLORS.tunnel;
      ctx.lineWidth = 5;
    } else {
      ctx.setLineDash([]);
      ctx.strokeStyle = e.traffic > 1.8 ? COLORS.hazard : COLORS.road;
      ctx.lineWidth = e.traffic > 1.8 ? 5.5 : 4.5;
    }
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.setLineDash([]);

    if (e.hazard || e.blocked) {
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      drawHazard(ctx, mx, my);
    }

    if (congestionPulse && e.traffic > 1.8) {
      const t = (Math.sin(congestionPulse) + 1) / 2;
      ctx.strokeStyle = `rgba(180, 83, 9, ${0.15 + t * 0.35})`;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  // route highlight with draw animation
  if (route?.ok && route?.edges?.length) {
    const reveal = route.reveal ?? 1;
    const count = Math.min(route.edges.length, Math.ceil(route.edges.length * reveal));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < count; i++) {
      const e = route.edges[i];
      if (!e || !NODES[e.from] || !NODES[e.to]) continue;
      const a = m.tx(NODES[e.from].x, NODES[e.from].y);
      const b = m.tx(NODES[e.to].x, NODES[e.to].y);
      let tEnd = 1;
      if (i === count - 1 && reveal < 1) {
        tEnd = (reveal * route.edges.length) % 1 || 1;
      }
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(lerp(a.x, b.x, tEnd), lerp(a.y, b.y, tEnd));
      ctx.strokeStyle = COLORS.routeGlow;
      ctx.lineWidth = 12;
      ctx.stroke();
      ctx.strokeStyle = COLORS.route;
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }

  // nodes
  for (const n of nodeList()) {
    const p = m.tx(n.x, n.y);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.ink;
    ctx.stroke();

    ctx.fillStyle = COLORS.ink;
    ctx.font = '600 12px "Barlow Condensed", sans-serif';
    ctx.fillText(n.id, p.x + 10, p.y - 8);
    ctx.font = '500 10px "IBM Plex Sans", sans-serif';
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(n.name, p.x + 10, p.y + 6);
  }

  // chargers
  for (const c of chargers()) {
    const p = m.tx(c.x, c.y);
    ctx.beginPath();
    ctx.arc(p.x, p.y - 16, 5, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.charge;
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = COLORS.charge;
    ctx.font = '500 9px "IBM Plex Mono", monospace';
    ctx.fillText(`${c.chargerKw}kW`, p.x + 8, p.y - 14);
  }

  // SPaT marker near Civic Plaza (B) when active
  if (spat?.active) {
    const p = m.tx(NODES.B.x, NODES.B.y);
    ctx.fillStyle = spat.phase === 'green' ? COLORS.fused : spat.phase === 'yellow' ? COLORS.hazard : COLORS.gps;
    roundRect(ctx, p.x - 36, p.y + 14, 72, 18, 4);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '600 10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`SPaT ${spat.phase[0].toUpperCase()} ${spat.seconds}s`, p.x, p.y + 27);
    ctx.textAlign = 'left';
  }

  // sensors
  if (sensors) {
    const sigma = sensors.kalman.sigma * m.s;
    const fused = m.tx(sensors.matched.displayX ?? sensors.matched.x, sensors.matched.displayY ?? sensors.matched.y);
    const kal = m.tx(sensors.kalman.x, sensors.kalman.y);

    // uncertainty ring
    ctx.beginPath();
    ctx.arc(fused.x, fused.y, Math.max(8, sigma), 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(21, 122, 59, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = 'rgba(21, 122, 59, 0.08)';
    ctx.fill();

    if (sensors.rawGps.valid || sensors.inTunnel) {
      const gps = m.tx(sensors.rawGps.x, sensors.rawGps.y);
      ctx.beginPath();
      ctx.arc(gps.x, gps.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.gps;
      ctx.globalAlpha = sensors.rawGps.valid ? 1 : 0.45;
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    ctx.beginPath();
    ctx.arc(kal.x, kal.y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.fused;
    ctx.fill();

    // vehicle pulse on matched pose
    const pulse = 1 + Math.sin((driveProgress || 0) * Math.PI * 8) * 0.15;
    ctx.beginPath();
    ctx.arc(fused.x, fused.y, 7 * pulse, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.vehicle;
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // tunnel label
  const tunnelEdge = edges.find((e) => e.tunnel && e.from === 'C' && e.to === 'F');
  if (tunnelEdge) {
    const a = m.tx(NODES.C.x, NODES.C.y);
    const b = m.tx(NODES.F.x, NODES.F.y);
    ctx.fillStyle = COLORS.muted;
    ctx.font = '500 10px "IBM Plex Sans", sans-serif';
    ctx.fillText('Express Tunnel (GNSS denied)', (a.x + b.x) / 2 - 60, (a.y + b.y) / 2 - 10);
  }
}

function drawHazard(ctx, x, y) {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(8, 7);
  ctx.lineTo(-8, 7);
  ctx.closePath();
  ctx.fillStyle = COLORS.hazard;
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = '700 9px "IBM Plex Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('!', 0, 5);
  ctx.textAlign = 'left';
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}
