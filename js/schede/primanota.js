import { salva, elimina } from '../dati.js';
import { contabili, senzaDocumento, euro, esc, dataIt, MESI, nomeVoce, leggiImporto, valore, tipoContributo, latoDi, fila, titoloMovimento } from '../modello.js';
import { origine } from '../origine.js';
import { daAssociare } from './banca.js';
import { aggiornaDifferenze, primaODopo } from './cassa.js';
import { apriRegistrazione } from './sede.js';

const VUOTO = { q: '', tipo: '', conto: '', categoria: '', mese: '', senzaDoc: false, senzaCat: false, senzaBanca: false, voce: '', origine: '' };
let f = { ...VUOTO };
let ord = 'data', verso = -1;
let righe = [];
let ridimensiona = null;
let perche = null;
const fuoriBilancio = (m, cat) => m.tipo !== 'G' && !cat[m.categoria]?.voce;
const giorno = m => String(m.data || '');
const ORIGINI = { sed: 'Serata in sede', pal: 'Palestra', cnt: 'Cassa', bnk: 'Banca', rim: 'Spese' };
const PAGINE = { sede: 'Serata in sede', palestra: 'Palestra', spese: 'Spese', contributi: 'Contributi', cassa: 'Cassa', banca: 'Banca' };

export function paginaDi(db, m) {
  if (String(m.id).startsWith('cnt-sposta-')) return 'cassa';
  const o = origine(db, m);
  if (o && o.soloLettura) return o.pagina;
  if (m.tipo === 'U') return db.categorie.some(c => c.id === m.categoria && c.tipo === 'E') ? '' : 'spese';
  if (m.tipo === 'E' && tipoContributo(db, m)) return 'contributi';
  return '';
}

function motivi(m, cat) {
  const out = [], c = cat[m.categoria], da = String(m.id).split('-')[0];
  if (senzaDocumento(m, cat)) out.push(['Manca il documento.', 'Aggiungi scontrino o fattura in Spese.']);
  if (fuoriBilancio(m, cat)) out.push(c
    ? [`La categoria «${c.nome}» non ha una voce di bilancio: il movimento resta fuori dal bilancio.`, 'Scegli la voce in Amministrazione, Categorie e voci di bilancio.']
    : ['Manca la categoria: il movimento resta fuori dal bilancio.',
      da === 'sed' ? 'Dai una categoria alla voce in Amministrazione, Quote e listino. Poi in Serata in sede riapri la registrazione e salvala.'
        : da === 'pal' ? '' : m.tipo === 'U' ? 'Sceglila in Spese.' : 'Tocca la riga per sceglierla.']);
  return out;
}

function chiudiPerche() {
  if (!perche) return;
  const { box, bottone, fuori, tasto } = perche;
  perche = null;
  document.removeEventListener('pointerdown', fuori, true);
  document.removeEventListener('keydown', tasto, true);
  bottone.setAttribute('aria-expanded', 'false');
  box.remove();
}

function apriPerche(el, bottone, elenco) {
  const box = document.createElement('div');
  box.className = 'perche';
  box.innerHTML = elenco.map(([motivo, rimedio]) => `<p><b>${esc(motivo)}</b>${rimedio ? ` ${esc(rimedio)}` : ''}</p>`).join('');
  el.append(box);
  const r = bottone.previousElementSibling.querySelector('.pt').getBoundingClientRect();
  const sopra = r.bottom + 10 + box.offsetHeight > window.innerHeight - 8;
  box.classList.toggle('sopra', sopra);
  box.style.left = Math.max(8, r.right + 10 - box.offsetWidth) + 'px';
  box.style.top = (sopra ? r.top - 10 - box.offsetHeight : r.bottom + 10) + 'px';
  bottone.setAttribute('aria-expanded', 'true');
  const fuori = e => { if (!box.contains(e.target) && !bottone.contains(e.target)) chiudiPerche(); };
  const tasto = e => { if (e.key === 'Escape') { chiudiPerche(); bottone.focus({ preventScroll: true }); } };
  document.addEventListener('pointerdown', fuori, true);
  document.addEventListener('keydown', tasto, true);
  perche = { box, bottone, fuori, tasto };
}

