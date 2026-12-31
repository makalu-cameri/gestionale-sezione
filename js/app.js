import { CONFIG } from './config.js';
import { db, carica, suStato, riprova, salvataggiInSospeso, creaFoglio, trovaFoglio, impostaChi, puntoAnnulla, passiFatti, annullaPassi, daLeggere, vecchia, leggiCondivisa, socialDaSpostare, spostaSocial, suCambioCondivise, suGite } from './dati.js';
import { accedi, clientId, foglioId, ricordaClientId, ricordaFoglio, sessioneValida, emailCollegata } from './google.js';
import { esc, rendiconto } from './modello.js';
import { icona } from './icone.js';
import { apriCerca } from './cerca.js';
import './visore.js';
import { avviaSalita, fineSalita, fermaSalita } from './salita.js';
import panoramica from './schede/panoramica.js';
import primaNota from './schede/primanota.js';
import bilancio from './schede/bilancio.js';
import amministrazione from './schede/amministrazione.js';
import palestra, { allineaPalestra, avvisaEsito } from './schede/palestra.js';
import sede, { allineaGite } from './schede/sede.js';
import banca, { righeDaSistemare } from './schede/banca.js';
import soci from './schede/soci.js';
import spese, { speseSenzaDocumento } from './schede/spese.js';
import contributi from './schede/contributi.js';
import cassa from './schede/cassa.js';
import social from './schede/social.js';
import gite from './schede/gite.js';

const $ = s => document.querySelector(s);

