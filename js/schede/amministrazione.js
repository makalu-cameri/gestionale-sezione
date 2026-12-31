import { salva, rimuovi, salvaImpostazioni, esporta, ricominciaSimulazione, accessiFoglio, leggiListinoPonte, svuotaRegistro, inizializza, contaAttivita, caricaDocumento, cestinaDocumento, attendiSalvataggi, linkDocumento } from '../dati.js';
import { foglioId, clientId } from '../google.js';
import { attive } from '../condivise.js';
import volontari from './volontari.js';
import { guidaInProva, leggiGuida, apriGuida } from '../guida.js';
import { elencoVoci, nomeVoce, esc, nuovoId, euro, leggiImporto, listinoSede, contiSede, METODI_SEDE, regoleBanca, LISTINO_PALESTRA_BASE, categoriePalestra, dataIt, quoteCentrale, quoteCentraleAnni, annoTessera, oggi, listinoProprio, vociSedeTutte, daContributi, valoriListino, listiniSedeAnni, listinoNegliAltriAnni, tesseramentiEsercizio, CATEGORIE_SOCIO, categoriaDi, CONSEGNA, consegnaDi, nuovaIscrizione, gratis, gruppiPanoramica, COLORI_GRUPPI } from '../modello.js';

const SEZIONI = [
  ['guida', 'Guida all\'uso'],
  ['categorie', 'Categorie e voci di bilancio'],
  ['gruppi', 'Gruppi della Panoramica'],
  ['conti', 'Conti e casse'],
  ['listino', 'Quote e listino'],
  ['regole', 'Regole banca'],
  ['esercizio', 'Ente ed esercizio'],
  ['volontari', 'Volontari'],
  ['registro', 'Registro modifiche'],
  ['dati', 'Dati e collegamento']
];
let sezione = 'guida';
let guidaProva = null;
let scelta = { esercizio: 0, anno: 0 };
const PALESTRA_VUOTA = { chiave: '', voci: null, letto: false, errore: false, inCorso: false, quando: 0 };
let palestra = { ...PALESTRA_VUOTA };

export default {
  id: 'amministrazione',
  titolo: 'Amministrazione',
  disegna(el, ctx) {
    el.innerHTML = `<div class="schede-int" role="tablist">${SEZIONI.filter(s => s[0] !== 'volontari' || (ctx.modalita === 'google' && attive())).map(([id, t]) =>
      `<button type="button" role="tab" data-s="${id}" aria-selected="${id === sezione}">${t}</button>`).join('')}</div>
      <div id="corpo"></div>`;
    el.querySelector('.schede-int').onclick = e => {
      const b = e.target.closest('[data-s]'); if (!b) return;
      sezione = b.dataset.s; ctx.ridisegna();
    };
    const corpo = el.querySelector('#corpo');
    ({ guida, categorie, gruppi, conti, listino, regole, esercizio, volontari, registro, dati })[sezione](corpo, ctx);
  }
};

const chi = ctx => ctx.utente.nome;
const errore = ctx => e => ctx.avviso('Salvataggio non riuscito: ' + e.message);
const vivi = l => (l || []).filter(r => !r.eliminato);
const elencoUsi = u => u.map(([n, uno, molti]) => `${n} ${n === 1 ? uno : molti}`).join(', ');
const BLOCCO = '<div class="spiega warn blocco" role="alert" hidden style="margin-top:12px"></div>';

function blocco(el, testo) {
  const b = el.querySelector('.blocco'); if (!b) return;
  b.textContent = testo; b.hidden = false;
  b.scrollIntoView?.({ block: 'nearest' });
}

function chiediConferma(b, testo = 'Conferma eliminazione') {
  if (b.dataset.conferma === '1') return true;
  b.dataset.conferma = '1'; b.classList.add('rosso'); b.textContent = testo;
  return false;
}

function contiPalestra(db) {
  try { return (JSON.parse(db.impostazioni.palRegole || '{}') || {}).conto || {}; } catch (e) { return {}; }
}

function usiCategoria(db, id) {
  return [
    [vivi(db.movimenti).filter(m => m.categoria === id).length, 'movimento', 'movimenti'],
    [vivi(db.sede).filter(r => r.categoria === id).length, 'incasso della Serata in sede', 'incassi della Serata in sede'],
    [vivi(db.anticipi).filter(a => a.categoria === id).length, 'anticipo', 'anticipi'],
    [vociSedeTutte(db).filter(v => v.categoria === id).length, 'voce del listino sede', 'voci del listino sede'],
    [regoleBanca(db).filter(g => g.categoria === id && !g.conto).length, 'regola banca', 'regole banca'],
    [Object.values(categoriePalestra(db)).filter(x => x === id).length, 'attività della palestra', 'attività della palestra']
  ].filter(u => u[0]);
}

function usiConto(db, id) {
  const K = contiSede(db);
  return [
    [vivi(db.movimenti).filter(m => m.conto === id || m.contoDest === id).length, 'movimento', 'movimenti'],
    [vivi(db.conte).filter(c => c.conto === id).length, 'conta di cassa', 'conte di cassa'],
    [regoleBanca(db).filter(g => g.conto === id).length, 'regola banca', 'regole banca'],
    [METODI_SEDE.filter(m => K[m] === id).length, 'modo di pagamento della Serata in sede', 'modi di pagamento della Serata in sede'],
    [Object.values(contiPalestra(db)).filter(x => x === id).length, 'modo di pagamento della palestra', 'modi di pagamento della palestra']
  ].filter(u => u[0]);
}

const descrSocio = v => [(CATEGORIE_SOCIO.find(c => c.id === categoriaDi(v)) || {}).nome, (CONSEGNA[consegnaDi(v)] || {}).breve].filter(Boolean).join(', ') || 'nessuna categoria di socio';

