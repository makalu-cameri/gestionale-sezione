const PARTENZA = 1191, ARRIVO = 4554;
let stato = null;

const ridotto = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
const metri = n => Math.round(n).toLocaleString('it-IT') + ' m';

export function avviaSalita() {
  const el = document.getElementById('salita');
  if (!el || stato || ridotto()) return;
  const via = document.getElementById('slVia');
  const traccia = document.getElementById('slTraccia');
  const omino = document.getElementById('slOmino');
  const contatore = document.getElementById('slMetri');
  const lungo = via.getTotalLength();
  traccia.style.strokeDasharray = `${lungo} ${lungo}`;
  el.classList.remove('arrivo', 'via');
  el.hidden = false;
  const s = { p: 0, fine: null, ultimo: performance.now(), raf: 0 };
  stato = s;
  const disegna = p => {
    const pt = via.getPointAtLength(lungo * p);
    omino.setAttribute('cx', pt.x.toFixed(1));
    omino.setAttribute('cy', pt.y.toFixed(1));
    traccia.style.strokeDashoffset = (lungo * (1 - p)).toFixed(1);
    contatore.textContent = metri(PARTENZA + (ARRIVO - PARTENZA) * p);
  };
  const passo = t => {
    if (stato !== s) return;
    const dt = Math.min(64, t - s.ultimo);
    s.ultimo = t;
    if (s.fine) s.p = Math.min(1, s.p + dt / 650);
    else s.p += (0.86 - s.p) * (1 - Math.exp(-dt / 1700));
    disegna(s.p);
    if (s.fine && s.p >= 1) { arriva(el, s); return; }
    s.raf = requestAnimationFrame(passo);
  };
  disegna(0);
  s.raf = requestAnimationFrame(passo);
}

function arriva(el, s) {
  el.classList.add('arrivo');
  setTimeout(() => {
    el.classList.add('via');
    setTimeout(() => {
      el.hidden = true;
      el.classList.remove('arrivo', 'via');
      if (stato === s) stato = null;
      s.fine();
    }, 450);
  }, 1100);
}

export function fineSalita() {
  if (!stato) return Promise.resolve();
  const s = stato;
  return new Promise(r => { s.fine = r; });
}

export function fermaSalita() {
  if (!stato) return;
  cancelAnimationFrame(stato.raf);
  stato = null;
  const el = document.getElementById('salita');
  if (el) { el.hidden = true; el.classList.remove('arrivo', 'via'); }
}