const GRUPPI = [
  ['', [panoramica]],
  ['Entrate', [sede, palestra, contributi]],
  ['Uscite', [spese]],
  ['Riepilogo', [primaNota]],
  ['Controllo', [banca, cassa]],
  ['Soci', [soci]],
  ['Risultati', [bilancio]],
  ['-', [social, gite, amministrazione]]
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
function avviso(testo, fisso) {
  const fatti = passiFatti();
  offri(testo, fisso ? [] : fatti);
}
function offri(testo, lista) {
  const a = $('#avviso');
  a.textContent = testo; a.classList.add('on'); a.classList.toggle('con-annulla', lista.length > 0);
  clearTimeout(timerAvviso);
  timerAvviso = setTimeout(viaAvviso, lista.length ? 8000 : 2600);
  if (!lista.length) return;
  a.insertAdjacentHTML('beforeend', '<button type="button">Annulla</button><i aria-hidden="true"></i>');
  a.querySelector('button').onclick = () => {
    const fatto = annullaPassi(lista, ctx.utente.nome, testo);
    if ($('#finestra').open) chiudiFinestra();
    disegnaAnni(); ctx.ridisegna();
    avviso(fatto ? 'Annullato: è tutto come prima.' : 'Non si può più annullare: nel frattempo è cambiato qualcosa.', true);
  };
}
function viaAvviso() { $('#avviso').classList.remove('on'); }

let statoFinestra = '', toccata = false, daBanca = null, paginaFinestra = '';
const X_FINESTRA = '<div class="x-zona"><button type="button" class="x-chiudi" aria-label="Chiudi" title="Chiudi">×</button></div>';
function fotoFinestra(f) {
  return [...f.querySelectorAll('input,select,textarea,button')].filter(x => !x.closest('.x-zona,.salva-chiedi')).map(x =>
    x.tagName === 'BUTTON' ? `${x.className}|${x.getAttribute('aria-pressed') || ''}`
      : x.type === 'checkbox' || x.type === 'radio' ? String(x.checked)
      : x.type === 'file' ? String(x.files?.length || 0) : x.value).join('\u0001');
}
function apriFinestra(html, quandoAperta) {
  const f = $('#finestra');
  if ($('#avviso').classList.contains('con-annulla')) viaAvviso();
  daBanca = html.includes('bk-finestra') ? puntoAnnulla() : null;
  f.innerHTML = X_FINESTRA + html;
  if (typeof f.showModal === 'function') f.showModal(); else f.setAttribute('open', '');
  if (quandoAperta) quandoAperta(f);
  if (!f.querySelector(':scope > .x-zona')) f.insertAdjacentHTML('afterbegin', X_FINESTRA);
  statoFinestra = fotoFinestra(f); toccata = false; paginaFinestra = location.hash;
}
function chiudiFinestra() {
  const f = $('#finestra');
  statoFinestra = ''; toccata = false;
  if (f.open && typeof f.close === 'function') f.close(); else f.removeAttribute('open');
  if (daBanca !== null && puntoAnnulla() > daBanca) { const da = daBanca; daBanca = null; chiusaBanca(da); }
  daBanca = null;
}
function chiusaBanca(da) {
  const lista = passiFatti(da);
  if (lista.length) offri('Riga della banca modificata.', lista);
}
function bottoneSalva(f) {
  const ok = b => b && !b.disabled && b.offsetParent !== null;
  const forms = [...f.querySelectorAll('form')];
  for (const form of forms) { const b = form.querySelector('button[type="submit"]'); if (ok(b)) return b; }
  return [...f.querySelectorAll('button.b-pri')].find(b => ok(b) && !b.closest('.salva-chiedi')) || null;
}
function chiudiChiedendo() {
  const f = $('#finestra');
  if (!f.open) return;
  if (f.querySelector('.salva-chiedi')) return;
  if (!statoFinestra || !toccata || fotoFinestra(f) === statoFinestra) { chiudiFinestra(); return; }
  const salva = bottoneSalva(f);
  f.insertAdjacentHTML('beforeend', `<div class="salva-chiedi" role="alertdialog" aria-labelledby="salvaChiediT"><div class="salva-chiedi-box">
    <h2 id="salvaChiediT">Vuoi salvare le modifiche?</h2>
    <p class="muto">Hai cambiato qualcosa in questa finestra e non l'hai ancora salvato.</p>
    <div class="riga-bottoni"><button type="button" class="b" data-sc="resta">Continua a modificare</button><span class="riga-bottoni"><button type="button" class="b b-peri" data-sc="no">Non salvare</button>${salva ? '<button type="button" class="b b-pri" data-sc="si">Salva</button>' : ''}</span></div>
  </div></div>`);
  const box = f.querySelector('.salva-chiedi');
  box.querySelector(salva ? '[data-sc="si"]' : '[data-sc="resta"]').focus();
  box.onclick = e => {
    const s = e.target.closest('[data-sc]')?.dataset.sc;
    if (!s) return;
    box.remove();
    if (s === 'no') chiudiFinestra();
    else if (s === 'si' && salva) { const form = salva.form; if (form && salva.type === 'submit') form.requestSubmit(salva); else salva.click(); }
  };
}
$('#finestra').addEventListener('click', e => { if (e.target.closest('.x-chiudi')) chiudiChiedendo(); });
$('#finestra').addEventListener('cancel', e => { e.preventDefault(); const c = $('#finestra .salva-chiedi'); if (c) c.remove(); else chiudiChiedendo(); });
$('#finestra').addEventListener('close', () => { statoFinestra = ''; toccata = false; });
['pointerdown', 'keydown'].forEach(t => $('#finestra').addEventListener(t, e => { if (!toccata && statoFinestra && !e.target.closest('.x-zona,.salva-chiedi')) { statoFinestra = fotoFinestra($('#finestra')); toccata = true; } }, true));

let attuale = null;
function numeriMenu() {
  if (!ctx.utente.nome) return {};
  const uno = (n, una, tante) => [n, `${n} ${n === 1 ? una : tante}`];
  return {
    spese: uno(speseSenzaDocumento(db, ctx.anno), 'spesa senza documento', 'spese senza documento'),
    'prima-nota': uno(rendiconto(db, ctx.anno).senzaVoce.length, 'movimento fuori dal bilancio', 'movimenti fuori dal bilancio'),
    banca: uno(righeDaSistemare(db, ctx.anno), 'riga da sistemare', 'righe da sistemare')
  };
}
function disegnaMenu() {
  const numeri = numeriMenu();
  $('#menu').innerHTML = GRUPPI.map(([nome, schede]) =>
    (nome === '-' ? '<div class="sep"></div>' : nome ? `<div class="gruppo">${esc(nome)}</div>` : '') +
    schede.map(s => `<button type="button" data-id="${s.id}" ${s.id === attuale ? 'aria-current="page"' : ''}>
      ${icona(s.id)}<span>${esc(s.titolo)}</span>${s.prossima ? '<small>in arrivo</small>' : ''}${numeri[s.id]?.[0] ? `<i class="menu-n num" title="${esc(numeri[s.id][1])}" aria-label="${esc(numeri[s.id][1])}">${numeri[s.id][0]}</i>` : ''}</button>`).join('')
  ).join('');
}
$('#menu').addEventListener('click', e => {
  const b = e.target.closest('button[data-id]');
  if (b) { ctx.filtro = null; location.hash = '#/' + b.dataset.id; chiudiMenu(); }
});

const CONDIVISE = { social: 'Social non si apre', gite: 'La pagina Gite non si apre' };
function portaGite() {
  const e = allineaGite(ctx);
  if (!e.fatti) return;
  const parti = [['registrat', e.nuovi], ['corrett', e.cambiati], ['tolt', e.tolti]].filter(([, n]) => n).map(([t, n], i) => `${t}${n === 1 ? 'o' : 'i'} ${i ? n : `${n} ${n === 1 ? 'pagamento' : 'pagamenti'}`}`);
  avviso(`Gite: ${parti.join(', ')}.`, true);
  if (['panoramica', 'sede', 'prima-nota', 'bilancio', 'cassa'].includes(attuale) && !$('#finestra').open) mostra(attuale, true);
}
function arrivata(id) {
  if (id === 'gite') portaGite();
  if (attuale === id && !$('#finestra').open) mostra(id, true);
}
function primaCondivisa(vista, id) {
  if (daLeggere(id)) {
    vista.innerHTML = '<div class="scheletro"><div></div><div></div><div></div></div>';
    leggiCondivisa(id).then(() => arrivata(id), e => {
      if (attuale !== id) return;
      vista.innerHTML = `<div class="spiega warn">${CONDIVISE[id]}: ${esc(e.message)}</div><button type="button" class="b" style="margin-top:12px">Riprova</button>`;
      vista.querySelector('button').onclick = () => mostra(id, true);
    });
    return true;
  }
  if (id !== 'social') return false;
  const n = socialDaSpostare();
  if (!n) return false;
  vista.innerHTML = `<section class="carta" style="max-width:560px"><h2>Sposta il piano Social</h2><p>Sono ${n} tra post e storie. Vanno nella cartella condivisa, dove li vedono anche i volontari dei social. Nel foglio dei conti resta una copia.</p><div class="err" role="alert"></div><p class="muto" role="status"></p><button type="button" class="b b-pri">Sposta</button></section>`;
  const b = vista.querySelector('button'), stato = vista.querySelector('[role=status]'), err = vista.querySelector('.err');
  b.onclick = async () => {
    b.disabled = true; err.textContent = '';
    try { await spostaSocial(ctx.utente.nome, (i, t) => { stato.textContent = `Sposto ${i + 1} di ${t}… Non chiudere la pagina.`; }); avviso('Piano Social spostato.', true); if (attuale === 'social') mostra('social', true); }
    catch (e) { stato.textContent = ''; err.textContent = `Non ho finito: ${e.message} Premi di nuovo «Sposta»: riparte da dove è arrivato.`; b.disabled = false; }
  };
  return true;
}
suCambioCondivise(id => { $('#avviso').classList.remove('on'); arrivata(id); });
suGite(() => { const e = allineaGite(ctx); if (e.fatti && attuale === 'sede' && !$('#finestra').open) mostra('sede', true); });
function mostra(id, stessa) {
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
  if (CONDIVISE[s.id]) {
    if (primaCondivisa(vista, s.id)) return;
    if (!stessa && vecchia(s.id)) leggiCondivisa(s.id).then(() => arrivata(s.id), () => {});
  }
  s.disegna(vista, ctx, $('#azioni'));
}
window.addEventListener('hashchange', e => {
  const f = $('#finestra');
  document.querySelectorAll('dialog[open]:not(#finestra):not(#scaduta)').forEach(d => d.close());
  if (!f.open || paginaFinestra === location.hash) return;
  f.querySelector('.x-chiudi')?.click();
  if (!f.open) return;
  e.stopImmediatePropagation();
  history.pushState(null, '', paginaFinestra || location.pathname + location.search);
}, true);
window.addEventListener('hashchange', () => { if (ctx.utente.nome) mostra(location.hash.replace('#/', '')); });

function chiudiMenu() { $('#lato').classList.remove('aperto'); $('#velo').hidden = true; $('#apriMenu').setAttribute('aria-expanded', 'false'); }
$('#apriMenu').onclick = () => { $('#lato').classList.add('aperto'); $('#velo').hidden = false; $('#apriMenu').setAttribute('aria-expanded', 'true'); };
$('#velo').onclick = chiudiMenu;

function disegnaAnni() {
  const anni = new Set([...db.movimenti, ...db.banca.filter(r => !r.eliminato && r.data)].map(r => Number(r.data.slice(0, 4))));
  anni.add(new Date().getFullYear());
  if (Number(db.impostazioni.annoCorrente)) anni.add(Number(db.impostazioni.annoCorrente));
  if (new Date().getMonth() >= 10) anni.add(new Date().getFullYear() + 1);
  anni.add(ctx.anno);
  const elenco = [...anni].sort((a, b) => b - a);
  $('#anno').innerHTML = elenco.map(a => `<option value="${a}" ${a === ctx.anno ? 'selected' : ''}>${a}</option>`).join('');
}
function cambiaAnno(a) { ctx.anno = a; sessionStorage.setItem('anno', a); sessionStorage.setItem('annoSceltoNel', new Date().getFullYear()); disegnaAnni(); avviso(`Ora sei nell'esercizio ${a}.`, true); }
$('#apriCerca').onclick = () => apriCerca(ctx, cambiaAnno);
$('#anno').onchange = e => { ctx.anno = Number(e.target.value); sessionStorage.setItem('anno', ctx.anno); sessionStorage.setItem('annoSceltoNel', new Date().getFullYear()); ctx.ridisegna(); };

let rimandata = -1;
async function ricollega() {
  await accedi(false);
  riprova();
  disegnaStato({ inCorso: salvataggiInSospeso(), ultimoErrore: '' });
}
function finestraScaduta(scaduta, inCorso) {
  const f = $('#scaduta');
  if (!scaduta) { rimandata = -1; if (f.open) f.close(); return; }
  if (!ctx.utente.nome || (!f.open && inCorso <= rimandata)) return;
  f.querySelector('p').textContent = inCorso ? 'Hai modifiche da salvare: si salvano da sole appena ti ricolleghi.' : 'È passata un\'ora. Quello che stavi scrivendo resta qui.';
  if (f.open) return;
  f.querySelector('.sc-errore').textContent = '';
  f.showModal();
}
$('#scaduta').addEventListener('close', () => { if (!sessioneValida()) rimandata = salvataggiInSospeso(); });
$('#scaduta').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'scDopo') { $('#scaduta').close(); return; }
  const err = $('#scaduta .sc-errore');
  err.textContent = ''; b.disabled = true;
  try { await ricollega(); } catch (x) { err.textContent = x.message; }
  b.disabled = false;
});

