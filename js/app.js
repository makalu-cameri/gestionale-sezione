import { CONFIG } from './config.js';
import { db, carica, suStato, riprova, salvataggiInSospeso, creaFoglio, trovaFoglio, impostaChi } from './dati.js';
import { accedi, clientId, foglioId, ricordaClientId, ricordaFoglio, sessioneValida, emailCollegata } from './google.js';
import { esc } from './modello.js';
import { icona } from './icone.js';
import './visore.js';
import { avviaSalita, fineSalita, fermaSalita } from './salita.js';
import panoramica from './schede/panoramica.js';
import primaNota from './schede/primanota.js';
import bilancio from './schede/bilancio.js';
import amministrazione from './schede/amministrazione.js';
import palestra from './schede/palestra.js';
import sede from './schede/sede.js';
import banca from './schede/banca.js';
import soci from './schede/soci.js';
import spese from './schede/spese.js';
import contributi from './schede/contributi.js';
import cassa from './schede/cassa.js';
import { prossima } from './schede/prossimamente.js';

const $ = s => document.querySelector(s);

const prossime = {
  social: prossima('social', 'Social', 'Secondo passo del progetto: Instagram e Facebook.', [
    'Calendario dei post e bozze.',
    'Pubblicazione programmata tramite uno script privato: la chiave di Meta non sta mai nel codice.'
  ])
};

const GRUPPI = [
  ['', [panoramica]],
  ['Entrate', [sede, palestra, contributi]],
  ['Uscite', [spese]],
  ['Controllo', [primaNota, banca, cassa]],
  ['Soci', [soci]],
  ['Risultati', [bilancio]],
  ['-', [prossime.social, amministrazione]]
];
const SCHEDE = GRUPPI.flatMap(g => g[1]);

const ctx = {
  db,
  modalita: 'prova',
  utente: { nome: '' },
  anno: new Date().getFullYear(),
  filtro: null,
  puo() { return true; },
  vai(id, filtro) { ctx.filtro = filtro || null; location.hash = '#/' + id; },
  ridisegna() { mostra(attuale, true); },
  avviso,
  apriFinestra, chiudiFinestra
};

let timerAvviso;
function avviso(testo) {
  const a = $('#avviso');
  a.textContent = testo; a.classList.add('on');
  clearTimeout(timerAvviso);
  timerAvviso = setTimeout(() => a.classList.remove('on'), 2600);
}

function apriFinestra(html, quandoAperta) {
  const f = $('#finestra');
  f.innerHTML = html;
  if (typeof f.showModal === 'function') f.showModal(); else f.setAttribute('open', '');
  if (quandoAperta) quandoAperta(f);
}
function chiudiFinestra() {
  const f = $('#finestra');
  if (f.open && typeof f.close === 'function') f.close(); else f.removeAttribute('open');
}

let attuale = null;
function disegnaMenu() {
  $('#menu').innerHTML = GRUPPI.map(([nome, schede]) =>
    (nome === '-' ? '<div class="sep"></div>' : nome ? `<div class="gruppo">${esc(nome)}</div>` : '') +
    schede.map(s => `<button type="button" data-id="${s.id}" ${s.id === attuale ? 'aria-current="page"' : ''}>
      ${icona(s.id)}<span>${esc(s.titolo)}</span>${s.prossima ? '<small>in arrivo</small>' : ''}</button>`).join('')
  ).join('');
}
$('#menu').addEventListener('click', e => {
  const b = e.target.closest('button[data-id]');
  if (b) { ctx.filtro = null; location.hash = '#/' + b.dataset.id; chiudiMenu(); }
});

function mostra(id) {
  const s = SCHEDE.find(x => x.id === id) || SCHEDE[0];
  attuale = s.id;
  disegnaMenu();
  $('#titolo').textContent = s.titolo;
  document.title = s.titolo + ' · Gestionale Sezione CAI Cameri';
  const vista = $('#vista');
  vista.className = 'vista' + (s.piena ? ' piena' : '');
  ['onclick', 'onchange', 'oninput', 'onkeydown', 'onsubmit', 'onscroll'].forEach(k => { vista[k] = null; });
  $('#azioni').innerHTML = '';
  vista.innerHTML = '';
  s.disegna(vista, ctx, $('#azioni'));
}
window.addEventListener('hashchange', () => mostra(location.hash.replace('#/', '')));

