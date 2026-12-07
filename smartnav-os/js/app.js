import { NODES, nodeList, liveEdges } from './graph.js';
import { planRoute, turnByTurn, routePolyline } from './routing.js';
import { createSensorState, advanceAlongRoute, updateSensors } from './sensors.js';
import { drawScene } from './render.js';

const $ = (id) => document.getElementById(id);

const state = {
  powertrain: 'ev',
  route: null,
  turns: [],
  edges: [],
  sensors: createSensorState(),
  driving: false,
  driveProgress: 0,
  reveal: 0,
  revealAnim: null,
  raf: null,
  congestionT: 0,
  spat: { active: false, phase: 'green', seconds: 18, t: 0 },
  feed: [],
};

function flags() {
  return {
    trafficMain: $('traffic-main').checked,
    trafficSummit: $('traffic-summit').checked,
    v2xHazard: $('v2x-hazard').checked,
    tunnelEnabled: $('tunnel-dr').checked,
    privacyFuzz: $('privacy-mode').checked,
  };
}

function populateSelects() {
  const nodes = nodeList();
  for (const sel of [$('origin'), $('destination')]) {
    sel.innerHTML = '';
    for (const n of nodes) {
      const opt = document.createElement('option');
      opt.value = n.id;
      opt.textContent = `${n.id} — ${n.name}`;
      sel.appendChild(opt);
    }
  }
  $('origin').value = 'A';
  $('destination').value = 'F';
}

