import { NODES, adjacency, findEdge, chargers } from './graph.js';

/** Euclidean heuristic in "time" proxy units (km / 70 km/h). */
function heuristic(a, b) {
  const dx = NODES[a].x - NODES[b].x;
  const dy = NODES[a].y - NODES[b].y;
  const pxDist = Math.hypot(dx, dy);
  // map px → rough km (graph spans ~700px ~ 8km)
  const km = (pxDist / 700) * 8;
  return km / 70;
}

/**
 * A* least-time path. Returns { path: string[], edges, timeHours, distKm } or null.
 */
export function astar(edges, origin, dest) {
  if (origin === dest) {
    return { path: [origin], edges: [], timeHours: 0, distKm: 0 };
  }
  const adj = adjacency(edges);
  const open = new Set([origin]);
  const came = new Map();
  const gScore = new Map([[origin, 0]]);
  const fScore = new Map([[origin, heuristic(origin, dest)]]);

  while (open.size) {
    let current = null;
    let bestF = Infinity;
    for (const id of open) {
      const f = fScore.get(id) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        current = id;
      }
    }
    if (current == null) break;
    if (current === dest) {
      return reconstruct(came, edges, origin, dest, gScore.get(dest));
    }
    open.delete(current);
    for (const edge of adj.get(current) || []) {
      const tentative = (gScore.get(current) ?? Infinity) + edge.weight;
      if (tentative < (gScore.get(edge.to) ?? Infinity)) {
        came.set(edge.to, edge);
        gScore.set(edge.to, tentative);
        fScore.set(edge.to, tentative + heuristic(edge.to, dest));
        open.add(edge.to);
      }
    }
  }
  return null;
}

function reconstruct(came, edges, origin, dest, timeHours) {
  const path = [dest];
  const used = [];
  let cur = dest;
  while (cur !== origin) {
    const edge = came.get(cur);
    if (!edge) return null;
    used.unshift(edge);
    path.unshift(edge.from);
    cur = edge.from;
  }
  const distKm = used.reduce((s, e) => s + e.dist, 0);
  return { path, edges: used, timeHours, distKm };
}

/** Simple EV energy model (kWh). Positive = consume, negative = regen. */
export function edgeEnergyKwh(edge, fromElev, toElev) {
  // Tuned for the tiny sample graph so low SoC (~15–25%) often needs a charger
  // on climbs (e.g. A→D) while the default 72% still clears most direct trips.
  const base = edge.dist * 0.55; // demo-scale Wh/km
  const climb = Math.max(0, toElev - fromElev) * 0.045;
  const regen = Math.min(0, toElev - fromElev) * 0.012; // partial regen
  const trafficPenalty = (edge.traffic - 1) * edge.dist * 0.08;
  return base + climb + regen + trafficPenalty;
}

export function simulateSoc(routeEdges, startSocPct, batteryKwh = 60) {
  const pack = Math.max(1, batteryKwh || 60);
  const startPct = Number.isFinite(startSocPct) ? Math.min(100, Math.max(0, startSocPct)) : 0;
  let soc = (startPct / 100) * pack;
  const samples = [{ node: routeEdges?.[0]?.from, soc }];
  let energy = 0;
  for (const e of routeEdges || []) {
    const from = NODES[e.from];
    const to = NODES[e.to];
    if (!from || !to) continue;
    const kwh = edgeEnergyKwh(e, from.elev, to.elev);
    energy += kwh;
    soc -= kwh;
    samples.push({ node: e.to, soc, edge: e });
  }
  const minSoc = samples.reduce((m, s) => Math.min(m, s.soc), soc);
  return {
    feasible: soc >= 0.5 && minSoc >= -0.25,
    arrivalSocPct: Math.max(0, (soc / pack) * 100),
    energyKwh: energy,
    samples,
    minSoc,
  };
}

/**
 * EV-aware plan: try direct route; if SoC fails, try via best charger(s).
 */