function chiudiMenu() { $('#lato').classList.remove('aperto'); $('#velo').hidden = true; $('#apriMenu').setAttribute('aria-expanded', 'false'); }
$('#apriMenu').onclick = () => { $('#lato').classList.add('aperto'); $('#velo').hidden = false; $('#apriMenu').setAttribute('aria-expanded', 'true'); };
$('#velo').onclick = chiudiMenu;

function disegnaAnni() {
  const anni = new Set(db.movimenti.map(m => Number(m.data.slice(0, 4))));
  anni.add(Number(db.impostazioni.annoCorrente) || new Date().getFullYear());
  const elenco = [...anni].sort((a, b) => b - a);
  $('#anno').innerHTML = elenco.map(a => `<option value="${a}" ${a === ctx.anno ? 'selected' : ''}>${a}</option>`).join('');
}
$('#anno').onchange = e => { ctx.anno = Number(e.target.value); sessionStorage.setItem('anno', ctx.anno); ctx.ridisegna(); };

function disegnaStato({ inCorso, ultimoErrore }) {
  const s = $('#stato');
  const scaduta = ultimoErrore === 'SCADUTA' || (ctx.modalita === 'google' && ctx.utente.nome && !sessioneValida());
  s.className = 'stato' + (inCorso && !ultimoErrore ? ' salvo' : ultimoErrore || scaduta ? ' errore' : '');
  if (scaduta) {
    s.innerHTML = `Sessione Google scaduta${inCorso ? ` (${inCorso} da salvare)` : ''} · <button type="button" class="link" id="ricollega">Ricollegati</button>`;
    $('#ricollega').onclick = async () => {
      try { await accedi(false); riprova(); disegnaStato({ inCorso: salvataggiInSospeso(), ultimoErrore: '' }); }
      catch (e) { avviso(e.message); }
    };
  } else if (ultimoErrore) {
    s.innerHTML = `Salvataggio non riuscito (${inCorso} in attesa): ${esc(ultimoErrore)} · <button type="button" class="link" id="riprova">Riprova</button>`;
    $('#riprova').onclick = riprova;
  } else {
    s.textContent = inCorso ? `Salvataggio in corso (${inCorso})…` : 'Tutto salvato';
  }
}
suStato(disegnaStato);
setInterval(() => { if (ctx.modalita === 'google' && !salvataggiInSospeso()) disegnaStato({ inCorso: 0, ultimoErrore: '' }); }, 60000);
window.addEventListener('beforeunload', e => {
  if (salvataggiInSospeso()) { e.preventDefault(); e.returnValue = ''; }
});

function mostraAccesso(passo, errore) {
  const box = $('#accesso');
  box.hidden = false;
  $('#accErr').textContent = errore || '';
  $('#accPassoAccedi').hidden = passo !== 'accedi';
  $('#accPassoFoglio').hidden = passo !== 'foglio';
  $('#accClient').hidden = !!clientId();
}

$('#accEntra').onclick = async () => {
  const cid = $('#accClientId').value.trim();
  if (!clientId()) {
    if (!/\.apps\.googleusercontent\.com$/.test(cid)) { mostraAccesso('accedi', 'Il Client ID deve finire con .apps.googleusercontent.com'); return; }
    ricordaClientId(cid);
  }
  $('#accEntra').disabled = true; $('#accErr').textContent = '';
  try {
    await accedi(true);
    avviaSalita();
    if (!foglioId()) {
      $('#accErr').textContent = 'Cerco il foglio dei dati…';
      const id = await trovaFoglio();
      if (!id) { fermaSalita(); mostraAccesso('foglio'); return; }
      ricordaFoglio(id);
    }
    await entra('google');
    await fineSalita();
  } catch (e) {
    fermaSalita();
    mostraAccesso(e.troppi ? 'foglio' : 'accedi', e.message);
  } finally { $('#accEntra').disabled = false; }
};