export default {
  id: 'prima-nota',
  titolo: 'Movimenti',
  piena: true,
  disegna(el, ctx) {
    const { db } = ctx;
    if (ctx.filtro) { f = { ...VUOTO, ...ctx.filtro }; ctx.filtro = null; }

    const opzCat = db.categorie.filter(c => c.attiva !== false || f.categoria === c.id)
      .sort((a, b) => a.tipo.localeCompare(b.tipo) || a.nome.localeCompare(b.nome))
      .map(c => `<option value="${esc(c.id)}">${c.tipo === 'E' ? '+ ' : '− '}${esc(c.nome)}</option>`).join('');

    el.innerHTML = `
      <div class="filtri mv-filtri">
        <input type="search" id="q" placeholder="Cerca descrizione, documento, nota…" aria-label="Cerca">
        <span class="mv-f"><select id="fTipo" aria-label="Tipo"><option value="">Tutti i tipi</option><option value="E">Entrate</option><option value="U">Uscite</option><option value="G">Giroconti</option></select><button type="button" class="mv-x" data-via="tipo" aria-label="Togli il filtro del tipo" title="Togli questo filtro">✕</button></span>
        <span class="mv-f"><select id="fConto" aria-label="Conto"><option value="">Tutti i conti</option>${db.conti.map(c => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('')}</select><button type="button" class="mv-x" data-via="conto" aria-label="Togli il filtro del conto" title="Togli questo filtro">✕</button></span>
        <span class="mv-f"><select id="fCat" aria-label="Categoria"><option value="">Tutte le categorie</option>${opzCat}</select><button type="button" class="mv-x" data-via="categoria" aria-label="Togli il filtro della categoria" title="Togli questo filtro">✕</button></span>
        <span class="mv-f"><select id="fMese" aria-label="Mese"><option value="">Tutto l'anno</option>${MESI.map((m, i) => `<option value="${String(i + 1).padStart(2, '0')}">${m}</option>`).join('')}</select><button type="button" class="mv-x" data-via="mese" aria-label="Togli il filtro del mese" title="Togli questo filtro">✕</button></span>
        <button type="button" class="chip" id="fDoc" aria-pressed="false">Senza documento</button>
        <button type="button" class="chip" id="fSenzaCat" aria-pressed="false" title="Senza categoria, o con una categoria senza voce di bilancio">Fuori dal bilancio</button>
        <button type="button" class="chip" id="fSenzaBanca" aria-pressed="false" title="Senza una riga della banca">Non associati</button>
        <span id="fVoce"></span>
        <span id="fOrigine"></span>
      </div>
      <div id="totali"></div>
      <div class="tabella">
        <div class="colonne" role="row">
          <button type="button" data-ord="data">Data</button>
          <button type="button" data-ord="descrizione">Descrizione</button>
          <button type="button" data-ord="categoria">Categoria</button>
          <span>Conto</span>
          <button type="button" class="dx" data-ord="importo">Importo</button>
          <span></span>
        </div>
        <div class="scorri" id="scorri"><div class="spazio" id="spazio"><div class="finestra-righe" id="finestraRighe"></div></div></div>
      </div>`;

    const $ = s => el.querySelector(s);
    $('#q').value = f.q; $('#fTipo').value = f.tipo; $('#fConto').value = f.conto;
    $('#fCat').value = f.categoria; $('#fMese').value = f.mese;
    $('#fDoc').setAttribute('aria-pressed', String(f.senzaDoc));
    $('#fSenzaCat').setAttribute('aria-pressed', String(f.senzaCat));
    $('#fSenzaBanca').setAttribute('aria-pressed', String(f.senzaBanca));

    const aggiorna = () => { el.querySelectorAll('.mv-f').forEach(x => x.classList.toggle('on', !!x.firstElementChild.value)); calcola(ctx); disegnaTotali(el, db); disegnaRighe(el, ctx, true); };
    $('#q').oninput = e => { f.q = e.target.value; aggiorna(); };
    $('#fTipo').onchange = e => { f.tipo = e.target.value; aggiorna(); };
    $('#fConto').onchange = e => { f.conto = e.target.value; aggiorna(); };
    $('#fCat').onchange = e => { f.categoria = e.target.value; aggiorna(); };
    $('#fMese').onchange = e => { f.mese = e.target.value; aggiorna(); };
    $('#fDoc').onclick = e => { f.senzaDoc = !f.senzaDoc; e.currentTarget.setAttribute('aria-pressed', String(f.senzaDoc)); aggiorna(); };
    $('#fSenzaCat').onclick = e => { f.senzaCat = !f.senzaCat; e.currentTarget.setAttribute('aria-pressed', String(f.senzaCat)); aggiorna(); };
    $('#fSenzaBanca').onclick = e => { f.senzaBanca = !f.senzaBanca; e.currentTarget.setAttribute('aria-pressed', String(f.senzaBanca)); aggiorna(); };
    el.querySelectorAll('[data-via]').forEach(b => b.onclick = () => { const s = b.previousElementSibling; f[b.dataset.via] = s.value = ''; aggiorna(); s.focus(); });
    if (f.voce) {
      $('#fVoce').innerHTML = `<button type="button" class="chip voce" title="Togli questo filtro">Voce ${esc(f.voce)}</button>`;
      $('#fVoce').onclick = () => { f.voce = ''; ctx.ridisegna(); };
    }
    if (f.origine) {
      $('#fOrigine').innerHTML = `<button type="button" class="chip voce" title="Togli questo filtro">Da ${esc(ORIGINI[f.origine] || f.origine)}</button>`;
      $('#fOrigine').onclick = () => { f.origine = ''; ctx.ridisegna(); };
    }
    el.querySelectorAll('.colonne [data-ord]').forEach(b => {
      if (b.dataset.ord === ord) b.setAttribute('aria-sort', verso > 0 ? 'ascending' : 'descending');
      b.onclick = () => {
        if (ord === b.dataset.ord) verso = -verso; else { ord = b.dataset.ord; verso = ord === 'data' || ord === 'importo' ? -1 : 1; }
        ctx.ridisegna();
      };
    });
    $('#scorri').onscroll = () => disegnaRighe(el, ctx, false);
    $('#finestraRighe').onclick = e => {
      const r = e.target.closest('.riga, .pt-perche'); if (!r) return;
      const gia = perche?.bottone === r;
      chiudiPerche();
      const m = db.movimenti.find(x => x.id === r.dataset.id);
      if (!m || gia) return;
      if (r.classList.contains('riga')) apri(ctx, m);
      else apriPerche(el, r, motivi(m, Object.fromEntries(db.categorie.map(c => [c.id, c]))));
    };
    if (ridimensiona) window.removeEventListener('resize', ridimensiona);
    const suResize = () => {
      if (ridimensiona !== suResize || !el.querySelector('#finestraRighe')) { window.removeEventListener('resize', suResize); if (ridimensiona === suResize) ridimensiona = null; return; }
      disegnaRighe(el, ctx, true);
    };
    ridimensiona = suResize;
    window.addEventListener('resize', suResize);
    aggiorna();
  }
};

