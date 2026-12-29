import { salva, elimina, caricaDocumento, linkDocumento } from '../dati.js';
import { attivi, contabili, euro, esc, dataIt, oggi, leggiImporto, TIPI_DOC, SCELTE_DOC, senzaDocumento, anticipiAperti, sedeAttive, nomeCompleto, collegatiDi, nuovoId, tondo, scadenzaF24, pagataIl, POS_TRANSITO } from '../modello.js';
import { origine } from '../origine.js';
import { togliSpesa } from './banca.js';
import { aggiornaDifferenze, primaODopo } from './cassa.js';

const MESI_LUNGHI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
let q = '', senzaDoc = false;

const nomeDoc = t => (TIPI_DOC.find(x => x[0] === t) || [, ''])[1];
const numAuto = (t, d) => `${t && t !== 'altro' ? nomeDoc(t) : 'Documento'} del ${dataIt(d)}`;
const rifDoc = m => m.documento && m.documento === numAuto(m.tipoDoc, m.pagato || m.data) ? m.documento : [nomeDoc(m.tipoDoc), m.documento].filter(Boolean).join(' ');
window.addEventListener('hashchange', () => { if (location.hash !== '#/spese') { q = ''; senzaDoc = false; } });

function doc(r) {
  if (r.allegato) {
    const url = linkDocumento(r.allegato);
    return url ? `<span class="sp-clip" title="Apri il documento" data-allegato="${esc(r.allegato)}" data-titolo="${esc(r.descrizione || 'Documento')}">📎</span>` : '<span class="sp-clip" title="In simulazione il file non viene caricato">📎</span>';
  }
  return r.documento ? '' : r.tipoDoc === 'nessuno' ? '<span class="pillola">senza ricevuta</span>' : '<span class="pillola warn">manca documento</span>';
}

function usciteAnno(db, anno) {
  const entrateCat = new Set(db.categorie.filter(c => c.tipo === 'E').map(c => c.id));
  return contabili(db).filter(m => m.tipo === 'U' && !entrateCat.has(m.categoria) && !/\[reso di [^\]]+\]/.test(m.nota || '') && m.data.startsWith(String(anno)));
}
export const speseSenzaDocumento = (db, anno) => usciteAnno(db, anno).filter(m => senzaDocumento(m)).length;

