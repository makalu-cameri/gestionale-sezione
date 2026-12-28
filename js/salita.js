import { preparaMonte, accendiMonte, lasciaMonte } from './bianco.js';

const PARTENZA = 1224, ARRIVO = 4807;
let stato = null;

const ridotto = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
const metri = n => Math.round(n).toLocaleString('it-IT') + ' m';

if (!ridotto()) preparaMonte().catch(() => {});

export function avviaSalita() {
  const el = document.getElementById('salita');
  if (!el || stato || ridotto()) return;
  const contatore = document.getElementById('slMetri'), vecchia = document.getElementById('slMonte'), tela = vecchia.cloneNode();
  vecchia.replaceWith(tela);
  el.classList.remove('arrivo', 'via', 'pronto');
  el.hidden = false;
  const s = { p: 0, giro: 0, fine: null, monte: null, atteso: false, inizio: performance.now(), ultimo: performance.now(), raf: 0 };
  stato = s;
  preparaMonte().then(d => { if (stato === s && !s.arrivata) s.monte = accendiMonte(tela, d); }).catch(() => {}).then(() => { s.atteso = true; });
  const passo = t => {
    if (stato !== s) return;
    const dt = Math.min(64, t - s.ultimo);
    s.ultimo = t;
    if (s.atteso || t - s.inizio > 1500) {
      if (s.fine) s.p = Math.min(1, s.p + dt / 900);
      else s.p += (0.86 - s.p) * (1 - Math.exp(-dt / 2000));
    }
    s.giro += (s.p - s.giro) * (1 - Math.exp(-dt / 420));
    if (s.monte) {
      try { s.monte.disegna(s.p, s.giro, s.giro, (t - s.inizio) / 1000); el.classList.add('pronto'); } catch (e) { s.monte = null; el.classList.remove('pronto'); }
    }
    contatore.textContent = metri(s.p >= 1 ? ARRIVO : s.monte ? s.monte.metri(s.p) : PARTENZA + (ARRIVO - PARTENZA) * s.p);
    if (s.fine && s.p >= 1 && !s.arrivata) { s.arrivata = true; arriva(el, s); }
    s.raf = requestAnimationFrame(passo);
  };
  contatore.textContent = metri(PARTENZA);
  s.raf = requestAnimationFrame(passo);
}

function chiudi(el, s) {
  cancelAnimationFrame(s.raf);
  if (stato === s) stato = null;
  if (el) { el.hidden = true; el.classList.remove('arrivo', 'via', 'pronto'); }
  if (s.monte) s.monte.spegni();
  lasciaMonte();
}

function arriva(el, s) {
  el.classList.add('arrivo');
  setTimeout(() => {
    if (stato !== s) return;
    el.classList.add('via');
    setTimeout(() => { if (stato === s) { chiudi(el, s); s.fine(); } }, 450);
  }, 1300);
}

export function fineSalita() {
  if (!stato) return Promise.resolve();
  const s = stato;
  return new Promise(r => { s.fine = r; });
}

export function fermaSalita() {
  if (stato) chiudi(document.getElementById('salita'), stato);
}