function calcola(ctx) {
  const { db, anno } = ctx;
  const cat = Object.fromEntries(db.categorie.map(c => [c.id, c]));
  const q = f.q.trim().toLowerCase();
  const liberi = f.senzaBanca ? daAssociare(db) : null;
  const tutti = !liberi ? contabili(db) : contabili(db).filter(m => liberi.has(m.id)).sort((a, b) => (b.attesa ? 1 : 0) - (a.attesa ? 1 : 0)).flatMap(m => {
    const pieno = Math.round(m.importo * 100), c = Math.min(pieno, liberi.get(m.id));
    liberi.set(m.id, liberi.get(m.id) - c);
    return c <= 0 ? [] : c < pieno ? [{ ...m, importo: c / 100, parteDi: m.importo }] : [m];
  });
  righe = tutti.filter(m => {
    if (!giorno(m).startsWith(String(anno))) return false;
    if (f.tipo && latoDi(m, cat) !== f.tipo) return false;
    if (f.conto && m.conto !== f.conto && m.contoDest !== f.conto) return false;
    if (f.categoria && m.categoria !== f.categoria) return false;
    if (f.mese && giorno(m).slice(5, 7) !== f.mese) return false;
    if (f.senzaDoc && !senzaDocumento(m, cat)) return false;
    if (f.senzaCat && !fuoriBilancio(m, cat)) return false;
    if (f.voce && (cat[m.categoria]?.voce !== f.voce)) return false;
    if (f.origine && !String(m.id).startsWith(f.origine + '-')) return false;
    if (q && !(`${m.descrizione} ${m.documento} ${m.nota} ${cat[m.categoria]?.nome || ''}`.toLowerCase().includes(q))) return false;
    return true;
  });
  const chiave = {
    data: giorno, importo: m => valore(m), descrizione: m => String(m.descrizione || '').toLowerCase(),
    categoria: m => (cat[m.categoria]?.nome || '').toLowerCase()
  }[ord];
  const confronta = (x, y) => x < y ? -1 : x > y ? 1 : 0;
  righe.sort((a, b) => confronta(chiave(a), chiave(b)) * verso || (ord === 'data' ? 0 : confronta(giorno(b), giorno(a))));
}

