import { salva, elimina } from '../dati.js';
import {
  euro, esc, dataIt, nuovoId, leggiImporto, MESI, saldi, listinoSede, sedeAttive,
  leggiEstratto, improntaBanca, contoBanca, collegatiDi, effettoSuBanca, statoBanca, regolaPer, movimentoBanca, dataPos, POS_TRANSITO
} from '../modello.js';

let f = { stato: 'da', mese: '', q: '' };
const segno = n => (n > 0 ? '+' : n < 0 ? '−' : '') + euro(Math.abs(n));
const giorni = (a, b) => Math.round((new Date(a + 'T12:00') - new Date(b + 'T12:00')) / 864e5);

function chiavi(elenco) {
  const visti = {};
  return elenco.map(r => { const k = improntaBanca(r); visti[k] = (visti[k] || 0) + 1; return k + '#' + visti[k]; });
}

function prossimoN(db, r) {
  let n = 1;
  while (db.movimenti.some(m => m.id === `bnk-${r.id}-${n}`)) n++;
  return n;
}

function collega(ctx, r, m, nuovo) {
  const chi = ctx.utente.nome, ora = new Date().toISOString();
  if (nuovo) salva('movimenti', { ...m, inseritoDa: chi, inseritoIl: ora }, chi, `${m.descrizione} ${euro(m.importo)}`);
  const agg = { ...r, collegati: [...collegatiDi(r), m.id].join(' '), modificatoDa: chi, modificatoIl: ora };
  salva('banca', agg, chi, `Estratto ${dataIt(r.data)} ${euro(r.importo)}: ${nuovo ? 'aggiunta' : 'abbinata'} ${m.descrizione}`);
  return agg;
}

function applicaRegole(ctx, righe) {
  const { db } = ctx;
  const perId = Object.fromEntries(db.movimenti.map(m => [m.id, m]));
  let n = 0;
  for (const r of righe) {
    const st = statoBanca(db, r, perId);
    if (st.fatto || st.mov.length) continue;
    const g = regolaPer(db, r);
    if (!g) continue;
    collega(ctx, r, movimentoBanca(db, r, prossimoN(db, r), { categoria: g.categoria, conto: g.conto }), true);
    n++;
  }
  return n;
}

export default {
  id: 'banca',
  titolo: 'Banca',
  piena: false,
  disegna(el, ctx, azioni) { disegna(el, ctx, azioni); }
};

