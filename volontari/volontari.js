import { CONFIG } from '../js/config.js';
import { collega, chiedi, svuota, inSospeso, guasto } from '../js/condivise.js';
import { db, metti, carica, prendiPassi, annulla, dimentica } from './dati.js';
import { esc, oggi } from '../js/modello.js';
import social from '../js/schede/social.js';
import gite from '../js/schede/gite.js';

const $ = s => document.querySelector(s);
const PAGINE = { social, gite };
let token = '';

const primoAnno = () => { const d = [...db.social.filter(p => !p.stato), ...db.gite.filter(p => p.tipo === 'gita')].filter(p => !p.eliminato && p.data >= oggi()).map(p => p.data).sort()[0]; return Number((d || oggi()).slice(0, 4)); };
let attuale = 'social', timer, prima = '', io = null, mie = [], lettura = 0;
const ctx = { db, utente: { nome: '' }, anno: 0, puo: () => true, vai() {}, ridisegna: () => mostra(attuale), avviso, apriFinestra, chiudiFinestra };

function anni() {
  const v = [...new Set([ctx.anno, Number(oggi().slice(0, 4)), ...[...db.social, ...db.gite.filter(p => p.tipo === 'gita' && !p.eliminato)].filter(p => p.data).map(p => Number(p.data.slice(0, 4)))])].sort((a, b) => b - a);
  $('#anno').innerHTML = v.map(a => `<option ${a === ctx.anno ? 'selected' : ''}>${a}</option>`).join('');
}
function mostra(id) {
  attuale = id;
  $('#titolo').textContent = PAGINE[id].titolo;
  $('#azioni').innerHTML = $('#vista').innerHTML = '';
  $('#pagine').hidden = mie.length < 2;
  $('#pagine').innerHTML = mie.map(p => `<button type="button" data-p="${p}" aria-pressed="${p === id}">${esc(PAGINE[p].titolo)}</button>`).join('');
  PAGINE[id].disegna($('#vista'), ctx, $('#azioni'));
}
function avviso(testo) {
  const a = $('#avviso'), lista = prendiPassi();
  a.textContent = testo; a.classList.add('on'); a.classList.toggle('con-annulla', !!lista.length);
  clearTimeout(timer); timer = setTimeout(() => a.classList.remove('on'), lista.length ? 8000 : 2600);
  if (!lista.length) return;
  a.insertAdjacentHTML('beforeend', '<button type="button">Annulla</button><i aria-hidden="true"></i>');
  a.querySelector('button').onclick = () => { annulla(lista); anni(); ctx.ridisegna(); avviso('Annullato: è tutto come prima.'); };
}
const valori = f => [...f.querySelectorAll('input,select,textarea,[aria-pressed]')].map(x => x.type === 'checkbox' ? x.checked : x.getAttribute('aria-pressed') || x.value).join('|');
function apriFinestra(html, fatto) {
  const f = $('#finestra');
  f.innerHTML = '<div class="x-zona"><button type="button" class="x-chiudi" aria-label="Chiudi" title="Chiudi">×</button></div>' + html;
  f.showModal(); fatto?.(f); prima = valori(f);
}
function chiudiFinestra() { prima = ''; $('#finestra').close(); anni(); }
function chiudiChiedendo() {
  const f = $('#finestra');
  if (f.querySelector('.salva-chiedi')) return;
  if (valori(f) === prima) return chiudiFinestra();
  const salva = f.querySelector('button[type="submit"]');
  f.insertAdjacentHTML('beforeend', `<div class="salva-chiedi" role="alertdialog" aria-labelledby="scT"><div class="salva-chiedi-box"><h2 id="scT">Vuoi salvare le modifiche?</h2><p class="muto">Hai cambiato qualcosa in questa finestra e non l'hai ancora salvato.</p><div class="riga-bottoni"><button type="button" class="b" data-sc="resta">Continua a modificare</button><span class="riga-bottoni"><button type="button" class="b b-peri" data-sc="no">Non salvare</button><button type="button" class="b b-pri" data-sc="si">Salva</button></span></div></div></div>`);
  f.querySelector('.salva-chiedi').onclick = e => { const s = e.target.closest('[data-sc]')?.dataset.sc; if (!s) return; f.querySelector('.salva-chiedi').remove(); if (s === 'no') chiudiFinestra(); if (s === 'si') salva.form.requestSubmit(salva); };
}
$('#finestra').addEventListener('click', e => { if (e.target.closest('.x-chiudi')) chiudiChiedendo(); });
$('#finestra').addEventListener('cancel', e => { e.preventDefault(); chiudiChiedendo(); });
$('#anno').onchange = e => { ctx.anno = Number(e.target.value); ctx.ridisegna(); };
$('#pagine').onclick = e => { const p = e.target.closest('[data-p]')?.dataset.p; if (p) mostra(p); };

