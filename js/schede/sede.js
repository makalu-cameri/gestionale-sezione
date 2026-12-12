import { salva, elimina } from '../dati.js';
import { euro, esc, dataIt, oggi, nuovoId, leggiImporto, listinoSede, vociSedeTutte, annoTessera, movimentiSede, sedeAttive, METODI_SEDE, CONSEGNA, consegnaDi, consegneCoerenti, nomeCompleto, inizioConti, primaDeiConti } from '../modello.js';

const TOLTO = 'Serata in sede (tolto)';
const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const MESI_L = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const nuova = () => ({ visita: '', nome: '', cognome: '', voci: {}, metodo: 'POS', nota: '', consegna: {} });
const cifra = n => n ? String(n).replace('.', ',') : '';
const tonda = n => Math.round(n * 100) / 100;

let giorno = oggi();
let visto = giorno;
let bozza = nuova();

function seguiOggi() {
  const ora = oggi();
  if (ora === visto || new Date().getHours() < 6) return;
  if (giorno === visto && !bozza.visita) giorno = ora;
  visto = ora;
}

function lungo(d) {
  const x = new Date(d + 'T12:00');
  return `${GIORNI[x.getDay()]} ${x.getDate()} ${MESI_L[x.getMonth()]} ${x.getFullYear()}`;
}
function sposta(d, n) {
  const x = new Date(d + 'T12:00');
  x.setDate(x.getDate() + n);
  return x.toISOString().slice(0, 10);
}
function plausibile(d) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return false;
  const [a, m, g] = d.split('-').map(Number);
  if (a < 2000 || a > 2100) return false;
  const x = new Date(Date.UTC(a, m - 1, g));
  return x.getUTCMonth() === m - 1 && x.getUTCDate() === g;
}

export function confronto(db, data) {
  const voluti = movimentiSede(db, data);
  const esistenti = db.movimenti.filter(m => String(m.id).startsWith(`sed-${data}-`));
  const per = Object.fromEntries(esistenti.map(m => [m.id, m]));
  const nuovi = [], aggiornati = [];
  for (const v of voluti) {
    const m = per[v.id];
    if (!m) nuovi.push(v);
    else if (m.eliminato) aggiornati.push({ m, v });
    else if (Math.abs(Number(m.importo) - v.importo) > 0.004 || m.conto !== v.conto || m.nota !== v.nota) aggiornati.push({ m, v });
  }
  const ids = new Set(voluti.map(v => v.id));
  const obsoleti = esistenti.filter(m => !m.eliminato && !ids.has(m.id));
  return { voluti, nuovi, aggiornati, obsoleti, daFare: nuovi.length + aggiornati.length + obsoleti.length, per };
}

function allinea(ctx, data) {
  const st = confronto(ctx.db, data);
  const chi = ctx.utente.nome, ora = new Date().toISOString();
  for (const v of st.nuovi) salva('movimenti', { ...v, inseritoDa: chi, inseritoIl: ora, eliminato: false }, chi, `${v.descrizione} ${euro(v.importo)}`);
  for (const { m, v } of st.aggiornati) salva('movimenti', { ...m, ...v, eliminato: false, modificatoDa: chi, modificatoIl: ora }, chi, `${v.descrizione}: ${euro(m.importo)} → ${euro(v.importo)}`);
  for (const m of st.obsoleti) salva('movimenti', { ...m, eliminato: true, documento: TOLTO, modificatoDa: chi, modificatoIl: ora }, chi, `${m.descrizione}: tolto`);
  return st.daFare;
}

export default {
  id: 'sede',
  titolo: 'Serata in sede',
  disegna(el, ctx) { disegna(el, ctx); }
};

