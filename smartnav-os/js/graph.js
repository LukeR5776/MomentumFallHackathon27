/** Sample directed city graph: nodes A–G with elevation & optional EV chargers. */

export const NODES = {
  A: { id: 'A', name: 'Harbor Gate', x: 90, y: 420, elev: 8, chargerKw: 0 },
  B: { id: 'B', name: 'Civic Plaza', x: 260, y: 300, elev: 28, chargerKw: 50 },
  C: { id: 'C', name: 'Tunnel Mouth', x: 430, y: 250, elev: 45, chargerKw: 0 },
  D: { id: 'D', name: 'Summit Ridge', x: 620, y: 110, elev: 185, chargerKw: 150 },
  E: { id: 'E', name: 'Riverside', x: 520, y: 400, elev: 12, chargerKw: 22 },
  F: { id: 'F', name: 'Airfield', x: 760, y: 280, elev: 55, chargerKw: 0 },
  G: { id: 'G', name: 'East Docks', x: 700, y: 470, elev: 5, chargerKw: 50 },
};

/**
 * Bidirectional edges encoded once; expandEdges() clones both directions.
 * Fields: from, to, dist (km), speed (km/h free-flow), road, baseTraffic (1 = clear)
 */
const EDGE_DEFS = [
  { from: 'A', to: 'B', dist: 2.4, speed: 45, road: 'Harbor Rd', baseTraffic: 1 },
  { from: 'A', to: 'E', dist: 3.8, speed: 50, road: 'Quay Loop', baseTraffic: 1 },
  { from: 'B', to: 'C', dist: 1.9, speed: 40, road: 'Main Ave', baseTraffic: 1.15, hazard: false },
  { from: 'B', to: 'E', dist: 2.1, speed: 35, road: 'Market St', baseTraffic: 1.1 },
  { from: 'C', to: 'D', dist: 3.2, speed: 55, road: 'Summit Hwy', baseTraffic: 1, tunnel: false },
  { from: 'C', to: 'E', dist: 2.0, speed: 40, road: 'Canal Cut', baseTraffic: 1 },
  { from: 'C', to: 'F', dist: 3.6, speed: 70, road: 'Express Tunnel', baseTraffic: 1, tunnel: true },
  { from: 'D', to: 'F', dist: 2.8, speed: 50, road: 'Ridge Spur', baseTraffic: 1 },
  { from: 'E', to: 'G', dist: 2.2, speed: 40, road: 'River Bend', baseTraffic: 1 },
  { from: 'F', to: 'G', dist: 2.5, speed: 45, road: 'Runway Access', baseTraffic: 1 },
  { from: 'B', to: 'D', dist: 4.5, speed: 60, road: 'Scenic Climb', baseTraffic: 1 },
  { from: 'A', to: 'G', dist: 6.5, speed: 55, road: 'Coastal Bypass', baseTraffic: 1.05 },
];

export function expandEdges() {
  const out = [];
  for (const e of EDGE_DEFS) {
    out.push({ ...e, id: `${e.from}->${e.to}` });
    out.push({
      ...e,
      from: e.to,
      to: e.from,
      id: `${e.to}->${e.from}`,
      // reverse of B→C construction is still the same physical link
    });
  }
  return out;
}

export function nodeList() {
  return Object.values(NODES);
}

export function chargers() {
  return nodeList().filter((n) => n.chargerKw > 0);
}

/** Live edge weights from UI toggles. */
export function liveEdges(flags = {}) {
  const edges = expandEdges();
  return edges.map((e) => {
    let traffic = e.baseTraffic;
    let hazard = !!e.hazard;
    let blocked = false;

    if (flags.trafficMain && (e.road === 'Main Ave')) {
      traffic *= 2.4;
    }
    if (flags.trafficSummit && (e.road === 'Summit Hwy')) {
      traffic *= 2.6;
    }
    // V2X construction on B→C (and reverse C→B for physical closure)
    if (flags.v2xHazard && e.road === 'Main Ave') {
      hazard = true;
      if ((e.from === 'B' && e.to === 'C') || (e.from === 'C' && e.to === 'B')) {
        blocked = true;
        traffic *= 8;
      }
    }

    const effectiveSpeed = Math.max(8, e.speed / traffic);
    const timeHours = e.dist / effectiveSpeed;

    return {
      ...e,
      traffic,
      hazard,
      blocked,
      effectiveSpeed,
      timeHours,
      weight: timeHours,
    };
  });
}

export function edgeKey(from, to) {
  return `${from}->${to}`;
}

export function findEdge(edges, from, to) {
  return edges.find((e) => e.from === from && e.to === to) || null;
}

export function adjacency(edges) {
  const map = new Map();
  for (const id of Object.keys(NODES)) map.set(id, []);
  for (const e of edges) {
    if (!e.blocked) map.get(e.from).push(e);
  }
  return map;
}
