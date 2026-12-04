import {
  makeSeries,
  mountSessionChart,
  mountSparkline,
  mountCompareChart,
} from './charts.js';

const yearEl = document.getElementById('year');
if (yearEl) {
  yearEl.textContent = String(new Date().getFullYear());
}

/* Scroll reveals */
const revealEls = document.querySelectorAll('[data-reveal]');
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const delay = Number(entry.target.getAttribute('data-reveal-delay') || 0);
        window.setTimeout(() => {
          entry.target.classList.add('is-visible');
        }, delay);
        io.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
  );
  revealEls.forEach((el) => io.observe(el));
} else {
  revealEls.forEach((el) => el.classList.add('is-visible'));
}

/* Illustrative charts */
const sessionCanvas = document.getElementById('session-chart');
const sessionReadout = document.getElementById('session-readout');
if (sessionCanvas) {
  mountSessionChart(sessionCanvas, {
    series: makeSeries(52, 42, 5412, 0.0085),
    labelEl: sessionReadout,
  });
}

const compareCanvas = document.getElementById('compare-chart');
if (compareCanvas) {
  mountCompareChart(compareCanvas);
}

const sparkMap = {
  spx: { seed: 3, base: 5400, up: true },
  ndx: { seed: 9, base: 17000, up: true },
  dji: { seed: 14, base: 39200, up: false },
  ukx: { seed: 21, base: 8100, up: true },
  nk: { seed: 27, base: 38600, up: false },
};

document.querySelectorAll('canvas[data-spark]').forEach((canvas) => {
  const key = canvas.getAttribute('data-spark');
  const cfg = sparkMap[key];
  if (!cfg) return;
  const series = makeSeries(28, cfg.seed, cfg.base, 0.01);
  // Force last direction to match displayed %
  if (cfg.up && series[series.length - 1].close < series[0].close) {
    series.reverse();
  }
  if (!cfg.up && series[series.length - 1].close > series[0].close) {
    series.reverse();
  }
  mountSparkline(canvas, series, cfg.up);
});

/* Subscribe form — local demo only */
const form = document.getElementById('subscribe-form');
const status = document.getElementById('form-status');

form?.addEventListener('submit', (event) => {
  event.preventDefault();
  const email = new FormData(form).get('email');
  if (typeof email !== 'string' || !email.includes('@')) {
    if (status) status.textContent = 'Enter a valid email to continue.';
    return;
  }
  if (status) {
    status.textContent =
      'Thanks — this demo records nothing. Meridian briefings are illustrative only.';
  }
  form.reset();
});
