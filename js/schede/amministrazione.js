import { salva, rimuovi, salvaImpostazioni, esporta, ripristinaProva, accessiFoglio } from '../dati.js';
import { foglioId, clientId } from '../google.js';
import { elencoVoci, nomeVoce, attivi, esc, nuovoId, euro, leggiImporto } from '../modello.js';

const SEZIONI = [
  ['categorie', 'Categorie e voci di bilancio'],
  ['conti', 'Conti e casse'],
  ['esercizio', 'Esercizio'],
  ['registro', 'Registro modifiche'],
  ['dati', 'Dati e collegamento']
];
let sezione = 'categorie';

export default {
  id: 'amministrazione',
  titolo: 'Amministrazione',
  disegna(el, ctx) {
    el.innerHTML = `<div class="schede-int" role="tablist">${SEZIONI.map(([id, t]) =>
      `<button type="button" role="tab" data-s="${id}" aria-selected="${id === sezione}">${t}</button>`).join('')}</div>
      <div id="corpo"></div>`;
    el.querySelector('.schede-int').onclick = e => {
      const b = e.target.closest('[data-s]'); if (!b) return;
      sezione = b.dataset.s; ctx.ridisegna();
    };
    const corpo = el.querySelector('#corpo');
    ({ categorie, conti, esercizio, registro, dati })[sezione](corpo, ctx);
  }
};

const chi = ctx => ctx.utente.nome;
const errore = ctx => e => ctx.avviso('Salvataggio non riuscito: ' + e.message);

function categorie(el, ctx) {
  const { db } = ctx;
  const uso = {};
  attivi(db).forEach(m => { uso[m.categoria] = (uso[m.categoria] || 0) + 1; });
  const opzVoci = (tipo, sel) => elencoVoci(tipo).map(v =>
    `<option value="${v.codice}" ${v.codice === sel ? 'selected' : ''}>${v.codice} · ${esc(v.nome)}</option>`).join('');
  const ordinate = [...db.categorie].sort((a, b) => a.tipo.localeCompare(b.tipo) || a.nome.localeCompare(b.nome));
  el.innerHTML = `
    <div class="spiega" style="margin-bottom:12px">Ogni categoria finisce in una voce del rendiconto ETS. Cambiando la voce, il bilancio si ricalcola da solo.
      Una categoria già usata non si può eliminare: si disattiva e sparisce dai nuovi inserimenti.</div>
    <table class="tab-dati">
      <tr><th style="width:30%">Nome</th><th style="width:110px">Tipo</th><th>Voce di bilancio</th><th style="width:80px">Movimenti</th><th style="width:90px">Attiva</th><th style="width:70px"></th></tr>
      ${ordinate.map(c => `<tr data-id="${esc(c.id)}" class="${c.attiva === false ? 'spenta' : ''}">
        <td><input type="text" data-campo="nome" value="${esc(c.nome)}" maxlength="80" aria-label="Nome categoria"></td>
        <td><select data-campo="tipo" aria-label="Tipo" ${uso[c.id] ? 'disabled title="Già usata: il tipo non si cambia"' : ''}><option value="E" ${c.tipo === 'E' ? 'selected' : ''}>Entrata</option><option value="U" ${c.tipo === 'U' ? 'selected' : ''}>Uscita</option></select></td>
        <td><select data-campo="voce" aria-label="Voce di bilancio">${opzVoci(c.tipo, c.voce)}</select></td>
        <td class="num">${uso[c.id] || 0}</td>
        <td><input type="checkbox" data-campo="attiva" ${c.attiva !== false ? 'checked' : ''} aria-label="Attiva"></td>
        <td>${uso[c.id] ? '' : '<button type="button" class="link" data-elimina>Elimina</button>'}</td>
      </tr>`).join('')}
    </table>
    <div class="riga-bottoni" style="justify-content:flex-start;margin-top:12px">
      <button type="button" class="b" data-nuova="E">+ Categoria di entrata</button>
      <button type="button" class="b" data-nuova="U">+ Categoria di uscita</button>
    </div>`;

  el.onchange = e => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    const c = db.categorie.find(x => x.id === tr.dataset.id);
    const campo = e.target.dataset.campo;
    const prima = c[campo];
    if (campo === 'attiva') c.attiva = e.target.checked;
    else if (campo === 'nome') { const n = e.target.value.trim(); if (!n) { e.target.value = c.nome; return; } c.nome = n; }
    else if (campo === 'tipo') { c.tipo = e.target.value; c.voce = elencoVoci(c.tipo)[0].codice; }
    else c[campo] = e.target.value;
    salva('categorie', c, chi(ctx), `${c.nome}: ${campo} ${prima} → ${c[campo]}`).catch(errore(ctx));
    if (campo === 'tipo' || campo === 'attiva') ctx.ridisegna();
    else ctx.avviso(campo === 'voce' ? `Ora finisce in ${c.voce} · ${nomeVoce(c.voce)}` : 'Salvato.');
  };
  el.onclick = e => {
    const n = e.target.dataset.nuova;
    if (n) {
      salva('categorie', { id: nuovoId('c'), nome: n === 'E' ? 'Nuova entrata' : 'Nuova uscita', tipo: n, voce: elencoVoci(n)[0].codice, attiva: true }, chi(ctx), 'nuova categoria').catch(errore(ctx));
      ctx.ridisegna();
    }
    if (e.target.hasAttribute('data-elimina')) {
      const id = e.target.closest('tr').dataset.id;
      rimuovi('categorie', id, chi(ctx), db.categorie.find(x => x.id === id)?.nome).catch(errore(ctx));
      ctx.ridisegna();
    }
  };
}

