import { CONFIG } from './config.js';
import { db, carica, suStato, riprova, salvataggiInSospeso, creaFoglio, trovaFoglio, impostaChi } from './dati.js';
import { accedi, clientId, foglioId, ricordaClientId, ricordaFoglio, sessioneValida, emailCollegata } from './google.js';
import { esc } from './modello.js';
import panoramica from './schede/panoramica.js';
import primaNota from './schede/primanota.js';
import bilancio from './schede/bilancio.js';
import amministrazione from './schede/amministrazione.js';
import { prossima } from './schede/prossimamente.js';

const $ = s => document.querySelector(s);

const SCHEDE = [
  panoramica,
  primaNota,
  prossima('banca', 'Banca', 'Importazione dell\'estratto conto e abbinamento automatico con la prima nota.', [
    'Carichi il file dell\'estratto conto (CSV o Excel) scaricato dalla banca.',
    'Il gestionale riconosce i movimenti già registrati e propone quelli mancanti.',
    'Le regole di abbinamento (per esempio "causale contiene AFFITTO → Affitto sede") si impostano in Amministrazione.',
    'Alla fine di ogni mese il saldo della prima nota deve coincidere con quello della banca.'
  ]),
  prossima('soci', 'Soci e quote', 'Elenco soci dall\'esportazione della piattaforma di tesseramento e controllo delle quote.', [
    'Importazione del file soci scaricato dalla piattaforma CAI.',
    'Chi ha rinnovato, chi no, quote incassate per categoria (ordinari, familiari, giovani).',
    'Quote da versare alla Sede centrale calcolate in automatico.'
  ]),
  prossima('palestra', 'Palestra', 'Riepilogo mensile dal gestionale della palestra Makalu.', [
    'Il gestionale della palestra resta separato e continua a funzionare come oggi.',
    'Ogni mese un "ponte" porta qui gli incassi, divisi tra soci e non soci.',
    'Controllo che i contanti versati in banca coincidano con gli incassi.'
  ]),
  prossima('contributi', 'Contributi e donazioni', 'Contributi di Comune, CAI e privati, donazioni, 5 per mille.', [
    'Scadenze di rendicontazione dei contributi ricevuti.',
    'Ricevute per le erogazioni liberali.'
  ]),
  prossima('documenti', 'Documenti', 'Scontrini e fatture collegati ai movimenti, nella cartella Drive della Sezione.', [
    'Foto o PDF caricati dal telefono e collegati al movimento.',
    'Elenco dei movimenti senza documento.'
  ]),
  bilancio,
  prossima('social', 'Social', 'Secondo passo del progetto: Instagram e Facebook.', [
    'Calendario dei post e bozze.',
    'Pubblicazione programmata tramite uno script privato: la chiave di Meta non sta mai nel codice.'
  ]),
  amministrazione
];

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
  $('#menu').innerHTML = SCHEDE.map(s =>
    (s.id === 'social' ? '<div class="sep"></div>' : '') +
    `<button type="button" data-id="${s.id}" ${s.id === attuale ? 'aria-current="page"' : ''}>
      <span>${esc(s.titolo)}</span>${s.prossima ? '<small>in arrivo</small>' : ''}</button>`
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
    if (!foglioId()) {
      $('#accErr').textContent = 'Cerco il foglio dei dati…';
      const id = await trovaFoglio();
      if (!id) { mostraAccesso('foglio'); return; }
      ricordaFoglio(id);
    }
    await entra('google');
  } catch (e) {
    mostraAccesso(e.troppi ? 'foglio' : 'accedi', e.message);
  } finally { $('#accEntra').disabled = false; }
};

$('#accCrea').onclick = async () => {
  $('#accCrea').disabled = true; $('#accErr').textContent = 'Creo il foglio nel Drive dell\'account…';
  try {
    const id = await creaFoglio();
    ricordaFoglio(id);
    await entra('google');
    avviso('Foglio dei dati creato. Imposta i saldi iniziali in Amministrazione › Conti.');
  } catch (e) { mostraAccesso('foglio', 'Creazione non riuscita: ' + e.message); }
  finally { $('#accCrea').disabled = false; }
};

$('#accCollega').onclick = async () => {
  const v = $('#accFoglioId').value.trim(), m = v.match(/\/d\/([a-zA-Z0-9_-]+)/), id = m ? m[1] : v;
  if (!/^[a-zA-Z0-9_-]{20,}$/.test(id)) { mostraAccesso('foglio', 'Non riconosco un link o un ID di foglio Google.'); return; }
  ricordaFoglio(id);
  try { await entra('google'); }
  catch (e) { localStorage.removeItem('gs.foglioId'); mostraAccesso('foglio', 'Impossibile aprire il foglio: ' + e.message); }
};

const LOCALE = ['localhost', '127.0.0.1'].includes(location.hostname);
$('#accProva').hidden = !LOCALE;
$('#accProva').onclick = () => { if (!LOCALE) return; sessionStorage.setItem('modalita', 'prova'); entra('prova'); };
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
  ctx.utente.nome = m === 'google' ? (emailCollegata() || 'account Google') : 'Sezione (prova)';
  impostaChi(ctx.utente.nome);
  $('#accesso').hidden = true;
  $('#modalita').hidden = m !== 'prova';
  $('#modalita').textContent = 'Modalità prova: dati inventati, salvati solo in questo browser';
  $('#cambiaModalita').textContent = m === 'prova' ? 'Passa ai dati veri' : 'Apri i dati di prova';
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
