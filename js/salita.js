import { TAPPE, preparaMonte, accendiMonte, lasciaMonte } from './bianco.js';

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
  const tappe = document.getElementById('slTappe');
  tappe.innerHTML = TAPPE.map(([, n]) => `<span><b>${n}</b></span>`).join('');
  el.classList.remove('arrivo', 'via', 'pronto');
  el.hidden = false;
  const segni = [...tappe.children].map(e => ({ e, w: e.firstChild.offsetWidth }));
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
      try { metti(segni, s.monte.disegna(s.p, s.giro, s.giro, (t - s.inizio) / 1000), s.p, el); el.classList.add('pronto'); } catch (e) { s.monte = null; el.classList.remove('pronto'); }
    }
    contatore.textContent = metri(s.p >= 1 ? ARRIVO : s.monte ? s.monte.metri(s.p) : PARTENZA + (ARRIVO - PARTENZA) * s.p);
    if (s.fine && s.p >= 1 && !s.arrivata) { s.arrivata = true; arriva(el, s); }
    s.raf = requestAnimationFrame(passo);
  };
  contatore.textContent = metri(PARTENZA);
  s.raf = requestAnimationFrame(passo);
}

function metti(segni, punti, p, el) {
  if (!punti) return;
  const vetta = punti[punti.length - 1];
  el.querySelector('.sl-band').style.transform = `translate(${vetta.x}px,${vetta.y}px)`;
  const L = el.clientWidth, A = el.clientHeight, presi = [], t = el.querySelector('.sl-benv').getBoundingClientRect();
  segni.map((g, i) => ({ ...g, ...punti[i], i })).reverse().forEach(({ e, w, x, y, si, i }) => {
    const cx = Math.min(L - w / 2 - 10, Math.max(w / 2 + 10, x));
    let su = 30;
    const urta = () => presi.some(r => Math.abs(r.x - cx) < (r.w + w) / 2 + 8 && Math.abs(r.y - (y - su)) < 24);
    while (su < 110 && urta()) su += 6;
    const ok = si && p >= TAPPE[i][0] && x > 6 && x < L - 6 && y < A - 34 && !(y - su < t.bottom + 18 && Math.abs(cx - L / 2) < (w + t.width) / 2 + 8) && !urta();
    e.classList.toggle('su', ok);
    if (!ok) return;
    presi.push({ x: cx, y: y - su, w });
    e.style.transform = `translate(${x}px,${y}px)`;
    e.style.setProperty('--su', su + 'px');
    e.firstChild.style.marginLeft = (cx - x) + 'px';
  });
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
