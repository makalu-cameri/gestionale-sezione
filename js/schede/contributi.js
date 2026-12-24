import { salva, elimina, salvaImpostazioni, caricaDocumento, linkDocumento } from '../dati.js';
import { origine } from '../origine.js';
import { apriStampa } from '../visore.js';
import { contabili, attivi, euro, esc, dataIt, oggi, leggiImporto, nuovoId, TIPI_CONTRIBUTO, tipoContributo, sedeAttive, nomeCompleto } from '../modello.js';

const MESI_LUNGHI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const SOGLIA = 10000;
const METODI = [['bonifico', 'Bonifico'], ['carta', 'Carta o POS'], ['assegno', 'Assegno'], ['contanti', 'Contanti']];
let q = '', filtro = '';

const giorni = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
const traUnAnno = d => `${Number(d.slice(0, 4)) + 1}${d.slice(4)}`;

function info(db, m) { return (db.contributi || []).find(c => c.movimento === m.id && !c.eliminato) || null; }
function speseDi(db, c) {
  if (!c || !c.spese) return [];
  const ids = new Set(String(c.spese).split(',').filter(Boolean));
  return attivi(db).filter(m => ids.has(m.id) && m.tipo === 'U');
}
function righeSede(db, m) {
  if (!String(m.id).startsWith('sed-')) return [];
  return sedeAttive(db).filter(r => `sed-${r.data}-${r.categoria || 'senza'}-${String(r.metodo).toLowerCase()}` === m.id);
}
function chiDa(db, m, c) {
  if (c && c.da) return c.da;
  const nomi = [...new Set(righeSede(db, m).map(nomeCompleto).filter(Boolean))];
  return nomi.join(', ');
}
function inContanti(db, m) { return (db.conti.find(c => c.id === m.conto) || {}).tipo === 'cassa'; }

function stampa(ctx, titolo, corpo) {
  apriStampa(titolo, `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>${esc(titolo)}</title><style>
    body{font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1d2433;max-width:720px;margin:32px auto;padding:0 24px}
    h1{font-size:19px;margin:0 0 4px}h2{font-size:15px;margin:24px 0 8px}.ente{color:#555;margin-bottom:24px}
    table{width:100%;border-collapse:collapse;margin-top:8px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #ddd;vertical-align:top}
    td.n,th.n{text-align:right;white-space:nowrap}.tot td{font-weight:700;border-top:2px solid #1d2433}.firma{margin-top:56px;text-align:right}
    .nota{color:#555;font-size:12.5px;margin-top:24px}@media print{body{margin:0 auto}}
  </style></head><body>${corpo}</body></html>`);
}

function enteHtml(imp) {
  return `<div class="ente"><b>${esc(imp.nomeSezione || 'Sezione')}</b>${imp.sedeSezione ? `<br>${esc(imp.sedeSezione)}` : ''}${imp.cfSezione ? `<br>Codice fiscale ${esc(imp.cfSezione)}` : ''}</div>`;
}