$('#accCrea').onclick = async () => {
  $('#accCrea').disabled = true; $('#accErr').textContent = 'Creo il foglio nel Drive dell\'account…';
  try {
    avviaSalita();
    const id = await creaFoglio();
    ricordaFoglio(id);
    await entra('google');
    await fineSalita();
    avviso('Foglio dei dati creato. Imposta i saldi iniziali in Amministrazione › Conti.');
  } catch (e) { fermaSalita(); mostraAccesso('foglio', 'Creazione non riuscita: ' + e.message); }
  finally { $('#accCrea').disabled = false; }
};

$('#accCollega').onclick = async () => {
  const v = $('#accFoglioId').value.trim(), m = v.match(/\/d\/([a-zA-Z0-9_-]+)/), id = m ? m[1] : v;
  if (!/^[a-zA-Z0-9_-]{20,}$/.test(id)) { mostraAccesso('foglio', 'Non riconosco un link o un ID di foglio Google.'); return; }
  ricordaFoglio(id);
  avviaSalita();
  try { await entra('google'); await fineSalita(); }
  catch (e) { fermaSalita(); localStorage.removeItem('gs.foglioId'); mostraAccesso('foglio', 'Impossibile aprire il foglio: ' + e.message); }
};

const LOCALE = ['localhost', '127.0.0.1'].includes(location.hostname);
$('#accProva').hidden = !LOCALE;
$('#accProva').onclick = () => { if (!LOCALE) return; sessionStorage.setItem('modalita', 'prova'); avviaSalita(); entra('prova').then(fineSalita, e => { fermaSalita(); mostraAccesso('accedi', e.message); }); };
$('#cambiaModalita').onclick = async () => {
  if (salvataggiInSospeso()) { avviso('Aspetta che finiscano i salvataggi in corso.'); return; }
  if (!LOCALE && !sessioneValida()) { location.reload(); return; }
  const verso = ctx.modalita === 'prova' ? 'google' : 'prova';
  if (LOCALE) { if (verso === 'prova') sessionStorage.setItem('modalita', 'prova'); else sessionStorage.removeItem('modalita'); }
  if (verso === 'google' && !sessioneValida()) { location.reload(); return; }
  try { await entra(verso); } catch (e) { avviso('Impossibile aprire i dati: ' + e.message); }
};

async function entra(m) {
  $('#vista').innerHTML = '<div class="scheletro"><div></div><div></div><div></div></div>';
  await carica(m);
  ctx.modalita = m;
  ctx.utente.nome = m === 'google' ? (emailCollegata() || 'account Google') : 'Sezione (simulazione)';
  impostaChi(ctx.utente.nome);
  $('#accesso').hidden = true;
  $('#modalita').hidden = m !== 'prova';
  $('#modalita').textContent = 'Simulazione: dati finti, salvati solo in questo browser';
  $('#cambiaModalita').textContent = m === 'prova' ? 'Torna ai dati veri' : 'Apri la simulazione';
  $('#chi').textContent = ctx.utente.nome;
  ctx.anno = Number(sessionStorage.getItem('anno')) || Number(db.impostazioni.annoCorrente) || new Date().getFullYear();
  disegnaAnni();
  ctx.disegnaAnni = disegnaAnni;
  disegnaStato({ inCorso: 0, ultimoErrore: '' });
  mostra(location.hash.replace('#/', '') || 'panoramica');
}

$('#versione').textContent = 'versione ' + CONFIG.versione;
if (LOCALE && (sessionStorage.getItem('modalita') === 'prova' || CONFIG.modalita === 'prova')) {
  entra('prova').catch(e => { $('#vista').innerHTML = `<div class="spiega warn">Impossibile caricare i dati: ${esc(e.message)}</div>`; });
} else {
  mostraAccesso('accedi');
}