function disegnaTotali(el, db) {
  const cat = Object.fromEntries(db.categorie.map(c => [c.id, c]));
  let e = 0, u = 0, g = 0, nG = 0;
  for (const m of righe) {
    const lato = latoDi(m, cat), v = lato === m.tipo ? m.importo : -m.importo;
    if (lato === 'E') e += v;
    else if (lato === 'U') u += v;
    else if (m.tipo === 'G' && f.conto && m.conto !== m.contoDest) { nG++; g += m.contoDest === f.conto ? m.importo : -m.importo; }
  }
  el.querySelector('#totali').innerHTML =
    `${fila([[righe.length === 1 ? 'Movimento' : 'Movimenti', righe.length], ['Entrate', euro(e), '', 'pf-e'], ['Uscite', euro(u), '', 'pf-u'], ['Differenza', euro(e - u), '', 'pf-a']])}
     ${nG ? `<p class="pf-sotto" title="Entrate meno uscite, più i giroconti da e verso questo conto">Giroconti <b class="num">${euro(g)}</b> · Variazione del conto <b class="num">${euro(e - u + g)}</b></p>` : ''}`;
}

function disegnaRighe(el, ctx, daCapo) {
  chiudiPerche();
  const sc = el.querySelector('#scorri'); if (!sc) return;
  const rh = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--rh')) || 50;
  el.querySelector('#spazio').style.height = righe.length * rh + 'px';
  if (daCapo && sc.scrollTop > righe.length * rh) sc.scrollTop = 0;
  const da = Math.max(0, Math.floor(sc.scrollTop / rh) - 8);
  const a = Math.min(righe.length, Math.ceil((sc.scrollTop + sc.clientHeight) / rh) + 8);
  const cat = Object.fromEntries(ctx.db.categorie.map(c => [c.id, c.nome]));
  const catInt = Object.fromEntries(ctx.db.categorie.map(c => [c.id, c]));
  const conto = Object.fromEntries(ctx.db.conti.map(c => [c.id, c.nome]));
  const fr = el.querySelector('#finestraRighe');
  fr.style.transform = `translateY(${da * rh}px)`;
  if (!righe.length) { fr.innerHTML = '<div class="vuoto">Nessun movimento con questi filtri.</div>'; return; }
  let html = '';
  for (let i = da; i < a; i++) {
    const m = righe[i];
    const avvisi = motivi(m, catInt);
    const nomeCat = m.tipo === 'G' ? 'Giroconto' : (cat[m.categoria] || 'Senza categoria');
    const nomeConto = m.tipo === 'G' ? `${conto[m.conto] || ''} → ${conto[m.contoDest] || ''}` : (conto[m.conto] || '');
    const imp = m.tipo === 'G' ? '↔ ' + euro(m.importo) : euro(valore(m));
    html += `<button type="button" class="riga" data-id="${esc(m.id)}">
      <span class="dt num">${esc(dataIt(giorno(m)))}</span>
      <span class="ds"><b>${esc(titoloMovimento(m))}</b><small class="mobile">${esc(dataIt(giorno(m)))} · ${m.parteDi ? `parte di ${euro(m.parteDi)}` : esc(nomeCat)}</small>${m.parteDi ? `<small class="dt">parte di ${euro(m.parteDi)}</small>` : m.pagato ? `<small class="dt">${m.attesa ? 'non ancora in banca' : `${m.tipo === 'U' ? 'scritta' : 'pagato'} il ${dataIt(m.pagato)}`}</small>` : m.documento ? `<small class="dt">${esc(m.documento)}</small>` : ''}</span>
      <span class="ct">${esc(nomeCat)}</span>
      <span class="cn ct">${esc(nomeConto)}</span>
      <span class="imp num ${m.tipo === 'E' ? 'e' : m.tipo === 'U' ? 'u' : ''}">${imp}</span>
      <span class="pt ${avvisi.length ? 'warn' : ''}"></span>
    </button>${avvisi.length ? `<button type="button" class="pt-perche" data-id="${esc(m.id)}" style="top:${(i - da) * rh}px" aria-expanded="false" aria-label="${esc(`Perché il pallino: ${avvisi.flat().filter(Boolean).join(' ')}`)}"></button>` : ''}`;
  }
  const attivo = fr.contains(document.activeElement) ? document.activeElement : null;
  fr.innerHTML = html;
  if (attivo) fr.querySelector(`.${attivo.classList[0]}[data-id="${CSS.escape(attivo.dataset.id)}"]`)?.focus({ preventScroll: true });
}