export default {
  id: 'spese',
  titolo: 'Spese',
  disegna(el, ctx, azioni) {
    const { db, anno } = ctx;
    let daAprire = null, sparito = false;
    if (ctx.filtro) {
      const trovato = ctx.filtro.apri ? db.movimenti.find(m => m.id === ctx.filtro.apri && !m.eliminato) || null : null;
      daAprire = trovato && trovato.tipo === 'U' ? trovato : null;
      sparito = !!ctx.filtro.apri && !trovato;
      senzaDoc = !!ctx.filtro.senzaDoc; q = ''; ctx.filtro = null;
    }
    azioni.innerHTML = '<button class="b b-pri" id="spNuova" type="button">+ Nuova spesa</button>';
    azioni.querySelector('#spNuova').onclick = () => apri(ctx, null, null);

    const cat = Object.fromEntries(db.categorie.map(c => [c.id, c.nome]));
    const conto = Object.fromEntries(db.conti.map(c => [c.id, c.nome]));
    const uscite = usciteAnno(db, anno).sort((a, b) => b.data.localeCompare(a.data) || String(b.id).localeCompare(String(a.id)));
    const resi = {}; attivi(db).forEach(m => { const k = (/\[torna da ([^\]]+)\]/.exec(m.nota || '') || [])[1]; if (k) (resi[k] = resi[k] || []).push(m); });
    const speseCat = new Set(db.categorie.filter(c => c.tipo === 'U').map(c => c.id));
    const tornati = contabili(db).filter(m => m.tipo === 'E' && speseCat.has(m.categoria) && m.data.startsWith(String(anno)));
    const totale = uscite.reduce((t, m) => t + m.importo, 0) - tornati.reduce((t, m) => t + m.importo, 0);
    const perCat = {};
    uscite.forEach(m => { const k = cat[m.categoria] ? m.categoria : ''; perCat[k] = (perCat[k] || 0) + m.importo; });
    tornati.forEach(m => { perCat[m.categoria] = (perCat[m.categoria] || 0) - m.importo; });
    const nomeBreve = id => { const n = (cat[id] || 'Senza categoria').replace(/^Quote da versare alla /, 'Quote ').replace(/^Spese /, ''); return n[0].toUpperCase() + n.slice(1); };
    const ordine = Object.entries(perCat).sort((a, b) => b[1] - a[1]), prime = ordine.slice(0, ordine.length > 4 ? 3 : 4), resto = ordine.slice(prime.length).reduce((t, [, v]) => t + v, 0);
    const perCosa = [...prime.map(([id, v]) => [nomeBreve(id), euro(v), `data-cat="${esc(id || '-')}"`]), ...(ordine.length > prime.length ? [['Tutto il resto', euro(resto)]] : [])];
    const mancano = uscite.filter(m => senzaDocumento(m)).length;
    const aperti = anticipiAperti(db).sort((a, b) => a.data.localeCompare(b.data));
    const perSocio = {};
    aperti.forEach(a => { (perSocio[a.socio] = perSocio[a.socio] || []).push(a); });
    const daRimb = aperti.reduce((t, a) => t + Number(a.importo || 0), 0);

    const testo = q.trim().toLowerCase();
    const visibili = uscite.filter(m => (!senzaDoc || senzaDocumento(m)) && (!testo || [m.descrizione, m.documento, nomeDoc(m.tipoDoc), m.nota, cat[m.categoria]].filter(Boolean).join(' ').toLowerCase().includes(testo)));
    const mesi = [];
    visibili.forEach(m => { const k = Number(m.data.slice(5, 7)) - 1; let g = mesi.find(x => x.k === k); if (!g) mesi.push(g = { k, righe: [], tot: 0 }); g.righe.push(m); g.tot += m.importo; });

    el.innerHTML = `<div class="griglia" style="gap:16px">
      ${tondo({
        sx: ['Per cosa', perCosa.length ? perCosa : [['Nessuna spesa', euro(0)]]],
        tot: ['Spesi', euro(totale), uscite.length === 1 ? '1 spesa' : `${uscite.length} spese`],
        dx: ['Da sistemare', [['Senza documento', mancano, 'data-senzadoc'], ['Da rimborsare ai soci', euro(daRimb)]]]
      })}
      ${aperti.length ? `<div class="carta sp-rimb">
        <h2>Da rimborsare</h2>
        <p class="muto" style="margin:0 0 10px">Spese anticipate di tasca propria: entrano nel bilancio quando la Sezione rimborsa.</p>
        ${Object.entries(perSocio).map(([socio, el2]) => `<div class="sp-socio">
          <div class="sp-socio-testa"><b>${esc(socio)}</b><span class="num"><b>${euro(el2.reduce((t, a) => t + Number(a.importo || 0), 0))}</b></span><button type="button" class="b b-pri" data-rimborsa="${esc(socio)}">Rimborsa</button></div>
          ${el2.map(a => `<button type="button" class="sp-riga" data-anticipo="${esc(a.id)}">
            <span class="dt num">${dataIt(a.data)}</span>
            <span class="sp-cosa"><b>${esc(a.descrizione)}</b><small>${esc(cat[a.categoria] || 'Senza categoria')}${rifDoc(a) ? ` · ${esc(rifDoc(a))}` : ''}</small></span>
            <span class="sp-doc">${doc(a)}</span>
            <span class="num">${euro(Number(a.importo))}</span>
          </button>`).join('')}
        </div>`).join('')}
      </div>` : ''}
      <div class="filtri" style="margin:0">
        <input type="search" id="spQ" placeholder="Cerca descrizione, documento, categoria…" value="${esc(q)}" aria-label="Cerca spesa">
        <div class="seg" role="group" aria-label="Filtro"><button type="button" data-f="" aria-pressed="${!senzaDoc}">Tutte</button><button type="button" data-f="doc" aria-pressed="${senzaDoc}">Senza documento</button></div>
      </div>
      <div class="carta" style="padding:4px 0">
        ${mesi.length ? mesi.map(g => `<div class="sp-mese"><span>${MESI_LUNGHI[g.k]}</span><span class="num">${euro(g.tot)}</span></div>
          ${g.righe.map(m => `<button type="button" class="sp-riga" data-mov="${esc(m.id)}">
            <span class="dt num">${dataIt(m.data)}</span>
            <span class="sp-cosa"><b>${esc(m.descrizione)}</b><small>${esc(cat[m.categoria] || 'Senza categoria')} · ${esc(conto[m.conto] || '')}${m.pagato ? ` · ${m.attesa ? 'non ancora uscita dalla banca' : `scritta il ${dataIt(m.pagato)}`}` : ''}${rifDoc(m) ? ` · ${esc(rifDoc(m))}` : ''}</small>${(resi[m.id] || []).map(x => `<small><span class="pillola ok">tornati ${euro(x.importo)}</span> il ${dataIt(x.data)}</small>`).join('')}</span>
            <span class="sp-doc">${doc(m)}</span>
            <span class="num u">${euro(m.importo)}</span>
          </button>`).join('')}`).join('')
        : `<div class="vuoto">${uscite.length ? 'Nessuna spesa con questi filtri.' : `Nessuna spesa registrata nel ${anno}.`}</div>`}
      </div>
    </div>`;

    const campo = el.querySelector('#spQ');
    campo.oninput = () => { q = campo.value; const p = campo.selectionStart; ctx.ridisegna(); const c = el.querySelector('#spQ'); c.focus(); c.setSelectionRange(p, p); };
    el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { senzaDoc = b.dataset.f === 'doc'; ctx.ridisegna(); });
    el.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => ctx.vai('prima-nota', b.dataset.cat === '-' ? { tipo: 'U', senzaCat: true } : { categoria: b.dataset.cat }));
    el.querySelector('[data-senzadoc]').onclick = () => { senzaDoc = true; ctx.ridisegna(); };
    el.querySelectorAll('[data-mov]').forEach(b => b.onclick = () => apri(ctx, db.movimenti.find(m => m.id === b.dataset.mov), null));
    el.querySelectorAll('[data-anticipo]').forEach(b => b.onclick = () => apri(ctx, null, db.anticipi.find(a => a.id === b.dataset.anticipo)));
    el.querySelectorAll('[data-rimborsa]').forEach(b => b.onclick = () => rimborsa(ctx, perSocio[b.dataset.rimborsa], b.dataset.rimborsa));
    if (daAprire) apri(ctx, daAprire, null); else if (sparito) ctx.avviso('Questo movimento non c\'è più.');
  }
};