function disegna(el, ctx) {
  seguiOggi();
  const { db } = ctx;
  const annoListino = annoTessera(giorno);
  const tutte = vociSedeTutte(db);
  const delAnno = listinoSede(db, annoListino);
  const listino = [...delAnno, ...tutte.filter(v => bozza.voci[v.id] && !delAnno.some(x => x.id === v.id))];
  const vociNote = [...listino, ...tutte.filter(v => !listino.some(x => x.id === v.id))];
  const attive = listino.filter(v => v.attiva !== false || bozza.voci[v.id]);
  const delGiorno = sedeAttive(db).filter(r => r.data === giorno);
  const visite = [];
  for (const r of delGiorno) {
    let v = visite.find(x => x.visita === r.visita);
    if (!v) { v = { visita: r.visita, nome: nomeCompleto(r), soloNome: r.nome, cognome: r.cognome || '', metodo: r.metodo, nota: r.nota, righe: [], tot: 0, ora: r.inseritoIl }; visite.push(v); }
    v.righe.push(r); v.tot += Number(r.importo) || 0;
  }
  const perMet = Object.fromEntries(METODI_SEDE.map(m => [m, 0]));
  delGiorno.forEach(r => { perMet[r.metodo] = (perMet[r.metodo] || 0) + (Number(r.importo) || 0); });
  const altriMet = Object.keys(perMet).filter(m => !METODI_SEDE.includes(m) && Math.abs(perMet[m]) > 0.004);
  const spostata = bozza.visita && bozza.data && bozza.data !== giorno;
  const totale = delGiorno.reduce((t, r) => t + (Number(r.importo) || 0), 0);
  const st = confronto(db, giorno);
  const fuori = primaDeiConti(db, giorno);
  const nomiConti = Object.fromEntries(db.conti.map(c => [c.id, c.nome]));
  const nomi = [...new Set(sedeAttive(db).filter(r => r.cognome).map(r => r.nome).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const cognomi = [...new Set(sedeAttive(db).map(r => r.cognome).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const daConsegnare = Object.keys(CONSEGNA).filter(k => listino.some(v => bozza.voci[v.id] && consegnaDi(v) === k));
  const senzaTessera = daConsegnare.includes('tessera') && daConsegnare.includes('bollino') && bozza.consegna.tessera === 'no';
  if (senzaTessera) bozza.consegna.bollino = 'no';
  const pillConsegna = v => Object.keys(CONSEGNA).map(k => {
    const r = consegneCoerenti(v.righe, vociNote).find(x => { const voce = vociNote.find(l => l.id === x.voce); return voce && consegnaDi(voce) === k; });
    if (!r) return '';
    return r.consegnato === 'si' ? `<span class="pillola ok">${CONSEGNA[k].breve} ${k === 'tessera' ? 'consegnata' : 'consegnato'}</span>` : r.consegnato === 'no' ? `<span class="pillola no">${CONSEGNA[k].breve} da consegnare</span>` : '';
  }).join('');
  const totBozza = tonda(Object.values(bozza.voci).reduce((t, x) => t + (leggiImporto(x.importo) || 0), 0));

  const serate = {};
  for (const r of sedeAttive(db)) {
    if (!r.data.startsWith(String(ctx.anno))) continue;
    const s = serate[r.data] || (serate[r.data] = { tot: 0, visite: new Set() });
    s.tot += Number(r.importo) || 0; s.visite.add(r.visita);
  }
  const elencoSerate = Object.entries(serate).sort((a, b) => b[0].localeCompare(a[0]));
  const totAnno = tonda(elencoSerate.reduce((t, [, s]) => t + s.tot, 0));
  const metAnno = {};
  sedeAttive(db).forEach(r => { if (r.data.startsWith(String(ctx.anno))) metAnno[r.metodo] = (metAnno[r.metodo] || 0) + (Number(r.importo) || 0); });
  const tuttePrima = elencoSerate.every(([d]) => primaDeiConti(db, d));
  const elencoMet = [...METODI_SEDE, ...Object.keys(metAnno).filter(m => !METODI_SEDE.includes(m))].filter(m => Math.abs(metAnno[m] || 0) > 0.004);

  const riga = v => {
    const b = bozza.voci[v.id], libera = !v.prezzo;
    return `<div class="sede-riga${libera ? ' libera' : ''}" data-riga="${esc(v.id)}">
      <span>${esc(v.nome)}</span>
      ${libera ? `<input type="text" data-dett="${esc(v.id)}" value="${esc(b.dett || '')}" placeholder="${v.id === 'gita' ? 'Quale gita o rifugio' : 'Descrizione'}" maxlength="80" aria-label="Descrizione ${esc(v.nome)}">` : ''}
      <input type="text" inputmode="decimal" data-imp="${esc(v.id)}" value="${esc(b.importo)}" placeholder="€" aria-label="Importo ${esc(v.nome)}">
    </div>`;
  };

  el.innerHTML = `<div class="griglia" style="gap:16px">
    <div class="sede-giorno">
      <div class="sede-data">
        <button type="button" class="b" data-sposta="-1" aria-label="Giorno prima">‹</button>
        <input type="date" id="giorno" value="${giorno}" aria-label="Data della serata">
        <button type="button" class="b" data-sposta="1" aria-label="Giorno dopo">›</button>
        ${giorno !== oggi() ? '<button type="button" class="link" id="oggi">Torna a oggi</button>' : ''}
      </div>
      <b class="sede-lungo">${lungo(giorno)}</b>
    </div>
    ${fuori ? `<div class="spiega">Prima dell'inizio dei conti (dal ${dataIt(inizioConti(db))}): vale solo per i soci, non entra in cassa né nel bilancio.</div>` : ''}
    <div class="griglia g4 sede-cifre">
      <div class="carta cifra"><span class="et">Incassato nella serata</span><span class="val num e">${euro(totale)}</span><span class="nota">${visite.length ? `${visite.length} ${visite.length === 1 ? 'registrazione' : 'registrazioni'}` : 'ancora nessuno'}</span></div>
      ${METODI_SEDE.map(m => `<div class="carta cifra"><span class="et">${m}</span><span class="val num">${euro(perMet[m])}</span><span class="nota">${fuori ? 'fuori dai conti' : m === 'POS' ? 'da ritrovare nell\'estratto conto' : m === 'Contanti' ? 'in cassa sede' : 'da controllare in banca'}</span></div>`).join('')}
      ${altriMet.map(m => `<div class="carta cifra"><span class="et">${esc(m || 'Metodo non indicato')}</span><span class="val num">${euro(perMet[m])}</span><span class="nota">metodo fuori elenco: correggi la registrazione</span></div>`).join('')}
    </div>
    <div class="sede-corpo">
      <form class="carta modulo" id="fSede" autocomplete="off">
        <h2>${bozza.visita ? 'Modifica registrazione' : 'Chi è passato'}</h2>
        <div class="due">
          <label class="campo">Nome<input type="text" id="sNome" list="sNomi" value="${esc(bozza.nome)}" maxlength="60" autocomplete="off"></label>
          <label class="campo">Cognome<input type="text" id="sCognome" list="sCognomi" value="${esc(bozza.cognome)}" maxlength="60" autocomplete="off"></label>
        </div>
        <datalist id="sNomi">${nomi.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
        <datalist id="sCognomi">${cognomi.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
        ${spostata ? `<div class="spiega warn" style="margin-bottom:10px">Questa registrazione è del ${dataIt(bozza.data)}: salvando passa a ${esc(lungo(giorno))}. Se non vuoi spostarla, torna al ${dataIt(bozza.data)} o premi Annulla.</div>` : ''}
        ${bozza.visita && !bozza.cognome ?'<div class="spiega warn" style="margin-bottom:10px">Registrazione fatta con nome e cognome insieme: separali nei due campi.</div>' : ''}
        <div class="campo"><span>Cosa fa</span>
          <div class="sede-voci">${attive.map(v => `<button type="button" class="chip" data-voce="${esc(v.id)}" aria-pressed="${!!bozza.voci[v.id]}">${esc(v.nome)}${v.prezzo ? ` <small>${euro(v.prezzo)}</small>` : ''}</button>`).join('')}</div>
          <small class="muto">Listino del tesseramento ${annoListino}</small>
        </div>
        ${Object.keys(bozza.voci).length ? `<div class="sede-righe">${listino.filter(v => bozza.voci[v.id]).map(riga).join('')}</div>` : ''}
        ${daConsegnare.map(k => `<div class="campo"><span>${CONSEGNA[k].titolo}</span>
          <div class="seg sino" role="group" aria-label="${CONSEGNA[k].titolo}">${[['si', 'Sì'], ['no', 'No']].map(([val, t]) => `<button type="button" data-cons="${k}" data-val="${val}" aria-pressed="${bozza.consegna[k] === val}"${senzaTessera && k === 'bollino' && val === 'si' ? ' disabled' : ''}>${t}</button>`).join('')}</div>
          ${senzaTessera && k === 'bollino' ? '<small class="muto">Senza tessera non si consegna il bollino.</small>' : ''}
        </div>`).join('')}
        <div class="campo"><span>Come paga</span>
          <div class="seg">${METODI_SEDE.map(m => `<button type="button" data-metodo="${m}" aria-pressed="${bozza.metodo === m}">${m}</button>`).join('')}</div>
        </div>
        <label class="campo">Nota (facoltativa)<input type="text" id="sNota" value="${esc(bozza.nota)}" maxlength="200"></label>
        <div class="err" id="sErr" role="alert"></div>
        <div class="riga-bottoni">
          ${bozza.visita || bozza.nome || bozza.cognome || Object.keys(bozza.voci).length ? '<button type="button" class="link" id="annulla">Annulla</button>' : '<span></span>'}
          <button class="b b-pri" id="registra">${bozza.visita ? 'Salva le modifiche' : 'Registra'}${totBozza ? ` · ${euro(totBozza)}` : ''}</button>
        </div>
      </form>
      <div class="carta">
        <h2>Registrati ${giorno === oggi() ? 'stasera' : 'in questa serata'}</h2>
        ${visite.length ? `<ul class="sede-elenco">${visite.slice().reverse().map(v => `<li${v.visita === bozza.visita ? ' class="in-modifica"' : ''}>
            <div class="sede-chi"><b>${esc(v.nome)}</b><span class="muto">${v.righe.map(r => esc(r.descrizione)).join(' · ')}${v.nota ? ` · <i>${esc(v.nota)}</i>` : ''}</span></div>
            <div class="sede-quanto"><b class="num">${euro(v.tot)}</b><span class="pillola">${esc(v.metodo)}</span>${pillConsegna(v)}</div>
            <div class="sede-azioni"><button type="button" class="link" data-modifica="${esc(v.visita)}">Modifica</button><button type="button" class="link rosso" data-elimina="${esc(v.visita)}">Elimina</button></div>
          </li>`).join('')}</ul>` : `<div class="vuoto">Nessuna registrazione${giorno === oggi() ? ' stasera' : ''}.</div>`}
      </div>
    </div>
    <div class="griglia g2">
      <div class="carta"><h2>Nei movimenti</h2>
        ${st.daFare ? `<div class="spiega warn" style="margin-bottom:10px">${fuori ? 'Ci sono movimenti di questa serata da togliere.' : 'I movimenti non corrispondono alle registrazioni di questa serata.'}</div><button type="button" class="b b-pri" id="allinea">Allinea i movimenti</button>` : ''}
        ${st.voluti.length ? `<ul class="elenco">${st.voluti.map(v => `<li><span>${esc(v.descrizione.split(' · ').slice(1).join(' · '))}<br><small class="muto">${esc(nomiConti[v.conto] || 'conto da scegliere')}</small></span><b class="num">${euro(v.importo)}</b></li>`).join('')}</ul>
          <p class="muto" style="margin-bottom:0">Un'entrata per categoria e metodo di pagamento, aggiornata da sola a ogni registrazione. <button type="button" class="link" id="apriPN">Apri nei movimenti</button></p>`
        : fuori && st.daFare ? '' : `<p class="muto" style="margin:0">${fuori ? 'Nessun movimento: serata prima dell\'inizio dei conti.' : 'Quando registri qualcuno, gli incassi della serata finiscono da soli nei movimenti.'}</p>`}
      </div>
      <div class="carta"><h2>Serate del ${ctx.anno}</h2>
        ${elencoSerate.length ? `<div class="totali"><span>Totale <b class="num">${euro(totAnno)}</b> in ${elencoSerate.length} ${elencoSerate.length === 1 ? 'serata' : 'serate'}</span>${elencoMet.map(m => `<span>${esc(m || 'Metodo non indicato')} <b class="num">${euro(metAnno[m])}</b></span>`).join('')}</div>
          <ul class="elenco">${elencoSerate.slice(0, 12).map(([d, s]) => `<li><button type="button" class="link" data-vai="${d}"${d === giorno ? ' aria-current="date"' : ''}>${dataIt(d)}${d === giorno ? ' <span class="pillola ok">aperta</span>' : ''}</button><span class="muto">${s.visite.size} reg. · <b class="num">${euro(s.tot)}</b>${confronto(db, d).daFare ? ' <span class="pillola warn">da allineare</span>' : primaDeiConti(db, d) ? ' <span class="pillola">solo soci</span>' : ''}</span></li>`).join('')}</ul>
          <p class="muto" style="margin-bottom:0">${elencoSerate.length > 12 ? `Qui le ultime 12 serate. ` : ''}${tuttePrima ? 'Serate prima dell\'inizio dei conti: nessun movimento.' : `<button type="button" class="link" id="apriPNAnno">Tutti i movimenti delle serate del ${ctx.anno}</button>`}</p>`
        : `<p class="muto" style="margin:0">Nessuna serata registrata nel ${ctx.anno}.</p>`}
      </div>
    </div>
  </div>`;

  const $ = s => el.querySelector(s);
  const ridisegna = () => disegna(el, ctx);
  const leggiModulo = () => {
    bozza.nome = $('#sNome').value; bozza.cognome = $('#sCognome').value; bozza.nota = $('#sNota').value;
    el.querySelectorAll('[data-imp]').forEach(i => { bozza.voci[i.dataset.imp].importo = i.value; });
    el.querySelectorAll('[data-dett]').forEach(i => { bozza.voci[i.dataset.dett].dett = i.value; });
  };
  const aggiornaBottone = () => {
    leggiModulo();
    const t = tonda(Object.values(bozza.voci).reduce((s, x) => s + (leggiImporto(x.importo) || 0), 0));
    $('#registra').textContent = (bozza.visita ? 'Salva le modifiche' : 'Registra') + (t ? ` · ${euro(t)}` : '');
  };

  const campoGiorno = $('#giorno');
  let digitando = false;
  const applicaGiorno = () => {
    const v = campoGiorno.value;
    if (v === giorno || !plausibile(v)) return false;
    leggiModulo(); giorno = v; ridisegna();
    return true;
  };
  campoGiorno.onpointerdown = () => { digitando = false; };
  campoGiorno.onkeydown = e => {
    if (e.key === 'Enter') { e.preventDefault(); digitando = false; applicaGiorno(); return; }
    if (!e.altKey && !e.ctrlKey && !e.metaKey && (/^\d$/.test(e.key) || ['ArrowUp', 'ArrowDown', 'Backspace', 'Delete', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key))) digitando = true;
  };
  campoGiorno.onchange = () => { if (!digitando) applicaGiorno(); };
  campoGiorno.onblur = () => {
    digitando = false;
    if (!campoGiorno.isConnected) return;
    if (!applicaGiorno()) campoGiorno.value = giorno;
  };
  el.querySelectorAll('[data-sposta]').forEach(b => b.onclick = () => { leggiModulo(); giorno = sposta(giorno, Number(b.dataset.sposta)); ridisegna(); });
  const o = $('#oggi'); if (o) o.onclick = () => { leggiModulo(); giorno = oggi(); ridisegna(); };
  el.querySelectorAll('[data-vai]').forEach(b => b.onclick = () => { leggiModulo(); giorno = b.dataset.vai; ridisegna(); el.scrollTop = 0; window.scrollTo(0, 0); });

  el.querySelectorAll('[data-voce]').forEach(b => b.onclick = () => {
    leggiModulo();
    const v = listino.find(x => x.id === b.dataset.voce);
    if (bozza.voci[v.id]) delete bozza.voci[v.id];
    else bozza.voci[v.id] = { importo: cifra(v.prezzo), dett: '' };
    ridisegna();
    const campo = el.querySelector(`[data-dett="${v.id}"]`) || (!v.prezzo && el.querySelector(`[data-imp="${v.id}"]`));
    if (campo && bozza.voci[v.id]) campo.focus();
  });
  el.querySelectorAll('[data-metodo]').forEach(b => b.onclick = () => {
    bozza.metodo = b.dataset.metodo;
    el.querySelectorAll('[data-metodo]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  });
  el.querySelectorAll('[data-cons]').forEach(b => b.onclick = () => {
    bozza.consegna[b.dataset.cons] = b.dataset.val;
    if (b.dataset.cons === 'tessera' && daConsegnare.includes('bollino')) { leggiModulo(); bozza.consegna.bollino = b.dataset.val; ridisegna(); return; }
    el.querySelectorAll(`[data-cons="${b.dataset.cons}"]`).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  });
  el.querySelectorAll('[data-imp]').forEach(i => i.oninput = aggiornaBottone);
  const a = $('#annulla'); if (a) a.onclick = () => { bozza = nuova(); ridisegna(); };

  $('#fSede').onsubmit = e => {
    e.preventDefault();
    leggiModulo();
    const err = $('#sErr');
    const nome = bozza.nome.trim().replace(/\s+/g, ' '), cognome = bozza.cognome.trim().replace(/\s+/g, ' ');
    if (!nome) { err.textContent = 'Scrivi il nome di chi è passato.'; $('#sNome').focus(); return; }
    if (!cognome) { err.textContent = 'Scrivi il cognome di chi è passato.'; $('#sCognome').focus(); return; }
    const intero = `${nome} ${cognome}`;
    const scelte = listino.filter(v => bozza.voci[v.id]);
    if (!scelte.length) { err.textContent = 'Scegli almeno una cosa tra quelle in "Cosa fa".'; return; }
    if (!METODI_SEDE.includes(bozza.metodo)) { err.textContent = 'Scegli come paga.'; return; }
    let righe = [];
    for (const v of scelte) {
      const x = bozza.voci[v.id], imp = leggiImporto(x.importo);
      if (!Number.isFinite(imp) || imp <= 0) { err.textContent = `Manca l'importo di "${v.nome}".`; el.querySelector(`[data-imp="${v.id}"]`)?.focus(); return; }
      const dett = String(x.dett || '').trim();
      const k = consegnaDi(v);
      if (k && !bozza.consegna[k]) { err.textContent = `Indica se ${k === 'bollino' ? 'il bollino è stato consegnato' : 'la tessera è stata consegnata'}.`; return; }
      righe.push({ voce: v.id, descrizione: v.nome + (dett ? ' – ' + dett : ''), categoria: v.categoria || '', importo: imp, consegnato: k ? bozza.consegna[k] : '' });
    }
    righe = consegneCoerenti(righe, listino);
    const chi = ctx.utente.nome, ora = new Date().toISOString();
    const visita = bozza.visita || nuovoId('v');
    const vecchie = bozza.visita ? db.sede.filter(r => r.visita === bozza.visita && !r.eliminato) : [];
    const inizio = vecchie.length ? vecchie[0] : null;
    for (const r of vecchie) elimina('sede', r.id, chi, `${nomeCompleto(r)}: ${r.descrizione} (modificata)`);
    for (const r of righe) {
      salva('sede', {
        id: nuovoId('s'), visita, data: giorno, nome, cognome, ...r, metodo: bozza.metodo, nota: bozza.nota.trim(),
        inseritoDa: inizio ? inizio.inseritoDa : chi, inseritoIl: inizio ? inizio.inseritoIl : ora,
        modificatoDa: inizio ? chi : '', modificatoIl: inizio ? ora : '', eliminato: false
      }, chi, `${intero}: ${r.descrizione} ${euro(r.importo)} ${bozza.metodo}`);
    }
    const date = new Set([giorno, ...vecchie.map(r => r.data)]);
    date.forEach(d => allinea(ctx, d));
    const tot = tonda(righe.reduce((t, r) => t + r.importo, 0));
    const altre = [...date].filter(d => d !== giorno);
    ctx.avviso(`${bozza.visita ? 'Modificato' : 'Registrato'}: ${intero} · ${euro(tot)} ${bozza.metodo}${altre.length ? ` (spostato dal ${altre.map(dataIt).join(', ')})` : ''}`);
    bozza = nuova();
    ridisegna();
    $('#sNome').focus();
  };

  el.querySelectorAll('[data-modifica]').forEach(b => b.onclick = () => {
    const v = visite.find(x => x.visita === b.dataset.modifica);
    bozza = { visita: v.visita, data: giorno, nome: v.soloNome, cognome: v.cognome, metodo: METODI_SEDE.includes(v.metodo) ? v.metodo : '', nota: v.nota || '', voci: {}, consegna: {} };
    for (const r of v.righe) {
      const voce = vociNote.find(x => x.id === r.voce);
      const k = voce ? consegnaDi(voce) : '';
      if (k && r.consegnato) bozza.consegna[k] = r.consegnato;
      const base = voce ? voce.nome : r.descrizione;
      const dett = r.descrizione.startsWith(base + ' – ') ? r.descrizione.slice(base.length + 3) : '';
      const prima = bozza.voci[r.voce];
      bozza.voci[r.voce] = { importo: cifra(tonda((prima ? leggiImporto(prima.importo) : 0) + Number(r.importo))), dett: prima?.dett || dett };
    }
    ridisegna();
    $('#fSede').scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
  el.querySelectorAll('[data-elimina]').forEach(b => b.onclick = () => {
    if (b.dataset.conferma !== '1') { b.dataset.conferma = '1'; b.textContent = 'Conferma eliminazione'; return; }
    const chi = ctx.utente.nome;
    const rr = db.sede.filter(r => r.visita === b.dataset.elimina && !r.eliminato);
    for (const r of rr) elimina('sede', r.id, chi, `${nomeCompleto(r)}: ${r.descrizione} ${euro(r.importo)}`);
    if (bozza.visita === b.dataset.elimina) bozza = nuova();
    new Set([giorno, ...rr.map(r => r.data)]).forEach(d => allinea(ctx, d));
    ctx.avviso(`Eliminata la registrazione di ${rr[0] ? nomeCompleto(rr[0]) : ''}.`);
    ridisegna();
  });
  const al = $('#allinea');
  if (al) al.onclick = () => { const n = allinea(ctx, giorno); ctx.avviso(`Movimenti allineati (${n} ${n === 1 ? 'movimento' : 'movimenti'}).`); ridisegna(); };
  const pn = $('#apriPN');
  if (pn) pn.onclick = () => { ctx.vai('prima-nota', { origine: 'sed', q: dataIt(giorno) }); };
  const pa = $('#apriPNAnno');
  if (pa) pa.onclick = () => { ctx.vai('prima-nota', { origine: 'sed' }); };
}
