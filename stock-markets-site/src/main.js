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