function disegnaStato({ inCorso, ultimoErrore, pausa }) {
  const s = $('#stato');
  const scaduta = ultimoErrore === 'SCADUTA' || (ctx.modalita === 'google' && ctx.utente.nome && !sessioneValida());
  finestraScaduta(scaduta, inCorso);
  s.className = 'stato' + (inCorso && !ultimoErrore ? ' salvo' : ultimoErrore || scaduta ? ' errore' : '');
  if (scaduta) {
    s.innerHTML = `Sessione Google scaduta${inCorso ? ` (${inCorso} da salvare)` : ''} · <button type="button" class="link" id="ricollega">Ricollegati</button>`;
    $('#ricollega').onclick = () => ricollega().catch(e => avviso(e.message));
  } else if (ultimoErrore) {
    s.innerHTML = `Salvataggio non riuscito (${inCorso} in attesa): ${esc(ultimoErrore)} · <button type="button" class="link" id="riprova">Riprova</button>`;
    $('#riprova').onclick = riprova;
  } else {
    s.textContent = inCorso && pausa ? `Google chiede una pausa: riprovo da solo (${inCorso} da salvare)` : inCorso ? `Salvataggio in corso (${inCorso})…` : 'Tutto salvato';
  }
}
let tempoMenu = null;
suStato(x => { disegnaStato(x); clearTimeout(tempoMenu); tempoMenu = setTimeout(() => { if (attuale) disegnaMenu(); }, 200); });
const guardaSessione = () => { if (ctx.modalita === 'google' && !salvataggiInSospeso()) disegnaStato({ inCorso: 0, ultimoErrore: '' }); };
setInterval(guardaSessione, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) guardaSessione(); });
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
    avviso('Foglio dei dati creato. Imposta i saldi iniziali in Amministrazione › Conti e casse.');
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
  $('#cambiaModalita').hidden = m !== 'prova';
  $('#cambiaModalita').textContent = 'Torna ai dati veri';
  $('#chi').textContent = ctx.utente.nome;
  if (Number(sessionStorage.getItem('annoSceltoNel')) !== new Date().getFullYear()) sessionStorage.removeItem('anno');
  ctx.anno = Number(sessionStorage.getItem('anno')) || Number(db.impostazioni.annoCorrente) || new Date().getFullYear();
  disegnaAnni();
  $('#annoScelta').hidden = false; $('#apriCerca').hidden = false;
  ctx.disegnaAnni = disegnaAnni;
  disegnaStato({ inCorso: 0, ultimoErrore: '' });
  mostra(location.hash.replace('#/', '') || 'panoramica');
  for (const id of Object.keys(CONDIVISE)) if (daLeggere(id) && attuale !== id) leggiCondivisa(id).then(() => arrivata(id), () => {});
  if (attuale !== 'palestra') allineaPalestra(ctx).then(e => {
    if (!e.fatti || attuale === 'palestra') return;
    avvisaEsito(ctx, e);
    if (['panoramica', 'prima-nota', 'bilancio', 'cassa'].includes(attuale) && !$('#finestra').open) mostra(attuale);
  }).catch(() => {});
}

$('#versione').textContent = 'versione ' + CONFIG.versione;
if (LOCALE && (sessionStorage.getItem('modalita') === 'prova' || CONFIG.modalita === 'prova')) {
  entra('prova').catch(e => { $('#vista').innerHTML = `<div class="spiega warn">Impossibile caricare i dati: ${esc(e.message)}</div>`; });
} else {
  mostraAccesso('accedi');
}
