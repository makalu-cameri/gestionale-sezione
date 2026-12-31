import { CONFIG } from './config.js';
import { esc } from './modello.js';

export const attive = () => !!CONFIG.condivise?.porta;
let ganci = { credenziali: () => ({}), stato() {}, scaduto() {}, fuori() {}, metti() {}, cambiato() {} };
let coda = [], corre = false, errore = '';
const visti = new Map(), foto = new Map();

export const collega = g => { ganci = { ...ganci, ...g }; };
export const inSospeso = () => coda.length;
export const guasto = () => coda.length ? errore : '';
const timbro = r => r.modificatoIl || r.inseritoIl || '';

export async function chiedi(corpo) {
  const chi = ganci.credenziali();
  let r;
  try {
    r = await fetch(CONFIG.condivise.porta, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...chi, ...corpo }), signal: AbortSignal.timeout(90000) }).then(x => x.json());
  } catch { throw new Error('Non riesco a collegarmi.'); }
  if (r.scaduto) { ganci.scaduto(); throw Object.assign(new Error('Sei scollegato da Google.'), { scaduta: true }); }
  if (r.fuori) { coda = []; ganci.fuori(r.errore); }
  if (r.errore) throw new Error(r.errore);
  return r;
}

export async function leggi(pagina = 'social') {
  if (coda.length) throw new Error('C\'è un salvataggio in corso.');
  const { righe } = await chiedi({ azione: 'leggi', pagina });
  if (coda.length) return null;
  for (const k of [...visti.keys()]) if (k.startsWith(pagina + ' ')) visti.delete(k);
  righe.forEach(r => visti.set(pagina + ' ' + r.id, timbro(r)));
  return righe;
}

export function manda(righe, pagina = 'social') {
  for (let i = 0; i < righe.length; i += 10) coda.push(Object.assign(righe.slice(i, i + 10).map(r => pagina === 'social' ? { gruppo: '', ...r } : { ...r }), { pagina }));
  ganci.stato();
  svuota();
}

export async function svuota() {
  if (corre || !coda.length) return;
  corre = true; errore = '';
  ganci.stato();
  while (coda.length) {
    const righe = coda[0], pagina = righe.pagina, k = id => pagina + ' ' + id;
    try {
      const r = await chiedi({ azione: 'salva', pagina, righe: righe.map(x => ({ ...x, visto: visti.get(k(x.id)) || '' })) });
      if (coda[0] !== righe) continue;
      if (r.altrui) {
        const mia = await quale(r.altrui[0], righe.find(x => x.id === r.altrui[0].id));
        if (coda[0] !== righe) continue;
        if (mia === null) { errore = 'Devi ancora scegliere quale tenere.'; break; }
        r.altrui.forEach(x => visti.set(k(x.id), timbro(x)));
        if (mia) continue;
        coda.shift();
        r.altrui.forEach(x => ganci.metti(x, pagina));
        ganci.cambiato(pagina);
      } else {
        coda.shift();
        r.righe.forEach(x => visti.set(k(x.id), timbro(x)));
      }
      ganci.stato();
    } catch (e) { errore = e.scaduta ? 'SCADUTA' : e.message; break; }
  }
  corre = false;
  ganci.stato();
}

function quale(loro, mia) {
  return new Promise(ok => {
    const d = document.createElement('dialog'), di = x => x.titolo || [x.nome, x.cognome].filter(Boolean).join(' '), nome = di(loro) || di(mia) || 'questa riga';
    d.setAttribute('aria-labelledby', 'altT');
    d.innerHTML = `<div class="modulo"><h2 id="altT">Quale tieni?</h2><p class="muto" style="margin:0">${loro.eliminato ? `«${esc(nome)}» è stato eliminato da un'altra persona mentre lo cambiavi.` : `${esc(loro.modificatoDa || loro.inseritoDa)} ha cambiato «${esc(nome)}» mentre ci lavoravi tu.`}</p>
      <div class="riga-bottoni"><button type="button" class="b" data-s="loro">${loro.eliminato ? 'Lascia eliminato' : 'Tieni la sua'}</button><button type="button" class="b b-pri" data-s="mia">Tieni la mia</button></div></div>`;
    d.oncancel = e => e.preventDefault();
    d.onclose = () => { d.remove(); ok(null); };
    d.onclick = e => { const s = e.target.closest('[data-s]')?.dataset.s; if (s) { ok(s === 'mia'); d.close(); } };
    document.querySelector('#avviso').classList.remove('on');
    document.body.append(d);
    d.showModal();
  });
}

export async function caricaFoto(file, nome) {
  const dati = await new Promise((ok, no) => { const l = new FileReader(); l.onload = () => ok(l.result.split(',')[1]); l.onerror = () => no(new Error('la foto non si legge.')); l.readAsDataURL(file); });
  const { id } = await chiedi({ azione: 'carica', pagina: 'social', nome, dati });
  foto.set(id, file);
  return id;
}

export async function leggiFoto(id) {
  if (!foto.has(id)) {
    const { dati } = await chiedi({ azione: 'foto', pagina: 'social', id });
    foto.set(id, new Blob([Uint8Array.from(atob(dati), c => c.charCodeAt(0))], { type: 'image/jpeg' }));
  }
  return foto.get(id);
}

export function dimentica() { coda = []; errore = ''; visti.clear(); foto.clear(); }
