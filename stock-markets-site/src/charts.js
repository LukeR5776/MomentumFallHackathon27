/**
 * Illustrative market charts (sample series only — not live feeds).
 * TODO(shell): candidate for helpers if reused across sites
 */

const RISE = '#1f6b5c';
const FALL = '#8b3a2f';
const INK = '#102033';
const GRID = 'rgba(16, 32, 51, 0.1)';
const FILL = 'rgba(31, 107, 92, 0.18)';

function seededRandom(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Deterministic OHLC-ish series for illustration */
export function makeSeries(count, seed, base, volatility = 0.012) {
  const rand = seededRandom(seed);
  const points = [];
  let price = base;
  for (let i = 0; i < count; i += 1) {
    const drift = (rand() - 0.48) * volatility * price;
    const open = price;
    const close = price + drift;
    const high = Math.max(open, close) + rand() * volatility * price * 0.4;
    const low = Math.min(open, close) - rand() * volatility * price * 0.4;
    const volume = 40 + rand() * 80;
    points.push({ open, high, low, close, volume });
    price = close;
  }
  return points;
}

function cssVar(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function fitCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.floor(rect.width));
  const h = Math.max(1, Math.floor(rect.height));
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function drawGrid(ctx, w, h, pad) {
  ctx.strokeStyle = GRID;
  ctx.lineWidth = 1;
  for (let i = 1; i < 5; i += 1) {
    const y = pad.top + ((h - pad.top - pad.bottom) * i) / 5;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
  }
}

/** Full session chart: candles + volume + crosshair readout */
export function mountSessionChart(canvas, opts = {}) {
  const series = opts.series || makeSeries(48, 42, 5412, 0.008);
  const labelEl = opts.labelEl;
  let hover = null;
  let raf = 0;
  let t0 = performance.now();
  let visible = 0;

  const pad = { top: 28, right: 18, bottom: 36, left: 18 };

  function draw(now) {
    const { ctx, w, h } = fitCanvas(canvas);
    ctx.clearRect(0, 0, w, h);

    const chartH = h - pad.top - pad.bottom;
    const volH = chartH * 0.22;
    const priceH = chartH - volH - 10;
    const n = Math.max(2, Math.floor(series.length * Math.min(1, visible)));
    const slice = series.slice(0, n);
    if (!slice.length) return;

    let min = Infinity;
    let max = -Infinity;
    let maxVol = 0;
    for (const p of slice) {
      min = Math.min(min, p.low);
      max = Math.max(max, p.high);
      maxVol = Math.max(maxVol, p.volume);
    }
    const range = max - min || 1;
    const plotW = w - pad.left - pad.right;
    const step = plotW / Math.max(slice.length, 1);

    drawGrid(ctx, w, h, pad);

    // Volume
    for (let i = 0; i < slice.length; i += 1) {
      const p = slice[i];
      const x = pad.left + i * step + step * 0.15;
      const bw = Math.max(1.5, step * 0.55);
      const vh = (p.volume / maxVol) * volH;
      const y = h - pad.bottom - vh;
      ctx.fillStyle = p.close >= p.open ? 'rgba(31,107,92,0.35)' : 'rgba(139,58,47,0.35)';
      ctx.fillRect(x, y, bw, vh);
    }

    // Candles
    for (let i = 0; i < slice.length; i += 1) {
      const p = slice[i];
      const cx = pad.left + i * step + step / 2;
      const yHigh = pad.top + ((max - p.high) / range) * priceH;
      const yLow = pad.top + ((max - p.low) / range) * priceH;
      const yOpen = pad.top + ((max - p.open) / range) * priceH;
      const yClose = pad.top + ((max - p.close) / range) * priceH;
      const up = p.close >= p.open;
      ctx.strokeStyle = up ? RISE : FALL;
      ctx.fillStyle = up ? RISE : FALL;
      ctx.lineWidth = Math.max(1.5, step * 0.08);
      ctx.beginPath();
      ctx.moveTo(cx, yHigh);
      ctx.lineTo(cx, yLow);
      ctx.stroke();
      const top = Math.min(yOpen, yClose);
      const bh = Math.max(3, Math.abs(yClose - yOpen));
      const bodyW = Math.max(3.5, step * 0.62);
      ctx.fillRect(cx - bodyW / 2, top, bodyW, bh);
    }

    // Soft fill under close line
    const last = slice[slice.length - 1];
    const lastX = pad.left + (slice.length - 1) * step + step / 2;
    const lastY = pad.top + ((max - last.close) / range) * priceH;
    const firstX = pad.left + step / 2;

    ctx.beginPath();
    slice.forEach((p, i) => {
      const x = pad.left + i * step + step / 2;
      const y = pad.top + ((max - p.close) / range) * priceH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(lastX, pad.top + priceH);
    ctx.lineTo(firstX, pad.top + priceH);
    ctx.closePath();
    ctx.fillStyle = FILL;
    ctx.fill();

    // Overlay line (close)
    ctx.beginPath();
    ctx.strokeStyle = cssVar('--verdigris', RISE);
    ctx.lineWidth = 2;
    slice.forEach((p, i) => {
      const x = pad.left + i * step + step / 2;
      const y = pad.top + ((max - p.close) / range) * priceH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Live-feel pulse on last candle
    const pulse = 0.5 + 0.5 * Math.sin((now - t0) / 420);
    ctx.beginPath();
    ctx.fillStyle = `rgba(31,107,92,${0.35 + pulse * 0.45})`;
    ctx.arc(lastX, lastY, 4 + pulse * 2, 0, Math.PI * 2);
    ctx.fill();

    // Price tag
    ctx.fillStyle = INK;
    ctx.font = '600 12px Syne, sans-serif';
    const tag = last.close.toFixed(2);
    ctx.fillText(tag, Math.min(w - pad.right - 64, lastX + 8), lastY - 8);

    if (hover != null && hover >= 0 && hover < slice.length) {
      const p = slice[hover];
      const x = pad.left + hover * step + step / 2;
      ctx.strokeStyle = 'rgba(16,32,51,0.35)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x, pad.top);
      ctx.lineTo(x, h - pad.bottom);
      ctx.stroke();
      ctx.setLineDash([]);
      if (labelEl) {
        labelEl.textContent = `Bar ${hover + 1} · O ${p.open.toFixed(2)}  H ${p.high.toFixed(2)}  L ${p.low.toFixed(2)}  C ${p.close.toFixed(2)} · sample`;
      }
    } else if (labelEl) {
      const chg = ((last.close - slice[0].open) / slice[0].open) * 100;
      const sign = chg >= 0 ? '+' : '';
      labelEl.textContent = `Illustrative S&P-style session · ${last.close.toFixed(2)} (${sign}${chg.toFixed(2)}%) · not a live feed`;
    }
  }

  function loop(now) {
    if (visible < 1) visible = Math.min(1, visible + 0.018);
    draw(now);
    raf = requestAnimationFrame(loop);
  }

  function onMove(e) {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const plotW = rect.width - pad.left - pad.right;
    const step = plotW / Math.max(series.length, 1);
    hover = Math.floor((x - pad.left) / step);
  }

  function onLeave() {
    hover = null;
  }

  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  raf = requestAnimationFrame(loop);

  const ro = new ResizeObserver(() => draw(performance.now()));
  ro.observe(canvas);

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerleave', onLeave);
  };
}

/** Compact sparkline for index rows */
export function mountSparkline(canvas, series, up) {
  function draw() {
    const { ctx, w, h } = fitCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    let min = Infinity;
    let max = -Infinity;
    for (const p of series) {
      min = Math.min(min, p.close);
      max = Math.max(max, p.close);
    }
    const range = max - min || 1;
    const color = up ? RISE : FALL;

    ctx.beginPath();
    series.forEach((p, i) => {
      const x = (i / (series.length - 1)) * w;
      const y = h - ((p.close - min) / range) * (h - 4) - 2;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.75;
    ctx.stroke();

    // area
    const last = series[series.length - 1];
    const lastX = w;
    const lastY = h - ((last.close - min) / range) * (h - 4) - 2;
    ctx.lineTo(lastX, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = up ? 'rgba(31,107,92,0.12)' : 'rgba(139,58,47,0.12)';
    ctx.fill();

    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.arc(lastX - 1, lastY, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  draw();
  const ro = new ResizeObserver(draw);
  ro.observe(canvas);
  return () => ro.disconnect();
}

/** Multi-index comparison area chart */
export function mountCompareChart(canvas) {
  const a = makeSeries(40, 7, 100, 0.01).map((p) => p.close);
  const b = makeSeries(40, 11, 100, 0.009).map((p) => p.close);
  const c = makeSeries(40, 19, 100, 0.011).map((p) => p.close);
  const colors = ['#1f6b5c', '#102033', '#8b3a2f'];
  const sets = [a, b, c];

  function draw() {
    const { ctx, w, h } = fitCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const pad = 16;
    let min = Infinity;
    let max = -Infinity;
    for (const s of sets) {
      for (const v of s) {
        min = Math.min(min, v);
        max = Math.max(max, v);
      }
    }
    const range = max - min || 1;
    drawGrid(ctx, w, h, { top: pad, right: pad, bottom: pad, left: pad });

    sets.forEach((s, si) => {
      ctx.beginPath();
      s.forEach((v, i) => {
        const x = pad + (i / (s.length - 1)) * (w - pad * 2);
        const y = pad + ((max - v) / range) * (h - pad * 2);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = colors[si];
      ctx.lineWidth = si === 0 ? 2.5 : 1.75;
      ctx.globalAlpha = si === 0 ? 1 : 0.7;
      ctx.stroke();
      ctx.globalAlpha = 1;
    });
  }

  draw();
  const ro = new ResizeObserver(draw);
  ro.observe(canvas);
  return () => ro.disconnect();
}