function guida(el, ctx) {
  const imp = ctx.db.impostazioni;
  const google = ctx.modalita === 'google';
  const url = google ? linkDocumento(imp.guidaPdf) : guidaProva?.url || '';
  const quando = google && imp.guidaCaricataIl ? new Date(imp.guidaCaricataIl) : null;
  const info = !url ? '' : google
    ? [quando && !isNaN(quando) ? `Caricata il ${quando.toLocaleDateString('it-IT')}` : 'Caricata', imp.guidaCaricataDa ? `da ${esc(imp.guidaCaricataDa)}` : ''].filter(Boolean).join(' ') + '.'
    : `File scelto: ${esc(guidaProva.nome)}.`;
  const telefono = matchMedia('(max-width:720px),(pointer:coarse)').matches && (google ? !!imp.guidaWeb : !!guidaProva);
  el.innerHTML = `<div class="carta guida" style="max-width:620px">
    <h2>Guida all'uso del gestionale</h2>
    <p class="muto" style="margin-top:0">Una guida passo passo per chi inizia: cosa c'è in ogni pagina e come si usa.</p>
    ${url ? `<button type="button" class="b b-pri guida-apri" ${telefono ? 'id="guidaTel"' : google ? `data-allegato="${esc(imp.guidaPdf)}"` : `data-indirizzo="${esc(url)}"`} data-titolo="Guida all'uso del gestionale">Apri la guida</button>
      <p class="muto">${info}</p>` : '<p><b>La guida non è ancora stata caricata.</b></p>'}
    <div class="riga-bottoni" style="justify-content:flex-start;margin-top:14px">
      <label class="b guida-carica" id="guidaEt">${url ? 'Sostituisci la guida' : 'Carica la guida'}<input type="file" id="guidaFile" accept=".pdf,.html,application/pdf,text/html" multiple hidden></label>
    </div>
    <p class="muto" style="margin:8px 0 0">Scegli insieme i due file: il PDF e la pagina web (.html).</p>
    <div class="err" id="guidaErr" role="alert"></div>
    <div class="spiega" style="margin-top:12px">${google
      ? 'I due file restano sul Drive, nella cartella dove si trova il foglio dei dati: li vede solo l\'account della Sezione. Se li sostituisci, quelli vecchi vanno nel cestino del Drive.'
      : 'Nella simulazione i file non vanno sul Drive: la guida si apre solo da questo browser e sparisce quando chiudi o ricarichi la pagina.'}</div>
  </div>`;
  if (telefono && url) el.querySelector('#guidaTel').onclick = () => apriGuida(leggiGuida(ctx));
  const inp = el.querySelector('#guidaFile'), et = el.querySelector('#guidaEt'), err = el.querySelector('#guidaErr');
  inp.onchange = async () => {
    const file = [...inp.files]; if (!file.length) return;
    const f = file.find(x => /\.pdf$/i.test(x.name)), web = file.find(x => /\.html?$/i.test(x.name));
    if (file.length !== 2 || !f || !web) { err.textContent = 'Scegli insieme i due file della guida: il PDF e la pagina web (.html).'; inp.value = ''; return; }
    err.textContent = '';
    const testo = await web.text();
    if (!/class="capitolo/.test(testo)) { err.textContent = 'Questa pagina web non è la guida del gestionale.'; inp.value = ''; return; }
    if (!google) {
      if (guidaProva) URL.revokeObjectURL(guidaProva.url);
      guidaProva = { url: URL.createObjectURL(f), nome: f.name };
      guidaInProva(testo);
      ctx.avviso('Guida pronta da aprire (solo in questa simulazione).');
      ctx.ridisegna();
      return;
    }
    et.firstChild.textContent = 'Carico la guida…'; inp.disabled = true;
    try {
      const vecchi = [imp.guidaPdf, imp.guidaWeb].filter(Boolean);
      const id = await caricaDocumento(f, 'Guida all\'uso del gestionale');
      let idWeb;
      try { idWeb = await caricaDocumento(web, 'Guida all\'uso del gestionale'); }
      catch (e) { try { await cestinaDocumento(id); } catch (x) {} throw e; }
      let salvato = true;
      try {
        await salvaImpostazioni({ guidaPdf: id, guidaWeb: idWeb, guidaCaricataIl: new Date().toISOString(), guidaCaricataDa: chi(ctx) }, chi(ctx));
        await attendiSalvataggi();
      } catch (e) {
        salvato = false;
        errore(ctx)(e);
      }
      if (salvato) {
        let tolta = true;
        for (const v of vecchi) {
          try { await cestinaDocumento(v); } catch (e) { tolta = false; }
        }
        ctx.avviso(tolta ? 'Guida caricata.' : 'Guida caricata. La guida vecchia non è stata tolta dal Drive: toglila a mano.');
      }
      if (sezione === 'guida' && document.querySelector('.schede-int [data-s="guida"][aria-selected="true"]')) ctx.ridisegna();
    } catch (e) {
      err.textContent = 'Guida non caricata: ' + e.message;
      et.firstChild.textContent = url ? 'Sostituisci la guida' : 'Carica la guida'; inp.disabled = false; inp.value = '';
    }
  };
}

function categorie(el, ctx) {
  const { db } = ctx;
  const uso = {};
  vivi(db.movimenti).forEach(m => { uso[m.categoria] = (uso[m.categoria] || 0) + 1; });
  const usi = Object.fromEntries(db.categorie.map(c => [c.id, usiCategoria(db, c.id)]));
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
        <td><select data-campo="tipo" aria-label="Tipo" ${usi[c.id].length ? 'disabled title="Già usata: il tipo non si cambia"' : ''}><option value="E" ${c.tipo === 'E' ? 'selected' : ''}>Entrata</option><option value="U" ${c.tipo === 'U' ? 'selected' : ''}>Uscita</option></select></td>
        <td><select data-campo="voce" aria-label="Voce di bilancio">${opzVoci(c.tipo, c.voce)}</select></td>
        <td class="num">${uso[c.id] || 0}</td>
        <td><input type="checkbox" data-campo="attiva" ${c.attiva !== false ? 'checked' : ''} aria-label="Attiva"></td>
        <td><button type="button" class="link" data-elimina>Elimina</button></td>
      </tr>`).join('')}
    </table>
    ${BLOCCO}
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
      const id = e.target.closest('tr').dataset.id, c = db.categorie.find(x => x.id === id);
      if (!c) return;
      const u = usiCategoria(db, id);
      if (u.length) {
        blocco(el, `«${c.nome}» non si può eliminare: la usano ${elencoUsi(u)}. ${c.attiva !== false ? 'Togli invece la spunta «Attiva»: sparisce dai nuovi inserimenti e il bilancio resta giusto.' : 'È già disattivata: non compare nei nuovi inserimenti.'}`);
        return;
      }
      if (!chiediConferma(e.target)) return;
      rimuovi('categorie', id, chi(ctx), c.nome).catch(errore(ctx));
      ctx.ridisegna();
    }
  };
}

function gruppi(el, ctx) {
  const { db } = ctx, G = gruppiPanoramica(db), quanti = {};
  db.categorie.forEach(c => { if (G.di[c.id]) quanti[G.di[c.id]] = (quanti[G.di[c.id]] || 0) + 1; });
  const colore = id => { const g = G.gruppi.find(x => x.id === id); return g ? COLORI_GRUPPI[g.colore] : 'var(--line-strong)'; };
  const lista = (tipo, titolo) => `<div class="carta"><h2>${titolo}</h2><div class="gp-l">${db.categorie.filter(c => c.tipo === tipo).sort((a, b) => a.nome.localeCompare(b.nome)).map(c => `
    <label class="gp-r${c.attiva === false ? ' gp-spenta' : ''}"><span>${esc(c.nome)}</span><i style="background:${colore(G.di[c.id])}"></i>
      <select data-cat="${esc(c.id)}">${G.di[c.id] ? '' : '<option value="" selected>Da scegliere</option>'}${G.gruppi.map(g => `<option value="${esc(g.id)}"${G.di[c.id] === g.id ? ' selected' : ''}>${esc(g.nome)}</option>`).join('')}</select></label>`).join('')}</div></div>`;
  el.innerHTML = `
    <div class="carta" style="margin-bottom:14px"><h2>I gruppi</h2>
      <div class="gp-g">${G.gruppi.map(g => `<div class="gp-n"><i style="background:${COLORI_GRUPPI[g.colore]}"></i><input type="text" data-nome="${esc(g.id)}" value="${esc(g.nome)}" maxlength="30" aria-label="Nome del gruppo"><button type="button" class="link" data-via="${esc(g.id)}">Elimina</button></div>`).join('')}</div>
      ${G.gruppi.length < COLORI_GRUPPI.length ? '<div class="riga-bottoni" style="justify-content:flex-start;margin-top:12px"><button type="button" class="b" data-piu>+ Gruppo</button></div>' : ''}
      ${BLOCCO}
    </div>
    <div class="griglia g2">${lista('E', 'Entrate')}${lista('U', 'Uscite')}</div>`;
  const tieni = (testo, ridisegna = true) => { salvaImpostazioni({ gruppi: JSON.stringify(G) }, chi(ctx)).catch(errore(ctx)); if (testo) ctx.avviso(testo); if (ridisegna) ctx.ridisegna(); };
  el.onchange = e => {
    const { cat, nome } = e.target.dataset;
    if (cat) { if (!e.target.value) return; G.di[cat] = e.target.value; tieni('Salvato.'); }
    if (nome) {
      const g = G.gruppi.find(x => x.id === nome), n = e.target.value.trim();
      if (!n || G.gruppi.some(x => x !== g && x.nome.toLowerCase() === n.toLowerCase())) { e.target.value = g.nome; if (n) ctx.avviso('Questo nome c\'è già.'); return; }
      g.nome = n; tieni('Salvato.');
    }
  };
  el.onclick = e => {
    if (e.target.hasAttribute('data-piu')) {
      const usati = new Set(G.gruppi.map(g => g.colore)), nomi = new Set(G.gruppi.map(g => g.nome));
      let n = 'Nuovo gruppo', i = 2; while (nomi.has(n)) n = `Nuovo gruppo ${i++}`;
      G.gruppi.push({ id: nuovoId('g'), nome: n, colore: COLORI_GRUPPI.findIndex((c, k) => !usati.has(k)) }); tieni('');
    }
    const via = e.target.dataset.via;
    if (via) {
      const g = G.gruppi.find(x => x.id === via);
      if (quanti[via]) { blocco(el, `«${g.nome}» ha ancora ${quanti[via] === 1 ? '1 categoria' : `${quanti[via]} categorie`}: prima spostale in un altro gruppo.`); return; }
      if (G.gruppi.length === 1 || !chiediConferma(e.target)) return;
      G.gruppi = G.gruppi.filter(x => x !== g); tieni('');
    }
  };
}

function conti(el, ctx) {
  const { db } = ctx;
  const K = contiSede(db);
  const usi = Object.fromEntries(db.conti.map(c => [c.id, usiConto(db, c.id)]));
  const banche = db.conti.filter(c => c.tipo === 'banca').length;
  const bloccaTipo = c => usi[c.id].length ? 'disabled title="Già usato: il tipo non si cambia"' : c.tipo === 'banca' && banche === 1 ? 'disabled title="È l\'unico conto corrente"' : '';
  el.innerHTML = `
    <div class="spiega" style="margin-bottom:12px">Il saldo iniziale è quello all'inizio del primo anno registrato nel gestionale. Il conto corrente della Sezione è unico: le casse sono i contanti in sede e in palestra.</div>
    <table class="tab-dati">
      <tr><th>Nome</th><th style="width:140px">Tipo</th><th style="width:170px">Saldo iniziale (€)</th><th style="width:70px"></th></tr>
      ${db.conti.map(c => `<tr data-id="${esc(c.id)}">
        <td><input type="text" data-campo="nome" value="${esc(c.nome)}" maxlength="60" aria-label="Nome conto"></td>
        <td><select data-campo="tipo" aria-label="Tipo" ${bloccaTipo(c)}><option value="banca" ${c.tipo === 'banca' ? 'selected' : banche ? 'disabled' : ''}>Banca</option><option value="cassa" ${c.tipo === 'cassa' ? 'selected' : ''}>Cassa</option></select></td>
        <td><input type="text" inputmode="decimal" data-campo="saldoIniziale" value="${String(c.saldoIniziale).replace('.', ',')}" aria-label="Saldo iniziale"></td>
        <td><button type="button" class="link" data-elimina>Elimina</button></td>
      </tr>`).join('')}
    </table>
    ${BLOCCO}
    <div class="riga-bottoni" style="justify-content:flex-start;margin-top:12px"><button type="button" class="b" id="nuovoConto">+ Conto o cassa</button></div>
    <h2 style="font-size:16px;margin:26px 0 8px">Dove finiscono gli incassi della Serata in sede</h2>
    <div class="spiega" style="margin-bottom:12px">Per ogni modo di pagamento, il conto o la cassa su cui la Serata in sede registra l'incasso.</div>
    <table class="tab-dati" style="max-width:520px">
      ${METODI_SEDE.map(m => `<tr><td style="width:40%">${m}</td><td><select data-conto="${m}" aria-label="Conto per ${m}"><option value="">Scegli…</option>${db.conti.map(c => `<option value="${esc(c.id)}"${c.id === K[m] ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></td></tr>`).join('')}
    </table>`;
  el.onchange = e => {
    const m = e.target.dataset.conto;
    if (m) {
      K[m] = e.target.value;
      salvaImpostazioni({ sedeConti: JSON.stringify(K) }, chi(ctx)).catch(errore(ctx));
      ctx.avviso(`${m}: d'ora in poi su ${db.conti.find(c => c.id === K[m])?.nome || 'nessun conto'}`);
      return;
    }
    const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    const c = db.conti.find(x => x.id === tr.dataset.id), campo = e.target.dataset.campo;
    if (campo === 'saldoIniziale') {
      const n = leggiImporto(e.target.value);
      if (!Number.isFinite(n)) { e.target.value = String(c.saldoIniziale).replace('.', ','); ctx.avviso('Importo non valido.'); return; }
      c.saldoIniziale = n;
    } else if (campo === 'nome') { const n = e.target.value.trim(); if (!n) { e.target.value = c.nome; return; } c.nome = n; }
    else if (campo === 'tipo') {
      if (e.target.value === 'banca' && db.conti.some(x => x.tipo === 'banca' && x.id !== c.id)) { e.target.value = c.tipo; ctx.avviso('Il conto corrente della Sezione è uno solo.'); return; }
      if (usiConto(db, c.id).length || (c.tipo === 'banca' && e.target.value !== 'banca')) { e.target.value = c.tipo; ctx.avviso('Il tipo di questo conto non si può cambiare.'); return; }
      c.tipo = e.target.value;
    }
    else c[campo] = e.target.value;
    salva('conti', c, chi(ctx), `${c.nome}: ${campo}`).catch(errore(ctx));
    if (campo === 'tipo') { ctx.ridisegna(); return; }
    ctx.avviso(campo === 'saldoIniziale' ? `Saldo iniziale: ${euro(c.saldoIniziale)}` : 'Salvato.');
  };
  el.onclick = e => {
    if (e.target.id === 'nuovoConto') {
      salva('conti', { id: nuovoId('k'), nome: 'Nuova cassa', tipo: 'cassa', saldoIniziale: 0 }, chi(ctx), 'nuovo conto').catch(errore(ctx));
      ctx.ridisegna();
    }
    if (e.target.hasAttribute('data-elimina')) {
      const id = e.target.closest('tr').dataset.id, c = db.conti.find(x => x.id === id);
      if (!c) return;
      const u = usiConto(db, id);
      const unico = c.tipo === 'banca' && db.conti.filter(x => x.tipo === 'banca').length === 1;
      if (u.length || unico) {
        const perche = [unico ? 'è l\'unico conto corrente della Sezione' : '', u.length ? `è in uso (${elencoUsi(u)})` : ''].filter(Boolean).join(' ed ');
        blocco(el, `«${c.nome}» non si può eliminare: ${perche}. Un conto non si può ancora disattivare: se non serve più, rinominalo (per esempio «${c.nome} – chiuso») e portalo a saldo zero con un giroconto.`);
        return;
      }
      if (!chiediConferma(e.target)) {
        if (Number(c.saldoIniziale)) blocco(el, `Attenzione: «${c.nome}» ha un saldo iniziale di ${euro(c.saldoIniziale)}. Eliminandolo, quella cifra sparisce dai saldi.`);
        return;
      }
      rimuovi('conti', id, chi(ctx), c.nome).catch(errore(ctx));
      ctx.ridisegna();
    }
  };
}

const MESI_LUNGHI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const MESI_BREVI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const INIZIALI = ['G', 'F', 'M', 'A', 'M', 'G', 'L', 'A', 'S', 'O', 'N', 'D'];
const cifra = n => n ? String(n).replace('.', ',') : '';
const quotaDi = (Q, id) => Q[id] !== undefined && Q[id] !== '' && Number.isFinite(Number(Q[id])) ? Number(Q[id]) : null;
const conQuota = v => !!v && v.categoria === 'quote' && !nuovaIscrizione(v);
const resta = (v, Q) => v && (v.prezzo || gratis(v)) && quotaDi(Q, v.id) !== null ? euro(Math.round(((Number(v.prezzo) || 0) - quotaDi(Q, v.id)) * 100) / 100) : '<span class="muto">–</span>';
const prezzoSede = v => gratis(v) ? 'gratis' : v.prezzo ? euro(v.prezzo) : '<span class="muto">libero</span>';
const prezzoCampo = v => gratis(v) ? 'gratis' : v.prezzo ? String(v.prezzo).replace('.', ',') : '';

function anniDaProteggere(db, A, altro) {
  if (A < annoTessera(oggi())) return [];
  const anni = new Set([altro, ...vivi(db.sede).filter(r => r.data).map(r => annoTessera(r.data))]);
  return [...anni].filter(b => b && b < A);
}

const leggiJson = t => { try { return JSON.parse(t || '') || null; } catch (e) { return null; } };
const inCopia = v => ({ ...v, attiva: false, copia: true });
const haCopie = (db, id) => [...Object.values(listiniSedeAnni(db)), leggiJson(db.impostazioni.sedeListino)].some(l => Array.isArray(l) && l.some(x => x.copia && x.id === id));

function valoriAnno(db, A, altro, L, Q) {
  const proteggi = anniDaProteggere(db, A, altro);
  const v = {};
  if (L) {
    Object.assign(v, valoriListino(db, A, L));
    const fermi = Object.fromEntries(proteggi.filter(b => !listinoProprio(db, b)).map(b => [b, listinoSede(db, b)]));
    if (Object.keys(fermi).length) v.sedeListinoAnni = JSON.stringify({ ...fermi, ...JSON.parse(v.sedeListinoAnni) });
    const base = leggiJson(db.impostazioni.sedeListino);
    if (v.sedeListino && Array.isArray(base)) {
      const copie = new Map(base.filter(x => x.copia).map(x => [x.id, x]));
      v.sedeListino = JSON.stringify(L.map(x => copie.get(x.id) || x));
    }
  }
  if (Q) {
    const QA = quoteCentraleAnni(db);
    proteggi.filter(b => !QA[b]).forEach(b => { QA[b] = quoteCentrale(db, b); });
    QA[A] = Q;
    v.quoteCentraleAnni = JSON.stringify(QA);
    if (A >= annoTessera(oggi())) v.quoteCentrale = JSON.stringify(Q);
  }
  return v;
}

function valoriTuttiGliAnni(db, A, altro, L, cambia) {
  const v = valoriAnno(db, A, altro, L), tutti = listinoNegliAltriAnni(db, v, A, cambia);
  if (v.sedeListino) tutti.sedeListino = JSON.stringify(cambia(JSON.parse(v.sedeListino)));
  return tutti;
}

function quoteSenza(db, id) {
  const v = {}, QA = quoteCentraleAnni(db), Q = leggiJson(db.impostazioni.quoteCentrale);
  const anni = Object.values(QA).filter(q => q && id in q);
  if (anni.length) { anni.forEach(q => { delete q[id]; }); v.quoteCentraleAnni = JSON.stringify(QA); }
  if (Q && id in Q) { delete Q[id]; v.quoteCentrale = JSON.stringify(Q); }
  return v;
}

function listino(el, ctx) {
  const { db } = ctx;
  const N = ctx.anno, T = tesseramentiEsercizio(N), inCorso = annoTessera(oggi());
  if (scelta.esercizio !== N || !T.some(t => t.anno === scelta.anno)) scelta = { esercizio: N, anno: N };
  const A = scelta.anno, posA = T.findIndex(t => t.anno === A), altro = T[1 - posA].anno;
  const L = listinoSede(db, A);
  const uso = {};
  vivi(db.sede).forEach(r => { uso[r.voce] = (uso[r.voce] || 0) + 1; });
  const opzCat = sel => `<option value="">Senza categoria</option>` + db.categorie.filter(c => c.tipo === 'E' && (c.id === sel || (c.attiva !== false && !daContributi(db, { categoria: c.id })))).map(c => `<option value="${esc(c.id)}"${c.id === sel ? ' selected' : ''}>${esc(c.nome)}${c.attiva === false ? ' (disattivata)' : ''}</option>`).join('');
  const pid = String(db.impostazioni.ponteId || '');
  const google = ctx.modalita === 'google';
  const chiave = `${ctx.modalita}|${pid}`;
  if (palestra.chiave !== chiave) palestra = { ...PALESTRA_VUOTA, chiave };
  else if (palestra.letto && !palestra.inCorso && Date.now() - palestra.quando > 600000) palestra.letto = false;
  const catPal = categoriePalestra(db);
  const nomeCat = id => db.categorie.find(c => c.id === id)?.nome || 'Senza categoria';
  const vociPal = (google && palestra.voci) || LISTINO_PALESTRA_BASE;
  const aggPal = (google && palestra.voci || []).map(v => v.aggiornato).filter(Boolean).sort().pop() || '';
  const statoPal = !google ? 'Nella simulazione il gestionale della palestra non viene letto: questi sono i prezzi di base.'
    : palestra.voci ? `Letti dal gestionale della palestra${aggPal ? `, aggiornati il ${dataIt(aggPal)} alle ${aggPal.slice(11, 16)}` : ''}. Per cambiare un prezzo modificalo nel gestionale della palestra: qui arriva entro un'ora.`
    : !pid ? 'Il ponte con la palestra non è collegato: questi sono i prezzi di base.'
    : !palestra.letto ? 'Lettura dal gestionale della palestra in corso…'
    : palestra.errore ? 'Non riesco a leggere i prezzi dal gestionale della palestra: questi sono i prezzi di base.'
    : 'Il gestionale della palestra non ha ancora pubblicato il listino: questi sono i prezzi di base.';
  const avvisoPal = google && !palestra.voci && (palestra.letto || !pid);

  const segmento = (t, i) => `<button type="button" class="qc-seg qc-s${i + 1}" data-tess="${t.anno}" aria-pressed="${t.anno === A}" style="grid-column:${t.da} / ${t.a + 1}" aria-label="Tesseramento ${t.anno}, da ${MESI_LUNGHI[t.da - 1]} a ${MESI_LUNGHI[t.a - 1]} ${N}${t.anno === inCorso ? ', in corso' : ''}">
      <span>${i ? `<b>${t.anno}</b> · ${MESI_BREVI[t.da - 1]} – ${MESI_BREVI[t.a - 1]}` : `<b>Tesseramento ${t.anno}</b> · ${MESI_LUNGHI[t.da - 1]} – ${MESI_LUNGHI[t.a - 1]}`}</span>${t.anno === inCorso ? '<span class="qc-corso">in corso</span>' : ''}</button>`;

  const confronto = () => {
    const D = T.map(t => {
      const l = listinoSede(db, t.anno).filter(v => !daContributi(db, v));
      return { anno: t.anno, l, v: Object.fromEntries(l.filter(v => v.attiva !== false).map(v => [v.id, v])), spente: l.filter(v => v.attiva === false), Q: quoteCentrale(db, t.anno) };
    });
    const valori = (d, id) => {
      const v = d.v[id]; if (!v) return null;
      const p = Number(v.prezzo) || 0, q = conQuota(v) ? quotaDi(d.Q, id) : undefined;
      return {
        sede: prezzoSede(v), kSede: gratis(v) ? 'gratis' : String(p),
        centr: q === undefined ? '<span class="muto">—</span>' : q === null ? '<span class="muto">vuota</span>' : euro(q), kCentr: String(q)
      };
    };
    const cambio = (html, si) => si ? `<span class="qc-cambio">${html}</span>` : html;
    const celle = (x, prima, spenta) => !x ? `<td colspan="2" class="muto qc-no">${spenta ? 'non attiva' : 'non c\'è'}</td>`
      : `<td class="num">${cambio(x.sede, prima && prima.kSede !== x.kSede)}</td><td class="num">${cambio(x.centr, prima && prima.kCentr !== x.kCentr)}</td>`;
    const ids = [...new Set([...D[0].l, ...D[1].l].map(v => v.id))].filter(id => D.some(d => d.v[id]));
    const anniDi = id => D.map(d => !!d.v[id]);
    const pulisci = v => String(v.nome || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const chiaveNome = id => pulisci(D[0].v[id] || D[1].v[id]);
    const abbinate = new Set();
    const coppie = ids.flatMap((id, i) => {
      if (abbinate.has(id)) return [];
      const [nelPrimo, nelSecondo] = anniDi(id);
      if (nelPrimo && nelSecondo) return [[id, id]];
      const altra = ids.slice(i + 1).find(x => !abbinate.has(x) && anniDi(x)[0] === nelSecondo && anniDi(x)[1] === nelPrimo && chiaveNome(x) === chiaveNome(id));
      const l = D[nelPrimo ? 1 : 0], spenta = altra || l.spente.some(v => v.id === id) ? null
        : l.spente.find(v => !abbinate.has(v.id) && !ids.includes(v.id) && pulisci(v) === chiaveNome(id));
      const compagna = altra || spenta?.id;
      if (!compagna) return [[id, id]];
      abbinate.add(compagna);
      return [nelPrimo ? [id, compagna] : [compagna, id]];
    });
    const righe = coppie.map(c => {
      const vSel = D[posA].v[c[posA]], vAlt = D[1 - posA].v[c[1 - posA]], nome = (vSel || vAlt).nome;
      const nota = vSel && vAlt && vAlt.id === vSel.id && vAlt.nome !== vSel.nome ? ` <small class="muto">(nel ${D[1 - posA].anno}: ${esc(vAlt.nome)})</small>` : '';
      const [a, b] = D.map((d, i) => valori(d, c[i]));
      const [sa, sb] = D.map((d, i) => d.spente.some(v => v.id === c[i]));
      return `<tr><td>${esc(nome)}${nota}</td>${celle(a, null, sa)}${celle(b, a, sb)}</tr>`;
    }).join('');
    const QA = quoteCentraleAnni(db);
    const note = T.flatMap(t => [
      !listinoProprio(db, t.anno) && `Per il ${t.anno} vale il listino attuale: se lo modifichi diventa il listino del ${t.anno}.`,
      !QA[t.anno] && `Per il ${t.anno} valgono le quote attuali per la Sede centrale: se le cambi diventano le quote del ${t.anno}.`
    ]).filter(Boolean);
    return `<table class="tab-dati qc-tab">
      <thead>
        <tr><th rowspan="2" style="width:34%">Voce</th>${T.map((t, i) => `<th colspan="2" class="qc-t${i + 1}${t.anno === A ? ' qc-scelto' : ''}">Tess. ${t.anno}</th>`).join('')}</tr>
        <tr>${T.map(() => '<th class="num">In sede</th><th class="num">Sede centrale</th>').join('')}</tr>
      </thead>
      <tbody>${righe || '<tr><td colspan="5" class="muto">Nessuna voce attiva nei due listini.</td></tr>'}</tbody>
    </table>
    <div class="legenda"><span><span class="qc-cambio">importo</span> cambiato rispetto all'anno prima</span></div>
    ${note.map(n => `<p class="muto qc-nota">${n}</p>`).join('')}`;
  };

  const tabQuote = () => {
    const Q = quoteCentrale(db, A);
    const voci = L.filter(v => conQuota(v) && (v.attiva !== false || quotaDi(Q, v.id) !== null));
    if (!voci.length) return `<p class="muto">Nel listino del ${A} non ci sono voci con categoria "Quote sociali".</p>`;
    return `<table class="tab-dati" style="max-width:820px">
      <tr><th style="width:40%">Voce del listino sede</th><th class="num" style="width:120px">Prezzo in sede</th><th style="width:150px">Alla Sede centrale (€)</th><th class="num">Resta alla Sezione</th></tr>
      ${voci.map(v => `<tr data-id="${esc(v.id)}">
        <td>${esc(v.nome)}</td>
        <td class="num">${prezzoSede(v)}</td>
        <td><input type="text" inputmode="decimal" data-quota value="${cifra(Q[v.id])}" placeholder="da scrivere" aria-label="Quota alla Sede centrale per ${esc(v.nome)} nel ${A}"></td>
        <td class="num qc-resta">${resta(v, Q)}</td>
      </tr>`).join('')}
    </table>
    <p class="muto" style="margin-bottom:0">Compaiono le voci del listino ${A} con categoria "Quote sociali". Lascia vuoto se una voce resta tutta alla Sezione. La nuova iscrizione resta sempre tutta alla Sezione.</p>`;
  };

  el.innerHTML = `<div class="qc">
    <p class="qc-frase">Esercizio ${N}: chi rinnova a novembre e dicembre paga già il tesseramento ${N + 1}.</p>
    <div class="qc-barra" role="group" aria-label="Scegli il tesseramento da vedere e modificare">
      ${T.map(segmento).join('')}
      ${INIZIALI.map(m => `<span class="qc-mese" aria-hidden="true">${m}</span>`).join('')}
    </div>
    <h2 class="qc-tit">Quote e listino a confronto</h2>
    <div id="qcConfronto">${confronto()}</div>
    <div class="carta qc-modifica qc-m${posA + 1}">
      <h2>Modifichi il tesseramento ${A}</h2>
      <p class="muto" style="margin:4px 0 14px">Vale per gli incassi da novembre ${A - 1} a ottobre ${A}. Le modifiche valgono solo per il ${A}; le voci nuove compaiono anche negli altri anni, non attive. Le registrazioni già fatte restano come sono.</p>
      <h3>Listino sede</h3>
      <div class="spiega" style="margin-bottom:12px">Le voci che compaiono nella Serata in sede. Prezzo vuoto = importo da scrivere ogni volta (gite); 0 = gratis.
        Attenzione al nome delle quote: Soci e quote riconosce ordinari, familiari, giovani, juniores e nuove iscrizioni anche dal nome.</div>
      <table class="tab-dati" id="qcListino">
        <tr><th style="width:34%">Voce</th><th style="width:130px">Prezzo (€)</th><th>Categoria nei movimenti</th><th style="width:80px">Usata</th><th style="width:80px">Attiva</th><th style="width:110px"></th></tr>
        ${L.map(v => `<tr data-id="${esc(v.id)}" class="${v.attiva === false ? 'spenta' : ''}"${daContributi(db, v) ? ' hidden' : ''}>
          <td><input type="text" data-campo="nome" value="${esc(v.nome)}" maxlength="60" aria-label="Nome voce"></td>
          <td><input type="text" inputmode="decimal" data-campo="prezzo" value="${prezzoCampo(v)}" placeholder="libero" aria-label="Prezzo"></td>
          <td><select data-campo="categoria" aria-label="Categoria">${opzCat(v.categoria)}</select></td>
          <td class="num">${uso[v.id] || 0}</td>
          <td><input type="checkbox" data-campo="attiva" ${v.attiva !== false ? 'checked' : ''} aria-label="Attiva"></td>
          <td><button type="button" class="link" data-elimina>Elimina</button></td>
        </tr>`).join('')}
      </table>
      ${BLOCCO}
      <div class="riga-bottoni" style="justify-content:flex-start;margin-top:12px"><button type="button" class="b" id="nuovaVoce">+ Voce</button></div>
      <h3>Quote per la Sede centrale</h3>
      <div class="spiega" style="margin-bottom:12px">Quanto va versato al CAI centrale per ogni voce venduta in sede nel tesseramento ${A}. Serve a Soci e quote per calcolare quanto la Sezione deve alla Sede centrale.
        Si aggiorna ogni anno, quando il CAI centrale comunica le quote.</div>
      <div id="qcQuote">${tabQuote()}</div>
    </div>
    <h2 class="qc-tit" style="margin-top:26px">Listino palestra</h2>
    <div class="spiega${avvisoPal ? ' warn' : ''}" style="margin-bottom:12px">${esc(statoPal)}${avvisoPal && pid ? ' <button type="button" class="link" id="rileggiPal">Riprova</button>' : ''}</div>
    <table class="tab-dati" style="max-width:760px">
      <tr><th style="width:42%">Voce</th><th style="width:110px">Prezzo</th><th>Attività</th><th>Categoria nei movimenti</th></tr>
      ${vociPal.map(v => `<tr><td>${esc(v.nome)}</td><td class="num">${euro(v.prezzo)}</td><td>${esc(v.attivita)}</td><td>${esc(nomeCat(catPal[v.attivita]))}</td></tr>`).join('')}
    </table>
  </div>`;
  if (google && pid && !palestra.letto && !palestra.inCorso) {
    palestra.inCorso = true;
    leggiListinoPonte(pid).then(v => ({ voci: v.length ? v : null, errore: false }), () => ({ voci: null, errore: true }))
      .then(r => {
        if (palestra.chiave !== chiave) return;
        Object.assign(palestra, r, { letto: true, inCorso: false, quando: Date.now() });
        if (sezione === 'listino' && document.querySelector('.schede-int [data-s="listino"][aria-selected="true"]')) ctx.ridisegna();
      });
  }
  const aggiorna = () => {
    el.querySelector('#qcConfronto').innerHTML = confronto();
    el.querySelector('#qcQuote').innerHTML = tabQuote();
  };
  const foto = () => JSON.stringify(L.map(v => Object.entries(v).sort()));
  const partenza = listinoProprio(db, A) ? null : { L: foto(), v: { sedeListinoAnni: db.impostazioni.sedeListinoAnni || '', sedeListino: db.impostazioni.sedeListino || '' } };
  const salvaL = (descr, origine) => {
    const copia = l => l.map(x => x.copia && x.id === origine.id ? inCopia(origine) : x);
    salvaImpostazioni(partenza && partenza.L === foto() ? partenza.v : origine && haCopie(db, origine.id) ? valoriTuttiGliAnni(db, A, altro, L, copia) : valoriAnno(db, A, altro, L), chi(ctx)).catch(errore(ctx));
    aggiorna();
    ctx.avviso(descr || 'Salvato.');
  };
  el.onchange = e => {
    const rq = e.target.closest('#qcQuote tr[data-id]');
    if (rq) {
      if (!e.target.hasAttribute('data-quota')) return;
      const id = rq.dataset.id, Q = quoteCentrale(db, A), t = e.target.value.trim(), n = t ? leggiImporto(t) : NaN;
      if (t && (!Number.isFinite(n) || n < 0)) { e.target.value = cifra(Q[id]); ctx.avviso('Importo non valido.'); return; }
      if (t) Q[id] = n; else delete Q[id];
      salvaImpostazioni(valoriAnno(db, A, altro, null, Q), chi(ctx)).catch(errore(ctx));
      e.target.value = cifra(Q[id]);
      rq.querySelector('.qc-resta').innerHTML = resta(L.find(v => v.id === id), Q);
      el.querySelector('#qcConfronto').innerHTML = confronto();
      ctx.avviso('Salvato.');
      return;
    }
    const tr = e.target.closest('#qcListino tr[data-id]'); if (!tr) return;
    const v = L.find(x => x.id === tr.dataset.id), campo = e.target.dataset.campo;
    if (!v) return;
    const origine = v.copia ? null : v;
    if (campo === 'attiva') { delete v.copia; v.attiva = e.target.checked; tr.classList.toggle('spenta', !v.attiva); salvaL(`${v.nome}: ${v.attiva ? 'attiva' : 'non attiva'} nel ${A}`); return; }
    if (campo === 'nome') {
      const n = e.target.value.trim(); if (!n) { e.target.value = v.nome; return; }
      const prima = descrSocio(v);
      delete v.copia;
      v.nome = n;
      salvaL('Salvato.', origine);
      if (descrSocio(v) !== prima) blocco(el, `Attenzione: con il nuovo nome Soci e quote conta «${n}» in modo diverso (prima: ${prima}; ora: ${descrSocio(v)}). Se non era voluto, rimetti il nome di prima.`);
      return;
    }
    if (campo === 'prezzo') {
      const t = e.target.value.trim(), n = !t || /^gratis$/i.test(t) ? 0 : leggiImporto(t);
      if (!Number.isFinite(n) || n < 0) { e.target.value = prezzoCampo(v); ctx.avviso('Prezzo non valido.'); return; }
      v.prezzo = n;
      if (t && !n) v.gratis = true; else delete v.gratis;
      e.target.value = prezzoCampo(v);
    } else v[campo] = e.target.value;
    delete v.copia;
    salvaL(campo === 'prezzo' ? `${v.nome} nel ${A}: ${gratis(v) ? 'gratis' : v.prezzo ? euro(v.prezzo) : 'importo libero'}` : 'Salvato.', origine);
  };
  el.onclick = e => {
    const seg = e.target.closest('[data-tess]');
    if (seg) { if (Number(seg.dataset.tess) !== A) { scelta.anno = Number(seg.dataset.tess); ctx.ridisegna(); } return; }
    if (e.target.id === 'rileggiPal') { palestra = { ...PALESTRA_VUOTA, chiave }; ctx.ridisegna(); return; }
    if (e.target.id === 'nuovaVoce') {
      const nuova = { id: nuovoId('l'), nome: 'Nuova voce', prezzo: 0, categoria: '', attiva: true };
      L.push(nuova);
      salvaImpostazioni(valoriTuttiGliAnni(db, A, altro, L, l => [...l.filter(x => x.id !== nuova.id), inCopia(nuova)]), chi(ctx)).catch(errore(ctx));
      ctx.ridisegna();
      ctx.avviso('Voce aggiunta. Negli altri anni è pronta, da attivare.');
      return;
    }
    if (e.target.hasAttribute('data-elimina')) {
      const id = e.target.closest('tr').dataset.id, i = L.findIndex(x => x.id === id);
      if (i < 0) return;
      if (uso[id]) {
        blocco(el, `«${L[i].nome}» non si può togliere: la usano ${elencoUsi([[uso[id], 'incasso della Serata in sede', 'incassi della Serata in sede']])}. ${L[i].attiva !== false ? `Togli invece la spunta «Attiva»: nel ${A} sparisce dalla Serata in sede e gli incassi già fatti restano.` : `È già disattivata: nel ${A} non compare nella Serata in sede.`}`);
        return;
      }
      if (!chiediConferma(e.target, 'Elimina da tutti gli anni')) return;
      const [tolta] = L.splice(i, 1);
      salvaImpostazioni({ ...valoriTuttiGliAnni(db, A, altro, L, l => l.filter(x => x.id !== id)), ...quoteSenza(db, id) }, chi(ctx)).catch(errore(ctx));
      ctx.ridisegna();
      ctx.avviso(`${tolta.nome}: eliminata da tutti gli anni.`);
    }
  };
}

function regole(el, ctx) {
  const { db } = ctx;
  const R = regoleBanca(db);
  const ordinate = [...db.categorie].sort((a, b) => a.tipo.localeCompare(b.tipo) || a.nome.localeCompare(b.nome));
  const opz = g => `<option value="">Scegli…</option>
    <optgroup label="Entrata o uscita">${ordinate.filter(c => c.attiva !== false || (g.categoria === c.id && !g.conto)).map(c => `<option value="cat:${esc(c.id)}"${g.categoria === c.id && !g.conto ? ' selected' : ''}>${c.tipo === 'E' ? '+ ' : '− '}${esc(c.nome)}${c.attiva === false ? ' (disattivata)' : ''}</option>`).join('')}</optgroup>
    <optgroup label="Giroconto con">${db.conti.filter(c => c.tipo !== 'banca').map(c => `<option value="conto:${esc(c.id)}"${g.conto === c.id ? ' selected' : ''}>↔ Giroconto con ${esc(c.nome)}</option>`).join('')}</optgroup>`;
  el.innerHTML = `
    <div class="spiega" style="margin-bottom:12px">Quando incolli l'estratto conto, le righe che corrispondono a una regola si sistemano da sole. Se cambi una regola, si sistemano anche quelle ancora da sistemare.
      Vale la regola più precisa: prima quelle con causale e testo, poi solo testo, poi solo causale; a parità, la prima dall'alto (una categoria di entrata vale solo per gli importi positivi, una di uscita per i negativi).</div>
    <table class="tab-dati">
      <tr><th style="width:110px">Causale</th><th style="width:28%">La descrizione contiene</th><th>Cosa fare</th><th style="width:70px"></th></tr>
      ${R.map(g => `<tr data-id="${esc(g.id)}">
        <td><input type="text" data-campo="causale" value="${esc(g.causale)}" maxlength="10" aria-label="Causale"></td>
        <td><input type="text" data-campo="testo" value="${esc(g.testo)}" maxlength="60" placeholder="qualsiasi" aria-label="Testo nella descrizione"></td>
        <td><select data-campo="azione" aria-label="Cosa fare"${!g.categoria && !g.conto ? ' style="border-color:var(--warn)"' : ''}>${opz(g)}</select>${g.conto && !db.conti.some(c => c.id === g.conto) ? '<small class="u">conto non attivo</small>' : ''}</td>
        <td><button type="button" class="link" data-elimina>Elimina</button></td>
      </tr>`).join('')}
    </table>
    <div class="riga-bottoni" style="justify-content:flex-start;margin-top:12px"><button type="button" class="b" id="nuovaRegola">+ Regola</button></div>`;
  const salvaR = (msg, ridisegna) => {
    salvaImpostazioni({ bancaRegole: JSON.stringify(R) }, chi(ctx)).catch(errore(ctx));
    if (ridisegna) ctx.ridisegna(); else ctx.avviso(msg || 'Salvato.');
  };
  el.onchange = e => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    const g = R.find(x => x.id === tr.dataset.id), campo = e.target.dataset.campo;
    if (!g) return;
    if (campo === 'azione') {
      const [k, v] = e.target.value.split(':');
      g.categoria = k === 'cat' ? v : ''; g.conto = k === 'conto' ? v : '';
      salvaR('', true);
    } else { g[campo] = e.target.value.trim(); salvaR(); }
  };
  el.onclick = e => {
    if (e.target.id === 'nuovaRegola') { R.push({ id: nuovoId('rb'), causale: '', testo: '', categoria: '', conto: '' }); salvaR('', true); }
    if (e.target.hasAttribute('data-elimina')) {
      const i = R.findIndex(x => x.id === e.target.closest('tr').dataset.id);
      if (i < 0 || !chiediConferma(e.target)) return;
      R.splice(i, 1); salvaR('', true);
    }
  };
}

function esercizio(el, ctx) {
  const imp = ctx.db.impostazioni;
  el.innerHTML = `<form class="carta modulo" id="fEs" style="max-width:560px">
    <label class="campo">Nome dell'ente (compare sul rendiconto)<input type="text" id="eNome" value="${esc(imp.nomeSezione || '')}" maxlength="120"></label>
    <div class="due">
      <label class="campo">Codice fiscale dell'ente<input type="text" id="eCf" value="${esc(imp.cfSezione || '')}" maxlength="16"></label>
      <label class="campo">Iscrizione RUNTS (numero)<input type="text" id="eRunts" value="${esc(imp.runts || '')}" maxlength="40"></label>
    </div>
    <label class="campo">Sede (indirizzo)<input type="text" id="eSede" value="${esc(imp.sedeSezione || '')}" maxlength="160"></label>
    <label class="campo">Chi firma le ricevute (presidente o delegato)<input type="text" id="eFirma" value="${esc(imp.firmaRicevute || '')}" maxlength="80"></label>
    <div class="due">
      <label class="campo">Esercizio proposto all'apertura<input type="number" id="eAnno" value="${esc(imp.annoCorrente || '')}" min="2000" max="2100"></label>
      <label class="campo">Modello di rendiconto<select id="eMod"><option value="D" ${imp.modello !== 'E' ? 'selected' : ''}>Modello D (per cassa)</option><option value="E" ${imp.modello === 'E' ? 'selected' : ''}>Modello E aggregato (in valutazione)</option></select></label>
    </div>
    <div class="due">
      <label class="campo">I conti partono dal<input type="date" id="eInizio" value="${esc(imp.inizioConti || '')}" min="2000-01-01" max="2100-12-31"></label>
    </div>
    <p class="muto" style="margin:-4px 0 10px">Le serate prima di questa data valgono solo per i soci, non per i conti.</p>
    <div class="spiega">Il Modello E aggregato vale per gli enti con entrate sotto i 60.000 €: è da confermare con il commercialista. Per ora il bilancio usa sempre lo schema del Modello D.</div>
    <div class="riga-bottoni"><div class="err" id="eErr" role="alert"></div><button class="b b-pri">Salva</button></div></form>`;
  el.querySelector('#fEs').onsubmit = e => {
    e.preventDefault();
    const err = el.querySelector('#eErr');
    const nome = el.querySelector('#eNome').value.trim();
    const cf = el.querySelector('#eCf').value.replace(/\s+/g, '').toUpperCase();
    const anno = Number(el.querySelector('#eAnno').value);
    if (!nome) { err.textContent = 'Scrivi il nome dell\'ente: compare sul rendiconto e sulle ricevute.'; return; }
    if (cf && !/^(\d{11}|[A-Z0-9]{16})$/.test(cf)) { err.textContent = 'Il codice fiscale dell\'ente ha 11 cifre (o 16 caratteri): controllalo.'; return; }
    if (!Number.isInteger(anno) || anno < 2000 || anno > 2100) { err.textContent = 'Scrivi un esercizio valido, per esempio ' + new Date().getFullYear() + '.'; return; }
    const inizio = el.querySelector('#eInizio').value.trim();
    const di = /^(\d{4})-(\d{2})-(\d{2})$/.exec(inizio);
    const dataOk = di && (d => d.getUTCFullYear() === +di[1] && d.getUTCMonth() + 1 === +di[2] && d.getUTCDate() === +di[3])(new Date(Date.UTC(+di[1], +di[2] - 1, +di[3])));
    if (inizio && (!dataOk || +di[1] < 2000 || +di[1] > 2100)) { err.textContent = 'Scrivi una data valida per l\'inizio dei conti, per esempio 01/01/2025.'; return; }
    err.textContent = '';
    salvaImpostazioni({ nomeSezione: nome, cfSezione: cf, runts: el.querySelector('#eRunts').value.trim(), sedeSezione: el.querySelector('#eSede').value.trim(), firmaRicevute: el.querySelector('#eFirma').value.trim(), annoCorrente: anno, modello: el.querySelector('#eMod').value, inizioConti: inizio }, chi(ctx)).catch(errore(ctx));
    ctx.disegnaAnni?.();
    ctx.avviso('Impostazioni salvate.');
  };
}

function registro(el, ctx) {
  const voci = ctx.db.registro.slice(0, 300);
  let svuotato = null;
  try { svuotato = JSON.parse(ctx.db.impostazioni.registroSvuotato || 'null'); } catch (e) { svuotato = null; }
  const fmt = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }); };
  el.innerHTML = `<div class="spiega" style="margin-bottom:12px">Ogni inserimento, modifica ed eliminazione fatta dall'app viene annotata qui (ultime 300).
    Le modifiche fatte aprendo direttamente il foglio Google non passano di qui: per quelle resta la cronologia delle versioni di Google.</div>
    ${voci.length ? `<table class="tab-dati"><tr><th style="width:140px">Quando</th><th style="width:170px">Chi</th><th style="width:110px">Azione</th><th style="width:110px">Cosa</th><th>Dettaglio</th></tr>
    ${voci.map(r => `<tr><td class="num">${fmt(r.quando)}</td><td>${esc(r.chi)}</td><td>${esc(r.azione)}</td><td>${esc(r.tabella)}</td><td>${esc(r.dettaglio)}</td></tr>`).join('')}</table>`
    : '<div class="vuoto">Ancora nessuna modifica registrata. Prova a inserire un movimento.</div>'}
    ${svuotato && svuotato.quando ? `<p class="muto" style="margin:10px 0 0">Ultimo svuotamento del registro: ${fmt(svuotato.quando)}${svuotato.chi ? ` da ${esc(svuotato.chi)}` : ''}${svuotato.voci ? ` (${Number(svuotato.voci) === 1 ? '1 voce tolta' : `${esc(svuotato.voci)} voci tolte`})` : ''}.</p>` : ''}
    ${ctx.db.registro.length ? `<div class="riga-bottoni" style="justify-content:flex-start;margin-top:12px">
      <button type="button" class="b" id="svuotaReg">Svuota il registro (${ctx.db.registro.length} ${ctx.db.registro.length === 1 ? 'voce' : 'voci'})</button>
      <span class="muto" id="svuotaSpiega" hidden>Le voci spariscono dall'app e dal foglio: non si possono recuperare dall'app, solo dalla cronologia delle versioni di Google.</span></div>` : ''}`;
  const b = el.querySelector('#svuotaReg');
  if (b) b.onclick = () => {
    if (b.dataset.conferma !== '1') {
      b.dataset.conferma = '1'; b.classList.add('conferma'); b.textContent = 'Conferma: svuota tutto';
      el.querySelector('#svuotaSpiega').hidden = false;
      return;
    }
    const tolte = ctx.db.registro.length;
    svuotaRegistro();
    salvaImpostazioni({ registroSvuotato: JSON.stringify({ quando: new Date().toISOString(), chi: chi(ctx), voci: tolte }) }, chi(ctx)).catch(errore(ctx));
    ctx.avviso('Registro modifiche svuotato.');
    ctx.ridisegna();
  };
}

function dati(el, ctx) {
  const google = ctx.modalita === 'google';
  const fid = foglioId();
  el.innerHTML = `<div class="griglia g2">
    <div class="carta"><h2>Collegamento</h2>
      <ul class="elenco">
        <li><span>Dati in uso</span><b>${google ? 'Foglio Google' : 'Simulazione (dati finti, solo in questo browser)'}</b></li>
        <li><span>Account collegato</span><span class="muto">${esc(google ? ctx.utente.nome : '–')}</span></li>
        <li><span>Client ID Google</span><span class="muto">${clientId() ? 'impostato' : 'non impostato'}</span></li>
        <li><span>Foglio dei dati</span>${fid ? `<a href="https://docs.google.com/spreadsheets/d/${encodeURIComponent(fid)}/edit" target="_blank" rel="noopener">apri il foglio</a>` : '<span class="muto">non collegato</span>'}</li>
      </ul></div>
    <div class="carta"><h2>Chi può aprire il foglio</h2>
      <div id="accessi">${google ? '<span class="muto">Controllo in corso…</span>' : '<span class="muto">Disponibile con i dati veri.</span>'}</div></div>
    <div class="carta"><h2>Copia di sicurezza</h2>
      <p class="muto" style="margin-top:0">Scarica tutti i dati in un unico file. Serve come copia di sicurezza e per un eventuale trasloco su un altro account.
      Il file contiene nomi, importi e indirizzi email: conservalo in un posto sicuro e non inoltrarlo.</p>
      <button class="b" id="esporta" type="button">Scarica tutti i dati</button></div>
    ${google ? '' : `<div class="carta"><h2>Simulazione</h2>
      <p class="muto" style="margin-top:0">Cancella tutto quello che hai scritto nella simulazione, compreso il file del ponte, e riparti da zero con categorie, conti e listini di partenza.</p>
      <button class="b b-peri" id="ripristina" type="button">Ricomincia la simulazione</button></div>`}
  </div>
  ${zonaPericolosa(ctx)}`;
  el.querySelector('#esporta').onclick = () => { esporta().then(manca => ctx.avviso(manca ? 'File scaricato, ma senza Social: non risponde.' : 'File scaricato.')); };
  const r = el.querySelector('#ripristina');
  if (r) r.onclick = async () => {
    if (r.dataset.conferma !== '1') { r.dataset.conferma = '1'; r.textContent = 'Conferma: cancella tutto e ricomincia'; return; }
    await ricominciaSimulazione(); ctx.disegnaAnni?.(); ctx.avviso('Simulazione ricominciata da zero.'); ctx.ridisegna();
  };
  if (google) controllaAccessi(el.querySelector('#accessi'));
  avviaInizializza(el, ctx);
}

const NOMI_ATTIVITA = {
  movimenti: ['movimento', 'movimenti'],
  sede: ['riga della Serata in sede', 'righe della Serata in sede'],
  banca: ['riga dell\'estratto conto', 'righe dell\'estratto conto'],
  anticipi: ['anticipo dei soci', 'anticipi dei soci'],
  contributi: ['contributo', 'contributi'],
  conte: ['conta di cassa', 'conte di cassa'],
  piattaforma: ['socio dal file della piattaforma CAI', 'soci dal file della piattaforma CAI']
};
const quante = (n, t) => `${n} ${NOMI_ATTIVITA[t][n === 1 ? 0 : 1]}`;
const PAROLA = 'INIZIALIZZA';

function zonaPericolosa(ctx) {
  const imp = ctx.db.impostazioni, C = contaAttivita(), reg = ctx.db.registro.length;
  const quando = imp.inizializzatoIl ? new Date(imp.inizializzatoIl) : null;
  return `<div class="carta pericolo">
    <h2>Zona pericolosa · Inizializza il gestionale</h2>
    <p class="muto" style="margin-top:0">Solo per casi estremi: toglie tutta l'attività registrata e lascia la configurazione, come un gestionale appena installato.
      ${ctx.modalita === 'google' ? '<b>Agisce sui dati veri.</b>' : 'Ora sei nella simulazione: agisce solo sui dati di questo browser.'}</p>
    <div class="due">
      <div><b>Viene tolto</b><ul>
        ${Object.keys(NOMI_ATTIVITA).map(t => `<li>${quante(C[t] || 0, t)}</li>`).join('')}
        <li>il registro modifiche (${reg} ${reg === 1 ? 'voce' : 'voci'})</li></ul></div>
      <div><b>Resta</b><ul>
        <li>categorie e voci di bilancio</li><li>conti, casse e saldi iniziali</li><li>listino sede e quote Sede centrale</li>
        <li>dati dell'ente ed esercizio</li><li>collegamento al ponte, categorie e conti della palestra</li><li>regole banca e cartella dei documenti</li></ul></div>
    </div>
    <p class="muto">I documenti allegati (scontrini, fatture) restano nella cartella del Drive. Le righe tolte restano nel foglio segnate come eliminate; i soci della piattaforma si ricaricano dal file.</p>
    ${quando && !isNaN(quando) ? `<p class="muto">Ultima inizializzazione: ${quando.toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}${imp.inizializzatoDa ? ` da ${esc(imp.inizializzatoDa)}` : ''}.</p>` : ''}
    <div class="pericolo-passi">
      <div><b>1.</b> <button class="b" id="iniCopia" type="button">Scarica una copia di sicurezza</button></div>
      <label class="campo"><span><b>2.</b> Per sbloccare, scrivi ${PAROLA} in maiuscolo</span><input type="text" id="iniParola" autocomplete="off" spellcheck="false" maxlength="20"></label>
      <div><b>3.</b> <button class="b b-rosso" id="iniVai" type="button" disabled>Inizializza il gestionale</button></div>
    </div>
  </div>`;
}

function avviaInizializza(el, ctx) {
  const vai = el.querySelector('#iniVai'), parola = el.querySelector('#iniParola');
  if (!vai) return;
  const ripristina = () => { vai.dataset.conferma = ''; vai.classList.remove('conferma'); vai.textContent = 'Inizializza il gestionale'; };
  el.querySelector('#iniCopia').onclick = () => { esporta().then(manca => ctx.avviso(manca ? 'Copia scaricata, ma senza Social: non risponde.' : 'Copia di sicurezza scaricata.')); };
  parola.oninput = () => { vai.disabled = parola.value.trim() !== PAROLA; if (vai.disabled) ripristina(); };
  vai.onclick = () => {
    if (parola.value.trim() !== PAROLA) { vai.disabled = true; return; }
    if (vai.dataset.conferma !== '1') { vai.dataset.conferma = '1'; vai.textContent = 'Conferma: inizializza adesso'; return; }
    vai.disabled = true;
    const r = inizializza(chi(ctx), { movimenti: m => String(m.id).startsWith('pal-') ? { documento: 'Ponte palestra (tolto)' } : {} });
    const parti = Object.keys(NOMI_ATTIVITA).filter(t => r[t]).map(t => quante(r[t], t));
    ctx.disegnaAnni?.();
    ctx.ridisegna();
    ctx.avviso(r.totale ? `Gestionale inizializzato: tolti ${parti.join(', ')}.` : 'Gestionale inizializzato: non c\'era attività da togliere.');
  };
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
      : e.status === 404 || e.status === 403 || /not found|insufficient/i.test(e.message)
      ? '<div class="spiega warn">Il gestionale non può leggere chi ha accesso a questo foglio (succede se il foglio non è stato creato dall\'app). Controlla a mano: apri il foglio, premi Condividi e verifica che sia "Con restrizioni".</div>'
      : `<span class="muto">Elenco non disponibile: ${esc(e.message)}</span>`;
  }
}