export function spesaQui(ctx, dove, m, da, max, qui) {
  const interno = Object.assign(Object.create(ctx), { apriFinestra: (html, pronta) => { dove.innerHTML = html; pronta(dove); }, chiudiFinestra: qui.chiudi, ridisegna: qui.dopo });
  apri(interno, m, null, da, max, qui);
}

function apri(ctx, m, ant, da, max, qui) {
  const { db } = ctx;
  const nuovo = !m && !ant;
  const r = m || ant || { data: oggi().startsWith(String(ctx.anno)) ? oggi() : `${ctx.anno}-12-31`, importo: '', descrizione: '', categoria: '', documento: '', tipoDoc: '', allegato: '', nota: '', ...(da ? { data: da.data, importo: da.importo } : {}) };
  let pagata = da ? da.conto : (m ? m.conto : (db.conti.find(c => c.tipo === 'cassa') || db.conti[0] || {}).id);
  let tipoDoc = r.tipoDoc || '';
  let allegato = r.allegato || '';
  let rit = !m ? '' : Number(m.ritenuta) > 0 ? 'si' : m.ritenuta === 'no' ? 'no' : '', f24 = m ? m.f24 || '' : '';
  const autoPrima = !!r.documento && !r.allegato && r.documento === numAuto(r.tipoDoc, r.data);
  const soci = [...new Set([...sedeAttive(db).map(nomeCompleto), ...(db.anticipi || []).map(a => a.socio)].filter(Boolean))].sort();
  const categorie = db.categorie.filter(c => (c.tipo === 'U' && c.attiva !== false) || c.id === r.categoria).sort((a, b) => a.nome.localeCompare(b.nome));
  const opzPagata = db.conti.filter(c => c.id !== POS_TRANSITO || c.id === pagata).map(c => [c.id, c.nome]), opzRimb = [...db.conti.filter(c => ['banca', 'cassa'].includes(c.tipo) && c.id !== 'pos_transito').map(c => [c.id, c.nome]), ['', 'Non ancora']];
  const o = m ? origine(db, m) : null;
  const sola = !!(o && o.soloLettura);
  const fissi = !!(o && o.fissi);
  const movAnt = ant && ant.movimento ? db.movimenti.find(x => x.id === ant.movimento && !x.eliminato) : null;
  const bloccati = fissi || !!movAnt;
  const inBanca = !!m && (db.banca || []).some(x => !x.eliminato && collegatiDi(x).includes(m.id));
  const annullaRim = !!m && String(m.id).startsWith('rim-') && !inBanca && !sola;
  const eliminabile = !nuovo && !o && !movAnt;
  const antDi = m ? (db.anticipi || []).find(a => !a.eliminato && a.movimento === m.id) || null : null;
  const antQui = !!antDi && antDi.id === `rsp-${m.id}`;
  const daBanca = !!(o && o.riga) && !sola && !qui && (o.pagina === 'banca') && (!antDi || antQui) ? db.banca.find(x => x.id === o.riga) : null;
  const blocco = bloccati ? 'disabled' : '';
  let socioPaga = !!antDi, rimborso = m ? m.conto : da ? da.conto : '';

  ctx.apriFinestra(`
    <form class="modulo" id="spMod" novalidate>
      ${qui ? '' : `<h2>${nuovo ? 'Nuova spesa' : ant ? 'Spesa anticipata' : sola ? 'Spesa' : 'Modifica spesa'}</h2>`}
      ${daBanca ? `<div class="sp-banca"><div><b>Dalla banca, ${dataIt(daBanca.data)}</b><small>Data e importo si cambiano lì.</small></div>
        <div class="sp-banca-az"><button type="button" class="b" id="spVai">Modifica in Banca</button><button type="button" class="b b-peri" id="spElimina">Elimina</button></div></div>`
        : o && !(qui && o.pagina === 'banca') ? `<div class="voce-info">${o.testo}${o.pagina !== 'spese' && !qui ? ` <button type="button" class="link" id="spVai">Apri ${esc(o.nome)}</button>` : ''}</div>` : ''}
      ${movAnt ? `<div class="voce-info">Già rimborsata il ${dataIt(movAnt.data)}: data e importo sono bloccati. Per correggerla annulla prima il rimborso.</div>` : ''}
      <div class="campo">Documento<div class="seg" role="group" aria-label="Tipo di documento">${SCELTE_DOC.map(([id, n]) => `<button type="button" data-doc="${id}">${n}</button>`).join('')}</div>${sola ? '' : '<small class="muto">Ripremi il tipo scelto per toglierlo.</small>'}</div>
      <div class="campo sp-rit" id="spRitL" hidden>C'è la ritenuta d'acconto?<div><div class="seg" role="group" aria-label="Ritenuta d'acconto"><button type="button" data-rit="no">No</button><button type="button" data-rit="si">Sì</button></div><label id="spRitQ" hidden>di € <input type="text" inputmode="decimal" id="spRit" placeholder="0,00" value="${m && Number(m.ritenuta) > 0 ? String(m.ritenuta).replace('.', ',') : ''}"></label></div><small id="spRitN" hidden></small></div>
      <div class="due">
        <label class="campo"><span id="spDataT">Data del documento</span><input type="date" id="spData" value="${esc(r.data)}" required ${blocco}></label>
        <label class="campo"><span id="spImpT">Importo in euro</span><input type="text" inputmode="decimal" id="spImp" value="${r.importo === '' ? '' : String(r.importo).replace('.', ',')}" placeholder="0,00" required ${max ? '' : blocco}></label>
      </div>
      <label class="campo">Cosa e a chi<input type="text" id="spDes" value="${esc(r.descrizione)}" placeholder="Es. Corde palestra – Negozio Rossi" maxlength="200" required></label>
      <label class="campo">Categoria<select id="spCat"><option value="">– scegli –</option>${categorie.map(c => `<option value="${esc(c.id)}" ${c.id === r.categoria ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
      ${ant ? movAnt ? '' : `<div class="voce-info">Anticipata da <b>${esc(ant.socio)}</b>: per pagarla usa <b>Rimborsa</b> nella pagina Spese.</div>` : `<div class="campo">Chi ha pagato<div class="seg" role="group" aria-label="Chi ha pagato"><button type="button" data-chi="sez">La sezione</button><button type="button" data-chi="socio">Un socio</button></div></div>
      <div class="campo" id="spPagL">Pagata con<div class="seg sp-pagata" role="group" aria-label="Pagata con">${opzPagata.map(([id, n]) => `<button type="button" data-pag="${esc(id)}">${esc(n)}</button>`).join('')}</div></div>
      <label class="campo" id="spSocioL" hidden>Quale socio<input type="text" id="spSocio" list="spSoci" placeholder="Nome e cognome" maxlength="80" value="${esc(antDi ? antDi.socio : '')}"><datalist id="spSoci">${soci.map(s => `<option value="${esc(s)}">`).join('')}</datalist></label>
      <div class="campo" id="spRimL" hidden>Rimborsato con<div class="seg sp-pagata" role="group" aria-label="Rimborsato con">${opzRimb.map(([id, n]) => `<button type="button" data-rim="${esc(id)}">${esc(n)}</button>`).join('')}</div></div>
      ${nuovo ? `<label class="campo" id="spRimD" hidden>Rimborsato il<input type="date" id="spRimData" value="${esc(da ? da.data : oggi())}"></label>` : ''}
      <div class="ca-conte" id="spConte" hidden></div>`}
      <label class="campo sp-docdati">Numero del documento (facoltativo)<input type="text" id="spNum" value="${esc(r.documento && r.documento === numAuto(r.tipoDoc, r.data) ? '' : r.documento)}" placeholder="Es. 123/2026" maxlength="120"></label>
      <div class="campo sp-docdati">Foto o PDF del documento<div id="spAll"></div></div>
      <label class="campo">Nota<textarea id="spNota" rows="2" maxlength="500">${esc(r.nota)}</textarea></label>
      ${nuovo ? '' : `<div class="meta">Inserita da ${esc(r.inseritoDa || '?')}${r.modificatoDa ? ` · ultima modifica di ${esc(r.modificatoDa)}` : ''}</div>`}
      <div class="err" id="spErr" role="alert"></div>
      <div class="riga-bottoni">
        <span>${eliminabile ? '<button type="button" class="b b-peri" id="spElimina">Elimina</button>' : annullaRim ? '<button type="button" class="b b-peri" id="spAnnullaRim">Annulla rimborso</button>' : ''}</span>
        <span class="riga-bottoni"><button type="button" class="b" id="spAnnulla">${sola ? 'Chiudi' : 'Annulla'}</button>${sola ? '' : `<button type="submit" class="b b-pri" id="spSalva">${qui && nuovo ? 'Associa' : 'Salva'}</button>`}</span>
      </div>
    </form>`, fin => {
    const $ = s => fin.querySelector(s);
    let file = null, pd = null;
    const conRit = () => tipoDoc === 'fattura' && !socioPaga && !ant;
    const segnaRit = () => {
      const si = conRit() && rit === 'si', contanti = (db.conti.find(c => c.id === pagata) || {}).tipo === 'cassa' && pagata !== 'pos_transito';
      const giorno = contanti ? $('#spData').value : da ? da.data : m ? pagataIl(db, m) : '';
      $('#spRitL').hidden = !conRit();
      $('#spRitQ').hidden = $('#spRitN').hidden = !si;
      $('#spImpT').textContent = si ? 'Importo pagato, senza ritenuta' : 'Importo in euro';
      fin.querySelectorAll('[data-rit]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.rit === rit)));
      $('#spRitN').innerHTML = f24 ? `F24 pagato.${sola ? '' : ' <button type="button" class="link" id="spF24">Non è pagato</button>'}` : giorno ? `F24 da pagare entro il <b>${dataIt(scadenzaF24(giorno))}</b>` : 'La scadenza dell\'F24 esce quando associ la spesa in Banca.';
      if ($('#spF24')) $('#spF24').onclick = () => { f24 = ''; segnaRit(); };
    };
    const segna = () => {
      segnaRit();
      if (pd) pd.disegna();
      $('#spDataT').textContent = tipoDoc === 'nessuno' ? 'Data della spesa' : 'Data del documento';
      fin.querySelectorAll('[data-doc]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.doc === tipoDoc)));
      fin.querySelectorAll('[data-pag]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pag === pagata)));
      fin.querySelectorAll('[data-chi]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.chi === 'socio') === socioPaga)));
      fin.querySelectorAll('[data-rim]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.rim === rimborso)));
      if ($('#spPagL')) { $('#spPagL').hidden = socioPaga; $('#spSocioL').hidden = $('#spRimL').hidden = !socioPaga; }
      if ($('#spRimD')) $('#spRimD').hidden = !socioPaga || !rimborso;
      $('#spNum').placeholder = allegato || file || (tipoDoc && autoPrima) ? `Se lo lasci vuoto: ${numAuto(tipoDoc, $('#spData').value || r.data)}` : 'Es. 123/2026';
    };
    const disegnaAll = () => {
      const url = linkDocumento(allegato);
      if (sola) { $('#spAll').innerHTML = allegato ? `<span class="sp-file">📎 ${url ? `<a href="${esc(url)}" data-allegato="${esc(allegato)}">Apri il documento</a>` : 'Documento allegato (simulazione)'}</span>` : '<span class="muto">Nessun documento allegato.</span>'; return; }
      $('#spAll').innerHTML = file ? `<span class="sp-file">📎 ${esc(file.name)} <button type="button" class="link" id="spTogli">togli</button></span>`
        : allegato ? `<span class="sp-file">📎 ${url ? `<a href="${esc(url)}" data-allegato="${esc(allegato)}">Apri il documento</a>` : 'Documento allegato (simulazione)'} <button type="button" class="link" id="spTogli">togli</button></span>`
        : `<label class="b sp-scegli">Scegli foto o PDF<input type="file" id="spFile" accept="image/*,application/pdf" hidden></label>`;
      const t = $('#spTogli'); if (t) t.onclick = () => { file = null; allegato = ''; disegnaAll(); segna(); };
      const i = $('#spFile'); if (i) i.onchange = () => { file = i.files[0] || null; disegnaAll(); segna(); };
    };
    fin.querySelectorAll('[data-doc]').forEach(b => b.onclick = () => { tipoDoc = tipoDoc === b.dataset.doc ? '' : b.dataset.doc; segna(); });
    $('#spData').oninput = segna;
    fin.querySelectorAll('[data-rit]').forEach(b => b.onclick = () => { rit = b.dataset.rit; $('#spErr').textContent = ''; segna(); if (rit === 'si') $('#spRit').focus(); });
    fin.querySelectorAll('[data-pag]').forEach(b => b.onclick = () => { pagata = b.dataset.pag; segna(); });
    fin.querySelectorAll('[data-rim]').forEach(b => b.onclick = () => { rimborso = b.dataset.rim; segna(); });
    fin.querySelectorAll('[data-chi]').forEach(b => b.onclick = () => { socioPaga = b.dataset.chi === 'socio'; $('#spErr').textContent = ''; segna(); if (socioPaga) $('#spSocio').focus(); });
    if ($('#spSocio')) $('#spSocio').oninput = () => { $('#spErr').textContent = ''; };
    $('#spAnnulla').onclick = ctx.chiudiFinestra;
    const vai = $('#spVai');
    if (vai) vai.onclick = () => { ctx.chiudiFinestra(); ctx.vai(o.pagina, daBanca ? { riga: daBanca.id } : null); };
    if (qui && nuovo) $('#spRimData').disabled = true;
    if (sola || fissi || (qui && nuovo)) fin.querySelectorAll('[data-pag], [data-rim]').forEach(b => b.disabled = true);
    if (sola || (antDi && !antQui)) fin.querySelectorAll('[data-chi]').forEach(b => b.disabled = true);
    if (sola) fin.querySelectorAll('#spMod input, #spMod select, #spMod textarea, [data-doc], [data-rit]').forEach(x => x.disabled = true);
    if (!ant && !sola && !qui) {
      pd = primaODopo(ctx, $('#spConte'), m, () => ({ tipo: 'U', data: bloccati ? m.data : nuovo && socioPaga && rimborso ? $('#spRimData').value : $('#spData').value, conto: fissi ? m.conto : socioPaga ? rimborso : pagata, importo: leggiImporto($('#spImp').value) || 0 }));
      $('#spMod').addEventListener('input', () => pd.disegna());
    }
    segna(); disegnaAll();
    if (qui) $('#spDes').focus({ preventScroll: true }); else if (nuovo) setTimeout(() => $('#spImp').focus(), 30);

    const ann = $('#spAnnullaRim');
    if (ann) ann.onclick = () => {
      if (ann.dataset.conferma !== '1') { ann.dataset.conferma = '1'; ann.textContent = 'Conferma annullamento'; return; }
      const chi = ctx.utente.nome, ora = new Date().toISOString();
      const a = (db.anticipi || []).find(x => x.movimento === m.id);
      elimina('movimenti', m.id, chi, `Rimborso annullato: ${m.descrizione} ${euro(m.importo)}`);
      if (a) salva('anticipi', { ...a, movimento: '', modificatoDa: chi, modificatoIl: ora }, chi, `Rimborso annullato a ${a.socio}: ${a.descrizione}`);
      aggiornaDifferenze(ctx, m);
      ctx.chiudiFinestra(); ctx.avviso('Rimborso annullato: la spesa torna in Da rimborsare.'); ctx.disegnaAnni?.(); ctx.ridisegna();
    };

    const del = $('#spElimina');
    if (del) del.onclick = () => {
      if (del.dataset.conferma !== '1') { del.dataset.conferma = '1'; del.textContent = daBanca ? 'Conferma' : 'Conferma eliminazione'; if (daBanca) fin.querySelector('.sp-banca small').textContent = 'Elimini la spesa? La riga in Banca torna «da sistemare».'; return; }
      if (daBanca) {
        const no = togliSpesa(ctx, m);
        if (no) { fin.querySelector('.sp-banca small').textContent = no; del.disabled = true; return; }
        if (antQui) elimina('anticipi', antDi.id, ctx.utente.nome, `Rimborso a ${antDi.socio}: tolto con la spesa`);
        ctx.chiudiFinestra(); ctx.avviso('Spesa eliminata: la riga in Banca è da sistemare.'); ctx.ridisegna(); return;
      }
      elimina(ant ? 'anticipi' : 'movimenti', r.id, ctx.utente.nome, `${r.descrizione} ${euro(r.importo)}`);
      if (antQui) elimina('anticipi', antDi.id, ctx.utente.nome, `Rimborso a ${antDi.socio}: tolto con la spesa`);
      aggiornaDifferenze(ctx, m);
      ctx.chiudiFinestra(); ctx.avviso('Spesa eliminata (resta nel registro modifiche).'); ctx.ridisegna();
    };

    $('#spMod').onsubmit = async e => {
      e.preventDefault();
      if (sola) return;
      const fonte = m || ant;
      const importo = bloccati && !max ? Number(fonte.importo) : leggiImporto($('#spImp').value), data = bloccati ? fonte.data : $('#spData').value, descr = $('#spDes').value.trim(), categoria = $('#spCat').value;
      const socio = $('#spSocio') ? $('#spSocio').value.trim() : '';
      const ritenuta = conRit() && rit === 'si' ? leggiImporto($('#spRit').value) : 0;
      const err = conRit() && !rit && (nuovo || r.tipoDoc !== 'fattura') ? 'Scegli se nella fattura c\'è la ritenuta.' : conRit() && rit === 'si' && !(ritenuta > 0) ? 'Scrivi di quanto è la ritenuta.' : !data ? 'Inserisci la data.' : !(importo > 0) ? 'Inserisci un importo maggiore di zero (es. 25,50).' 
        : max && importo > max + 0.004 ? `Al massimo ${euro(max)}: è quanto ${nuovo ? 'resta da associare' : 'è uscito dalla banca'}.` : !descr ? 'Scrivi cosa è stato comprato e da chi.'
        : !categoria ? 'Scegli la categoria: serve per il bilancio.' : !ant && socioPaga && !socio ? 'Scrivi quale socio ha pagato.' : nuovo && socioPaga && rimborso && !$('#spRimData').value ? 'Inserisci la data del rimborso.' : '';
      if (err) { $('#spErr').textContent = err; return; }
      const chi = ctx.utente.nome, ora = new Date().toISOString();
      if (file) {
        $('#spSalva').disabled = true; $('#spSalva').textContent = 'Carico il documento…'; $('#spErr').textContent = '';
        try { allegato = await caricaDocumento(file, `${data} ${descr}`); }
        catch (er) { $('#spErr').textContent = 'Documento non caricato: ' + er.message; $('#spSalva').disabled = false; $('#spSalva').textContent = 'Salva'; return; }
      }
      const niente = tipoDoc === 'nessuno', numero = niente ? '' : $('#spNum').value.trim();
      const comune = { data, importo, descrizione: descr, categoria, tipoDoc, documento: numero || (!niente && (allegato || (tipoDoc && autoPrima)) ? numAuto(tipoDoc, data) : ''), allegato, nota: $('#spNota').value.trim(), eliminato: false };
      const firma = nuovo ? { inseritoDa: chi, inseritoIl: ora } : { modificatoDa: chi, modificatoIl: ora };
      const aperta = !ant && socioPaga && !rimborso, uscita = nuovo && socioPaga && rimborso ? $('#spRimData').value : data;
      if (ant || aperta) salva('anticipi', { ...(ant || antDi || {}), ...comune, socio: ant ? ant.socio : socio, movimento: ant ? ant.movimento : '', ...(ant || antDi ? { modificatoDa: chi, modificatoIl: ora } : { inseritoDa: chi, inseritoIl: ora }) }, chi, `Anticipata da ${ant ? ant.socio : socio}: ${descr} ${euro(importo)}`);
      if (aperta && m) elimina('movimenti', m.id, chi, `${descr}: pagata da ${socio}, da rimborsare`);
      let scritta = '';
      if (!ant && !aperta) {
        const id = m ? m.id : nuovoId('m');
        if (nuovo) scritta = id;
        if (pd) pd.salva(id);
        salva('movimenti', { ...(m || { contoDest: '' }), ...comune, id, ritenuta: ritenuta > 0 ? ritenuta : conRit() && rit === 'no' ? 'no' : '', f24: ritenuta > 0 ? f24 : '', data: uscita, tipo: 'U', conto: fissi ? m.conto : socioPaga ? rimborso : pagata, ...firma }, chi, `${descr} ${euro(importo)}`);
        if (socioPaga && !antDi) salva('anticipi', { ...comune, id: `rsp-${id}`, socio, movimento: id, inseritoDa: chi, inseritoIl: ora }, chi, `Rimborso a ${socio}: ${descr} ${euro(importo)}`);
        else if (socioPaga && (antDi.socio !== socio || Number(antDi.importo) !== importo)) salva('anticipi', { ...antDi, socio, importo, modificatoDa: chi, modificatoIl: ora }, chi, `Rimborso a ${socio}: ${descr} ${euro(importo)}`);
        else if (!socioPaga && antQui) elimina('anticipi', antDi.id, chi, `Non è un rimborso a ${antDi.socio}: ${descr}`);
      }
      if (!ant) aggiornaDifferenze(ctx, m, { conto: socioPaga ? rimborso : pagata, data: uscita });
      if (qui && scritta) qui.scritta(scritta);
      const annoConta = ((!nuovo && m ? contabili(db).find(x => x.id === m.id) : null) || { data: uscita }).data.slice(0, 4);
      ctx.chiudiFinestra();
      ctx.avviso(aperta ? `Pagata da ${socio}: la trovi in Da rimborsare.` : annoConta !== String(ctx.anno) ? `Salvata nell'esercizio ${annoConta}.` : nuovo ? 'Spesa registrata.' : 'Modifica salvata.');
      ctx.disegnaAnni?.();
      ctx.ridisegna();
    };
  });
}