export function apriMovimento(ctx, id) {
  const m = ctx.db.movimenti.find(x => x.id === id && !x.eliminato);
  if (m) apri(ctx, m); else ctx.avviso('Questo movimento non c\'è più.');
}

function apri(ctx, m) {
  const { db } = ctx;
  const o = origine(db, m);
  const dest = paginaDi(db, m);
  if (dest || !ctx.puo('modifica', m) || (o && o.soloLettura)) leggi(ctx, m, dest);
  else modifica(ctx, m, o);
}

function leggi(ctx, m, dest) {
  const { db } = ctx;
  const g = m.tipo === 'G';
  const cat = db.categorie.find(c => c.id === m.categoria);
  const conto = id => db.conti.find(c => c.id === id)?.nome || '';
  const doc = m.documento || m.allegato
    ? `${esc(m.documento || 'Allegato')}${m.allegato ? ` · <button type="button" class="link" data-allegato="${esc(m.allegato)}" data-titolo="${esc(m.descrizione || 'Documento')}">apri</button>` : ''}`
    : m.tipo === 'U' && cat?.tipo !== 'E' ? '<span class="pillola warn">manca</span>' : '';
  const righe = [
    ['Data', esc(dataIt(giorno(m)))],
    ['Importo', `<b class="num ${m.tipo === 'E' ? 'e' : m.tipo === 'U' ? 'u' : ''}">${g ? '↔ ' + euro(m.importo) : euro(valore(m))}</b>`],
    ['Categoria', g ? 'Giroconto' : esc(cat?.nome || 'Senza categoria')],
    ['Conto', esc(g ? `${conto(m.conto)} → ${conto(m.contoDest)}` : conto(m.conto))],
    ['Bilancio', g ? 'Non entra' : cat?.voce ? `${esc(cat.voce)} · ${esc(nomeVoce(cat.voce))}` : '<span class="pillola warn">fuori</span>'],
    doc ? ['Documento', doc] : null
  ].filter(Boolean);

  ctx.apriFinestra(`
    <div class="modulo">
      <h2>${esc(titoloMovimento(m) || 'Movimento')}</h2>
      <ul class="elenco">${righe.map(([t, v]) => `<li><span class="muto">${t}</span><span>${v}</span></li>`).join('')}</ul>
      ${String(m.nota || '').replace(/\s*\[ricevuti [^\]]+\]/, '').trim() ? `<div class="voce-info">${esc(String(m.nota).replace(/\s*\[ricevuti [^\]]+\]/, '').trim())}</div>` : ''}
      <div class="meta">Inserito da ${esc(m.inseritoDa || '?')}${m.modificatoDa ? ` · ultima modifica di ${esc(m.modificatoDa)}` : ''}</div>
      <div class="riga-bottoni">
        <span></span>
        <span class="riga-bottoni"><button type="button" class="b" id="mChiudi">Chiudi</button>${dest ? `<button type="button" class="b b-pri" id="mApri">Apri in ${esc(PAGINE[dest] || dest)}</button>` : ''}</span>
      </div>
    </div>`, fin => {
    fin.querySelector('#mChiudi').onclick = ctx.chiudiFinestra;
    const a = fin.querySelector('#mApri');
    if (a) { a.onclick = () => { ctx.chiudiFinestra(); if (dest === 'sede') { apriRegistrazione(ctx, '', m.data); return; } ctx.vai(dest, dest === 'cassa' ? { sposta: m.id } : dest === 'banca' ? { riga: (origine(db, m) || {}).riga } : ['spese', 'contributi'].includes(dest) ? { apri: m.id } : null); }; setTimeout(() => a.focus(), 30); }
  });
}