function conti(el, ctx) {
  const { db } = ctx;
  const uso = {};
  attivi(db).forEach(m => { uso[m.conto] = 1; if (m.contoDest) uso[m.contoDest] = 1; });
  el.innerHTML = `
    <div class="spiega" style="margin-bottom:12px">Il saldo iniziale è quello all'inizio del primo anno registrato nel gestionale. Il conto corrente della Sezione è unico: le casse sono i contanti in sede e in palestra.</div>
    <table class="tab-dati">
      <tr><th>Nome</th><th style="width:140px">Tipo</th><th style="width:170px">Saldo iniziale (€)</th><th style="width:70px"></th></tr>
      ${db.conti.map(c => `<tr data-id="${esc(c.id)}">
        <td><input type="text" data-campo="nome" value="${esc(c.nome)}" maxlength="60" aria-label="Nome conto"></td>
        <td><select data-campo="tipo" aria-label="Tipo"><option value="banca" ${c.tipo === 'banca' ? 'selected' : ''}>Banca</option><option value="cassa" ${c.tipo === 'cassa' ? 'selected' : ''}>Cassa</option></select></td>
        <td><input type="text" inputmode="decimal" data-campo="saldoIniziale" value="${String(c.saldoIniziale).replace('.', ',')}" aria-label="Saldo iniziale"></td>
        <td>${uso[c.id] ? '' : '<button type="button" class="link" data-elimina>Elimina</button>'}</td>
      </tr>`).join('')}
    </table>
    <div class="riga-bottoni" style="justify-content:flex-start;margin-top:12px"><button type="button" class="b" id="nuovoConto">+ Conto o cassa</button></div>`;
  el.onchange = e => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    const c = db.conti.find(x => x.id === tr.dataset.id), campo = e.target.dataset.campo;
    if (campo === 'saldoIniziale') {
      const n = leggiImporto(e.target.value);
      if (!Number.isFinite(n)) { e.target.value = String(c.saldoIniziale).replace('.', ','); ctx.avviso('Importo non valido.'); return; }
      c.saldoIniziale = n;
    } else if (campo === 'nome') { const n = e.target.value.trim(); if (!n) { e.target.value = c.nome; return; } c.nome = n; }
    else c[campo] = e.target.value;
    salva('conti', c, chi(ctx), `${c.nome}: ${campo}`).catch(errore(ctx));
    ctx.avviso(campo === 'saldoIniziale' ? `Saldo iniziale: ${euro(c.saldoIniziale)}` : 'Salvato.');
  };
  el.onclick = e => {
    if (e.target.id === 'nuovoConto') {
      salva('conti', { id: nuovoId('k'), nome: 'Nuova cassa', tipo: 'cassa', saldoIniziale: 0 }, chi(ctx), 'nuovo conto').catch(errore(ctx));
      ctx.ridisegna();
    }
    if (e.target.hasAttribute('data-elimina')) {
      const id = e.target.closest('tr').dataset.id;
      rimuovi('conti', id, chi(ctx), db.conti.find(x => x.id === id)?.nome).catch(errore(ctx));
      ctx.ridisegna();
    }
  };
}