export default {
  id: 'contributi',
  titolo: 'Contributi e donazioni',
  disegna(el, ctx, azioni) {
    const { db, anno } = ctx;
    let daAprire = '';
    if (ctx.filtro) { daAprire = ctx.filtro.apri || ''; ctx.filtro = null; }
    azioni.innerHTML = '<button class="b b-pri" id="ctNuovo" type="button">+ Nuovo contributo</button>';
    azioni.querySelector('#ctNuovo').onclick = () => apri(ctx, null);

    const conto = Object.fromEntries(db.conti.map(c => [c.id, c.nome]));
    const tutte = contabili(db).filter(m => m.tipo === 'E' && tipoContributo(db, m)).map(m => ({ m, t: tipoContributo(db, m), c: info(db, m), da: chiDa(db, m, info(db, m)), piu: righeSede(db, m).length > 1 }));
    const anno_ = tutte.filter(x => x.m.data.startsWith(String(anno)));
    const somma = id => anno_.filter(x => x.t.id === id).reduce((s, x) => s + x.m.importo, 0);
    const donazioni = anno_.filter(x => x.t.id === 'donazione');
    const senzaRic = donazioni.filter(x => !inContanti(db, x.m) && !x.piu && !(x.c && x.c.ricevuta)).length;
    const pubblici = somma('pubblico');
    const aperti = tutte.filter(x => x.c && x.c.scadenza && !x.c.rendicontatoIl).sort((a, b) => a.c.scadenza.localeCompare(b.c.scadenza));

    const testo = q.trim().toLowerCase();
    const visibili = anno_.filter(x => (!filtro || x.t.id === filtro) && (!testo || `${x.m.descrizione} ${x.da} ${x.c ? x.c.progetto : ''}`.toLowerCase().includes(testo)))
      .sort((a, b) => b.m.data.localeCompare(a.m.data));
    const mesi = [];
    visibili.forEach(x => { const k = Number(x.m.data.slice(5, 7)) - 1; let g = mesi.find(y => y.k === k); if (!g) mesi.push(g = { k, righe: [], tot: 0 }); g.righe.push(x); g.tot += x.m.importo; });

    const segni = x => {
      const p = [];
      if (x.m.allegato) { const url = linkDocumento(x.m.allegato); p.push(url ? `<span class="sp-clip" data-allegato="${esc(x.m.allegato)}" data-titolo="${esc(x.m.descrizione || 'Documento')}" data-ferma title="Apri il documento">📎</span>` : '<span class="sp-clip" title="In simulazione il file non viene caricato">📎</span>'); }
      if (x.t.id === 'donazione') p.push(inContanti(db, x.m) ? '<span class="pillola" title="Le donazioni in contanti non danno sconti sulle tasse">contanti</span>' : x.c && x.c.ricevuta ? `<span class="pillola ct-ok">ricevuta ${esc(x.c.ricevuta)}</span>` : x.piu ? '<span class="pillola" title="Più donatori nella stessa serata">più donatori</span>' : '<span class="pillola warn">senza ricevuta</span>');
      if (x.c && x.c.scadenza) p.push(x.c.rendicontatoIl ? '<span class="pillola ct-ok">rendicontato</span>' : '<span class="pillola">da rendicontare</span>');
      return p.join('');
    };

    el.innerHTML = `<div class="griglia" style="gap:16px">
      <div class="griglia g4">
        <div class="carta cifra"><span class="et">Donazioni ${anno}</span><span class="val num e">${euro(somma('donazione'))}</span><span class="nota">${donazioni.length} ${donazioni.length === 1 ? 'donazione' : 'donazioni'}${senzaRic ? ` · <b class="u">${senzaRic} senza ricevuta</b>` : ''}</span></div>
        <div class="carta cifra"><span class="et">5 per mille ${anno}</span><span class="val num e">${euro(somma('cinque'))}</span><span class="nota">da rendicontare entro 12 mesi</span></div>
        <div class="carta cifra"><span class="et">Contributi pubblici ${anno}</span><span class="val num e">${euro(pubblici)}</span><span class="nota">${pubblici >= SOGLIA ? '<b class="u">da pubblicare sul sito</b>' : `sotto la soglia di ${euro(SOGLIA)} per la pubblicazione`}</span></div>
        <div class="carta cifra"><span class="et">Da rendicontare</span><span class="val num ${aperti.length ? 'u' : ''}">${aperti.length}</span><span class="nota">${aperti.length ? `prossima scadenza ${dataIt(aperti[0].c.scadenza)}` : 'nessuna scadenza aperta'}</span></div>
      </div>
      ${pubblici >= SOGLIA ? `<div class="spiega warn">Nel ${anno} la Sezione ha ricevuto ${euro(pubblici)} da enti pubblici: la legge chiede di pubblicarli sul sito della Sezione entro il 30/06/${anno + 1} (ente, importo, data e motivo). <button type="button" class="link" id="ctTrasp">Prepara l'elenco da pubblicare</button><br><small>Se hai dubbi su quali contributi contano (per esempio quelli della Sede centrale CAI, che è un ente pubblico), chiedi al commercialista.</small></div>` : ''}
      ${aperti.length ? `<div class="carta">
        <h2>Da rendicontare</h2>
        ${aperti.map(x => { const spese = speseDi(db, x.c), spesi = spese.reduce((s, m) => s + m.importo, 0), g = giorni(oggi(), x.c.scadenza), perc = Math.min(100, x.m.importo ? spesi / x.m.importo * 100 : 0); return `<button type="button" class="ct-rend" data-mov="${esc(x.m.id)}">
          <span class="ct-rend-testa"><b>${esc(x.t.nome)} · ${esc(x.c.da || x.m.descrizione)}</b><span class="pillola ${g < 0 ? 'no' : g <= 60 ? 'warn' : ''}">${g < 0 ? 'scaduto il' : 'entro il'} ${dataIt(x.c.scadenza)}</span></span>
          <small class="muto">${x.c.progetto ? esc(x.c.progetto) + ' · ' : ''}ricevuti ${euro(x.m.importo)} il ${dataIt(x.m.data)}</small>
          <span class="ct-barra"><i style="width:${perc}%"></i></span>
          <small>Spese collegate: <b>${euro(spesi)}</b> (${spese.length}) · ${spesi >= x.m.importo ? 'contributo tutto speso' : `mancano ${euro(x.m.importo - spesi)}`}</small>
        </button>`; }).join('')}
      </div>` : ''}
      <div class="filtri" style="margin:0">
        <input type="search" id="ctQ" placeholder="Cerca donatore, ente, progetto…" value="${esc(q)}" aria-label="Cerca">
        <div class="seg ct-tipi" role="group" aria-label="Tipo"><button type="button" data-f="" aria-pressed="${!filtro}">Tutti</button>${TIPI_CONTRIBUTO.map(t => `<button type="button" data-f="${t.id}" aria-pressed="${filtro === t.id}">${esc(t.plurale)}</button>`).join('')}</div>
      </div>
      <div class="carta" style="padding:4px 0">
        ${mesi.length ? mesi.map(g => `<div class="sp-mese"><span>${MESI_LUNGHI[g.k]}</span><span class="num">${euro(g.tot)}</span></div>
          ${g.righe.map(x => `<button type="button" class="sp-riga" data-mov="${esc(x.m.id)}">
            <span class="dt num">${dataIt(x.m.data)}</span>
            <span class="sp-cosa"><b>${esc(x.da || x.m.descrizione)}</b><small>${esc(x.t.nome)}${x.c && x.c.progetto ? ' · ' + esc(x.c.progetto) : x.da ? ' · ' + esc(x.m.descrizione) : ' · da completare'} · ${esc(conto[x.m.conto] || '')}</small></span>
            <span class="sp-doc">${segni(x)}</span>
            <span class="num e">${euro(x.m.importo)}</span>
          </button>`).join('')}`).join('')
        : `<div class="vuoto">${anno_.length ? 'Nessun contributo con questi filtri.' : `Nessuna donazione o contributo nel ${anno}.`}</div>`}
      </div>
    </div>`;

    const campo = el.querySelector('#ctQ');
    campo.oninput = () => { q = campo.value; const p = campo.selectionStart; ctx.ridisegna(); const c = el.querySelector('#ctQ'); c.focus(); c.setSelectionRange(p, p); };
    el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filtro = b.dataset.f; ctx.ridisegna(); });
    el.querySelectorAll('[data-ferma]').forEach(a => a.onclick = e => e.stopPropagation());
    el.querySelectorAll('[data-mov]').forEach(b => b.onclick = () => apri(ctx, db.movimenti.find(m => m.id === b.dataset.mov)));
    const tr = el.querySelector('#ctTrasp');
    if (tr) tr.onclick = () => {
      const righe = anno_.filter(x => x.t.id === 'pubblico').sort((a, b) => a.m.data.localeCompare(b.m.data));
      stampa(ctx, `Contributi pubblici ${anno}`, `${enteHtml(db.impostazioni)}<h1>Contributi ricevuti da enti pubblici nel ${anno}</h1>
        <p>Informazioni pubblicate ai sensi della legge 124/2017, art. 1, commi 125 e seguenti.</p>
        <table><tr><th>Ente che ha erogato</th><th class="n">Importo</th><th>Data dell'incasso</th><th>Motivo</th></tr>
        ${righe.map(x => `<tr><td>${esc(x.c && x.c.da ? x.c.da : x.m.descrizione)}</td><td class="n">${euro(x.m.importo)}</td><td>${dataIt(x.m.data)}</td><td>${esc(x.c && x.c.progetto ? x.c.progetto : x.m.descrizione)}</td></tr>`).join('')}
        <tr class="tot"><td>Totale</td><td class="n">${euro(pubblici)}</td><td></td><td></td></tr></table>`);
    };
    if (daAprire) { const x = tutte.find(y => y.m.id === daAprire) && db.movimenti.find(y => y.id === daAprire); if (x) apri(ctx, x); else ctx.avviso('Questo movimento non c\'è più.'); }
  }
};

export const donazioneQui = (ctx, dove, pre, associa, dopo) => apri(ctx, null, pre, { dove, associa, dopo });

function apri(ctx, m, pre, qui) {
  const { db } = ctx;
  const nuovo = !m;
  const c0 = m ? info(db, m) : null;
  const sedeR = m ? righeSede(db, m) : [];
  const o = m ? origine(db, m) : null;
  const solo = !!(o && o.soloLettura);
  const fissi = solo || !!(o && o.fissi);
  const lock = solo ? 'disabled' : '';
  const lockF = fissi ? 'disabled' : '';
  const r = m || { data: oggi().startsWith(String(ctx.anno)) ? oggi() : `${ctx.anno}-12-31`, importo: '', descrizione: '', categoria: '', documento: '', allegato: '', nota: '', conto: (db.conti.find(x => x.tipo === 'banca') || db.conti[0] || {}).id, ...(pre || {}) };
  let tipo = (m && tipoContributo(db, m) || TIPI_CONTRIBUTO[0]).id;
  let categoria = r.categoria;
  let contoSel = r.conto;
  let allegato = r.allegato || '';
  let file = null;
  let aggiungiAperta = false;
  const collegate = new Set(c0 && c0.spese ? String(c0.spese).split(',').filter(Boolean) : []);
  const occupate = new Set((db.contributi || []).filter(c => !c.eliminato && c !== c0).flatMap(c => String(c.spese || '').split(',').filter(Boolean)));
  const catDi = t => db.categorie.filter(c => c.tipo === 'E' && c.voce === TIPI_CONTRIBUTO.find(x => x.id === t).voce && (c.attiva !== false || c.id === r.categoria));

  const mostra = qui ? (html, pronta) => { qui.dove.innerHTML = html; pronta(qui.dove); } : ctx.apriFinestra;
  mostra(`
    <form class="modulo" id="ctMod" novalidate>
      ${qui ? '' : `<h2>${nuovo ? 'Nuovo contributo' : 'Contributo o donazione'}</h2>`}
      <div class="seg sp-pagata" role="group" aria-label="Tipo">${TIPI_CONTRIBUTO.map(t => `<button type="button" data-t="${t.id}" ${lock}>${esc(t.nome)}</button>`).join('')}</div>
      <label class="campo" id="ctCatL">Categoria<select id="ctCat" ${lock}></select></label>
      <div class="${qui ? '' : 'due'}">
        <label class="campo"${qui ? ' hidden' : ''}>Data dell'incasso<input type="date" id="ctData" value="${esc(r.data)}" ${lockF} required></label>
        <label class="campo">Importo in euro<input type="text" inputmode="decimal" id="ctImp" value="${r.importo === '' ? '' : String(r.importo).replace('.', ',')}" placeholder="0,00" ${lockF} required></label>
      </div>
      <label class="campo"><span id="ctDaL">Da chi</span><input type="text" id="ctDa" value="${esc(m ? chiDa(db, m, c0) : '')}" maxlength="120" required></label>
      ${o ? `<div class="voce-info">${o.testo}${sedeR.length > 1 ? ' Riunisce le donazioni di più persone della stessa serata: la ricevuta si può fare solo per un donatore alla volta.' : ''} <button type="button" class="link" id="ctOrig">Apri ${esc(o.nome)}</button></div>` : ''}
      <div class="campo"${qui ? ' hidden' : ''}>Arrivato su<div class="seg sp-pagata" role="group" aria-label="Conto">${db.conti.map(x => `<button type="button" data-c="${esc(x.id)}" ${lockF}>${esc(x.nome)}</button>`).join('')}</div></div>
      <div class="voce-info" id="ctInfo"></div>
      <label class="campo" id="ctProgL">Per quale progetto o finalità<input type="text" id="ctProg" value="${esc(c0 ? c0.progetto : '')}" placeholder="Es. Manutenzione sentieri" maxlength="160"></label>
      <div id="ctRend">
        <div class="due">
          <label class="campo">Scadenza del rendiconto<input type="date" id="ctScad" value="${esc(c0 ? c0.scadenza : '')}"></label>
          <label class="campo">Rendiconto consegnato il<input type="date" id="ctFatto" value="${esc(c0 ? c0.rendicontatoIl : '')}"></label>
        </div>
        <div class="campo">Spese pagate con questo contributo<div id="ctSpese"></div></div>
      </div>
      <label class="campo">Riferimento (delibera, lettera, causale)<input type="text" id="ctDoc" value="${esc(r.documento)}" maxlength="120" ${lock}></label>
      <div class="campo">Documento (foto o PDF)<div id="ctAll"></div></div>
      <label class="campo">Nota<textarea id="ctNota" rows="2" maxlength="500" ${lock}>${esc(r.nota)}</textarea></label>
      ${nuovo ? '' : `<div class="meta">Inserito da ${esc(r.inseritoDa || '?')}${r.modificatoDa ? ` · ultima modifica di ${esc(r.modificatoDa)}` : ''}</div>`}
      <div class="err" id="ctErr" role="alert"></div>
      <div class="riga-bottoni">
        <span class="riga-bottoni">${nuovo || (o && !o.eliminabile) ? '' : '<button type="button" class="b b-peri" id="ctElimina">Elimina</button>'}<button type="button" class="b" id="ctRic" hidden>Ricevuta</button><button type="button" class="b" id="ctStRend" hidden>Rendiconto</button></span>
        <span class="riga-bottoni"><button type="button" class="b" id="ctAnnulla"${qui ? ' hidden' : ''}>Annulla</button><button type="submit" class="b b-pri" id="ctSalva">${qui ? 'Associa' : 'Salva'}</button></span>
      </div>
    </form>`, fin => {
    const $ = s => fin.querySelector(s);
    const disegnaSpese = () => {
      const scelte = attivi(db).filter(x => collegate.has(x.id));
      const tot = scelte.reduce((s, x) => s + x.importo, 0), ric = leggiImporto($('#ctImp').value) || 0;
      const dal = $('#ctData').value || r.data;
      const cerca = ($('#ctCerca') || {}).value || '';
      const lista = attivi(db).filter(x => x.tipo === 'U' && !occupate.has(x.id) && !collegate.has(x.id) && x.data >= `${Number(dal.slice(0, 4)) - 1}${dal.slice(4)}` && (!cerca || x.descrizione.toLowerCase().includes(cerca.toLowerCase())))
        .sort((a, b) => b.data.localeCompare(a.data)).slice(0, 40);
      $('#ctSpese').innerHTML = `${scelte.length ? `<div class="ct-spese">${scelte.map(x => `<div><span>${dataIt(x.data)} · ${esc(x.descrizione)}</span><b class="num">${euro(x.importo)}</b><button type="button" class="link" data-togli="${esc(x.id)}" aria-label="Togli">✕</button></div>`).join('')}</div>` : '<span class="muto">Nessuna spesa collegata.</span>'}
        <span class="ct-somma">Spesi <b>${euro(tot)}</b> su ${euro(ric)}${ric ? ` · ${tot >= ric ? (tot > ric ? `oltre il contributo di ${euro(tot - ric)}` : 'tutto speso') : `mancano ${euro(ric - tot)}`}` : ''}</span>
        <details class="ct-aggiungi"${cerca || aggiungiAperta ? ' open' : ''}><summary>Collega una spesa</summary>
          <input type="search" id="ctCerca" placeholder="Cerca tra le spese…" value="${esc(cerca)}">
          <div class="ct-spese">${lista.map(x => `<div><span>${dataIt(x.data)} · ${esc(x.descrizione)}</span><b class="num">${euro(x.importo)}</b><button type="button" class="link" data-aggiungi="${esc(x.id)}">collega</button></div>`).join('') || '<span class="muto">Nessuna spesa trovata.</span>'}</div>
        </details>`;
      fin.querySelectorAll('[data-togli]').forEach(b => b.onclick = () => { collegate.delete(b.dataset.togli); disegnaSpese(); });
      fin.querySelectorAll('[data-aggiungi]').forEach(b => b.onclick = () => { collegate.add(b.dataset.aggiungi); aggiungiAperta = true; disegnaSpese(); });
      const dt = fin.querySelector('.ct-aggiungi'); dt.ontoggle = () => { aggiungiAperta = dt.open; };
      const ce = $('#ctCerca');
      ce.oninput = () => { const p = ce.selectionStart; disegnaSpese(); const n = $('#ctCerca'); n.focus(); n.setSelectionRange(p, p); };
    };
    const segna = () => {
      fin.querySelectorAll('[data-t]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.t === tipo)));
      fin.querySelectorAll('[data-c]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.c === contoSel)));
      const cats = catDi(tipo);
      if (!cats.some(x => x.id === categoria)) categoria = (cats[0] || {}).id || '';
      $('#ctCat').innerHTML = cats.map(x => `<option value="${esc(x.id)}" ${x.id === categoria ? 'selected' : ''}>${esc(x.nome)}</option>`).join('') || '<option value="">Nessuna categoria con questa voce di bilancio</option>';
      $('#ctCatL').hidden = cats.length === 1;
      const don = tipo === 'donazione';
      $('#ctDaL').textContent = don ? 'Chi ha donato' : tipo === 'cinque' ? 'Da chi (di solito Agenzia delle Entrate o Ministero)' : 'Ente o soggetto che ha dato il contributo';
      $('#ctProgL').hidden = don;
      $('#ctRend').hidden = don;
      const contanti = (db.conti.find(x => x.id === contoSel) || {}).tipo === 'cassa';
      $('#ctInfo').textContent = don ? (contanti ? 'Donazione in contanti: va registrata, ma non dà diritto a sconti sulle tasse per chi dona.' : `Il donatore può chiedere la ricevuta per lo sconto sulle tasse: ${qui ? 'la prepari poi in Contributi e donazioni' : 'dopo il salvataggio usa il pulsante Ricevuta'}.`)
        : tipo === 'cinque' ? 'Il 5 per mille va speso per le attività della Sezione e rendicontato entro 12 mesi dall\'accredito.' : 'Se il bando chiede un rendiconto, inserisci la scadenza e collega le spese pagate con questo contributo.';
      $('#ctRic').hidden = nuovo || !don || contanti || sedeR.length > 1;
      $('#ctStRend').hidden = nuovo || don;
      if (tipo === 'cinque' && !$('#ctScad').value && $('#ctData').value) $('#ctScad').value = traUnAnno($('#ctData').value);
      if (!don) disegnaSpese();
    };
    const disegnaAll = () => {
      const url = linkDocumento(allegato);
      if (solo) { $('#ctAll').innerHTML = allegato ? `<span class="sp-file">📎 ${url ? `<a href="${esc(url)}" data-allegato="${esc(allegato)}">Apri il documento</a>` : 'Documento allegato (simulazione)'}</span>` : '<span class="muto">Nessun documento.</span>'; return; }
      $('#ctAll').innerHTML = file ? `<span class="sp-file">📎 ${esc(file.name)} <button type="button" class="link" id="ctTogli">togli</button></span>`
        : allegato ? `<span class="sp-file">📎 ${url ? `<a href="${esc(url)}" data-allegato="${esc(allegato)}">Apri il documento</a>` : 'Documento allegato (simulazione)'} <button type="button" class="link" id="ctTogli">togli</button></span>`
        : '<label class="b sp-scegli">Scegli foto o PDF<input type="file" id="ctFile" accept="image/*,application/pdf" hidden></label>';
      const t = $('#ctTogli'); if (t) t.onclick = () => { file = null; allegato = ''; disegnaAll(); };
      const i = $('#ctFile'); if (i) i.onchange = () => { file = i.files[0] || null; disegnaAll(); };
    };
    fin.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tipo = b.dataset.t; segna(); });
    fin.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { contoSel = b.dataset.c; segna(); });
    $('#ctCat').onchange = () => { categoria = $('#ctCat').value; };
    $('#ctImp').oninput = () => { if (tipo !== 'donazione') disegnaSpese(); };
    $('#ctData').onchange = () => segna();
    $('#ctAnnulla').onclick = ctx.chiudiFinestra;
    const og = $('#ctOrig'); if (og) og.onclick = () => { ctx.chiudiFinestra(); ctx.vai(o.pagina); };
    $('#ctRic').onclick = () => ricevuta(ctx, m, c0);
    $('#ctStRend').onclick = () => rendiconto(ctx, m, c0, attivi(db).filter(x => collegate.has(x.id)));
    segna(); disegnaAll();
    if (qui) $('#ctDa').focus({ preventScroll: true }); else if (nuovo) setTimeout(() => $('#ctImp').focus(), 30);

    const del = $('#ctElimina');
    if (del) del.onclick = () => {
      if (del.dataset.conferma !== '1') { del.dataset.conferma = '1'; del.textContent = 'Conferma eliminazione'; return; }
      elimina('movimenti', m.id, ctx.utente.nome, `${m.descrizione} ${euro(m.importo)}`);
      if (c0) elimina('contributi', c0.id, ctx.utente.nome, `Contributo ${c0.da}`);
      ctx.chiudiFinestra(); ctx.avviso('Eliminato (resta nel registro modifiche).'); ctx.ridisegna();
    };

    $('#ctMod').onsubmit = async e => {
      e.preventDefault();
      const importo = fissi ? Number(m.importo) : leggiImporto($('#ctImp').value), data = fissi ? m.data : $('#ctData').value, da = $('#ctDa').value.trim();
      const err = !data ? 'Inserisci la data.' : !(importo > 0) ? 'Inserisci un importo maggiore di zero (es. 50,00).' : qui && importo > Number(pre.importo) + 0.004 ? `Al massimo ${euro(Number(pre.importo))}: è quanto resta da associare.` : !da ? 'Scrivi da chi arriva.' : !categoria ? 'Manca una categoria con questa voce di bilancio: aggiungila in Amministrazione.' : '';
      if (err) { $('#ctErr').textContent = err; return; }
      const chi = ctx.utente.nome, ora = new Date().toISOString();
      if (file && !solo) {
        $('#ctSalva').disabled = true; $('#ctSalva').textContent = 'Carico il documento…'; $('#ctErr').textContent = '';
        try { allegato = await caricaDocumento(file, `${data} ${da}`); }
        catch (er) { $('#ctErr').textContent = 'Documento non caricato: ' + er.message; $('#ctSalva').disabled = false; $('#ctSalva').textContent = qui ? 'Associa' : 'Salva'; return; }
      }
      const t = TIPI_CONTRIBUTO.find(x => x.id === tipo), don = tipo === 'donazione';
      const descrizione = m && m.descrizione && !nuovo ? m.descrizione : `${t.nome} da ${da}`;
      const scritto = qui ? qui.associa({ categoria, importo, descrizione, documento: $('#ctDoc').value.trim(), allegato }, $('#ctNota').value.trim()) : null;
      if (qui && !scritto) return;
      const mov = scritto || (solo ? m : { ...(m || { contoDest: '' }), id: m ? m.id : nuovoId('m'), tipo: 'E', data, importo, descrizione, categoria, conto: fissi ? m.conto : contoSel, documento: $('#ctDoc').value.trim(), allegato, nota: $('#ctNota').value.trim(), eliminato: false,
        ...(nuovo ? { inseritoDa: chi, inseritoIl: ora } : { modificatoDa: chi, modificatoIl: ora }) });
      if (!solo && !qui) salva('movimenti', mov, chi, `${descrizione} ${euro(importo)}`);
      salva('contributi', { ...(c0 || { id: 'ctb-' + mov.id, ricevuta: '', ricevutaIl: '', inseritoDa: chi, inseritoIl: ora }), movimento: mov.id, da,
        progetto: don ? '' : $('#ctProg').value.trim(), scadenza: don ? '' : $('#ctScad').value, rendicontatoIl: don ? '' : $('#ctFatto').value,
        spese: don ? '' : [...collegate].join(','), eliminato: false, ...(c0 ? { modificatoDa: chi, modificatoIl: ora } : {}) }, chi, `Contributo da ${da}`);
      if (qui) { qui.dopo(); return; }
      ctx.chiudiFinestra();
      ctx.avviso(nuovo ? (don && (db.conti.find(x => x.id === contoSel) || {}).tipo !== 'cassa' ? 'Donazione registrata: riaprila per preparare la ricevuta.' : 'Registrato.') : 'Modifica salvata.');
      ctx.disegnaAnni?.();
      ctx.ridisegna();
    };
  });
}

function numeroRicevuta(db, c) {
  if (c && c.ricevuta) return c.ricevuta;
  const anno = oggi().slice(0, 4);
  return `${Math.max(0, ...(db.contributi || []).filter(x => !x.eliminato && String(x.ricevuta).endsWith('/' + anno)).map(x => parseInt(x.ricevuta, 10) || 0)) + 1}/${anno}`;
}

function ricevuta(ctx, m, c) {
  const { db } = ctx;
  const imp = db.impostazioni;
  const numero = numeroRicevuta(db, c);
  const singolo = righeSede(db, m).length <= 1;
  let metodo = (db.conti.find(x => x.id === m.conto) || {}).tipo === 'cassa' ? 'contanti' : 'bonifico';
  ctx.apriFinestra(`
    <form class="modulo" id="rcMod" novalidate>
      <h2>Ricevuta n. ${esc(numero)}</h2>
      <div class="voce-info">Donazione di <b>${euro(m.importo)}</b> del ${dataIt(m.data)}.</div>
      <label class="campo">Chi ha donato<input type="text" id="rcDa" value="${esc(chiDa(db, m, c))}" maxlength="120"></label>
      <label class="campo">Codice fiscale di chi ha donato (non viene salvato)<input type="text" id="rcCf" maxlength="16" autocomplete="off"></label>
      <label class="campo">Indirizzo di chi ha donato (facoltativo, non viene salvato)<input type="text" id="rcInd" maxlength="160" autocomplete="off"></label>
      <div class="campo">Pagata con<div class="seg sp-pagata" role="group" aria-label="Metodo">${METODI.map(([id, n]) => `<button type="button" data-me="${id}">${n}</button>`).join('')}</div></div>
      <div class="voce-info" id="rcAvv"></div>
      <h3 class="ct-sotto">Dati della Sezione</h3>
      <div class="due">
        <label class="campo">Codice fiscale dell'ente<input type="text" id="rcCfE" value="${esc(imp.cfSezione || '')}" maxlength="16"></label>
        <label class="campo">Iscrizione RUNTS<input type="text" id="rcRunts" value="${esc(imp.runts || '')}" maxlength="40"></label>
      </div>
      <label class="campo">Sede<input type="text" id="rcSede" value="${esc(imp.sedeSezione || '')}" maxlength="160"></label>
      <label class="campo">Chi firma<input type="text" id="rcFirma" value="${esc(imp.firmaRicevute || '')}" maxlength="80"></label>
      <div class="err" id="rcErr" role="alert"></div>
      <div class="riga-bottoni"><span></span><span class="riga-bottoni"><button type="button" class="b" id="rcAnnulla">Annulla</button><button type="submit" class="b b-pri">Apri la ricevuta da stampare</button></span></div>
    </form>`, fin => {
    const $ = s => fin.querySelector(s);
    const segna = () => {
      fin.querySelectorAll('[data-me]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.me === metodo)));
      $('#rcAvv').textContent = metodo === 'contanti' ? 'In contanti la donazione non dà diritto a sconti sulle tasse: la ricevuta lo indica.' : 'La ricevuta riporta che la donazione è detraibile o deducibile secondo il Codice del Terzo settore (art. 83).';
    };
    fin.querySelectorAll('[data-me]').forEach(b => b.onclick = () => { metodo = b.dataset.me; segna(); });
    $('#rcAnnulla').onclick = () => apri(ctx, m);
    segna();
    $('#rcMod').onsubmit = e => {
      e.preventDefault();
      const cf = $('#rcCf').value.trim().toUpperCase(), ind = $('#rcInd').value.trim(), donatore = $('#rcDa').value.trim();
      if (!donatore) { $('#rcErr').textContent = 'Scrivi chi ha donato.'; return; }
      const ente = { cfSezione: $('#rcCfE').value.trim().toUpperCase(), runts: $('#rcRunts').value.trim(), sedeSezione: $('#rcSede').value.trim(), firmaRicevute: $('#rcFirma').value.trim() };
      if (!ente.cfSezione || !ente.sedeSezione) { $('#rcErr').textContent = 'Servono codice fiscale e sede della Sezione: li inserisci una volta sola.'; return; }
      const chi = ctx.utente.nome;
      if (Object.entries(ente).some(([k, v]) => (imp[k] || '') !== v)) salvaImpostazioni(ente, chi);
      const ora = new Date().toISOString();
      const ca = info(db, m);
      const num = numeroRicevuta(db, ca);
      const base = ca || { id: 'ctb-' + m.id, movimento: m.id, da: '', progetto: '', scadenza: '', spese: '', rendicontatoIl: '', inseritoDa: chi, inseritoIl: ora, eliminato: false };
      const nome = singolo ? donatore : base.da || donatore;
      if (!base.ricevuta || nome !== base.da) salva('contributi', { ...base, da: nome, ricevuta: num, ricevutaIl: base.ricevutaIl || oggi(), ...(ca ? { modificatoDa: chi, modificatoIl: ora } : {}) }, chi, base.ricevuta ? `Ricevuta ${num}: donatore ${nome}` : `Ricevuta ${num} a ${donatore}`);
      const nomeMetodo = METODI.find(x => x[0] === metodo)[1].toLowerCase();
      stampa(ctx, `Ricevuta ${num}`, `${enteHtml({ ...imp, ...ente })}
        <h1>Ricevuta per erogazione liberale n. ${esc(num)}</h1>
        <p>${esc(imp.nomeSezione || 'La Sezione')}, codice fiscale ${esc(ente.cfSezione)}, con sede in ${esc(ente.sedeSezione)}, ente del Terzo settore${ente.runts ? ` iscritto al Registro unico nazionale del Terzo settore (RUNTS) con il n. ${esc(ente.runts)}` : ' iscritto al Registro unico nazionale del Terzo settore (RUNTS)'},</p>
        <p><b>dichiara di aver ricevuto</b> da <b>${esc(donatore)}</b>${cf ? `, codice fiscale ${esc(cf)}` : ''}${ind ? `, residente in ${esc(ind)}` : ''},</p>
        <p>la somma di <b>${euro(m.importo)}</b> il ${dataIt(m.data)}, pagata con ${esc(nomeMetodo)}, a titolo di erogazione liberale per lo svolgimento delle attività istituzionali dell'ente. Per questa somma l'ente non ha fornito beni o servizi in cambio.</p>
        <p>${metodo === 'contanti' ? 'Poiché l\'erogazione è stata versata in contanti, non dà diritto alle agevolazioni fiscali previste per le erogazioni liberali.' : 'L\'erogazione può essere detratta o dedotta dal donatore ai sensi dell\'art. 83 del D.Lgs. 117/2017 (Codice del Terzo settore), nei limiti e alle condizioni previsti dalla legge.'}</p>
        <p>Cameri, ${dataIt(oggi())}</p>
        <div class="firma">${ente.firmaRicevute ? esc(ente.firmaRicevute) + '<br>' : ''}_____________________________<br><small>firma</small></div>`);
      apri(ctx, m);
      ctx.ridisegna();
      if (num !== numero) ctx.avviso(`Il numero ${numero} era già stato usato: la ricevuta ha il n. ${num}.`);
    };
  });
}

function rendiconto(ctx, m, c, spese) {
  const { db } = ctx;
  const t = tipoContributo(db, m);
  const cat = Object.fromEntries(db.categorie.map(x => [x.id, x.nome]));
  const tot = spese.reduce((s, x) => s + x.importo, 0);
  const righe = [...spese].sort((a, b) => a.data.localeCompare(b.data));
  stampa(ctx, `Rendiconto ${t ? t.nome : ''}`, `${enteHtml(db.impostazioni)}
    <h1>Rendiconto: ${esc(t ? t.nome : 'contributo')}${c && c.da ? ` – ${esc(c.da)}` : ''}</h1>
    <p>Importo ricevuto: <b>${euro(m.importo)}</b> il ${dataIt(m.data)}${c && c.progetto ? `<br>Progetto o finalità: ${esc(c.progetto)}` : ''}${c && c.scadenza ? `<br>Scadenza del rendiconto: ${dataIt(c.scadenza)}` : ''}</p>
    <h2>Spese sostenute</h2>
    <table><tr><th>Data</th><th>Descrizione</th><th>Categoria</th><th>Documento</th><th class="n">Importo</th></tr>
    ${righe.map(x => `<tr><td>${dataIt(x.data)}</td><td>${esc(x.descrizione)}</td><td>${esc(cat[x.categoria] || '')}</td><td>${esc(x.documento || (x.allegato ? 'allegato' : '–'))}</td><td class="n">${euro(x.importo)}</td></tr>`).join('') || '<tr><td colspan="5">Nessuna spesa collegata.</td></tr>'}
    <tr class="tot"><td colspan="4">Totale spese</td><td class="n">${euro(tot)}</td></tr>
    <tr><td colspan="4">${tot <= m.importo ? 'Somma ancora da spendere' : 'Spese oltre il contributo (coperte con fondi propri)'}</td><td class="n">${euro(Math.abs(m.importo - tot))}</td></tr></table>
    ${t && t.id === 'cinque' ? '<p class="nota">Per il 5 per mille il Ministero ha un suo modulo di rendiconto: questo elenco serve per compilarlo. I documenti sono nella cartella Drive della Sezione.</p>' : '<p class="nota">I documenti delle spese sono nella cartella Drive della Sezione.</p>'}`);
}