function modifica(ctx, m, o) {
  const { db } = ctx;
  const mov = { ...m };
  const fissi = !!(o && o.fissi);
  const fis = fissi ? 'disabled' : '';
  const eliminabile = ctx.puo('elimina') && !(o && o.eliminabile === false);
  const opzConti = sel => db.conti.map(c => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.nome)}</option>`).join('');

  ctx.apriFinestra(`
    <form class="modulo" id="modMov" novalidate>
      <h2>Modifica movimento</h2>
      <div class="spiega">Questo movimento non ha una pagina sua: lo correggi qui.</div>
      ${o ? `<div class="voce-info">${o.testo} <button type="button" class="link" id="mVai">Apri ${esc(o.nome)}</button></div>` : ''}
      <div class="seg" role="group" aria-label="Tipo">
        <button type="button" data-t="E" ${fis}>Entrata</button><button type="button" data-t="U" ${fis}>Uscita</button><button type="button" data-t="G" ${fis}>Giroconto</button>
      </div>
      <div class="due">
        <label class="campo">Data<input type="date" id="mData" value="${esc(mov.data)}" ${fis} required></label>
        <label class="campo">Importo in euro<input type="text" inputmode="decimal" id="mImp" value="${mov.importo === '' ? '' : esc(String(mov.importo).replace('.', ','))}" placeholder="0,00" ${fis} required></label>
      </div>
      <label class="campo">Descrizione<input type="text" id="mDes" value="${esc(mov.descrizione)}" required maxlength="200"></label>
      <div class="due">
        <label class="campo" id="lCat">Categoria<select id="mCat"></select></label>
        <label class="campo"><span id="lConto">Conto</span><select id="mConto" ${fis}>${opzConti(mov.conto)}</select></label>
      </div>
      <label class="campo" id="lDest" hidden>Verso il conto<select id="mDest" ${fis}>${opzConti(mov.contoDest || 'banca')}</select></label>
      <div class="ca-conte" id="mConte" hidden></div>
      <div class="voce-info" id="mVoce"></div>
      <label class="campo">Documento (n. fattura o scontrino)<input type="text" id="mDoc" value="${esc(mov.documento)}" placeholder="Es. Fattura 12/2026" maxlength="120"></label>
      <label class="campo">Nota<textarea id="mNota" rows="2" maxlength="500">${esc(mov.nota)}</textarea></label>
      <div class="meta">Inserito da ${esc(m.inseritoDa || '?')}${m.modificatoDa ? ` · ultima modifica di ${esc(m.modificatoDa)}` : ''}</div>
      <div class="err" id="mErr" role="alert"></div>
      <div class="riga-bottoni">
        <span>${eliminabile ? '<button type="button" class="b b-peri" id="mElimina">Elimina</button>' : ''}</span>
        <span class="riga-bottoni"><button type="button" class="b" id="mAnnulla">Annulla</button>
        <button type="submit" class="b b-pri">Salva</button></span>
      </div>
    </form>`, fin => {
    const $ = s => fin.querySelector(s);
    let tipo = mov.tipo;
    const pd = fissi ? null : primaODopo(ctx, $('#mConte'), m, () => ({ tipo, data: $('#mData').value, conto: $('#mConto').value, contoDest: $('#mDest').value, importo: leggiImporto($('#mImp').value) || 0 }));
    if (pd) $('#modMov').addEventListener('input', () => pd.disegna());
    const aggiornaTipo = () => {
      if (pd) pd.disegna();
      fin.querySelectorAll('[data-t]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.t === tipo)));
      const g = tipo === 'G';
      $('#lCat').hidden = g; $('#lDest').hidden = !g;
      $('#lConto').textContent = g ? 'Dal conto' : 'Conto';
      const sel = $('#mCat').value || mov.categoria;
      $('#mCat').innerHTML = '<option value="">– scegli –</option>' + db.categorie
        .filter(c => (c.tipo === tipo && c.attiva !== false) || (c.id === mov.categoria && (c.tipo === tipo || tipo === mov.tipo)))
        .sort((a, b) => a.nome.localeCompare(b.nome))
        .map(c => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.nome)}</option>`).join('');
      aggiornaVoce();
    };
    const aggiornaVoce = () => {
      if (tipo === 'G') { $('#mVoce').textContent = 'Giroconto tra conti della Sezione: non entra nel bilancio.'; return; }
      const c = db.categorie.find(x => x.id === $('#mCat').value);
      $('#mVoce').innerHTML = !c ? 'Senza categoria il movimento resta fuori dal bilancio.'
        : !c.voce ? 'Questa categoria non ha una voce di bilancio: il movimento resta fuori dal bilancio. Si sistema in Amministrazione.'
        : `Nel bilancio finisce in <b>${esc(c.voce)}</b> · ${esc(nomeVoce(c.voce))}`;
    };
    fin.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tipo = b.dataset.t; aggiornaTipo(); });
    $('#mCat').onchange = aggiornaVoce;
    $('#mAnnulla').onclick = ctx.chiudiFinestra;
    const vai = $('#mVai');
    if (vai) vai.onclick = () => { ctx.chiudiFinestra(); ctx.vai(o.pagina); };
    aggiornaTipo();
    setTimeout(() => $('#mDes').focus(), 30);

    const el = $('#mElimina');
    if (el) el.onclick = () => {
      if (el.dataset.conferma !== '1') {
        el.dataset.conferma = '1'; el.textContent = 'Conferma eliminazione';
        const legati = (db.contributi || []).filter(c => !c.eliminato && (c.movimento === m.id || String(c.spese || '').split(',').includes(m.id)));
        if (legati.length) $('#mErr').textContent = `Attenzione: è collegato a ${legati.length === 1 ? 'un contributo' : legati.length + ' contributi'} in Contributi (${legati.map(c => c.da || 'senza nome').join(', ')}). Se lo elimini, controlla poi quella pagina.`;
        return;
      }
      elimina('movimenti', m.id, ctx.utente.nome, `${m.descrizione} ${euro(m.importo)}`).catch(e => ctx.avviso('Errore: ' + e.message));
      aggiornaDifferenze(ctx, m);
      ctx.chiudiFinestra(); ctx.avviso('Movimento eliminato (resta nel registro modifiche).'); ctx.ridisegna();
    };

    $('#modMov').onsubmit = e => {
      e.preventDefault();
      if (fissi) tipo = mov.tipo;
      const importo = fissi ? Number(mov.importo) : leggiImporto($('#mImp').value);
      const descr = $('#mDes').value.trim();
      const data = fissi ? mov.data : $('#mData').value;
      const conto = fissi ? mov.conto : $('#mConto').value;
      const contoDest = fissi ? mov.contoDest : tipo === 'G' ? $('#mDest').value : '';
      const err = !data ? 'Inserisci la data.' : !(importo > 0) ? 'Inserisci un importo maggiore di zero (es. 25,50).' : !descr ? 'Inserisci una descrizione.'
        : !fissi && tipo === 'G' && conto === contoDest ? 'Il giroconto deve andare tra due conti diversi.' : '';
      if (err) { $('#mErr').textContent = err; return; }
      const rec = {
        ...mov, tipo, data, importo, descrizione: descr,
        categoria: tipo === 'G' ? '' : $('#mCat').value,
        conto, contoDest,
        documento: $('#mDoc').value.trim(), nota: $('#mNota').value.trim(), eliminato: false,
        modificatoDa: ctx.utente.nome, modificatoIl: new Date().toISOString()
      };
      if (pd) pd.salva(rec.id);
      salva('movimenti', rec, ctx.utente.nome, `${descr} ${euro(importo)}`).catch(er => ctx.avviso('Salvataggio non riuscito: ' + er.message));
      aggiornaDifferenze(ctx, mov, rec);
      ctx.chiudiFinestra();
      ctx.avviso(data.startsWith(String(ctx.anno)) ? 'Modifica salvata.' : `Salvato nell'esercizio ${data.slice(0, 4)}.`);
      ctx.disegnaAnni?.();
      ctx.ridisegna();
    };
  });
}