function setPowertrain(mode) {
  state.powertrain = mode;
  document.querySelectorAll('.seg').forEach((btn) => {
    const on = btn.dataset.power === mode;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
  $('battery-field').hidden = mode !== 'ev';
}

function pushFeed(msg) {
  state.feed.unshift(msg);
  state.feed = state.feed.slice(0, 8);
  const ul = $('feed');
  ul.innerHTML = state.feed.map((m) => `<li>${escapeHtml(m)}</li>`).join('');
}

function escapeHtml(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function updateBatteryReadout() {
  $('battery-readout').textContent = `${$('battery').value}%`;
}

function syncBadges() {
  const f = flags();
  const badge = $('badge-gnss');
  if (state.sensors.inTunnel) {
    badge.textContent = 'DR · GNSS denied';
    badge.classList.add('warn');
  } else {
    badge.textContent = 'GNSS L1+L5';
    badge.classList.remove('warn');
  }
  $('badge-privacy').hidden = !f.privacyFuzz;

  const spatBadge = $('badge-spat');
  if (state.spat.active) {
    spatBadge.hidden = false;
    spatBadge.textContent = `SPaT · ${state.spat.phase} ${state.spat.seconds}s`;
  } else {
    spatBadge.hidden = true;
  }
}

function renderTurns(activeIndex = -1) {
  const ol = $('turns');
  if (!state.turns.length) {
    ol.innerHTML = '<li class="empty">No active route</li>';
    return;
  }
  ol.innerHTML = state.turns
    .map((t, i) => {
      const cls = [t.kind === 'charge' ? 'charge' : '', i === activeIndex ? 'active' : '']
        .filter(Boolean)
        .join(' ');
      return `<li class="${cls}">${escapeHtml(t.text)}</li>`;
    })
    .join('');
}

function updateMetrics(route) {
  if (!route?.ok) {
    $('m-time').textContent = '—';
    $('m-soc').textContent = '—';
    $('m-energy').textContent = '—';
    $('m-stops').textContent = '—';
    return;
  }
  const mins = Math.round(route.timeHours * 60);
  $('m-time').textContent = mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
  if (route.powertrain === 'ev' && route.soc) {
    $('m-soc').textContent = `${route.soc.arrivalSocPct.toFixed(0)}%`;
    $('m-energy').textContent = `${route.soc.energyKwh.toFixed(1)} kWh`;
  } else {
    $('m-soc').textContent = 'n/a';
    $('m-energy').textContent = 'n/a';
  }
  $('m-stops').textContent = String(route.chargeStops?.length ?? 0);
}

function updateSensorReadouts() {
  const s = state.sensors;
  $('m-match').textContent = `${s.matched.error.toFixed(1)} px`;
  $('m-sigma').textContent = `${s.kalman.sigma.toFixed(1)} (eng.)`;
}

function setHud(next, sub) {
  $('hud-next').textContent = next;
  $('hud-sub').textContent = sub;
}

function animateRouteReveal(route) {
  if (state.revealAnim) cancelAnimationFrame(state.revealAnim);
  const start = performance.now();
  const dur = 700;
  const tick = (now) => {
    const t = Math.min(1, (now - start) / dur);
    state.reveal = easeOut(t);
    route.reveal = state.reveal;
    paint();
    if (t < 1) state.revealAnim = requestAnimationFrame(tick);
    else state.revealAnim = null;
  };
  state.revealAnim = requestAnimationFrame(tick);
}

function easeOut(t) {
  return 1 - Math.pow(1 - t, 3);
}

function plan() {
  stopDrive();
  const origin = $('origin').value;
  const dest = $('destination').value;
  const hint = $('route-hint');
  hint.classList.remove('error');

  if (origin === dest) {
    hint.textContent = 'Origin and destination are the same. Choose different nodes.';
    hint.classList.add('error');
    state.route = null;
    state.turns = [];
    renderTurns();
    updateMetrics(null);
    $('drive-btn').disabled = true;
    setHud('Choose a different destination', 'Origin equals destination');
    paint();
    return;
  }

  state.edges = liveEdges(flags());
  const battery = Number($('battery').value);
  const result = planRoute(state.edges, origin, dest, {
    powertrain: state.powertrain,
    startSocPct: battery,
  });

  if (!result.ok) {
    hint.textContent = result.reason;
    hint.classList.add('error');
    state.route = null;
    state.turns = [];
    renderTurns();
    updateMetrics(result.attempt ? { ok: true, ...result.attempt, powertrain: state.powertrain, soc: result.soc, chargeStops: [] } : null);
    if (result.soc && !result.soc.feasible) {
      $('m-soc').textContent = `fail · ${result.soc.arrivalSocPct.toFixed(0)}%`;
    }
    $('drive-btn').disabled = true;
    setHud('No feasible route', result.reason);
    pushFeed(`Plan failed: ${result.reason}`);
    paint();
    return;
  }

  result.reveal = 0;
  state.route = result;
  state.turns = turnByTurn(result);
  state.driveProgress = 0;
  hint.textContent = result.note || 'Route ready. Sample city graph — educational only.';
  renderTurns(0);
  updateMetrics(result);
  $('drive-btn').disabled = false;

  const first = state.turns[0];
  setHud(first?.text?.replace(/^/, '') || 'Route ready', result.note || 'Map-matched guidance armed');
  // Progressive disclosure: shorten HUD to next action
  if (first) {
    const short = first.kind === 'charge'
      ? first.text
      : first.text.split('·')[0].trim();
    setHud(short, `${result.distKm.toFixed(1)} km · ~${Math.round(result.timeHours * 60)} min`);
  }

  // Seed sensors at origin
  const originNode = NODES[origin];
  state.sensors = createSensorState();
  state.sensors.truePose = { x: originNode.x, y: originNode.y };
  state.sensors.kalman = { x: originNode.x, y: originNode.y, sigma: 4 };
  state.sensors.matched = { x: originNode.x, y: originNode.y, error: 0, displayX: originNode.x, displayY: originNode.y };
  state.sensors.rawGps = { x: originNode.x, y: originNode.y, valid: true };

  // Activate SPaT if route passes Civic Plaza (B)
  state.spat.active = result.path.includes('B') && result.path[0] !== 'B';
  state.spat.seconds = 14;
  state.spat.phase = 'green';

  pushFeed(`Planned ${origin}→${dest} · ${result.distKm.toFixed(1)} km`);
  if (result.chargeStops?.length) {
    pushFeed(`Charger stop at ${result.chargeStops[0].name}`);
  }
  if (flags().v2xHazard) pushFeed('V2X: construction on Main Ave — avoided or flagged');

  animateRouteReveal(result);
  paint();
}

function stopDrive() {
  state.driving = false;
  $('drive-btn').textContent = 'Drive';
}

function toggleDrive() {
  if (!state.route?.ok) return;
  state.driving = !state.driving;
  $('drive-btn').textContent = state.driving ? 'Pause' : 'Drive';
  if (state.driving && state.driveProgress >= 0.999) {
    state.driveProgress = 0;
  }
  if (state.driving) pushFeed('Drive started');
}

function resetPose() {
  stopDrive();
  state.driveProgress = 0;
  if (state.route?.path?.[0]) {
    const n = NODES[state.route.path[0]];
    state.sensors = createSensorState();
    state.sensors.truePose = { x: n.x, y: n.y };
    state.sensors.kalman = { x: n.x, y: n.y, sigma: 4 };
    state.sensors.matched = { x: n.x, y: n.y, error: 0, displayX: n.x, displayY: n.y };
    state.sensors.rawGps = { x: n.x, y: n.y, valid: true };
    renderTurns(0);
    const first = state.turns[0];
    if (first) setHud(first.text.split('·')[0].trim(), 'Pose reset to origin');
  } else {
    state.sensors = createSensorState();
    setHud('Plan a route to begin guidance', 'Map-matched pose · dual-frequency GNSS when outdoors');
  }
  pushFeed('Pose reset');
  paint();
}

function currentEdgeIndex(progress, route) {
  if (!route?.edges?.length) return 0;
  const poly = routePolyline(route);
  const pos = advanceAlongRoute(poly, progress);
  return pos?.seg ?? 0;
}

function tick(now) {
  state.congestionT = now / 400;
  const f = flags();
  state.edges = liveEdges(f);

  // SPaT countdown
  if (state.spat.active) {
    state.spat.t += 1 / 60;
    if (state.spat.t >= 1) {
      state.spat.t = 0;
      state.spat.seconds -= 1;
      if (state.spat.seconds <= 0) {
        if (state.spat.phase === 'green') {
          state.spat.phase = 'yellow';
          state.spat.seconds = 3;
        } else if (state.spat.phase === 'yellow') {
          state.spat.phase = 'red';
          state.spat.seconds = 12;
        } else {
          state.spat.phase = 'green';
          state.spat.seconds = 16;
          if (state.driving) {
            pushFeed('GLOSA: resume · green wave window');
          }
        }
      }
    }
  }

  if (state.driving && state.route?.ok) {
    const speed = 0.0045; // progress per frame ~ slow cruise
    state.driveProgress = Math.min(1, state.driveProgress + speed);
    const poly = routePolyline(state.route);
    const pos = advanceAlongRoute(poly, state.driveProgress);
    const edgeIndex = pos?.seg ?? 0;

    updateSensors(state.sensors, pos, {
      tunnelEnabled: f.tunnelEnabled,
      routeEdges: state.route.edges,
      edgeIndex,
      privacyFuzz: f.privacyFuzz,
      polyline: poly,
    });

    // Active turn
    let turnIdx = 0;
    let seenEdges = 0;
    for (let i = 0; i < state.turns.length; i++) {
      if (state.turns[i].edgeIndex != null) {
        if (state.turns[i].edgeIndex <= edgeIndex) turnIdx = i;
        seenEdges = state.turns[i].edgeIndex;
      } else if (state.turns[i].kind === 'charge' && seenEdges === edgeIndex) {
        turnIdx = i;
      }
    }
    renderTurns(turnIdx);
    const active = state.turns[turnIdx];
    if (active) {
      const short = active.text.split('·')[0].trim();
      let sub = state.sensors.inTunnel
        ? 'Tunnel · dead reckoning · σ rising'
        : 'GNSS lock · map-matched';
      if (state.spat.active && state.route.path.includes('B') && edgeIndex < 2) {
        sub = `GLOSA hint · ${state.spat.phase} in ${state.spat.seconds}s`;
      }
      setHud(short, sub);
    }

    if (state.sensors.inTunnel) {
      // occasional feed
      if (Math.random() < 0.02) pushFeed('IMU dead reckoning · uncertainty growing');
    }

    updateSensorReadouts();
    syncBadges();

    if (state.driveProgress >= 1) {
      stopDrive();
      // Restore outdoor GNSS lock at destination (exited tunnel)
      state.sensors.inTunnel = false;
      state.sensors.gnssLock = true;
      state.sensors.kalman.sigma = Math.min(state.sensors.kalman.sigma, 6);
      state.sensors.rawGps.valid = true;
      syncBadges();
      setHud('Arrived', state.route.powertrain === 'ev'
        ? `Arrival SoC ~${state.route.soc.arrivalSocPct.toFixed(0)}%`
        : 'Trip complete');
      pushFeed('Arrived at destination');
      renderTurns(state.turns.length - 1);
    }
  } else if (state.route?.ok) {
    // still update sensors lightly at rest
    const poly = routePolyline(state.route);
    const pos = advanceAlongRoute(poly, state.driveProgress) || state.sensors.truePose;
    updateSensors(state.sensors, pos, {
      tunnelEnabled: f.tunnelEnabled,
      routeEdges: state.route.edges,
      edgeIndex: currentEdgeIndex(state.driveProgress, state.route),
      privacyFuzz: f.privacyFuzz,
      polyline: poly,
    });
    updateSensorReadouts();
    syncBadges();
  } else {
    syncBadges();
  }

  // Keep route object pointing at fresh edge weights for hazard display
  if (state.route?.ok) {
    state.route.edges = state.route.edges.map((e) => {
      const live = state.edges.find((x) => x.from === e.from && x.to === e.to);
      return live ? { ...e, ...live, weight: live.weight } : e;
    });
    state.route.reveal = state.reveal || 1;
  }

  paint();
  state.raf = requestAnimationFrame(tick);
}

function paint() {
  const canvas = $('map');
  drawScene(canvas, {
    edges: state.edges.length ? state.edges : liveEdges(flags()),
    route: state.route,
    sensors: state.sensors,
    driveProgress: state.driveProgress,
    congestionPulse: flags().trafficMain || flags().trafficSummit ? state.congestionT : 0,
    spat: state.spat,
  });
}

function bind() {
  populateSelects();
  updateBatteryReadout();
  setPowertrain('ev');

  document.querySelectorAll('.seg').forEach((btn) => {
    btn.addEventListener('click', () => setPowertrain(btn.dataset.power));
  });

  $('battery').addEventListener('input', updateBatteryReadout);
  $('plan-route').addEventListener('click', plan);
  $('drive-btn').addEventListener('click', toggleDrive);
  $('reset-btn').addEventListener('click', resetPose);

  for (const id of ['traffic-main', 'traffic-summit', 'v2x-hazard', 'tunnel-dr', 'privacy-mode']) {
    $(id).addEventListener('change', () => {
      if (state.route) {
        // Re-plan when conditions change so traffic/V2X matter
        plan();
      } else {
        paint();
        syncBadges();
      }
    });
  }

  window.addEventListener('resize', () => paint());

  // Initial idle paint at Harbor Gate
  state.edges = liveEdges(flags());
  paint();
  state.raf = requestAnimationFrame(tick);

  // Auto-plan a sensible default once fonts/layout settle
  requestAnimationFrame(() => plan());
}

bind();
