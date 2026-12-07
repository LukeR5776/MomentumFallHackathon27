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
  arrived: false,
  driveProgress: 0,
  reveal: 0,
  revealAnim: null,
  raf: null,
  congestionT: 0,
  spat: { active: false, phase: 'green', seconds: 18, t: 0 },
  feed: [],
  lastTurnIdx: -1,
  lastFeedTunnel: 0,
  planning: false,
};

function flags() {
  return {
    trafficMain: !!$('traffic-main')?.checked,
    trafficSummit: !!$('traffic-summit')?.checked,
    v2xHazard: !!$('v2x-hazard')?.checked,
    tunnelEnabled: !!$('tunnel-dr')?.checked,
    privacyFuzz: !!$('privacy-mode')?.checked,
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
  const batteryField = $('battery-field');
  if (batteryField) batteryField.hidden = mode !== 'ev';
}

function pushFeed(msg) {
  state.feed.unshift(msg);
  state.feed = state.feed.slice(0, 8);
  const ul = $('feed');
  if (!ul) return;
  ul.innerHTML = state.feed.map((m) => `<li>${escapeHtml(m)}</li>`).join('');
}

function escapeHtml(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function updateBatteryReadout() {
  const el = $('battery-readout');
  const input = $('battery');
  if (el && input) el.textContent = `${input.value}%`;
}

function syncBadges() {
  const f = flags();
  const badge = $('badge-gnss');
  if (!badge) return;
  if (state.sensors.inTunnel) {
    badge.textContent = 'DR · GNSS denied';
    badge.classList.add('warn');
  } else {
    badge.textContent = 'GNSS L1+L5';
    badge.classList.remove('warn');
  }
  const privacy = $('badge-privacy');
  if (privacy) privacy.hidden = !f.privacyFuzz;

  const spatBadge = $('badge-spat');
  if (!spatBadge) return;
  if (state.spat.active) {
    spatBadge.hidden = false;
    spatBadge.textContent = `SPaT · ${state.spat.phase} ${state.spat.seconds}s`;
  } else {
    spatBadge.hidden = true;
  }
}

function renderTurns(activeIndex = -1) {
  if (activeIndex === state.lastTurnIdx && state.turns.length) return;
  state.lastTurnIdx = activeIndex;
  const ol = $('turns');
  if (!ol) return;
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
  const set = (id, text) => {
    const el = $(id);
    if (el) el.textContent = text;
  };
  if (!route?.ok) {
    set('m-time', '—');
    set('m-soc', '—');
    set('m-energy', '—');
    set('m-stops', '—');
    return;
  }
  const mins = Math.round((route.timeHours || 0) * 60);
  set('m-time', mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)}h ${mins % 60}m`);
  if (route.powertrain === 'ev' && route.soc && Number.isFinite(route.soc.arrivalSocPct)) {
    set('m-soc', `${route.soc.arrivalSocPct.toFixed(0)}%`);
    set('m-energy', `${Number(route.soc.energyKwh || 0).toFixed(1)} kWh`);
  } else {
    set('m-soc', 'n/a');
    set('m-energy', 'n/a');
  }
  set('m-stops', String(route.chargeStops?.length ?? 0));
}

function updateSensorReadouts() {
  const s = state.sensors;
  const match = $('m-match');
  const sigma = $('m-sigma');
  if (match) match.textContent = `${Number(s.matched.error || 0).toFixed(1)} px`;
  if (sigma) sigma.textContent = `${Number(s.kalman.sigma || 0).toFixed(1)} (eng.)`;
}

function setHud(next, sub) {
  const n = $('hud-next');
  const s = $('hud-sub');
  if (n) n.textContent = next;
  if (s) s.textContent = sub;
}

function setDriveEnabled(enabled) {
  const btn = $('drive-btn');
  if (!btn) return;
  btn.disabled = !enabled;
  btn.title = enabled ? 'Play or pause the live drive' : 'Plan a feasible route first';
  if (!enabled) btn.textContent = 'Drive';
}

function animateRouteReveal(route) {
  if (state.revealAnim) cancelAnimationFrame(state.revealAnim);
  const start = performance.now();
  const dur = 700;
  const tickReveal = (now) => {
    if (state.route !== route) {
      state.revealAnim = null;
      return;
    }
    const t = Math.min(1, (now - start) / dur);
    state.reveal = easeOut(t);
    route.reveal = state.reveal;
    paint();
    if (t < 1) state.revealAnim = requestAnimationFrame(tickReveal);
    else state.revealAnim = null;
  };
  state.revealAnim = requestAnimationFrame(tickReveal);
}

function easeOut(t) {
  return 1 - Math.pow(1 - t, 3);
}

function seedSensorsAt(nodeId) {
  const originNode = NODES[nodeId];
  if (!originNode) return;
  state.sensors = createSensorState();
  state.sensors.truePose = { x: originNode.x, y: originNode.y };
  state.sensors.kalman = { x: originNode.x, y: originNode.y, sigma: 4 };
  state.sensors.matched = {
    x: originNode.x,
    y: originNode.y,
    error: 0,
    displayX: originNode.x,
    displayY: originNode.y,
  };
  state.sensors.rawGps = { x: originNode.x, y: originNode.y, valid: true };
  state.sensors.inTunnel = false;
  state.sensors.gnssLock = true;
}

function clearRouteUi(message, sub) {
  state.route = null;
  state.turns = [];
  state.arrived = false;
  state.driveProgress = 0;
  state.lastTurnIdx = -2;
  renderTurns();
  updateMetrics(null);
  setDriveEnabled(false);
  stopDrive();
  setHud(message, sub);
}

function plan() {
  if (state.planning) return;
  state.planning = true;
  try {
    stopDrive();
    const origin = $('origin')?.value;
    const dest = $('destination')?.value;
    const hint = $('route-hint');
    if (!origin || !dest || !hint) return;
    hint.classList.remove('error');

    if (origin === dest) {
      clearRouteUi('Choose a different destination', 'Origin equals destination');
      hint.textContent = 'Origin and destination are the same. Choose different nodes.';
      hint.classList.add('error');
      pushFeed(`Plan blocked: ${origin}→${dest} (same node)`);
      paint();
      return;
    }

    state.edges = liveEdges(flags());
    const battery = Number($('battery')?.value ?? 72);
    const startSocPct = Number.isFinite(battery) ? Math.min(100, Math.max(1, battery)) : 72;

    let result;
    try {
      result = planRoute(state.edges, origin, dest, {
        powertrain: state.powertrain,
        startSocPct,
      });
    } catch (err) {
      clearRouteUi('Planner error', 'Could not compute a route');
      hint.textContent = 'Planner failed unexpectedly. Try different options.';
      hint.classList.add('error');
      pushFeed(`Plan error: ${err.message || err}`);
      paint();
      return;
    }

    if (!result?.ok) {
      clearRouteUi('No feasible route', result?.reason || 'No route');
      hint.textContent = result?.reason || 'No feasible route.';
      hint.classList.add('error');
      if (result?.attempt) {
        updateMetrics({
          ok: true,
          ...result.attempt,
          powertrain: state.powertrain,
          soc: result.soc,
          chargeStops: [],
        });
      }
      if (result?.soc && !result.soc.feasible && Number.isFinite(result.soc.arrivalSocPct)) {
        const el = $('m-soc');
        if (el) el.textContent = `fail · ${result.soc.arrivalSocPct.toFixed(0)}%`;
      }
      pushFeed(`Plan failed: ${result?.reason || 'unknown'}`);
      paint();
      return;
    }

    result.reveal = 0;
    state.route = result;
    state.turns = turnByTurn(result);
    state.driveProgress = 0;
    state.arrived = false;
    state.lastTurnIdx = -2;
    hint.textContent = result.note || 'Route ready. Sample city graph — educational only.';
    renderTurns(0);
    updateMetrics(result);
    setDriveEnabled(true);

    const first = state.turns[0];
    if (first) {
      const short = first.kind === 'charge'
        ? first.text
        : first.text.split('·')[0].trim();
      setHud(short, `${result.distKm.toFixed(1)} km · ~${Math.round(result.timeHours * 60)} min`);
    } else {
      setHud('Route ready', result.note || 'Map-matched guidance armed');
    }

    seedSensorsAt(origin);

    state.spat.active = result.path.includes('B') && result.path[0] !== 'B';
    state.spat.seconds = 14;
    state.spat.phase = 'green';
    state.spat.t = 0;

    pushFeed(`Planned ${origin}→${dest} · ${result.distKm.toFixed(1)} km`);
    if (result.chargeStops?.length) {
      pushFeed(`Charger stop at ${result.chargeStops[0].name}`);
    }
    if (flags().v2xHazard) pushFeed('V2X: construction on Main Ave — avoided or flagged');

    animateRouteReveal(result);
    paint();
  } finally {
    state.planning = false;
  }
}

function stopDrive() {
  state.driving = false;
  const btn = $('drive-btn');
  if (btn && !btn.disabled) btn.textContent = 'Drive';
}

function toggleDrive() {
  if (!state.route?.ok) return;
  if (state.arrived || state.driveProgress >= 0.999) {
    state.driveProgress = 0;
    state.arrived = false;
    seedSensorsAt(state.route.path[0]);
    state.lastTurnIdx = -2;
    renderTurns(0);
  }
  state.driving = !state.driving;
  const btn = $('drive-btn');
  if (btn) btn.textContent = state.driving ? 'Pause' : 'Drive';
  if (state.driving) pushFeed('Drive started');
}

function resetPose() {
  stopDrive();
  state.driveProgress = 0;
  state.arrived = false;
  if (state.route?.path?.[0]) {
    seedSensorsAt(state.route.path[0]);
    state.lastTurnIdx = -2;
    renderTurns(0);
    const first = state.turns[0];
    if (first) setHud(first.text.split('·')[0].trim(), 'Pose reset to origin');
  } else {
    state.sensors = createSensorState();
    setHud('Plan a route to begin guidance', 'Map-matched pose · dual-frequency GNSS when outdoors');
  }
  pushFeed('Pose reset');
  syncBadges();
  paint();
}

function currentEdgeIndex(progress, route) {
  if (!route?.edges?.length) return 0;
  const poly = routePolyline(route);
  const pos = advanceAlongRoute(poly, progress);
  return pos?.seg ?? 0;
}

function markArrived() {
  stopDrive();
  state.arrived = true;
  state.driveProgress = 1;
  state.sensors.inTunnel = false;
  state.sensors.gnssLock = true;
  state.sensors.kalman.sigma = Math.min(state.sensors.kalman.sigma, 6);
  state.sensors.rawGps.valid = true;
  syncBadges();
  const soc = state.route?.soc?.arrivalSocPct;
  setHud(
    'Arrived',
    state.route?.powertrain === 'ev' && Number.isFinite(soc)
      ? `Arrival SoC ~${soc.toFixed(0)}%`
      : 'Trip complete',
  );
  pushFeed('Arrived at destination');
  state.lastTurnIdx = -2;
  renderTurns(Math.max(0, state.turns.length - 1));
}

function tick(now) {
  state.congestionT = now / 400;
  const f = flags();
  state.edges = liveEdges(f);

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
          if (state.driving && now - state.lastFeedTunnel > 8000) {
            pushFeed('GLOSA: resume · green wave window');
            state.lastFeedTunnel = now;
          }
        }
      }
    }
  }

  if (state.driving && state.route?.ok && !state.arrived) {
    const speed = 0.0032; // ~5–7s typical trip; keeps mid-drive toggles testable
    state.driveProgress = Math.min(1, state.driveProgress + speed);
    const poly = routePolyline(state.route);
    const pos = advanceAlongRoute(poly, state.driveProgress);
    if (!pos || !Number.isFinite(pos.x)) {
      stopDrive();
      pushFeed('Drive aborted · invalid pose');
    } else {
      const edgeIndex = pos.seg ?? 0;
      updateSensors(state.sensors, pos, {
        tunnelEnabled: f.tunnelEnabled,
        routeEdges: state.route.edges,
        edgeIndex,
        privacyFuzz: f.privacyFuzz,
        polyline: poly,
      });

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

      if (state.sensors.inTunnel && now - state.lastFeedTunnel > 2500) {
        pushFeed('IMU dead reckoning · uncertainty growing');
        state.lastFeedTunnel = now;
      }

      updateSensorReadouts();
      syncBadges();

      if (state.driveProgress >= 1) markArrived();
    }
  } else if (state.route?.ok && !state.arrived) {
    const poly = routePolyline(state.route);
    const pos = advanceAlongRoute(poly, state.driveProgress) || state.sensors.truePose;
    if (pos && Number.isFinite(pos.x)) {
      updateSensors(state.sensors, pos, {
        tunnelEnabled: f.tunnelEnabled,
        routeEdges: state.route.edges,
        edgeIndex: currentEdgeIndex(state.driveProgress, state.route),
        privacyFuzz: f.privacyFuzz,
        polyline: poly,
      });
    }
    updateSensorReadouts();
    syncBadges();
  } else {
    // Arrived or no route: keep outdoor lock stable, still refresh GNSS jitter outdoors
    if (state.arrived && state.route?.ok) {
      state.sensors.inTunnel = false;
      state.sensors.gnssLock = true;
      const destId = state.route.path.at(-1);
      const dest = NODES[destId];
      if (dest) {
        updateSensors(state.sensors, { x: dest.x, y: dest.y }, {
          tunnelEnabled: false,
          routeEdges: [],
          edgeIndex: 0,
          privacyFuzz: f.privacyFuzz,
          polyline: routePolyline(state.route),
        });
        state.sensors.inTunnel = false;
        state.sensors.kalman.sigma = Math.min(state.sensors.kalman.sigma, 6);
      }
    }
    syncBadges();
    updateSensorReadouts();
  }

  if (state.route?.ok) {
    state.route.edges = state.route.edges.map((e) => {
      const live = state.edges.find((x) => x.from === e.from && x.to === e.to);
      return live ? { ...e, traffic: live.traffic, hazard: live.hazard, blocked: live.blocked, timeHours: live.timeHours, weight: live.weight, effectiveSpeed: live.effectiveSpeed } : e;
    });
    state.route.reveal = state.reveal || 1;
  }

  paint();
  state.raf = requestAnimationFrame(tick);
}

function paint() {
  const canvas = $('map');
  if (!canvas) return;
  try {
    drawScene(canvas, {
      edges: state.edges.length ? state.edges : liveEdges(flags()),
      route: state.route,
      sensors: state.sensors,
      driveProgress: state.driveProgress,
      congestionPulse: flags().trafficMain || flags().trafficSummit ? state.congestionT : 0,
      spat: state.spat,
    });
  } catch (err) {
    console.warn('[smartnav] paint failed', err);
  }
}

function bind() {
  populateSelects();
  updateBatteryReadout();
  setPowertrain('ev');

  document.querySelectorAll('.seg').forEach((btn) => {
    btn.addEventListener('click', () => {
      setPowertrain(btn.dataset.power);
      // Powertrain changes energy feasibility — replan if a trip is selected
      plan();
    });
  });

  $('battery')?.addEventListener('input', updateBatteryReadout);
  $('battery')?.addEventListener('change', () => {
    if (state.powertrain === 'ev') plan();
  });
  $('plan-route')?.addEventListener('click', plan);
  $('drive-btn')?.addEventListener('click', toggleDrive);
  $('reset-btn')?.addEventListener('click', resetPose);
  $('origin')?.addEventListener('change', plan);
  $('destination')?.addEventListener('change', plan);

  // Traffic / V2X change topology or weights → replan.
  // Privacy / tunnel only affect sensors — do not wipe the active drive.
  for (const id of ['traffic-main', 'traffic-summit', 'v2x-hazard']) {
    $(id)?.addEventListener('change', () => plan());
  }
  for (const id of ['tunnel-dr', 'privacy-mode']) {
    $(id)?.addEventListener('change', () => {
      syncBadges();
      // Force one sensor refresh without resetting progress
      if (state.route?.ok && !state.arrived) {
        const poly = routePolyline(state.route);
        const pos = advanceAlongRoute(poly, state.driveProgress) || state.sensors.truePose;
        if (pos) {
          updateSensors(state.sensors, pos, {
            tunnelEnabled: flags().tunnelEnabled,
            routeEdges: state.route.edges,
            edgeIndex: currentEdgeIndex(state.driveProgress, state.route),
            privacyFuzz: flags().privacyFuzz,
            polyline: poly,
          });
          updateSensorReadouts();
        }
      }
      paint();
    });
  }

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => paint(), 80);
  });

  state.edges = liveEdges(flags());
  paint();
  state.raf = requestAnimationFrame(tick);
  requestAnimationFrame(() => plan());
}

bind();