function disegna(el, ctx, azioni) {
  const { db } = ctx;
  const banca = contoBanca(db);
  const perId = Object.fromEntries(db.movimenti.map(m => [m.id, m]));
  const anno = String(ctx.anno);
  const tutte = db.banca.filter(r => !r.eliminato && r.data.startsWith(anno)).sort((a, b) => b.data.localeCompare(a.data) || String(b.id).localeCompare(String(a.id)));
  const info = new Map(tutte.map(r => { const st = statoBanca(db, r, perId); return [r, { ...st, regola: !st.fatto && !st.mov.length ? regolaPer(db, r) : null }]; }));
  const daFare = tutte.filter(r => !info.get(r).fatto);
  const conRegola = daFare.filter(r => info.get(r).regola);
  const entrate = tutte.reduce((t, r) => t + (r.importo > 0 ? r.importo : 0), 0);
  const uscite = tutte.reduce((t, r) => t + (r.importo < 0 ? -r.importo : 0), 0);
  const transito = db.conti.find(c => c.id === POS_TRANSITO);
  const saldoPos = transito ? Math.round((saldi(db)[POS_TRANSITO] || 0) * 100) / 100 || 0 : 0;
  const nomeCat = Object.fromEntries(db.categorie.map(c => [c.id, c.nome]));
  const nomeConto = Object.fromEntries(db.conti.map(c => [c.id, c.nome]));

  azioni.innerHTML = `${conRegola.length ? `<button class="b" id="regole" type="button">Applica regole (${conRegola.length})</button>` : ''}<button class="b b-pri" id="incolla" type="button">+ Incolla estratto</button>`;
  azioni.querySelector('#incolla').onclick = () => apriIncolla(ctx);
  const br = azioni.querySelector('#regole');
  if (br) br.onclick = () => { const n = applicaRegole(ctx, conRegola); ctx.avviso(`${n} ${n === 1 ? 'riga sistemata' : 'righe sistemate'} con le regole.`); ctx.ridisegna(); };

  const q = f.q.trim().toLowerCase();
  const visibili = tutte.filter(r => {
    const s = info.get(r);
    if (f.stato === 'da' && s.fatto) return false;
    if (f.stato === 'fatti' && !s.fatto) return false;
    if (f.mese && r.data.slice(5, 7) !== f.mese) return false;
    if (q && !`${r.descrizione} ${r.causale} ${String(Math.abs(r.importo)).replace('.', ',')}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const spiegaRiga = (r, s) => {
    if (s.mov.length) return s.mov.map(m => m.tipo === 'G' ? `Giroconto ${esc(nomeConto[m.tipo === 'G' && m.contoDest === banca ? m.conto : m.contoDest] || '')}` : esc(nomeCat[m.categoria] || 'senza categoria')).filter((x, i, a) => a.indexOf(x) === i).join(' · ');
    if (s.regola) return `Regola: ${esc(s.regola.conto ? 'giroconto da ' + (nomeConto[s.regola.conto] || '') : nomeCat[s.regola.categoria] || '')}`;
    return '';
  };

  el.innerHTML = `<div class="griglia" style="gap:16px">
    ${!banca ? '<div class="spiega warn">Manca un conto di tipo "Banca": crealo in Amministrazione › Conti e casse.</div>' : ''}
    <div class="griglia g4">
      <div class="carta cifra"><span class="et">Righe dell'estratto ${anno}</span><span class="val num">${tutte.length}</span><span class="nota"><span class="e">+${euro(entrate)}</span> · <span class="u">−${euro(uscite)}</span></span></div>
      <div class="carta cifra"><span class="et">Da sistemare</span><span class="val num ${daFare.length ? 'u' : 'e'}">${daFare.length}</span><span class="nota">${conRegola.length ? `${conRegola.length} si sistemano con le regole` : daFare.length ? 'da ripartire a mano' : 'tutto a posto'}</span></div>
      <div class="carta cifra"><span class="et">Sistemate</span><span class="val num">${tutte.length ? Math.round((tutte.length - daFare.length) / tutte.length * 100) : 0}%</span><span class="nota">${tutte.length - daFare.length} su ${tutte.length}</span></div>
      <div class="carta cifra"><span class="et">POS da accreditare</span><span class="val num">${transito ? euro(saldoPos) : '–'}</span><span class="nota">${transito ? 'incassati in sede o palestra, non ancora in banca' : 'conto di passaggio non attivo'}</span></div>
    </div>
    ${tutte.length || db.banca.some(r => !r.eliminato) ? `
    <div class="filtri" style="margin:0">
      <div class="seg" role="group" aria-label="Stato">
        <button type="button" data-stato="da" aria-pressed="${f.stato === 'da'}">Da sistemare</button><button type="button" data-stato="fatti" aria-pressed="${f.stato === 'fatti'}">Sistemate</button><button type="button" data-stato="" aria-pressed="${!f.stato}">Tutte</button>
      </div>
      <select id="fMese" aria-label="Mese"><option value="">Tutto l'anno</option>${MESI.map((m, i) => `<option value="${String(i + 1).padStart(2, '0')}"${f.mese === String(i + 1).padStart(2, '0') ? ' selected' : ''}>${m}</option>`).join('')}</select>
      <input type="search" id="fQ" placeholder="Cerca descrizione, causale, importo…" value="${esc(f.q)}" aria-label="Cerca">
    </div>
    <div class="carta" style="padding:4px 0">
      ${visibili.length ? `<div class="bk-elenco">${visibili.map(r => { const s = info.get(r); return `<button type="button" class="bk-riga" data-id="${esc(r.id)}">
          <span class="bk-data num">${dataIt(r.data)}<small>caus. ${esc(r.causale || '–')}</small></span>
          <span class="bk-des"><b>${esc(r.descrizione || '(senza descrizione)')}</b><small>${spiegaRiga(r, s)}</small></span>
          <span class="bk-imp num ${r.importo > 0 ? 'e' : 'u'}">${segno(r.importo)}</span>
          <span class="bk-stato">${s.fatto ? '<span class="pillola ok">sistemata</span>' : s.regola ? '<span class="pillola">regola pronta</span>' : `<span class="pillola warn">${s.mov.length ? 'resto ' + euro(Math.abs(s.residuo)) : 'da sistemare'}</span>`}</span>
        </button>`; }).join('')}</div>` : `<div class="vuoto">${f.stato === 'da' ? `Nessuna riga da sistemare${f.mese || q ? ' con questi filtri' : ` nel ${anno}`}.` : 'Nessuna riga con questi filtri.'}</div>`}
    </div>` : `<div class="carta vuoto-grande">
      <h2>Incolla le righe dell'estratto conto</h2>
      <p class="muto">Dal file che arriva per mail, seleziona le colonne da <b>Data contabile</b> a <b>Descrizione</b> (B–G nel brogliaccio), copia e incolla qui.
      Il gestionale riconosce le righe già caricate, sistema da solo commissioni e incassi POS, e per il resto ti aiuta a ripartire ogni importo.</p>
      <button class="b b-pri" type="button" id="incolla2">+ Incolla estratto</button>
    </div>`}
  </div>`;

  const $ = s => el.querySelector(s);
  el.querySelectorAll('[data-stato]').forEach(b => b.onclick = () => { f.stato = b.dataset.stato; disegna(el, ctx, azioni); });
  const m = $('#fMese'); if (m) m.onchange = () => { f.mese = m.value; disegna(el, ctx, azioni); };
  const fq = $('#fQ');
  if (fq) fq.oninput = () => { f.q = fq.value; const pos = fq.selectionStart; disegna(el, ctx, azioni); const n = el.querySelector('#fQ'); n.focus(); n.setSelectionRange(pos, pos); };
  const i2 = $('#incolla2'); if (i2) i2.onclick = () => apriIncolla(ctx);
  el.querySelectorAll('.bk-riga').forEach(b => b.onclick = () => apriRiga(ctx, b.dataset.id));
}

function apriIncolla(ctx) {
  const { db } = ctx;
  let letto = { righe: [], scartate: [] }, nuove = [], doppie = 0;
  ctx.apriFinestra(`<div class="modulo bk-incolla">
      <h2>Incolla l'estratto conto</h2>
      <p class="muto" style="margin:0">Copia dal file le colonne da <b>Data contabile</b> a <b>Descrizione</b> e incollale qui. Va bene anche con la riga dei titoli o con colonne in più a sinistra.</p>
      <textarea id="testo" rows="8" spellcheck="false" placeholder="31/12/2025	31/12/2025	45,00	EUR	480	bonif. vs. favore - …"></textarea>
      <div id="anteprima"></div>
      <div class="riga-bottoni"><button type="button" class="b" id="annulla">Annulla</button><button type="button" class="b b-pri" id="aggiungi" disabled>Aggiungi</button></div>
    </div>`, fin => {
    const $ = s => fin.querySelector(s);
    const esistenti = new Set(chiavi(db.banca.filter(r => !r.eliminato)));
    const aggiorna = () => {
      letto = leggiEstratto($('#testo').value);
      const k = chiavi(letto.righe);
      nuove = letto.righe.filter((r, i) => !esistenti.has(k[i]));
      doppie = letto.righe.length - nuove.length;
      const date = letto.righe.map(r => r.data).sort();
      $('#anteprima').innerHTML = !letto.righe.length ? (letto.scartate.length ? `<div class="spiega warn">Non riconosco nessuna riga. Controlla di aver copiato anche le colonne con le date e l'importo.</div>` : '') : `
        <div class="spiega">Riconosciute <b>${letto.righe.length}</b> righe dal ${dataIt(date[0])} al ${dataIt(date[date.length - 1])}${!nuove.length ? ': sono <b>tutte già caricate</b>' : doppie ? `: <b>${doppie}</b> già caricate, si aggiungono le altre <b>${nuove.length}</b>` : ''}.${letto.scartate.length ? ` ${letto.scartate.length} ${letto.scartate.length === 1 ? 'riga non riconosciuta' : 'righe non riconosciute'}.` : ''}</div>
        ${nuove.length ? `<div class="bk-prev"><table class="tab-dati">${nuove.slice(0, 6).map(r => `<tr><td class="num">${dataIt(r.data)}</td><td>${esc(r.causale)}</td><td>${esc(r.descrizione.slice(0, 48))}</td><td class="num ${r.importo > 0 ? 'e' : 'u'}">${segno(r.importo)}</td></tr>`).join('')}</table>${nuove.length > 6 ? `<p class="muto" style="margin:6px 0 0">… e altre ${nuove.length - 6}</p>` : ''}</div>` : ''}`;
      $('#aggiungi').disabled = !nuove.length;
      $('#aggiungi').textContent = nuove.length ? `Aggiungi ${nuove.length} ${nuove.length === 1 ? 'riga' : 'righe'}` : 'Aggiungi';
    };
    $('#testo').oninput = aggiorna;
    $('#annulla').onclick = ctx.chiudiFinestra;
    setTimeout(() => $('#testo').focus(), 30);
    $('#aggiungi').onclick = () => {
      const chi = ctx.utente.nome, ora = new Date().toISOString();
      const salvate = nuove.map(r => {
        const rec = { id: nuovoId('b'), ...r, impronta: improntaBanca(r), collegati: '', nota: '', inseritoDa: chi, inseritoIl: ora, modificatoDa: '', modificatoIl: '', eliminato: false };
        salva('banca', rec, chi, `Estratto ${dataIt(r.data)} ${euro(r.importo)} ${r.descrizione.slice(0, 40)}`);
        return rec;
      });
      const n = applicaRegole(ctx, salvate);
      ctx.chiudiFinestra();
      const anni = [...new Set(salvate.map(r => Number(r.data.slice(0, 4))))];
      if (anni.length === 1 && anni[0] !== ctx.anno) { ctx.anno = anni[0]; sessionStorage.setItem('anno', ctx.anno); }
      ctx.disegnaAnni?.();
      ctx.avviso(`${salvate.length === 1 ? '1 riga aggiunta' : salvate.length + ' righe aggiunte'}${n ? `, ${n === 1 ? 'sistemata' : n + ' sistemate'} da sola con le regole`.replace('da sola', n === 1 ? 'da sola' : 'da sole') : ''}.`);
      f.stato = 'da';
      ctx.ridisegna();
    };
  });
}

function apriRiga(ctx, id) {
  const { db } = ctx;
  const r0 = db.banca.find(x => x.id === id);
  let modo = /^(90|92)$/.test(String(r0.causale)) || dataPos(r0) ? 'giro' : 'voce';
  ctx.apriFinestra('<div class="modulo bk-finestra" id="bk"></div>', fin => {
    const box = fin.querySelector('#bk');
    const disegnaF = () => {
      const r = db.banca.find(x => x.id === id);
      const banca = contoBanca(db);
      const perId = Object.fromEntries(db.movimenti.map(m => [m.id, m]));
      const st = statoBanca(db, r, perId);
      const regola = !st.fatto && !st.mov.length ? regolaPer(db, r) : null;
      const verso = st.residuo > 0 || (st.residuo === 0 && r.importo > 0) ? 'E' : 'U';
      const resto = Math.abs(st.residuo);
      const nomeCat = Object.fromEntries(db.categorie.map(c => [c.id, c.nome]));
      const nomeConto = Object.fromEntries(db.conti.map(c => [c.id, c.nome]));
      const usati = new Set(db.banca.filter(x => !x.eliminato).flatMap(collegatiDi));
      const candidati = st.fatto ? [] : db.movimenti.filter(m => {
        if (m.eliminato || usati.has(m.id)) return false;
        const e = effettoSuBanca(m, banca);
        if (!e || Math.sign(e) !== Math.sign(st.residuo) || Math.abs(e) > resto + 0.005) return false;
        const d = giorni(m.data, r.data);
        return d >= -45 && d <= 10;
      }).sort((a, b) => (Math.abs(Math.abs(effettoSuBanca(a, banca)) - resto) < 0.005 ? -1 : 0) - (Math.abs(Math.abs(effettoSuBanca(b, banca)) - resto) < 0.005 ? -1 : 0) || Math.abs(giorni(a.data, r.data)) - Math.abs(giorni(b.data, r.data))).slice(0, 25);
      const dp = dataPos(r), pos = /^(90|92)$/.test(String(r.causale)) || !!dp;
      const sedePos = dp ? sedeAttive(db).filter(x => x.data === dp && x.metodo === 'POS').reduce((t, x) => t + Number(x.importo), 0) : 0;
      const listino = listinoSede(db).filter(v => v.attiva !== false && v.prezzo && v.prezzo <= resto + 0.005);
      const cats = db.categorie.filter(c => c.tipo === verso && c.attiva !== false).sort((a, b) => a.nome.localeCompare(b.nome));
      const altri = db.conti.filter(c => c.id !== banca);
      const descMov = m => m.tipo === 'G' ? `Giroconto ${m.contoDest === banca ? 'da' : 'verso'} ${nomeConto[m.contoDest === banca ? m.conto : m.contoDest] || ''}` : (nomeCat[m.categoria] || 'Senza categoria');

      box.innerHTML = `
        <h2>Riga dell'estratto</h2>
        <div class="bk-testa">
          <div><span class="muto">${dataIt(r.data)} · causale ${esc(r.causale || '–')}</span><b>${esc(r.descrizione)}</b></div>
          <span class="num ${r.importo > 0 ? 'e' : 'u'}">${segno(r.importo)}</span>
        </div>
        ${pos ? `<div class="spiega">${dp ? `Incassi POS del ${dataIt(dp)}. ${sedePos ? `Dalla Serata in sede risultano <b>${euro(sedePos)}</b> col POS${Math.abs(sedePos - r.importo) > 0.005 ? `: la differenza di <b>${euro(Math.abs(r.importo - sedePos))}</b> è probabilmente della palestra` : ', esattamente questa cifra'}.` : 'Nessun incasso POS registrato quella sera in sede: probabilmente è della palestra.'}` : 'Incasso POS.'}
          ${db.conti.some(c => c.id === POS_TRANSITO) ? '' : '<br>Con il conto di passaggio "POS da accreditare" queste righe si sistemano da sole: si attiva in Amministrazione › Regole banca.'}</div>` : ''}
        ${regola ? `<div class="riga-bottoni" style="justify-content:flex-start"><button type="button" class="b b-pri" id="usaRegola">Applica la regola: ${esc(regola.conto ? 'giroconto da ' + (nomeConto[regola.conto] || '') : nomeCat[regola.categoria] || '')}</button></div>` : ''}
        ${st.mov.length ? `<ul class="elenco bk-parti">${st.mov.map(m => `<li><span>${esc(descMov(m))}<br><small class="muto">${esc(m.descrizione)}${String(m.id).startsWith('bnk-') ? '' : ' · già in prima nota'}</small></span><span class="bk-parte"><b class="num">${segno(effettoSuBanca(m, banca))}</b><button type="button" class="link rosso" data-togli="${esc(m.id)}">Togli</button></span></li>`).join('')}</ul>` : ''}
        <div class="bk-resto ${st.fatto ? 'ok' : ''}">${st.fatto ? 'Tutto ripartito: la riga è sistemata.' : `Da ripartire: <b class="num">${euro(resto)}</b> ${verso === 'E' ? 'in entrata' : 'in uscita'}`}</div>
        ${st.fatto ? '' : `
        <div class="seg" role="group" aria-label="Come ripartire">
          <button type="button" data-modo="voce" aria-pressed="${modo === 'voce'}">Nuova voce</button><button type="button" data-modo="giro" aria-pressed="${modo === 'giro'}">Giroconto</button><button type="button" data-modo="abbina" aria-pressed="${modo === 'abbina'}">Già in prima nota${candidati.length ? ` (${candidati.length})` : ''}</button>
        </div>
        ${modo === 'voce' ? `
          ${listino.length && verso === 'E' ? `<div class="sede-voci">${listino.map(v => `<button type="button" class="chip" data-lis="${esc(v.id)}">${esc(v.nome)} <small>${euro(v.prezzo)}</small></button>`).join('')}</div>` : ''}
          <div class="due">
            <label class="campo">Categoria<select id="pCat"><option value="">– scegli –</option>${cats.map(c => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('')}</select></label>
            <label class="campo">Importo<input type="text" inputmode="decimal" id="pImp" value="${String(resto).replace('.', ',')}"></label>
          </div>
          <label class="campo">Descrizione<input type="text" id="pDes" value="${esc(r.descrizione)}" maxlength="200"></label>
          <div class="riga-bottoni"><span></span><button type="button" class="b b-pri" id="pAgg">Aggiungi</button></div>`
        : modo === 'giro' ? `
          <div class="due">
            <label class="campo">${verso === 'E' ? 'Dal conto' : 'Verso il conto'}<select id="gConto">${altri.map(c => `<option value="${esc(c.id)}"${c.id === (pos ? POS_TRANSITO : 'cassa') ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
            <label class="campo">Importo<input type="text" inputmode="decimal" id="gImp" value="${String(resto).replace('.', ',')}"></label>
          </div>
          <p class="muto" style="margin:0">Per i versamenti di contanti e gli incassi POS già registrati in sede o in palestra: spostano soldi tra conti della Sezione, non entrano nel bilancio.</p>
          <div class="riga-bottoni"><span></span><button type="button" class="b b-pri" id="gAgg">Aggiungi giroconto</button></div>`
        : candidati.length ? `<ul class="elenco bk-cand">${candidati.map(m => `<li><label><input type="checkbox" value="${esc(m.id)}"> <span>${dataIt(m.data)} · ${esc(m.descrizione)}<br><small class="muto">${esc(descMov(m))}</small></span></label><b class="num">${segno(effettoSuBanca(m, banca))}</b></li>`).join('')}</ul>
          <div class="riga-bottoni"><span class="muto" id="cSomma"></span><button type="button" class="b b-pri" id="cAgg" disabled>Abbina</button></div>`
        : '<p class="muto">Nessun movimento del conto corrente, già in prima nota e non abbinato, che possa corrispondere.</p>'}`}
        <div class="err" id="pErr" role="alert"></div>
        <div class="riga-bottoni bk-piede">
          <span>${st.mov.length ? '' : '<button type="button" class="b b-peri" id="togliRiga">Elimina la riga</button>'}</span>
          <button type="button" class="b" id="chiudi">Chiudi</button>
        </div>`;

      const $ = s => box.querySelector(s);
      const err = t => { $('#pErr').textContent = t; };
      const leggi = (campo) => { const n = leggiImporto($(campo).value); return Number.isFinite(n) && n > 0 && n <= resto + 0.005 ? n : NaN; };
      const firma = verso === 'E' ? 1 : -1;
      $('#chiudi').onclick = () => { ctx.chiudiFinestra(); ctx.ridisegna(); };
      box.querySelectorAll('[data-modo]').forEach(b => b.onclick = () => { modo = b.dataset.modo; disegnaF(); });
      const ur = $('#usaRegola');
      if (ur) ur.onclick = () => { collega(ctx, r, movimentoBanca(db, r, prossimoN(db, r), { categoria: regola.categoria, conto: regola.conto }), true); disegnaF(); };
      box.querySelectorAll('[data-lis]').forEach(b => b.onclick = () => {
        const v = listino.find(x => x.id === b.dataset.lis);
        $('#pImp').value = String(v.prezzo).replace('.', ',');
        if (v.categoria) $('#pCat').value = v.categoria;
        $('#pDes').value = v.nome;
      });
      const pa = $('#pAgg');
      if (pa) pa.onclick = () => {
        const imp = leggi('#pImp');
        if (!$('#pCat').value) return err('Scegli la categoria.');
        if (!imp) return err(`Scrivi un importo tra 0,01 e ${euro(resto)}.`);
        collega(ctx, r, movimentoBanca(db, r, prossimoN(db, r), { categoria: $('#pCat').value, importo: firma * imp, descrizione: $('#pDes').value.trim() }), true);
        disegnaF();
      };
      const ga = $('#gAgg');
      if (ga) ga.onclick = () => {
        const imp = leggi('#gImp');
        if (!imp) return err(`Scrivi un importo tra 0,01 e ${euro(resto)}.`);
        collega(ctx, r, movimentoBanca(db, r, prossimoN(db, r), { conto: $('#gConto').value, importo: firma * imp }), true);
        disegnaF();
      };
      const caselle = [...box.querySelectorAll('.bk-cand input')];
      const ca = $('#cAgg');
      caselle.forEach(c => c.onchange = () => {
        const tot = caselle.filter(x => x.checked).reduce((t, x) => t + Math.abs(effettoSuBanca(perId[x.value], banca)), 0);
        const ok = tot > 0 && tot <= resto + 0.005;
        ca.disabled = !ok;
        $('#cSomma').textContent = tot ? `Selezionati ${euro(tot)}${tot > resto + 0.005 ? ' · troppo' : ''}` : '';
      });
      if (ca) ca.onclick = () => {
        let rr = r;
        caselle.filter(x => x.checked).forEach(x => { rr = collega(ctx, rr, perId[x.value], false); });
        disegnaF();
      };
      box.querySelectorAll('[data-togli]').forEach(b => b.onclick = () => {
        const mid = b.dataset.togli, chi = ctx.utente.nome, m = perId[mid];
        if (String(mid).startsWith('bnk-')) elimina('movimenti', mid, chi, `${m.descrizione} ${euro(m.importo)} (tolto dalla riga dell'estratto)`);
        salva('banca', { ...r, collegati: collegatiDi(r).filter(x => x !== mid).join(' '), modificatoDa: chi, modificatoIl: new Date().toISOString() }, chi, `Estratto ${dataIt(r.data)}: tolto ${m.descrizione}`);
        disegnaF();
      });
      const tr = $('#togliRiga');
      if (tr) tr.onclick = () => {
        if (tr.dataset.conferma !== '1') { tr.dataset.conferma = '1'; tr.textContent = 'Conferma: elimina la riga'; return; }
        elimina('banca', r.id, ctx.utente.nome, `Estratto ${dataIt(r.data)} ${euro(r.importo)} ${r.descrizione.slice(0, 40)}`);
        ctx.chiudiFinestra(); ctx.avviso('Riga dell\'estratto eliminata.'); ctx.ridisegna();
      };
    };
    disegnaF();
    fin.addEventListener('close', () => ctx.ridisegna(), { once: true });
  });
}