function esercizio(el, ctx) {
  const imp = ctx.db.impostazioni;
  el.innerHTML = `<form class="carta modulo" id="fEs" style="max-width:560px">
    <label class="campo">Nome dell'ente (compare sul rendiconto)<input type="text" id="eNome" value="${esc(imp.nomeSezione || '')}" maxlength="120"></label>
    <div class="due">
      <label class="campo">Esercizio proposto all'apertura<input type="number" id="eAnno" value="${esc(imp.annoCorrente || '')}" min="2000" max="2100"></label>
      <label class="campo">Modello di rendiconto<select id="eMod"><option value="D" ${imp.modello !== 'E' ? 'selected' : ''}>Modello D (per cassa)</option><option value="E" ${imp.modello === 'E' ? 'selected' : ''}>Modello E aggregato (in valutazione)</option></select></label>
    </div>
    <div class="spiega">Il Modello E aggregato vale per gli enti con entrate sotto i 60.000 €: è da confermare con il commercialista. Per ora il bilancio usa sempre lo schema del Modello D.</div>
    <div class="riga-bottoni"><span></span><button class="b b-pri">Salva</button></div></form>`;
  el.querySelector('#fEs').onsubmit = e => {
    e.preventDefault();
    salvaImpostazioni({ nomeSezione: el.querySelector('#eNome').value.trim(), annoCorrente: Number(el.querySelector('#eAnno').value), modello: el.querySelector('#eMod').value }, chi(ctx)).catch(errore(ctx));
    ctx.disegnaAnni?.();
    ctx.avviso('Impostazioni salvate.');
  };
}

function registro(el, ctx) {
  const voci = ctx.db.registro.slice(0, 300);
  const fmt = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }); };
  el.innerHTML = `<div class="spiega" style="margin-bottom:12px">Ogni inserimento, modifica ed eliminazione fatta dall'app viene annotata qui (ultime 300).
    Le modifiche fatte aprendo direttamente il foglio Google non passano di qui: per quelle resta la cronologia delle versioni di Google.</div>
    ${voci.length ? `<table class="tab-dati"><tr><th style="width:140px">Quando</th><th style="width:170px">Chi</th><th style="width:110px">Azione</th><th style="width:110px">Cosa</th><th>Dettaglio</th></tr>
    ${voci.map(r => `<tr><td class="num">${fmt(r.quando)}</td><td>${esc(r.chi)}</td><td>${esc(r.azione)}</td><td>${esc(r.tabella)}</td><td>${esc(r.dettaglio)}</td></tr>`).join('')}</table>`
    : '<div class="vuoto">Ancora nessuna modifica registrata. Prova a inserire un movimento.</div>'}`;
}