function esci(messaggio = '') {
  dimentica(); token = ''; io = null; ctx.utente.nome = '';
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  $('#finestra').innerHTML = $('#vista').innerHTML = $('#azioni').innerHTML = $('#chi').textContent = '';
  $('#avviso').classList.remove('on');
  $('#app').hidden = true; $('#accesso').hidden = false; $('#err').textContent = messaggio; $('#guasto').hidden = true;
  window.google?.accounts?.id?.disableAutoSelect();
}
$('#esci').onclick = () => { if (!inSospeso() || confirm('C\'è qualcosa non ancora salvato. Esci lo stesso?')) esci(); };

async function entra(r) {
  const dove = io ? $('#scErr') : $('#err');
  token = r.credential; dove.textContent = 'Un momento…';
  try {
    const chi = await chiedi({ azione: 'entra' });
    if (io && io.email !== chi.email) { token = ''; dove.textContent = `Entra con ${io.email}.`; return; }
    if (io) { dove.textContent = ''; $('#rientro').close(); svuota(); return; }
    mie = chi.pagine.map(p => p.id).filter(p => PAGINE[p]);
    if (!mie.length) { esci('Per ora qui non c\'è una pagina per te.'); return; }
    await carica(mie);
    io = chi; ctx.utente.nome = chi.nome; ctx.anno = primoAnno(); lettura = Date.now();
    dove.textContent = ''; $('#chi').textContent = chi.nome; $('#accesso').hidden = true; $('#app').hidden = false;
    anni(); mostra(mie[0]);
  } catch (e) { dove.textContent = e.message; }
}

collega({
  credenziali: () => ({ token }),
  metti,
  fuori: esci,
  scaduto() { if (io && !$('#rientro').open) $('#rientro').showModal(); },
  cambiato: ricarica,
  stato() {
    const n = inSospeso(), g = guasto();
    $('#chi').textContent = io ? io.nome + (n && !g ? ' · Salvo…' : '') : '';
    $('#guasto').hidden = !g;
    $('#guasto span').textContent = `Non ancora salvato. ${g === 'SCADUTA' ? 'Sei scollegato da Google.' : g}`;
    if (g) $('#avviso').classList.remove('on');
  }
});
function ricarica() { $('#avviso').classList.remove('on'); anni(); if (!$('#finestra').open) ctx.ridisegna(); }
$('#guasto button').onclick = svuota;
$('#rientro').addEventListener('cancel', e => e.preventDefault());
window.addEventListener('beforeunload', e => { if (inSospeso()) e.preventDefault(); });
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !io || inSospeso() || $('#finestra').open || Date.now() - lettura < 120000) return;
  lettura = Date.now();
  try { await carica(mie); if (io && !$('#finestra').open) ricarica(); } catch {}
});

const g = document.createElement('script');
g.src = 'https://accounts.google.com/gsi/client';
g.onload = () => {
  google.accounts.id.initialize({ client_id: CONFIG.condivise.clientId, callback: entra, auto_select: false });
  for (const d of ['#google', '#google2']) google.accounts.id.renderButton($(d), { theme: 'filled_blue', size: 'medium', text: 'signin_with', locale: 'it' });
};
g.onerror = () => { $('#err').textContent = 'Non riesco a raggiungere Google.'; };
document.head.append(g);