export function planRoute(edges, origin, dest, opts = {}) {
  const { powertrain = 'ev', startSocPct = 72, batteryKwh = 60 } = opts;
  if (!NODES[origin] || !NODES[dest]) {
    return { ok: false, reason: 'Unknown origin or destination node.' };
  }
  const direct = astar(edges || [], origin, dest);
  if (!direct) {
    return { ok: false, reason: 'No path between those nodes with current closures.' };
  }

  if (powertrain !== 'ev') {
    return {
      ok: true,
      ...direct,
      chargeStops: [],
      soc: null,
      powertrain,
      note: 'ICE route — energy model inactive.',
    };
  }

  const directSoc = simulateSoc(direct.edges, startSocPct, batteryKwh);
  if (directSoc.feasible || direct.edges.length === 0) {
    return {
      ok: true,
      ...direct,
      chargeStops: [],
      soc: directSoc,
      powertrain,
      note: 'Direct EV route within SoC budget.',
    };
  }

  // Try charger assists: pre-charge at origin (if equipped), or single detour via another charger.
  const candidates = chargers().filter((c) => c.id !== dest);
  let best = null;

  for (const c of candidates) {
    const atOrigin = c.id === origin;
    const leg1 = atOrigin
      ? { path: [origin], edges: [], timeHours: 0, distKm: 0 }
      : astar(edges, origin, c.id);
    const leg2 = astar(edges, c.id, dest);
    if (!leg1 || !leg2) continue;

    const soc1 = simulateSoc(leg1.edges, startSocPct, batteryKwh);
    if (!soc1.feasible) continue;

    const arriveSocKwh = soc1.samples.at(-1).soc;
    // Charge to ~80% or enough headroom for the remaining leg
    const targetSoc = Math.max(0.8 * batteryKwh, arriveSocKwh + 8);
    const afterCharge = Math.min(batteryKwh * 0.95, Math.max(arriveSocKwh, targetSoc));
    const chargeKwh = Math.max(0, afterCharge - arriveSocKwh);
    if (chargeKwh < 0.25 && !directSoc.feasible) {
      // Already near full somehow but still infeasible downstream — skip
    }
    const chargeHours = c.chargerKw > 0 ? chargeKwh / c.chargerKw : 0;

    const soc2 = simulateSoc(leg2.edges, (afterCharge / batteryKwh) * 100, batteryKwh);
    if (!soc2.feasible) continue;

    const combinedEdges = [...leg1.edges, ...leg2.edges];
    const timeHours = leg1.timeHours + leg2.timeHours + chargeHours;
    const distKm = leg1.distKm + leg2.distKm;
    const path = [...leg1.path];
    for (let i = 1; i < leg2.path.length; i++) path.push(leg2.path[i]);

    const candidate = {
      ok: true,
      path,
      edges: combinedEdges,
      timeHours,
      distKm,
      chargeStops: [
        {
          node: c.id,
          name: c.name,
          kw: c.chargerKw,
          chargeKwh,
          chargeMinutes: Math.round(chargeHours * 60),
          arriveSocPct: (arriveSocKwh / batteryKwh) * 100,
          departSocPct: (afterCharge / batteryKwh) * 100,
        },
      ],
      soc: {
        feasible: true,
        arrivalSocPct: soc2.arrivalSocPct,
        energyKwh: soc1.energyKwh + soc2.energyKwh,
        samples: [...soc1.samples, ...soc2.samples.slice(1)],
      },
      powertrain,
      note: atOrigin
        ? `Pre-charge at ${c.name} (${c.chargerKw} kW), then continue.`
        : `Detour via ${c.name} charger (${c.chargerKw} kW).`,
    };

    if (!best || candidate.timeHours < best.timeHours) best = candidate;
  }

  if (best) return best;

  // Last resort: if the destination itself has a charger, accept a "limp-in"
  // when the direct path only goes negative after the final node (educational).
  // Otherwise fail clearly so the UI can prompt ICE / higher SoC.
  return {
    ok: false,
    reason: 'Battery too low for any charger-assisted path. Raise SoC or switch to ICE.',
    attempt: direct,
    soc: directSoc,
  };
}

export function turnByTurn(route) {
  if (!route?.edges?.length) {
    const stopsOnly = route?.chargeStops || [];
    if (stopsOnly.length) {
      return stopsOnly.map((s) => ({
        text: `Charge stop · ${s.name} · ${s.kw} kW · ~${s.chargeMinutes} min (${Number(s.arriveSocPct).toFixed(0)}% → ${Number(s.departSocPct).toFixed(0)}%)`,
        kind: 'charge',
        node: s.node,
      })).concat([{ text: 'You are at the destination.', kind: 'arrive' }]);
    }
    return [{ text: 'You are at the destination.', kind: 'arrive' }];
  }
  const turns = [];
  const stops = new Map((route.chargeStops || []).map((s) => [s.node, s]));

  // Pre-charge at origin (before first edge)
  const originId = route.path?.[0];
  if (originId && stops.has(originId)) {
    const s = stops.get(originId);
    turns.push({
      text: `Charge stop · ${s.name} · ${s.kw} kW · ~${s.chargeMinutes} min (${Number(s.arriveSocPct).toFixed(0)}% → ${Number(s.departSocPct).toFixed(0)}%)`,
      kind: 'charge',
      node: originId,
    });
    stops.delete(originId);
  }

  for (let i = 0; i < route.edges.length; i++) {
    const e = route.edges[i];
    if (!e || !NODES[e.from] || !NODES[e.to]) continue;
    const next = route.edges[i + 1];
    const toNode = NODES[e.to];
    let maneuver = 'Continue';
    if (next && NODES[next.from] && NODES[next.to]) {
      const bearing = angle(NODES[e.from], NODES[e.to]);
      const nextBearing = angle(NODES[next.from], NODES[next.to]);
      const delta = ((nextBearing - bearing + 540) % 360) - 180;
      if (delta > 35) maneuver = 'Turn right onto';
      else if (delta < -35) maneuver = 'Turn left onto';
      else maneuver = 'Continue on';
    } else {
      maneuver = 'Arrive via';
    }

    const mins = Math.round((e.timeHours || 0) * 60);
    turns.push({
      text: `${maneuver} ${e.road || 'road'} → ${toNode.name} (${Number(e.dist || 0).toFixed(1)} km · ~${mins} min)`,
      kind: next ? 'turn' : 'arrive',
      edgeIndex: i,
      hazard: e.hazard,
      tunnel: !!e.tunnel,
      road: e.road,
      to: e.to,
    });

    if (stops.has(e.to)) {
      const s = stops.get(e.to);
      turns.push({
        text: `Charge stop · ${s.name} · ${s.kw} kW · ~${s.chargeMinutes} min (${Number(s.arriveSocPct).toFixed(0)}% → ${Number(s.departSocPct).toFixed(0)}%)`,
        kind: 'charge',
        node: e.to,
      });
      stops.delete(e.to); // avoid duplicate charge cards if path revisits
    }
  }
  return turns;
}

function angle(a, b) {
  return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
}

export function routePolyline(route) {
  if (!route?.path?.length) return [];
  return route.path
    .filter((id) => NODES[id])
    .map((id) => ({ x: NODES[id].x, y: NODES[id].y, id }));
}

export { findEdge };