function dati(el, ctx) {
  const google = ctx.modalita === 'google';
  const fid = foglioId();
  el.innerHTML = `<div class="griglia g2">
    <div class="carta"><h2>Collegamento</h2>
      <ul class="elenco">
        <li><span>Dati in uso</span><b>${google ? 'Foglio Google' : 'Prova (dati inventati)'}</b></li>
        <li><span>Account collegato</span><span class="muto">${esc(google ? ctx.utente.nome : '–')}</span></li>
        <li><span>Client ID Google</span><span class="muto">${clientId() ? 'impostato' : 'non impostato'}</span></li>
        <li><span>Foglio dei dati</span>${fid ? `<a href="https://docs.google.com/spreadsheets/d/${encodeURIComponent(fid)}/edit" target="_blank" rel="noopener">apri il foglio</a>` : '<span class="muto">non collegato</span>'}</li>
      </ul></div>
    <div class="carta"><h2>Chi può aprire il foglio</h2>
      <div id="accessi">${google ? '<span class="muto">Controllo in corso…</span>' : '<span class="muto">Disponibile con i dati veri.</span>'}</div></div>
    <div class="carta"><h2>Copia di sicurezza</h2>
      <p class="muto" style="margin-top:0">Scarica tutti i dati in un unico file. Serve come copia di sicurezza e per un eventuale trasloco su un altro account.
      Il file contiene dati: non va mai caricato nel deposito del codice (regola 1).</p>
      <button class="b" id="esporta" type="button">Scarica tutti i dati</button></div>
    ${google ? '' : `<div class="carta"><h2>Dati di prova</h2>
      <p class="muto" style="margin-top:0">Cancella le modifiche fatte durante le prove e rigenera i dati inventati iniziali.</p>
      <button class="b b-peri" id="ripristina" type="button">Rigenera i dati di prova</button></div>`}
  </div>`;
  el.querySelector('#esporta').onclick = () => { esporta(); ctx.avviso('File scaricato.'); };
  const r = el.querySelector('#ripristina');
  if (r) r.onclick = async () => {
    if (r.dataset.conferma !== '1') { r.dataset.conferma = '1'; r.textContent = 'Conferma: rigenera'; return; }
    await ripristinaProva(); ctx.disegnaAnni?.(); ctx.avviso('Dati di prova rigenerati.'); ctx.ridisegna();
  };
  if (google) controllaAccessi(el.querySelector('#accessi'));
}

async function controllaAccessi(box) {
  const RUOLO = { owner: 'proprietario', organizer: 'organizzatore', fileOrganizer: 'organizzatore', writer: 'può modificare', commenter: 'può commentare', reader: 'può vedere' };
  try {
    const elenco = await accessiFoglio();
    const aperto = elenco.filter(p => p.type === 'anyone' || p.type === 'domain');
    box.innerHTML = (aperto.length ? `<div class="spiega warn" style="margin-bottom:10px"><b>Attenzione:</b> il foglio è aperto
        ${aperto.map(p => p.type === 'anyone' ? 'a chiunque abbia il link' : 'a tutto il dominio ' + esc(p.domain || '')).join(' e ')}.
        Riportalo a "Con restrizioni" dal pulsante Condividi del foglio.</div>`
      : '<div class="spiega" style="margin-bottom:10px">Condivisione "con restrizioni": solo le persone elencate.</div>') +
      `<ul class="elenco">${elenco.map(p => `<li><span>${esc(p.emailAddress || p.displayName || (p.type === 'anyone' ? 'Chiunque abbia il link' : p.domain || p.type))}</span><span class="muto">${RUOLO[p.role] || esc(p.role)}</span></li>`).join('')}</ul>`;
  } catch (e) {
    box.innerHTML = /Drive API|drive\.googleapis|not been used|disabled/i.test(e.message)
      ? '<span class="muto">Per vedere l\'elenco va attivata la <b>Google Drive API</b> nel progetto Google Cloud.</span>'
      : `<span class="muto">Elenco non disponibile: ${esc(e.message)}</span>`;
  }
}
