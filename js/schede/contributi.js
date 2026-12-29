import { salva, elimina, salvaImpostazioni, caricaDocumento, linkDocumento } from '../dati.js';
import { origine } from '../origine.js';
import { aggiornaDifferenze, primaODopo } from './cassa.js';
import { apriStampa } from '../visore.js';
import { contabili, attivi, euro, esc, dataIt, oggi, leggiImporto, nuovoId, TIPI_CONTRIBUTO, tipoContributo, sedeAttive, nomeCompleto, tondo, traUnAnno, rendicontiAperti, pagataIl, privoDocumento, POS_TRANSITO } from '../modello.js';

const MESI_LUNGHI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const SOGLIA = 10000;
const METODI = [['bonifico', 'Bonifico'], ['carta', 'Carta o POS'], ['assegno', 'Assegno'], ['contanti', 'Contanti']];
let q = '', filtro = '';

const giorni = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);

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
const cassaVera = (db, id) => id !== POS_TRANSITO && (db.conti.find(c => c.id === id) || {}).tipo === 'cassa';
function inContanti(db, m) { return cassaVera(db, m.conto); }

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
    let daAprire = '', daRendere = '';
    if (ctx.filtro) { daAprire = ctx.filtro.apri || ''; daRendere = ctx.filtro.rendiconto || ''; ctx.filtro = null; }
    azioni.innerHTML = '<button class="b b-pri" id="ctNuovo" type="button">+ Nuovo contributo</button>';
    azioni.querySelector('#ctNuovo').onclick = () => apri(ctx, null);

    const conto = Object.fromEntries(db.conti.map(c => [c.id, c.nome]));
    const tutte = contabili(db).filter(m => m.tipo === 'E' && tipoContributo(db, m)).map(m => ({ m, t: tipoContributo(db, m), c: info(db, m), da: chiDa(db, m, info(db, m)), piu: righeSede(db, m).length > 1 }));
    const anno_ = tutte.filter(x => x.m.data.startsWith(String(anno)));
    const somma = id => anno_.filter(x => x.t.id === id).reduce((s, x) => s + x.m.importo, 0);
    const donazioni = anno_.filter(x => x.t.id === 'altro');
    const senzaRic = donazioni.filter(x => !inContanti(db, x.m) && !x.piu && !(x.c && x.c.ricevuta)).length;
    const pubblici = somma('pubblico');
    const aperti = rendicontiAperti(db), daFare = new Set(aperti.map(x => x.m.id));

    const testo = q.trim().toLowerCase();
    const visibili = anno_.filter(x => (!filtro || x.t.id === filtro) && (!testo || `${x.m.descrizione} ${x.da} ${x.c ? x.c.progetto : ''}`.toLowerCase().includes(testo)))
      .sort((a, b) => b.m.data.localeCompare(a.m.data));
    const mesi = [];
    visibili.forEach(x => { const k = Number(x.m.data.slice(5, 7)) - 1; let g = mesi.find(y => y.k === k); if (!g) mesi.push(g = { k, righe: [], tot: 0 }); g.righe.push(x); g.tot += x.m.importo; });

    const segni = x => {
      const p = [];
      if (x.m.allegato) { const url = linkDocumento(x.m.allegato); p.push(url ? `<span class="sp-clip" data-allegato="${esc(x.m.allegato)}" data-titolo="${esc(x.m.descrizione || 'Documento')}" data-ferma title="Apri il documento">📎</span>` : '<span class="sp-clip" title="In simulazione il file non viene caricato">📎</span>'); }
      if (x.t.id === 'altro') p.push(inContanti(db, x.m) ? '<span class="pillola" title="Le donazioni in contanti non danno sconti sulle tasse">contanti</span>' : x.c && x.c.ricevuta ? `<span class="pillola ct-ok">ricevuta ${esc(x.c.ricevuta)}</span>` : x.piu ? '<span class="pillola" title="Più donatori nella stessa serata">più donatori</span>' : '<span class="pillola warn">senza ricevuta</span>');
      if (x.c && x.c.rendicontatoIl) p.push('<span class="pillola ct-ok">rendicontato</span>'); else if (daFare.has(x.m.id)) p.push('<span class="pillola">da rendicontare</span>');
      return p.join('');
    };

    el.innerHTML = `<div class="griglia" style="gap:16px">
      ${tondo({
        sx: ['Da chi', [['Privati e CAI', euro(somma('privati'))], ['5 per mille', euro(somma('cinque'))], ['Enti pubblici', euro(pubblici)], ['Donazioni e altro', euro(somma('altro'))]]],
        tot: ['Ricevuti', euro(anno_.reduce((t, x) => t + x.m.importo, 0))],
        dx: ['Da sistemare', [['Senza ricevuta', senzaRic], ['Da rendicontare', aperti.length]]]
      })}
      ${pubblici >= SOGLIA ? `<div class="spiega warn">Nel ${anno} la Sezione ha ricevuto ${euro(pubblici)} da enti pubblici: la legge chiede di pubblicarli sul sito della Sezione entro il 30/06/${anno + 1} (ente, importo, data e motivo). <button type="button" class="link" id="ctTrasp">Prepara l'elenco da pubblicare</button><br><small>Se hai dubbi su quali contributi contano (per esempio quelli della Sede centrale CAI, che è un ente pubblico), chiedi al commercialista.</small></div>` : ''}
      ${aperti.length ? `<div class="carta">
        <h2>Da rendicontare</h2>
        ${aperti.map(x => { const spese = speseDi(db, x.c), spesi = Math.min(x.m.importo, spese.reduce((s, m) => s + m.importo, 0)), g = giorni(oggi(), x.entro), perc = Math.min(100, x.m.importo ? spesi / x.m.importo * 100 : 0); return `<button type="button" class="ct-rend" data-rend="${esc(x.m.id)}">
          <span class="ct-rend-testa"><b>${esc(x.t.nome)}${x.c && x.c.da ? ` · ${esc(x.c.da)}` : ''}</b><span class="pillola ${g < 0 ? 'no' : g <= 60 ? 'warn' : ''}">${g < 0 ? 'scaduto il' : 'entro il'} ${dataIt(x.entro)}</span></span>
          <small class="muto">${x.c && x.c.progetto ? esc(x.c.progetto) + ' · ' : ''}ricevuti ${euro(x.m.importo)} il ${dataIt(x.m.data)}</small>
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
            <span class="sp-cosa"><b>${esc(x.da || x.m.descrizione)}</b><small>${esc([x.t.nome, x.c && x.c.progetto || (x.da ? x.m.descrizione : ''), conto[x.m.conto]].filter((v, i, l) => v && v !== (x.da || x.m.descrizione) && l.indexOf(v) === i).join(' · '))}</small></span>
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
    el.querySelectorAll('[data-rend]').forEach(b => b.onclick = () => rendiconto(ctx, db.movimenti.find(m => m.id === b.dataset.rend)));
    const tr = el.querySelector('#ctTrasp');
    if (tr) tr.onclick = () => {
      const righe = anno_.filter(x => x.t.id === 'pubblico').sort((a, b) => a.m.data.localeCompare(b.m.data));
      stampa(ctx, `Contributi pubblici ${anno}`, `${enteHtml(db.impostazioni)}<h1>Contributi ricevuti da enti pubblici nel ${anno}</h1>
        <p>Informazioni pubblicate ai sensi della legge 124/2017, art. 1, commi 125 e seguenti.</p>
        <table><tr><th>Ente che ha erogato</th><th class="n">Importo</th><th>Data dell'incasso</th><th>Motivo</th></tr>
        ${righe.map(x => `<tr><td>${esc(x.c && x.c.da ? x.c.da : x.m.descrizione)}</td><td class="n">${euro(x.m.importo)}</td><td>${dataIt(x.m.data)}</td><td>${esc(x.c && x.c.progetto ? x.c.progetto : x.m.descrizione)}</td></tr>`).join('')}
        <tr class="tot"><td>Totale</td><td class="n">${euro(pubblici)}</td><td></td><td></td></tr></table>`);
    };
    if (daRendere) { const x = db.movimenti.find(y => y.id === daRendere && !y.eliminato); if (x) rendiconto(ctx, x); else ctx.avviso('Questo movimento non c\'è più.'); }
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
  let tipo = (m && tipoContributo(db, m) || TIPI_CONTRIBUTO.find(t => t.id === 'privati')).id;
  let categoria = r.categoria;
  let scadAuto = tipo === 'cinque' && c0 && c0.scadenza === traUnAnno(r.data) ? c0.scadenza : '';
  let contoSel = r.conto;
  let allegato = r.allegato || '';
  let file = null;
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
      <label class="campo"><span id="ctDaL">Da chi (facoltativo)</span><input type="text" id="ctDa" value="${esc(m ? chiDa(db, m, c0) : '')}" maxlength="120"></label>
      ${o ? `<div class="voce-info">${o.testo}${sedeR.length > 1 ? ' Riunisce le donazioni di più persone della stessa serata: la ricevuta si può fare solo per un donatore alla volta.' : ''} <button type="button" class="link" id="ctOrig">Apri ${esc(o.nome)}</button></div>` : ''}
      <div class="campo"${qui ? ' hidden' : ''}>Arrivato su<div class="seg sp-pagata" role="group" aria-label="Conto">${db.conti.map(x => `<button type="button" data-c="${esc(x.id)}" ${lockF}>${esc(x.nome)}</button>`).join('')}</div></div>
      <div class="ca-conte" id="ctConte" hidden></div>
      <div class="voce-info" id="ctInfo"></div>
      <label class="campo" id="ctProgL"><span id="ctProgT"></span><input type="text" id="ctProg" value="${esc(c0 ? c0.progetto : '')}" maxlength="160"></label>
      <div id="ctRend">
        <label class="campo">Scadenza del rendiconto<input type="date" id="ctScad" value="${esc(c0 ? c0.scadenza : '')}"></label>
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
    const pd = qui || solo || fissi ? null : primaODopo(ctx, $('#ctConte'), m, () => ({ tipo: 'E', data: $('#ctData').value, conto: contoSel, importo: leggiImporto($('#ctImp').value) || 0 }));
    if (pd) $('#ctMod').addEventListener('input', () => pd.disegna());
    const segna = () => {
      if (pd) pd.disegna();
      fin.querySelectorAll('[data-t]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.t === tipo)));
      fin.querySelectorAll('[data-c]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.c === contoSel)));
      const cats = catDi(tipo);
      if (!cats.some(x => x.id === categoria)) categoria = (cats[0] || {}).id || '';
      $('#ctCat').innerHTML = cats.map(x => `<option value="${esc(x.id)}" ${x.id === categoria ? 'selected' : ''}>${esc(x.nome)}</option>`).join('') || '<option value="">Nessuna categoria con questa voce di bilancio</option>';
      $('#ctCatL').hidden = cats.length === 1;
      const don = tipo === 'altro';
      if (don) $('#ctCatL').after($('#ctProgL')); else $('#ctRend').before($('#ctProgL'));
      $('#ctProgT').textContent = don ? 'Che cos\'è (facoltativo)' : 'Per quale progetto o finalità (facoltativo)';
      $('#ctProg').placeholder = don ? 'Es. Donazione' : 'Es. Manutenzione sentieri';
      $('#ctRend').hidden = don;
      const contanti = cassaVera(db, contoSel);
      $('#ctInfo').textContent = don ? (contanti ? 'Se è una donazione in contanti, non dà diritto a sconti sulle tasse per chi dona.' : `Se è una donazione, chi l'ha fatta può chiedere la ricevuta per lo sconto sulle tasse: ${qui ? 'la prepari poi in Contributi e donazioni' : 'dopo il salvataggio usa il pulsante Ricevuta'}.`)
        : tipo === 'cinque' ? 'Il 5 per mille va speso per le attività della Sezione e rendicontato entro 12 mesi dall\'accredito.' : 'Se il bando chiede un rendiconto, inserisci la scadenza: poi lo prepari col pulsante Rendiconto.';
      $('#ctRic').hidden = nuovo || !don || contanti || sedeR.length > 1;
      $('#ctStRend').hidden = nuovo || don;
      if (!$('#ctScad').value || $('#ctScad').value === scadAuto) $('#ctScad').value = scadAuto = tipo === 'cinque' && $('#ctData').value ? traUnAnno($('#ctData').value) : '';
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
    $('#ctData').onchange = () => segna();
    $('#ctAnnulla').onclick = ctx.chiudiFinestra;
    const og = $('#ctOrig'); if (og) og.onclick = () => { ctx.chiudiFinestra(); ctx.vai(o.pagina); };
    $('#ctRic').onclick = () => ricevuta(ctx, m, c0);
    $('#ctStRend').onclick = () => rendiconto(ctx, m);
    segna(); disegnaAll();
    if (qui) $('#ctImp').focus({ preventScroll: true }); else if (nuovo) setTimeout(() => $('#ctImp').focus(), 30);

    const del = $('#ctElimina');
    if (del) del.onclick = () => {
      if (del.dataset.conferma !== '1') { del.dataset.conferma = '1'; del.textContent = 'Conferma eliminazione'; return; }
      elimina('movimenti', m.id, ctx.utente.nome, `${m.descrizione} ${euro(m.importo)}`);
      if (c0) elimina('contributi', c0.id, ctx.utente.nome, `Contributo ${c0.da}`);
      aggiornaDifferenze(ctx, m);
      ctx.chiudiFinestra(); ctx.avviso('Eliminato (resta nel registro modifiche).'); ctx.ridisegna();
    };

    $('#ctMod').onsubmit = async e => {
      e.preventDefault();
      const importo = fissi ? Number(m.importo) : leggiImporto($('#ctImp').value), data = fissi ? m.data : $('#ctData').value, da = $('#ctDa').value.trim();
      const err = !data ? 'Inserisci la data.' : !(importo > 0) ? 'Inserisci un importo maggiore di zero (es. 50,00).' : qui && importo > Number(pre.importo) + 0.004 ? `Al massimo ${euro(Number(pre.importo))}: è quanto resta da associare.` : !categoria ? 'Manca una categoria con questa voce di bilancio: aggiungila in Amministrazione.' : '';
      if (err) { $('#ctErr').textContent = err; return; }
      const chi = ctx.utente.nome, ora = new Date().toISOString();
      const cosa = (tipo === 'altro' && $('#ctProg').value.trim()) || TIPI_CONTRIBUTO.find(x => x.id === tipo).nome;
      if (file && !solo) {
        $('#ctSalva').disabled = true; $('#ctSalva').textContent = 'Carico il documento…'; $('#ctErr').textContent = '';
        try { allegato = await caricaDocumento(file, `${data} ${da || cosa}`); }
        catch (er) { $('#ctErr').textContent = 'Documento non caricato: ' + er.message; $('#ctSalva').disabled = false; $('#ctSalva').textContent = qui ? 'Associa' : 'Salva'; return; }
      }
      const don = tipo === 'altro';
      const descrizione = m && m.descrizione && !nuovo ? m.descrizione : da ? `${cosa} da ${da}` : cosa;
      const scritto = qui ? qui.associa({ categoria, importo, descrizione, documento: $('#ctDoc').value.trim(), allegato }, $('#ctNota').value.trim()) : null;
      if (qui && !scritto) return;
      const mov = scritto || (solo ? m : { ...(m || { contoDest: '' }), id: m ? m.id : nuovoId('m'), tipo: 'E', data, importo, descrizione, categoria, conto: fissi ? m.conto : contoSel, documento: $('#ctDoc').value.trim(), allegato, nota: $('#ctNota').value.trim(), eliminato: false,
        ...(nuovo ? { inseritoDa: chi, inseritoIl: ora } : { modificatoDa: chi, modificatoIl: ora }) });
      if (pd) pd.salva(mov.id);
      if (!solo && !qui) salva('movimenti', mov, chi, `${descrizione} ${euro(importo)}`);
      salva('contributi', { ...(c0 || { id: 'ctb-' + mov.id, ricevuta: '', ricevutaIl: '', inseritoDa: chi, inseritoIl: ora }), movimento: mov.id, da,
        progetto: $('#ctProg').value.trim(), scadenza: don ? '' : $('#ctScad').value, rendicontatoIl: don || !c0 ? '' : c0.rendicontatoIl,
        spese: don || !c0 ? '' : c0.spese, eliminato: false, ...(c0 ? { modificatoDa: chi, modificatoIl: ora } : {}) }, chi, da ? `Contributo da ${da}` : cosa);
      if (qui) { qui.dopo(); return; }
      aggiornaDifferenze(ctx, m, mov);
      ctx.chiudiFinestra();
      ctx.avviso(nuovo ? (don && !cassaVera(db, contoSel) ? 'Registrato: se serve la ricevuta, riaprilo.' : 'Registrato.') : 'Modifica salvata.');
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
  let metodo = inContanti(db, m) ? 'contanti' : 'bonifico';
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
      ctx.chiudiFinestra();
      ctx.ridisegna();
      if (num !== numero) ctx.avviso(`Il numero ${numero} era già stato usato: la ricevuta ha il n. ${num}.`);
    };
  });
}

const VOCI = [['1', 'Risorse umane'], ['2', 'Spese di funzionamento'], ['3', 'Acquisto di beni e servizi'], ['4.1', 'Beni o servizi donati'], ['4.2', 'Soldi dati a sedi collegate'], ['4.3', 'Soldi dati ad altri enti'], ['4.4', 'Soldi dati a persone'], ['4.5', 'Altre attività di interesse generale']];
const MODELLO_A = 'https://www.lavoro.gov.it/temi-e-priorita-terzo-settore-e-responsabilita-sociale-delle-imprese-focus/cinque-mille/modello-rendiconto-5x1000-v2-Mod-a.pdf';
const SOGLIA_INVIO = 20000;
const cent = v => Math.round(Number(v || 0) * 100);
const voceDi = c => { const n = `${c ? c.id : ''} ${c ? c.nome : ''}`.toLowerCase(); return /affitto|utenze|cancelleria|web|pulizi/.test(n) ? '2' : /erogazion/.test(n) ? '4.3' : /mat_|material|parete|commercialista|promozional/.test(n) ? '3' : '4.5'; };
const adatta = c => c && !/gite|erogazion/.test(c.id) && /mat_pal|parete|palestra|affitto|utenze|cancelleria|web|commercialista/.test(`${c.id} ${c.nome}`.toLowerCase());
const cosaE = m => { const i = m.descrizione.indexOf(' · '); return i > 0 ? m.descrizione.slice(i + 3) : m.descrizione; };

function rendiconto(ctx, m) {
  const { db } = ctx, t = tipoContributo(db, m), c0 = info(db, m), cinque = !!t && t.id === 'cinque', imp = db.impostazioni;
  const cat = Object.fromEntries(db.categorie.map(x => [x.id, x])), entro = (c0 && c0.scadenza) || (cinque ? traUnAnno(m.data) : ''), ric = cent(m.importo);
  const occupate = new Set((db.contributi || []).filter(c => !c.eliminato && c !== c0).flatMap(c => String(c.spese || '').split(',').filter(Boolean)));
  const resi = {};
  attivi(db).forEach(x => { const k = (/\[torna da ([^\]]+)\]/.exec(x.nota || '') || [])[1]; if (k) resi[k] = (resi[k] || 0) + cent(x.importo); });
  const netto = x => cent(x.importo) - (resi[x.id] || 0), giorno = x => pagataIl(db, x) || x.data;
  const buone = attivi(db).filter(x => x.tipo === 'U' && cat[x.categoria] && cat[x.categoria].tipo === 'U' && !['banca_spese', 'imposte'].includes(x.categoria) && !/\[reso di /.test(x.nota || '') && !occupate.has(x.id) && netto(x) > 0
    && (!cinque || (giorno(x) >= m.data && giorno(x) <= traUnAnno(m.data)))).sort((a, b) => giorno(b).localeCompare(giorno(a)));
  const perId = Object.fromEntries(attivi(db).map(x => [x.id, x]));
  let scelte = String((c0 && c0.spese) || '').split(',').filter(k => perId[k]), cerca = '', aperta = false, proposta = false;
  const voci = Object.fromEntries(String((c0 && c0.voci) || '').split(' ').filter(Boolean).map(x => { const i = x.lastIndexOf(':'); return [x.slice(0, i), x.slice(i + 1)]; }));
  const voce = k => voci[k] || voceDi(cat[perId[k].categoria]);
  const proponi = () => {
    let resta = ric;
    scelte = [];
    for (const x of buone.filter(y => adatta(cat[y.categoria]) && !privoDocumento(y)).sort((a, b) => netto(b) - netto(a))) { if (resta <= 0) break; scelte.push(x.id); resta -= netto(x); }
    proposta = scelte.length > 0;
  };
  if (cinque && !scelte.length && !(c0 && c0.rendicontatoIl)) proponi();
  const conti = () => { let resta = ric; return scelte.map(k => { const q = cinque ? Math.min(netto(perId[k]), resta) : netto(perId[k]); resta -= q; return { x: perId[k], q }; }); };
  const perVoce = () => VOCI.map(([id, nome]) => { const r = conti().filter(y => voce(y.x.id) === id && y.q); return { id, nome, r, tot: r.reduce((s, y) => s + y.q, 0) }; }).filter(v => v.tot);
  const parte = y => y.q < cent(y.x.importo) ? `${euro(y.q / 100)} su ${euro(y.x.importo)}` : euro(y.q / 100);

  ctx.apriFinestra(`
    <form class="modulo" id="rdMod" novalidate>
      <h2>Rendiconto${cinque ? ' del 5 per mille' : ''}</h2>
      <div class="voce-info"><b>${euro(m.importo)}</b> ricevuti il ${dataIt(m.data)}${c0 && c0.da ? ` da ${esc(c0.da)}` : ''}${entro ? `. Da fare entro il <b>${dataIt(entro)}</b>` : ''}.${cinque ? m.importo < SOGLIA_INVIO ? '<br>Sotto i 20.000 € non si spedisce: si tiene per 10 anni, con le fatture.' : '<br>Da 20.000 € in su va anche mandato al Ministero e messo sul sito della Sezione.' : ''}</div>
      <h3 class="rd-passo"><i>1</i>Le spese</h3>
      <div id="rdSpese"></div>
      <h3 class="rd-passo"><i>2</i>La relazione</h3>
      ${cinque ? `<label class="campo">Chi siamo (resta anche per i prossimi anni)<textarea id="rdChi" rows="4" maxlength="3000" placeholder="Cos'è la Sezione e cosa fa">${esc(imp.presentazione || '')}</textarea></label>
      <label class="campo">Anno del 5 per mille (è scritto nell'elenco dell'Agenzia delle Entrate)<input type="text" inputmode="numeric" id="rdAnno" maxlength="9" placeholder="Es. 2025" value="${esc((c0 && c0.annoFin) || '')}"></label>` : ''}
      <label class="campo">A cosa sono serviti i soldi? Una frase tua<input type="text" id="rdCosa" maxlength="300" placeholder="Es. Tenere aperta la palestra per bambini e adulti" value="${esc((c0 && c0.progetto) || '')}"></label>
      <div class="campo"><span class="rd-testo">Come abbiamo usato i soldi <button type="button" class="link" id="rdRifai" hidden>Riscrivi la bozza</button></span><textarea id="rdRel" rows="8" maxlength="6000" aria-label="Come abbiamo usato i soldi"></textarea></div>
      <h3 class="rd-passo"><i>3</i>Finito?</h3>
      <label class="campo">Rendiconto finito il<input type="date" id="rdFatto" value="${esc((c0 && c0.rendicontatoIl) || '')}"><small class="muto">Con la data, l'avviso sparisce dalla Panoramica.</small></label>
      <div class="err" id="rdErr" role="alert"></div>
      <div class="riga-bottoni"><button type="button" class="b" id="rdAnnulla">Annulla</button><span class="riga-bottoni"><button type="button" class="b" id="rdStampa">Salva e stampa</button><button type="submit" class="b b-pri">Salva</button></span></div>
    </form>`, fin => {
    const $ = s => fin.querySelector(s);
    const bozza = () => {
      const anno = $('#rdAnno') ? $('#rdAnno').value.trim() : '', cosa = $('#rdCosa').value.trim(), tot = conti().reduce((s, y) => s + y.q, 0);
      const righe = cinque ? perVoce().map(v => `- ${v.nome}, ${euro(v.tot / 100)}: ${v.r.map(y => `${cosaE(y.x)}${v.r.length > 1 || y.q < cent(y.x.importo) ? ` (${parte(y)})` : ''}`).join('; ')}.`) : conti().map(y => `- ${cosaE(y.x)}, ${parte(y)}.`);
      return [`Il ${dataIt(m.data)} la Sezione ha ricevuto ${euro(m.importo)}${cinque ? ` del 5 per mille${anno ? `, anno ${anno}` : ''}` : c0 && c0.da ? ` da ${c0.da}` : ''}.`,
        righe.length ? `Con questi soldi ha pagato:\n${righe.join('\n')}` : '', cosa ? `Sono serviti a questo: ${cosa}${/[.!?]$/.test(cosa) ? '' : '.'}` : '', tot < ric ? `Restano da usare ${euro((ric - tot) / 100)}.` : ''].filter(Boolean).join('\n\n');
    };
    let aMano = false;
    const scrivi = () => { if (!aMano) $('#rdRel').value = bozza(); $('#rdRifai').hidden = !aMano; };
    const disegna = () => {
      const r = conti(), tot = r.reduce((s, y) => s + y.q, 0), pieno = cinque && tot >= ric;
      const lista = buone.filter(x => !scelte.includes(x.id) && (!cerca || `${x.descrizione} ${cat[x.categoria].nome}`.toLowerCase().includes(cerca.toLowerCase()))).slice(0, 60);
      $('#rdSpese').innerHTML = `${proposta ? '<p class="muto rd-nota">Te ne propongo io alcune con la fattura: controllale.</p>' : ''}
        ${r.map(y => `<div class="rd-riga"><span class="rd-cosa"><b>${esc(y.x.descrizione)}</b><small>${dataIt(giorno(y.x))}${privoDocumento(y.x) ? ' · <span class="warn-testo">manca il documento</span>' : ''}</small></span><b class="num">${parte(y)}</b><button type="button" class="link" data-togli="${esc(y.x.id)}" aria-label="Togli ${esc(y.x.descrizione)}">✕</button>
          ${cinque ? `<select data-voce="${esc(y.x.id)}" aria-label="Voce del modulo">${VOCI.map(([id, n]) => `<option value="${id}" ${voce(y.x.id) === id ? 'selected' : ''}>${id} · ${n}</option>`).join('')}</select>` : ''}</div>`).join('') || '<p class="muto rd-nota">Nessuna spesa scelta.</p>'}
        <span class="ct-barra"><i style="width:${ric ? Math.min(100, tot / ric * 100) : 0}%"></i></span>
        <div class="ct-somma"><b>${euro(tot / 100)}</b> su ${euro(m.importo)}${tot < ric ? ` · mancano ${euro((ric - tot) / 100)}` : tot > ric ? ` · ${euro((tot - ric) / 100)} in più` : ' · tutto speso'}</div>
        ${pieno ? '' : `<details class="ct-aggiungi"${aperta || cerca ? ' open' : ''}><summary>Aggiungi una spesa</summary><input type="search" id="rdCerca" placeholder="Cerca tra le spese…" value="${esc(cerca)}">
          <div class="ct-spese">${lista.map(x => `<div><span>${dataIt(giorno(x))} · ${esc(x.descrizione)}</span><b class="num">${euro(netto(x) / 100)}</b><button type="button" class="link" data-metti="${esc(x.id)}">aggiungi</button></div>`).join('') || '<span class="muto">Nessuna spesa trovata.</span>'}</div></details>`}
        <p class="muto rd-nota">Non mettere spese già pagate con altri contributi.</p>`;
      fin.querySelectorAll('[data-togli]').forEach(b => b.onclick = () => { scelte = scelte.filter(k => k !== b.dataset.togli); proposta = false; disegna(); });
      fin.querySelectorAll('[data-metti]').forEach(b => b.onclick = () => { scelte.push(b.dataset.metti); aperta = true; proposta = false; disegna(); });
      fin.querySelectorAll('[data-voce]').forEach(s => s.onchange = () => { voci[s.dataset.voce] = s.value; scrivi(); });
      const dt = fin.querySelector('.ct-aggiungi'); if (dt) dt.ontoggle = () => { aperta = dt.open; };
      const ce = $('#rdCerca'); if (ce) ce.oninput = () => { cerca = ce.value; const p = ce.selectionStart; disegna(); const n = $('#rdCerca'); n.focus(); n.setSelectionRange(p, p); };
      scrivi();
    };
    disegna();
    if (c0 && c0.relazione && c0.relazione !== bozza()) { aMano = true; $('#rdRel').value = c0.relazione; scrivi(); }
    $('#rdRel').oninput = () => { aMano = $('#rdRel').value !== bozza(); scrivi(); };
    $('#rdRifai').onclick = () => { aMano = false; scrivi(); };
    $('#rdCosa').oninput = scrivi;
    if ($('#rdAnno')) $('#rdAnno').oninput = scrivi;
    $('#rdAnnulla').onclick = ctx.chiudiFinestra;
    const registra = () => {
      const chi = ctx.utente.nome, ora = new Date().toISOString(), base = info(db, m) || { id: 'ctb-' + m.id, movimento: m.id, da: '', ricevuta: '', ricevutaIl: '', inseritoDa: chi, inseritoIl: ora };
      if ($('#rdChi') && $('#rdChi').value.trim() !== (imp.presentazione || '')) salvaImpostazioni({ presentazione: $('#rdChi').value.trim() }, chi);
      salva('contributi', { ...base, progetto: $('#rdCosa').value.trim(), scadenza: entro, spese: scelte.join(','), voci: cinque ? scelte.map(k => `${k}:${voce(k)}`).join(' ') : '', relazione: $('#rdRel').value.trim(), annoFin: $('#rdAnno') ? $('#rdAnno').value.trim() : '', rendicontatoIl: $('#rdFatto').value, eliminato: false, ...(info(db, m) ? { modificatoDa: chi, modificatoIl: ora } : {}) }, chi, `Rendiconto: ${m.descrizione}`);
    };
    $('#rdMod').onsubmit = e => { e.preventDefault(); registra(); ctx.chiudiFinestra(); ctx.avviso($('#rdFatto')?.value ? 'Rendiconto finito.' : 'Rendiconto salvato.'); ctx.ridisegna(); };
    $('#rdStampa').onclick = () => {
      registra();
      const v = perVoce(), r = conti(), tot = r.reduce((s, y) => s + y.q, 0), testo = x => esc(x).split('\n').filter(Boolean).map(y => `<p>${y}</p>`).join(''), anno = $('#rdAnno') ? $('#rdAnno').value.trim() : '', chi = $('#rdChi') ? $('#rdChi').value.trim() : '';
      const nome = `${cinque ? `5 per mille${anno ? ` ${anno}` : ''}` : `contributo${c0 && c0.da ? ` di ${c0.da}` : ''}`}`, taglio = '<div style="break-after:page"></div>', firma = `<div class="firma">Data ______________<br><br>${imp.firmaRicevute ? esc(imp.firmaRicevute) + '<br>' : ''}_____________________________<br><small>firma del presidente</small></div>`;
      stampa(ctx, `Rendiconto ${nome}`, `${enteHtml(imp)}<h1>Relazione sull'uso del ${esc(nome)}</h1>
        ${chi ? `<h2>Chi siamo</h2>${testo(chi)}` : ''}<h2>Come abbiamo usato i soldi</h2>${testo($('#rdRel').value)}${firma}${taglio}
        ${enteHtml(imp)}<h1>Elenco delle spese: ${esc(nome)}</h1><p>Ricevuti <b>${euro(m.importo)}</b> il ${dataIt(m.data)}.</p>
        <table><tr>${cinque ? '<th>Voce</th>' : ''}<th>Pagata il</th><th>Documento e descrizione</th><th class="n">Importo usato</th></tr>
        ${[...r].filter(y => y.q).sort((a, b) => (cinque ? voce(a.x.id).localeCompare(voce(b.x.id)) : 0) || giorno(a.x).localeCompare(giorno(b.x))).map(y => `<tr>${cinque ? `<td>${voce(y.x.id)}</td>` : ''}<td>${dataIt(giorno(y.x))}</td><td>${esc(y.x.descrizione)}${y.x.documento ? `<br><small>${esc(y.x.documento)}</small>` : ''}</td><td class="n">${parte(y)}</td></tr>`).join('')}
        <tr class="tot"><td colspan="${cinque ? 3 : 2}">Totale</td><td class="n">${euro(tot / 100)}</td></tr></table>
        ${cinque ? `${taglio}<h1>Numeri da copiare nel Modello A del Ministero</h1><p>Il modulo si compila al computer, si stampa e lo firma il presidente. Poi ci alleghi l'elenco delle spese e la relazione.</p><p><a href="${MODELLO_A}" target="_blank" rel="noopener">Apri il Modello A</a></p>
        <table><tr><td>Rendiconto anno finanziario</td><td class="n">${esc(anno) || 'da scrivere'}</td></tr><tr><td>Data di percezione del contributo</td><td class="n">${dataIt(m.data)}</td></tr><tr><td>Importo percepito</td><td class="n">${euro(m.importo)}</td></tr>
        ${v.map(y => `<tr><td>${y.id} · ${y.nome}</td><td class="n">${euro(y.tot / 100)}</td></tr>`).join('')}<tr class="tot"><td>Totale</td><td class="n">${euro(tot / 100)}</td></tr></table>` : ''}`);
      ctx.ridisegna();
    };
  });
}