function rimborsa(ctx, elenco, socio) {
  const { db } = ctx;
  let conto = (db.conti.find(c => c.tipo === 'cassa') || db.conti[0] || {}).id;
  ctx.apriFinestra(`
    <form class="modulo" id="rbMod" novalidate>
      <h2>Rimborso a ${esc(socio)}</h2>
      <div class="sp-scelte">${elenco.map(a => `<label><input type="checkbox" data-a="${esc(a.id)}" checked> <span>${dataIt(a.data)} · ${esc(a.descrizione)}</span><b class="num">${euro(Number(a.importo))}</b></label>`).join('')}</div>
      <div class="due">
        <label class="campo">Data del rimborso<input type="date" id="rbData" value="${oggi()}" required></label>
        <div class="campo">Totale<b class="num sp-tot" id="rbTot"></b></div>
      </div>
      <div class="campo">Pagato con<div class="seg" role="group" aria-label="Pagato con">${db.conti.filter(c => c.id !== POS_TRANSITO).map(c => `<button type="button" data-c="${esc(c.id)}">${esc(c.nome)}</button>`).join('')}</div></div>
      <div class="ca-conte" id="rbConte" hidden></div>
      <div class="voce-info" id="rbInfo"></div>
      <div class="err" id="rbErr" role="alert"></div>
      <div class="riga-bottoni"><span></span><span class="riga-bottoni"><button type="button" class="b" id="rbAnnulla">Annulla</button><button type="submit" class="b b-pri">Registra rimborso</button></span></div>
    </form>`, fin => {
    const $ = s => fin.querySelector(s);
    const scelti = () => elenco.filter(a => fin.querySelector(`[data-a="${CSS.escape(a.id)}"]`).checked);
    const totale = () => scelti().reduce((t, a) => t + Number(a.importo || 0), 0), pd = primaODopo(ctx, $('#rbConte'), null, () => ({ tipo: 'U', data: $('#rbData').value, conto, importo: totale() }));
    const aggiorna = () => {
      pd.disegna();
      $('#rbTot').textContent = euro(scelti().reduce((t, a) => t + Number(a.importo || 0), 0));
      fin.querySelectorAll('[data-c]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.c === conto)));
      const banca = (db.conti.find(c => c.id === conto) || {}).tipo === 'banca';
      $('#rbInfo').textContent = banca ? 'Se fai un solo bonifico per tutte le spese, in Banca lo abbini a questi movimenti insieme.' : 'Ogni spesa diventa un\'uscita dal conto scelto, con la sua categoria.';
    };
    fin.querySelectorAll('[data-a]').forEach(c => c.onchange = aggiorna);
    fin.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { conto = b.dataset.c; aggiorna(); });
    $('#rbData').oninput = aggiorna;
    $('#rbAnnulla').onclick = ctx.chiudiFinestra;
    aggiorna();
    $('#rbMod').onsubmit = e => {
      e.preventDefault();
      const data = $('#rbData').value, sel = scelti();
      if (!data || !sel.length) { $('#rbErr').textContent = !data ? 'Inserisci la data del rimborso.' : 'Scegli almeno una spesa.'; return; }
      const chi = ctx.utente.nome, ora = new Date().toISOString();
      const ids = [];
      for (const a of sel) {
        let id = `rim-${a.id}`, n = 1;
        while (db.movimenti.some(x => x.id === id)) id = `rim-${a.id}-${++n}`;
        ids.push(id);
        salva('movimenti', { id, data, descrizione: `Rimborso a ${socio}: ${a.descrizione}`, importo: Number(a.importo), tipo: 'U', categoria: a.categoria, conto, contoDest: '',
          documento: a.documento, tipoDoc: a.tipoDoc, allegato: a.allegato, nota: a.nota, inseritoDa: chi, inseritoIl: ora, eliminato: false }, chi, `Rimborso a ${socio}: ${a.descrizione} ${euro(Number(a.importo))}`);
        salva('anticipi', { ...a, movimento: id, modificatoDa: chi, modificatoIl: ora }, chi, `Rimborsata a ${socio}`);
      }
      pd.salva(...ids);
      ctx.chiudiFinestra();
      aggiornaDifferenze(ctx, { conto, data });
      ctx.avviso(`Rimborso a ${socio} registrato: ${euro(sel.reduce((t, a) => t + Number(a.importo || 0), 0))}.`);
      ctx.disegnaAnni?.();
      ctx.ridisegna();
    };
  });
}
