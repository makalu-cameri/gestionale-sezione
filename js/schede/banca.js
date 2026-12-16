import { salva, elimina, leggiListinoPonte, leggiPonteTutto, caricaDocumento, linkDocumento, ponteSimulazione } from '../dati.js';
import {
  euro, esc, dataIt, nuovoId, leggiImporto, MESI, listinoSede, gratis, annoTessera, sedeAttive,
  leggiEstratto, improntaBanca, contoBanca, collegatiDi, effettoSuBanca, statoBanca, regolaPer, movimentoBanca, dataPos, POS_TRANSITO,
  LISTINO_PALESTRA_BASE, categoriePalestra, contantiPrimaDi, TIPI_DOC, tipoContributo, saldi, nomeCompleto, inizioConti, primaDeiConti, GIOVANI
} from '../modello.js';

let f = { stato: '', mese: '', q: '' };
const scelte = new Set();
let palestra = { voci: null, letto: false, chiave: '', quando: 0 };
let incassiPal = { righe: null, letto: false, chiave: '', quando: 0 };
const DURATA = 5 * 60e3;
const CESTINO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 7h15M10 4.5h4M6.5 7l1 12.5h9l1-12.5M10 10.5v6M14 10.5v6"/></svg>';
const segno = n => (n > 0 ? '+' : n < 0 ? '−' : '') + euro(Math.abs(n));
const incassoPos = m => /^(pal|sed)-/.test(String(m.id)) && (/-pos$/.test(String(m.id)) || / · POS$/.test(m.descrizione || ''));
const DOC_ESTRATTO = ['banca_spese', 'interessi'];
const movimentoRegola = (db, r, g) => movimentoBanca(db, r, prossimoN(db, r), { categoria: g.categoria, conto: g.conto, ...(!g.conto && DOC_ESTRATTO.includes(g.categoria) ? { tipoDoc: 'altro', documento: 'Estratto conto' } : {}) });
const giorni = (a, b) => Math.round((new Date(a + 'T12:00') - new Date(b + 'T12:00')) / 864e5);
const nomeDoc = t => (TIPI_DOC.find(x => x[0] === t) || [, ''])[1];
const numAuto = (t, d) => `${t && t !== 'altro' ? nomeDoc(t) : 'Documento'} del ${dataIt(d)}`;
const METODI_MOV = { pos: 'POS', bonifico: 'Bonifico', contanti: 'Contanti' };

function metodoMov(db, m) {
  const id = String(m.id);
  if (id.startsWith('sed-')) return METODI_MOV[(/-(pos|bonifico|contanti)$/.exec(id) || [])[1]] || 'Altro';
  if (id.startsWith('pal-')) return METODI_MOV[String((/pagamento (pos|bonifico|contanti)\b/i.exec(m.nota || '') || / · (pos|bonifico|contanti)$/i.exec(m.descrizione || '') || [])[1] || '').toLowerCase()] || 'Altro';
  if (m.tipo === 'G') {
    const altro = m.contoDest === contoBanca(db) ? m.conto : m.contoDest;
    return altro === POS_TRANSITO ? 'POS' : (db.conti.find(c => c.id === altro) || {}).tipo === 'cassa' ? 'Contanti' : '';
  }
  const t = `${m.descrizione || ''} ${m.nota || ''} ${m.documento || ''}`.toLowerCase();
  const trovati = [/\bpos\b/.test(t) && 'POS', /bonif|\bbon\.\s*da\b/.test(t) && 'Bonifico', /contant/.test(t) && 'Contanti'].filter(Boolean);
  return trovati.length === 1 ? trovati[0] : '';
}

function metodoRiga(r) {
  if (!(r.importo > 0)) return '';
  const c = String(r.causale), t = String(r.descrizione || '').toLowerCase();
  if (/^(90|92)$/.test(c) || /inc\.?\s*pos\b/.test(t)) return 'POS';
  if (c === '480' || /bonif|\bbon\.\s*da\b/.test(t)) return 'Bonifico';
  return dataPos(r) ? 'POS' : '';
}

function adatto(db, r, m, dopo = 0) {
  const w = metodoRiga(r);
  if (giorni(m.data, r.data) > (w === 'POS' ? 0 : dopo)) return false;
  if (!w) return true;
  const x = metodoMov(db, m);
  return w === 'POS' ? x === 'POS' : !x || x === w;
}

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

function togliContributo(ctx, mid) {
  const c = (ctx.db.contributi || []).find(x => x.movimento === mid && !x.eliminato);
  if (c) elimina('contributi', c.id, ctx.utente.nome, `tolto con il movimento dell'estratto conto`);
}

function eliminaRighe(ctx, ids) {
  const { db } = ctx, chi = ctx.utente.nome;
  let mov = 0;
  for (const id of ids) {
    const r = db.banca.find(x => x.id === id && !x.eliminato);
    if (!r) continue;
    for (const mid of collegatiDi(r)) {
      if (String(mid).startsWith('bnk-') && db.movimenti.some(m => m.id === mid && !m.eliminato)) { elimina('movimenti', mid, chi, `tolto con la riga dell'estratto ${dataIt(r.data)}`); togliContributo(ctx, mid); mov++; }
    }
    elimina('banca', r.id, chi, `Estratto ${dataIt(r.data)} ${euro(r.importo)} ${r.descrizione.slice(0, 40)}`);
    scelte.delete(id);
  }
  return mov;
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
    collega(ctx, r, movimentoRegola(db, r, g), true);
    n++;
  }
  return n;
}

function propostaPos(db, r, resto, usati, banca, dp) {
  const ok = db.movimenti.filter(m => {
    if (m.eliminato || usati.has(m.id) || !incassoPos(m) || !adatto(db, r, m)) return false;
    const e = effettoSuBanca(m, banca), d = giorni(r.data, m.data);
    return e > 0 && d >= 0 && d <= 10 && (!dp || m.data <= dp);
  });
  if (!ok.length) return null;
  const date = [...new Set(ok.map(m => m.data))].sort();
  const perData = date.map(d => ok.filter(m => m.data === d));
  const tot = perData.map(l => Math.round(l.reduce((t, m) => t + effettoSuBanca(m, banca), 0) * 100));
  const obiettivo = Math.round(resto * 100);
  let esatte = [], vicina = null;
  for (let j = date.length - 1; j >= 0; j--) {
    let s = 0;
    for (let i = j; i >= 0; i--) {
      s += tot[i];
      if (s === obiettivo) esatte.push({ i, j });
      else if (!vicina || Math.abs(s - obiettivo) < Math.abs(vicina.s - obiettivo)) vicina = { i, j, s };
    }
  }
  const scelta = esatte.find(x => date[x.j] === dp) || esatte[0] || vicina;
  const mov = perData.slice(scelta.i, scelta.j + 1).flat();
  return { mov, esatta: esatte.includes(scelta), somma: Math.round(mov.reduce((t, m) => t + effettoSuBanca(m, banca), 0) * 100) / 100 };
}

const accreditoPos = r => r.importo > 0 && !!dataPos(r) && String(r.causale) !== '780' && metodoRiga(r) === 'POS';
const cent = n => Math.round((Number(n) || 0) * 100);
const sommaCent = (l, f) => l.reduce((t, x) => t + cent(f(x)), 0);
const palMensile = m => /^pal-\d{4}-\d{2}-/.test(String(m.id));
const idMensile = x => `pal-${String(x.data).slice(0, 7)}-${x.attivita === GIOVANI ? 'corsigiovani' : String(x.attivita || '').toLowerCase().replace(/[^a-z0-9]/g, '')}-pos`;

function quadroPos(db, r, perId, ponte) {
  const banca = contoBanca(db);
  const giornoDi = m => incassoPos(m) && !palMensile(m) ? m.data : '';
  const righe = db.banca.filter(x => !x.eliminato && x.importo > 0).map(x => ({ x, dp: accreditoPos(x) ? dataPos(x) : '', mov: collegatiDi(x).map(id => perId[id]).filter(m => m && !m.eliminato) }));
  const date = new Set([dataPos(r)]), dentro = new Set();
  for (let prima = -1; prima !== dentro.size;) {
    prima = dentro.size;
    for (const q of righe) {
      const sue = [q.dp, ...q.mov.map(giornoDi)].filter(Boolean);
      if (dentro.has(q) || !sue.some(d => date.has(d))) continue;
      dentro.add(q);
      sue.forEach(d => date.add(d));
    }
  }
  const giorniQ = [...date].sort(), ultimoGiorno = giorniQ[giorniQ.length - 1];
  const collegati = [...dentro].flatMap(q => q.mov);
  const idCollegati = new Set(collegati.map(m => m.id));

  const visite = new Map();
  for (const x of sedeAttive(db)) {
    if (!date.has(x.data) || x.metodo !== 'POS' || !cent(x.importo)) continue;
    const k = x.data + '|' + (x.visita || x.id);
    const v = visite.get(k) || { data: x.data, nome: nomeCompleto(x), voci: [], tot: 0 };
    v.voci.push(x.descrizione); v.tot += cent(x.importo);
    visite.set(k, v);
  }
  const sede = [...visite.values()].sort((a, b) => a.data.localeCompare(b.data));

  const letti = Array.isArray(ponte) && ponte.length > 0;
  const delPonte = letti ? ponte.filter(x => date.has(x.data) && !idCollegati.has(idMensile(x))) : [];
  const pal = delPonte.filter(x => /^pos$/i.test(x.metodo)).sort((a, b) => a.data.localeCompare(b.data));
  const senzaMetodo = delPonte.filter(x => !/^(pos|contanti|bonifico)$/i.test(x.metodo)).length;
  const fresco = letti ? ponte.reduce((u, x) => /^\d{4}-\d{2}-\d{2}/.test(x.aggiornato || '') && x.aggiornato > u ? x.aggiornato : u, '').slice(0, 10) : '';
  const fermo = letti && !pal.length && fresco && fresco < ultimoGiorno ? fresco : '';

  const coperto = m => {
    if (!giornoDi(m)) return false;
    if (String(m.id).startsWith('sed-')) return sede.some(v => v.data === m.data);
    return pal.some(x => x.id ? `pal-t-${x.id}` === m.id : x.data === m.data);
  };
  const altri = collegati.filter(m => m.tipo === 'E' && effettoSuBanca(m, banca) > 0 && !coperto(m));
  const differenze = db.movimenti.filter(m => !m.eliminato && (m.tipo === 'E' || m.tipo === 'U') && m.conto === POS_TRANSITO && !/^(sed|pal)-/.test(String(m.id)) && giorniQ.some(d => String(m.descrizione || '').includes(dataIt(d))));
  const arrivi = [...dentro].map(q => q.x).sort((a, b) => a.data.localeCompare(b.data) || b.importo - a.importo);

  const tot = { sede: sede.reduce((t, v) => t + v.tot, 0), pal: sommaCent(pal, x => x.importo), altri: sommaCent(altri, m => m.importo), arrivi: sommaCent(arrivi, x => x.importo), differenze: sommaCent(differenze, m => m.tipo === 'E' ? m.importo : -m.importo) };
  return { giorni: giorniQ, sede, pal, letti, fermo, senzaMetodo, altri, differenze, arrivi, tot, incassati: tot.sede + tot.pal + tot.altri, scarto: tot.arrivi - tot.sede - tot.pal - tot.altri - tot.differenze };
}

function riquadroPos(db, r, perId, ponte, inLettura, aperti) {
  const q = quadroPos(db, r, perId, ponte), piu = q.giorni.length > 1;
  const soldi = c => `<b class="num">${c < 0 ? '−' : ''}${euro(Math.abs(c) / 100)}</b>`;
  const conSegno = c => `<b class="num">${segno(c / 100)}</b>`;
  const quante = (n, uno, tanti) => `${n} ${n === 1 ? uno : tanti}`;
  const giornate = q.giorni.map(dataIt);
  const titolo = piu ? `dei giorni ${giornate.slice(0, -1).join(', ')} e ${giornate[giornate.length - 1]}` : `del ${giornate[0]}`;
  const testa = (t, c) => `<div class="bk-pos-testa"><span>${t}</span>${c === null ? '' : soldi(c)}</div>`;
  const riga = (t, v = '') => `<div class="bk-pos-riga"><span>${t}</span>${v}</div>`;
  const apribile = (k, t, v, voci) => `<details data-ap="${k}"${aperti.has(k) ? ' open' : ''}><summary class="bk-pos-riga"><span>${t}</span>${v}</summary><ul>${voci.join('')}</ul></details>`;
  const voce = (data, nome, dett, c) => `<li><span>${piu ? `${dataIt(data)} · ` : ''}${esc(nome)}${dett ? `<small class="muto">${esc(dett)}</small>` : ''}</span><span class="num">${euro(c / 100)}</span></li>`;
  const mai = q.giorni.filter(d => primaDeiConti(db, d) && q.sede.some(v => v.data === d)).length;
  const notaSede = mai ? `<small class="muto">${piu ? 'In parte prima' : 'Prima'} dell'inizio dei conti (${dataIt(inizioConti(db))}): non è nei movimenti.</small>` : '';
  const sede = q.sede.length
    ? apribile('sede', `Serata in sede <small class="muto">${quante(q.sede.length, 'registrazione', 'registrazioni')}</small>`, soldi(q.tot.sede), q.sede.map(v => voce(v.data, v.nome || 'Senza nome', v.voci.join(', '), v.tot))) + notaSede
    : riga('Serata in sede <small class="muto">nessun incasso POS</small>');
  const nPal = q.pal.every(x => x.id) ? quante(q.pal.length, 'pagamento', 'pagamenti') : quante(q.pal.reduce((t, x) => t + (x.quantita || 1), 0), 'vendita', 'vendite');
  const senza = q.senzaMetodo ? `<small class="muto">In palestra ${quante(q.senzaMetodo, 'pagamento', 'pagamenti')} senza metodo: non ${q.senzaMetodo === 1 ? 'contato' : 'contati'}.</small>` : '';
  const ignota = !q.letti || !!q.fermo;
  const palestraR = (q.pal.length
    ? apribile('pal', `Palestra <small class="muto">${nPal}</small>`, soldi(q.tot.pal), q.pal.map(x => voce(x.data, x.voce, !x.id && x.quantita > 1 ? `${x.quantita} vendite` : '', cent(x.importo))))
    : riga(`Palestra <small class="muto">${!q.letti ? (inLettura ? 'lettura in corso…' : 'dati non disponibili') : q.fermo ? `dati fermi al ${dataIt(q.fermo)}` : 'nessun pagamento POS'}</small>`)) + senza;
  const altri = q.altri.length ? apribile('altri', `Altri incassi collegati <small class="muto">${q.altri.length}</small>`, soldi(q.tot.altri), q.altri.map(m => voce(m.data, m.descrizione, '', cent(m.importo)))) : '';
  const s = Math.abs(q.scarto), uno = s === 100;
  const frase = !s ? 'Torna tutto' : q.scarto < 0 ? `In banca ${uno ? 'manca' : 'mancano'} ${euro(s / 100)}` : `In banca ${uno ? 'c\'è' : 'ci sono'} ${euro(s / 100)} in più degli incassi registrati`;
  const esito = ignota ? `Senza i dati della palestra: ${frase[0].toLowerCase()}${frase.slice(1)}` : frase;
  const fonti = [q.sede, q.pal, q.altri].filter(l => l.length).length;
  return `<h3>Incassi POS ${titolo}</h3>
    ${piu ? '<small class="muto">Insieme, perché gli accrediti sono collegati a incassi di più giorni.</small>' : ''}
    ${testa('Incassati', fonti > 1 ? q.incassati : null)}${sede}${palestraR}${altri}
    ${testa('Arrivati in banca', q.arrivi.length > 1 ? q.tot.arrivi : null)}${q.arrivi.map(x => riga(`${dataIt(x.data)}${x.id === r.id ? ' <span class="pillola bk-questa">questa riga</span>' : ''}`, soldi(cent(x.importo)))).join('')}
    ${q.differenze.length ? testa('Differenze già registrate', null) + q.differenze.map(m => riga(esc(m.descrizione), conSegno(cent(m.tipo === 'E' ? m.importo : -m.importo)))).join('') : ''}
    <div class="bk-pos-esito ${s ? 'no' : 'ok'}">${esito}</div>`;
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
    const imp = Math.abs(r.importo);
    if (q && !`${r.descrizione} ${r.causale} ${String(imp).replace('.', ',')} ${imp.toFixed(2)} ${imp.toFixed(2).replace('.', ',')} ${euro(imp)}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const selVis = visibili.filter(r => scelte.has(r.id));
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
      ${visibili.length ? `<div class="bk-sel">
          <label><input type="checkbox" id="selTutte"${visibili.every(r => scelte.has(r.id)) ? ' checked' : ''}> Seleziona tutte (${visibili.length})</label>
          ${selVis.length ? `<span class="muto">${selVis.length} ${selVis.length === 1 ? 'selezionata' : 'selezionate'}</span><button type="button" class="b b-peri" id="eliminaSel">Elimina selezionate</button><button type="button" class="link" id="deseleziona">Annulla selezione</button>` : ''}
        </div>
        <div class="bk-elenco">${visibili.map(r => { const s = info.get(r); return `<div class="bk-riga${scelte.has(r.id) ? ' scelta' : ''}" data-id="${esc(r.id)}">
          <input type="checkbox" class="bk-cb" data-sel="${esc(r.id)}"${scelte.has(r.id) ? ' checked' : ''} aria-label="Seleziona la riga">
          <button type="button" class="bk-apri" data-apri="${esc(r.id)}">
            <span class="bk-data num">${dataIt(r.data)}<small>caus. ${esc(r.causale || '–')}</small></span>
            <span class="bk-des"><b>${esc(r.descrizione || '(senza descrizione)')}</b><small>${spiegaRiga(r, s)}</small></span>
            <span class="bk-imp num ${r.importo > 0 ? 'e' : 'u'}">${segno(r.importo)}</span>
            <span class="bk-stato">${s.fatto ? '<span class="pillola ok">sistemata</span>' : s.regola ? '<span class="pillola">regola pronta</span>' : `<span class="pillola warn">${s.mov.length ? 'resto ' + euro(Math.abs(s.residuo)) : 'da sistemare'}</span>`}</span>
          </button>
          <button type="button" class="bk-cestino" data-cestino="${esc(r.id)}" title="Elimina la riga" aria-label="Elimina la riga">${CESTINO}</button>
        </div>`; }).join('')}</div>` : `<div class="vuoto">${f.stato === 'da' ? `Nessuna riga da sistemare${f.mese || q ? ' con questi filtri' : ` nel ${anno}`}.` : f.stato || f.mese || q ? 'Nessuna riga con questi filtri.' : `Nessuna riga dell'estratto nel ${anno}.`}</div>`}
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
  el.querySelectorAll('[data-apri]').forEach(b => b.onclick = () => apriRiga(ctx, b.dataset.apri));
  el.querySelectorAll('[data-sel]').forEach(c => c.onchange = () => { if (c.checked) scelte.add(c.dataset.sel); else scelte.delete(c.dataset.sel); disegna(el, ctx, azioni); });
  const st = $('#selTutte');
  if (st) st.onchange = () => { visibili.forEach(r => st.checked ? scelte.add(r.id) : scelte.delete(r.id)); disegna(el, ctx, azioni); };
  const ds = $('#deseleziona'); if (ds) ds.onclick = () => { scelte.clear(); disegna(el, ctx, azioni); };
  const quanteMov = ids => ids.reduce((t, id) => t + collegatiDi(db.banca.find(x => x.id === id)).filter(m => String(m).startsWith('bnk-') && perId[m] && !perId[m].eliminato).length, 0);
  const es = $('#eliminaSel');
  if (es) es.onclick = () => {
    const ids = selVis.map(r => r.id), mv = quanteMov(ids);
    if (es.dataset.conferma !== '1') { es.dataset.conferma = '1'; es.textContent = `Conferma: elimina ${ids.length} ${ids.length === 1 ? 'riga' : 'righe'}${mv ? ` e ${mv} ${mv === 1 ? 'movimento creato' : 'movimenti creati'}` : ''}`; return; }
    const n = eliminaRighe(ctx, ids);
    ctx.avviso(`${ids.length === 1 ? 'Eliminata 1 riga' : `Eliminate ${ids.length} righe`}${n ? ` e ${n} ${n === 1 ? 'movimento' : 'movimenti'}` : ''} (restano nel registro modifiche).`);
    ctx.ridisegna();
  };
  el.querySelectorAll('[data-cestino]').forEach(b => b.onclick = () => {
    const id = b.dataset.cestino, mv = quanteMov([id]);
    if (b.dataset.conferma !== '1') {
      el.querySelectorAll('[data-cestino][data-conferma="1"]').forEach(x => { x.dataset.conferma = ''; x.classList.remove('conferma'); x.innerHTML = CESTINO; });
      b.dataset.conferma = '1'; b.classList.add('conferma'); b.textContent = mv ? `Elimina (+${mv} ${mv === 1 ? 'movimento' : 'movimenti'})` : 'Elimina?'; return;
    }
    const n = eliminaRighe(ctx, [id]);
    ctx.avviso(`Riga eliminata${n ? ` con ${n} ${n === 1 ? 'movimento' : 'movimenti'}` : ''} (resta nel registro modifiche).`);
    ctx.ridisegna();
  });
}

function apriIncolla(ctx) {
  const { db } = ctx;
  let righe = [], scartate = 0;
  const spunte = new Map(), rifiutati = new Set();
  ctx.apriFinestra(`<div class="modulo bk-incolla">
      <h2>Incolla l'estratto conto</h2>
      <p class="muto" style="margin:0">Copia dal file le colonne da <b>Data contabile</b> a <b>Descrizione</b> e incollale qui. Va bene anche con la riga dei titoli o con colonne in più a sinistra.</p>
      <textarea id="testo" rows="6" spellcheck="false" placeholder="31/12/2025	31/12/2025	45,00	EUR	480	bonif. vs. favore - …"></textarea>
      <div id="anteprima"></div>
      <div class="riga-bottoni"><button type="button" class="b" id="annulla">Annulla</button><button type="button" class="b b-pri" id="aggiungi" disabled>Aggiungi</button></div>
    </div>`, fin => {
    const $ = s => fin.querySelector(s);
    const archivio = db.banca.filter(r => !r.eliminato);
    const esistenti = new Set(chiavi(archivio));
    const banca = contoBanca(db);
    const usati = new Set(archivio.flatMap(collegatiDi));
    const simKey = r => r.data + '|' + Number(r.importo).toFixed(2);
    const conta = () => {
      const scelte = righe.filter(x => x.scelta);
      $('#aggiungi').disabled = !scelte.length;
      $('#aggiungi').textContent = scelte.length ? `Aggiungi ${scelte.length} ${scelte.length === 1 ? 'riga' : 'righe'}` : 'Aggiungi';
    };
    const aggiorna = () => {
      const letto = leggiEstratto($('#testo').value);
      scartate = letto.scartate.length;
      const k = chiavi(letto.righe);
      const simili = {};
      archivio.forEach(r => { simili[simKey(r)] = (simili[simKey(r)] || []).concat(r); });
      letto.righe.forEach((r, i) => { if (esistenti.has(k[i])) { const l = simili[simKey(r)] || []; const p = l.findIndex(a => improntaBanca(a) === improntaBanca(r)); if (p >= 0) l.splice(p, 1); } });
      const prese = new Set();
      righe = letto.righe.map((r, i) => {
        const scelta = d => spunte.has(k[i]) ? spunte.get(k[i]) : d;
        if (esistenti.has(k[i])) return { r, k: k[i], stato: 'uguale', scelta: false };
        const l = simili[simKey(r)] || [];
        if (l.length) return { r, k: k[i], stato: 'simile', con: l.shift(), scelta: scelta(false) };
        const gemella = Number(k[i].split('#')[1]) > 1;
        const pn = db.movimenti.filter(m => !m.eliminato && !usati.has(m.id) && !prese.has(m.id) && !rifiutati.has(k[i] + '>' + m.id) && Math.abs(effettoSuBanca(m, banca) - r.importo) < 0.005 && giorni(m.data, r.data) >= -3 && adatto(db, r, m));
        const x = { r, k: k[i], stato: gemella ? 'ripetuta' : 'nuova', scelta: scelta(true) };
        if (pn.length === 1) { x.pn = pn[0]; prese.add(pn[0].id); }
        return x;
      });
      const n = { uguale: 0, simile: 0, ripetuta: 0, nuova: 0 };
      righe.forEach(x => n[x.stato]++);
      const date = righe.map(x => x.r.data).sort();
      const STATO = {
        uguale: () => '<span class="pillola">già caricata</span>',
        simile: x => `<span class="pillola warn" title="${esc(x.con.descrizione)}">simile a una già caricata</span>`,
        ripetuta: () => '<span class="pillola warn">uguale a un\'altra riga incollata</span>',
        nuova: x => x.pn ? `<span class="pillola ok" title="${esc(x.pn.descrizione)}">già nei movimenti: la collego</span><br><small class="muto">${dataIt(x.pn.data)} · ${esc(x.pn.descrizione.slice(0, 40))}</small> <button type="button" class="link" data-nopn="${esc(x.k + '>' + x.pn.id)}">non collegare</button>` : '<span class="pillola ok">nuova</span>'
      };
      $('#anteprima').innerHTML = !righe.length ? (scartate ? `<div class="spiega warn">Non riconosco nessuna riga. Controlla di aver copiato anche le colonne con le date e l'importo.</div>` : '') : `
        <div class="spiega">Riconosciute <b>${righe.length}</b> righe dal ${dataIt(date[0])} al ${dataIt(date[date.length - 1])}:
          <b>${n.nuova + n.ripetuta}</b> ${n.nuova + n.ripetuta === 1 ? 'nuova' : 'nuove'}${n.uguale ? `, <b>${n.uguale}</b> ${n.uguale === 1 ? 'già caricata' : 'già caricate'} (non si importa${n.uguale === 1 ? '' : 'no'})` : ''}${n.simile ? `, <b>${n.simile}</b> ${n.simile === 1 ? 'simile a una riga già caricata' : 'simili a righe già caricate'} (stessa data e importo: non spuntat${n.simile === 1 ? 'a' : 'e'}, controlla)` : ''}${n.ripetuta ? `, <b>${n.ripetuta}</b> ${n.ripetuta === 1 ? "uguale a un'altra riga incollata" : "uguali ad altre righe incollate"} (spesso sono commissioni vere: togli la spunta se è un errore di copia)` : ''}.${scartate ? ` ${scartate} ${scartate === 1 ? 'riga non riconosciuta' : 'righe non riconosciute'}.` : ''}</div>
        <div class="bk-prev"><table class="tab-dati">${righe.map((x, i) => `<tr class="${x.stato === 'uguale' ? 'spenta' : ''}">
          <td style="width:28px">${x.stato === 'uguale' ? '' : `<input type="checkbox" data-i="${i}"${x.scelta ? ' checked' : ''} aria-label="Importa questa riga">`}</td>
          <td class="num">${dataIt(x.r.data)}</td><td>${esc(x.r.descrizione.slice(0, 44))}</td>
          <td class="num ${x.r.importo > 0 ? 'e' : 'u'}">${segno(x.r.importo)}</td><td>${STATO[x.stato](x)}</td></tr>`).join('')}</table></div>`;
      fin.querySelectorAll('[data-i]').forEach(c => c.onchange = () => { const x = righe[Number(c.dataset.i)]; x.scelta = c.checked; spunte.set(x.k, c.checked); conta(); });
      fin.querySelectorAll('[data-nopn]').forEach(b => b.onclick = () => { rifiutati.add(b.dataset.nopn); aggiorna(); });
      conta();
    };
    $('#testo').oninput = aggiorna;
    $('#annulla').onclick = ctx.chiudiFinestra;
    setTimeout(() => $('#testo').focus(), 30);
    $('#aggiungi').onclick = () => {
      $('#aggiungi').disabled = true;
      const chi = ctx.utente.nome, ora = new Date().toISOString();
      let collegate = 0;
      const salvate = righe.filter(x => x.scelta).map(x => {
        const rec = { id: nuovoId('b'), ...x.r, impronta: improntaBanca(x.r), collegati: x.pn ? x.pn.id : '', nota: '', inseritoDa: chi, inseritoIl: ora, modificatoDa: '', modificatoIl: '', eliminato: false };
        if (x.pn) collegate++;
        salva('banca', rec, chi, `Estratto ${dataIt(x.r.data)} ${euro(x.r.importo)} ${x.r.descrizione.slice(0, 40)}`);
        return rec;
      });
      const n = applicaRegole(ctx, salvate);
      ctx.chiudiFinestra();
      const fuori = {};
      salvate.forEach(r => { const a = r.data.slice(0, 4); if (a !== String(ctx.anno)) fuori[a] = (fuori[a] || 0) + 1; });
      ctx.disegnaAnni?.();
      const parti = [salvate.length === 1 ? '1 riga aggiunta' : salvate.length + ' righe aggiunte'];
      Object.keys(fuori).sort().forEach(a => parti.push(`${fuori[a]} nell'esercizio ${a}`));
      if (n) parti.push(`${n} ${n === 1 ? 'sistemata' : 'sistemate'} con le regole`);
      if (collegate) parti.push(`${collegate} ${collegate === 1 ? 'collegata' : 'collegate'} ai movimenti`);
      ctx.avviso(parti.join(', ') + '.');
      f.stato = 'da';
      ctx.ridisegna();
    };
  });
}

function apriRiga(ctx, id) {
  const { db } = ctx;
  const r0 = db.banca.find(x => x.id === id && !x.eliminato);
  if (!r0) { ctx.avviso('Questa riga dell\'estratto non c\'è più: forse è stata eliminata.'); ctx.ridisegna(); return; }
  let modo = String(r0.causale) === '780' ? 'giro' : /^(90|92)$/.test(String(r0.causale)) || dataPos(r0) ? (db.conti.some(c => c.id === POS_TRANSITO) ? 'giro' : 'abbina') : 'voce';
  let doc = { tipo: '', file: null, allegato: '' };
  const aperti = new Set();
  let disegnaPos = () => {};
  ctx.apriFinestra('<div class="modulo bk-finestra" id="bk"></div>', fin => {
    const box = fin.querySelector('#bk');
    const disegnaF = () => {
      const r = db.banca.find(x => x.id === id);
      if (!r) { ctx.chiudiFinestra(); return; }
      const banca = contoBanca(db);
      const perId = Object.fromEntries(db.movimenti.map(m => [m.id, m]));
      const st = statoBanca(db, r, perId);
      const regola = !st.fatto && !st.mov.length ? regolaPer(db, r) : null;
      const verso = st.residuo > 0 || (st.residuo === 0 && r.importo > 0) ? 'E' : 'U';
      const resto = Math.abs(st.residuo);
      const nomeCat = Object.fromEntries(db.categorie.map(c => [c.id, c.nome]));
      const nomeConto = Object.fromEntries(db.conti.map(c => [c.id, c.nome]));
      const usati = new Set(db.banca.filter(x => !x.eliminato).flatMap(collegatiDi));
      let candidati = st.fatto ? [] : db.movimenti.filter(m => {
        if (m.eliminato || usati.has(m.id)) return false;
        const e = effettoSuBanca(m, banca);
        if (!e || Math.sign(e) !== Math.sign(st.residuo) || Math.abs(e) > resto + 0.005) return false;
        return giorni(m.data, r.data) >= -45 && adatto(db, r, m, 10);
      }).sort((a, b) => (Math.abs(Math.abs(effettoSuBanca(a, banca)) - resto) < 0.005 ? -1 : 0) - (Math.abs(Math.abs(effettoSuBanca(b, banca)) - resto) < 0.005 ? -1 : 0) || Math.abs(giorni(a.data, r.data)) - Math.abs(giorni(b.data, r.data))).slice(0, 25);
      const dp = dataPos(r), pos = /^(90|92)$/.test(String(r.causale)) || !!dp;
      const prop = pos && !st.fatto && st.residuo > 0 ? propostaPos(db, r, resto, usati, banca, dp) : null;
      if (prop) candidati = [...prop.mov, ...candidati.filter(m => !prop.mov.includes(m))];
      const spuntati = new Set(prop && prop.esatta ? prop.mov.map(m => m.id) : []);
      const giorniProp = prop ? [...new Set(prop.mov.map(m => m.data))].map(dataIt) : [];
      const elencoGiorni = l => l.length === 1 ? `del ${l[0]}` : `dal ${l[0]} al ${l[l.length - 1]}`;
      const contoGiro = id => id === 'cassa_pal' && incassiPal.righe ? contantiPrimaDi(db, incassiPal.righe, r.data) : null;
      const testoContanti = (c, versato) => c ? `Contanti incassati in palestra ${c.da ? `dopo il versamento del ${dataIt(c.da)}` : 'finora'}: <b>${euro(c.contanti)}</b> (${c.giorni} ${c.giorni === 1 ? 'giorno' : 'giorni'} di incassi). Versati <b>${euro(versato)}</b>: ${Math.abs(c.contanti - versato) < 0.005 ? 'i conti tornano.' : c.contanti > versato ? `<b>${euro(c.contanti - versato)}</b> restano in palestra.` : `<b>${euro(versato - c.contanti)}</b> in più dei contanti registrati dalla palestra.`}` : '';
      const giroPal = st.mov.find(m => m.tipo === 'G' && m.conto === 'cassa_pal' && m.contoDest === banca);
      const giriPos = st.mov.filter(m => m.tipo === 'G' && m.conto === POS_TRANSITO && m.contoDest === banca);
      const soloGiriPos = giriPos.length > 0 && giriPos.length === st.mov.length;
      const listino = listinoSede(db, annoTessera(r.data)).filter(v => v.attiva !== false && !gratis(v));
      const catPal = categoriePalestra(db);
      const listinoPal = (palestra.voci || LISTINO_PALESTRA_BASE).map((v, i) => ({ id: 'pal' + i, nome: v.nome, prezzo: v.prezzo, categoria: catPal[v.attivita] || '' }));
      const tutteVoci = [...listino, ...listinoPal];
      const SPIEGA = {
        voce: verso === 'E' ? 'Soldi nuovi che entrano: una quota, un abbonamento, una gita, una donazione… Scegli la voce e la registro nei movimenti. Se l\'importo comprende più cose (per esempio rinnovo + abbonamento), aggiungile una alla volta finché il resto arriva a zero.' : 'Soldi che escono: una fattura, una spesa, un rimborso… Scegli la categoria e la registro nei movimenti. Se il pagamento comprende più cose, aggiungile una alla volta.',
        giro: 'Soldi della Sezione che passano da un conto all\'altro, quindi non sono né un\'entrata né un\'uscita: i contanti portati in banca, oppure l\'accredito del POS per incassi già segnati in sede o in palestra.',
        abbina: 'Il movimento è già registrato (a mano, dalla Serata in sede o dalla palestra): sceglilo qui sotto e lo collego, così non viene registrato due volte.'
      };
      const cats = db.categorie.filter(c => c.tipo === verso && c.attiva !== false).sort((a, b) => a.nome.localeCompare(b.nome));
      const altri = db.conti.filter(c => c.id !== banca);
      const deposito = String(r.causale) === '780';
      const casse = altri.filter(c => c.tipo === 'cassa').map(c => c.id);
      const cassaProbabile = () => {
        const t = String(r.descrizione).toLowerCase();
        if (casse.includes('cassa_pal') && /palestra/.test(t)) return 'cassa_pal';
        if (casse.includes('cassa') && /sede/.test(t)) return 'cassa';
        const c = contoGiro('cassa_pal'), sede = saldi(db, r.data).cassa || 0;
        if (c && casse.includes('cassa_pal') && (!casse.includes('cassa') || Math.abs(c.contanti - resto) < Math.abs(sede - resto))) return 'cassa_pal';
        return casse.includes('cassa') ? 'cassa' : casse[0] || '';
      };
      const contoIniziale = pos ? POS_TRANSITO : deposito ? cassaProbabile() : 'cassa';
      const testoCassa = id => deposito && id !== 'cassa_pal' && casse.includes(id) ? `Saldo di ${esc(nomeConto[id] || '')} al ${dataIt(r.data)}: <b>${euro(saldi(db, r.data)[id] || 0)}</b>.` : '';
      const descMov = m => m.tipo === 'G' ? `Giroconto ${m.contoDest === banca ? 'da' : 'verso'} ${nomeConto[m.contoDest === banca ? m.conto : m.contoDest] || ''}` : (nomeCat[m.categoria] || 'Senza categoria');

      box.innerHTML = `
        <h2>Riga dell'estratto</h2>
        <div class="bk-testa">
          <div><span class="muto">${dataIt(r.data)} · causale ${esc(r.causale || '–')}</span><b>${esc(r.descrizione)}</b></div>
          <span class="num ${r.importo > 0 ? 'e' : 'u'}">${segno(r.importo)}</span>
        </div>
        ${accreditoPos(r) ? '<div class="bk-pos" id="bkPos"></div>' : pos && !dp ? '<div class="spiega">Incasso POS.</div>' : ''}
        ${giroPal && incassiPal.righe ? `<div class="spiega">${testoContanti(contoGiro('cassa_pal'), giroPal.importo)}</div>` : ''}
        ${regola ? `<div class="riga-bottoni" style="justify-content:flex-start"><button type="button" class="b b-pri" id="usaRegola">Applica la regola: ${esc(regola.conto ? 'giroconto da ' + (nomeConto[regola.conto] || '') : nomeCat[regola.categoria] || '')}</button></div>` : ''}
        ${st.mov.length ? `<ul class="elenco bk-parti">${st.mov.map(m => `<li><span>${esc(descMov(m))}<br><small class="muto">${esc(m.descrizione)}${String(m.id).startsWith('bnk-') ? '' : ' · già registrato'}</small></span><span class="bk-parte"><b class="num">${segno(effettoSuBanca(m, banca))}</b><button type="button" class="link rosso" data-togli="${esc(m.id)}">Togli</button></span></li>`).join('')}</ul>` : ''}
        <div class="bk-resto ${st.fatto ? 'ok' : ''}">${st.fatto ? (soloGiriPos ? `Riga sistemata: <b class="num">${euro(sommaCent(giriPos, m => m.importo) / 100)}</b> passati dal POS al conto corrente.` : 'Tutto ripartito: la riga è sistemata.') : `Da ripartire: <b class="num">${euro(resto)}</b> ${verso === 'E' ? 'in entrata' : 'in uscita'}`}</div>
        ${st.fatto ? '' : `
        <h3 class="bk-domanda">Che cos'è questo importo?</h3>
        <div class="seg bk-modi" role="group" aria-label="Che cos'è">
          <button type="button" data-modo="voce" aria-pressed="${modo === 'voce'}">${verso === 'E' ? 'Un\'entrata nuova' : 'Un\'uscita nuova'}</button><button type="button" data-modo="giro" aria-pressed="${modo === 'giro'}">Uno spostamento tra conti</button><button type="button" data-modo="abbina" aria-pressed="${modo === 'abbina'}">Già registrato${candidati.length ? ` (${candidati.length})` : ''}</button>
        </div>
        <p class="bk-spiega">${SPIEGA[modo]}</p>
        ${modo === 'voce' ? `
          ${verso === 'E' ? `<div class="bk-listini">
            <div><span class="bk-lis-tit">Listino sede</span><div class="sede-voci">${listino.map(v => `<button type="button" class="chip" data-lis="${esc(v.id)}">${esc(v.nome)} <small>${v.prezzo ? euro(v.prezzo) : 'importo libero'}</small></button>`).join('')}</div></div>
            <div><span class="bk-lis-tit">Listino palestra <small class="muto">${palestra.voci ? 'letto dal gestionale della palestra' : ctx.modalita === 'google' && db.impostazioni.ponteId && !palestra.letto ? 'lettura in corso…' : 'prezzi di base'}</small></span><div class="sede-voci">${listinoPal.map(v => `<button type="button" class="chip" data-lis="${esc(v.id)}">${esc(v.nome)} <small>${euro(v.prezzo)}</small></button>`).join('')}</div></div>
          </div>` : ''}
          <div class="due">
            <label class="campo">Categoria<select id="pCat"><option value="">– scegli –</option>${cats.map(c => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('')}</select></label>
            <label class="campo">Importo<input type="text" inputmode="decimal" id="pImp" value="${String(resto).replace('.', ',')}"></label>
          </div>
          <label class="campo">Descrizione<input type="text" id="pDes" value="${esc(r.descrizione)}" maxlength="200"></label>
          ${verso === 'U' ? `
          <div class="campo">Documento<div class="seg" role="group" aria-label="Tipo di documento">${TIPI_DOC.map(([k, n]) => `<button type="button" data-doc="${k}" aria-pressed="${doc.tipo === k}">${n}</button>`).join('')}</div><small class="muto">Ripremi il tipo scelto per toglierlo.</small></div>
          <div class="due">
            <label class="campo">Numero del documento (facoltativo)<input type="text" id="pNum" maxlength="60" placeholder="Es. 123/2026"></label>
            <div class="campo">Foto o PDF del documento<div id="pAll"></div></div>
          </div>` : `
          <div id="pCtb" hidden>
            <div class="due">
              <label class="campo">Da chi<input type="text" id="pDa" maxlength="120"></label>
              <label class="campo" id="pProgL">Progetto o finalità<input type="text" id="pProg" maxlength="200" placeholder="facoltativo"></label>
            </div>
            <label class="campo" id="pScadL" hidden>Da rendicontare entro<input type="date" id="pScad"></label>
            <div class="voce-info" style="margin-top:10px">La ritrovi in Contributi e donazioni per la ricevuta o il rendiconto.</div>
          </div>`}
          <div class="riga-bottoni"><span></span><button type="button" class="b b-pri" id="pAgg">Aggiungi</button></div>`
        : modo === 'giro' ? `
          <div class="due">
            <label class="campo">${verso === 'E' ? 'Dal conto' : 'Verso il conto'}<select id="gConto">${altri.map(c => `<option value="${esc(c.id)}"${c.id === contoIniziale ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
            <label class="campo">Importo<input type="text" inputmode="decimal" id="gImp" value="${String(resto).replace('.', ',')}"></label>
          </div>
          ${deposito ? '<div class="spiega">Versamento di contanti: scegli se vengono dalla Cassa sede o dalla Cassa palestra. Ho preselezionato quella più probabile, ma non registro niente finché non premi il bottone.</div>' : ''}
          <p class="muto" style="margin:0">Per i versamenti di contanti e gli incassi POS già registrati in sede o in palestra: spostano soldi tra conti della Sezione, non entrano nel bilancio.</p>
          <div class="spiega" id="gPal"${contoGiro(contoIniziale) || testoCassa(contoIniziale) ? '' : ' hidden'}></div>
          <div class="riga-bottoni"><span></span><button type="button" class="b b-pri" id="gAgg">Aggiungi giroconto</button></div>`
        : candidati.length ? `${prop ? (prop.esatta
            ? `<div class="spiega">Proposta: gli incassi POS ${elencoGiorni(giorniProp)} fanno esattamente <b>${euro(prop.somma)}</b>. Li ho già spuntati: controlla e premi Abbina.</div>`
            : `<div class="spiega warn">Nessuna combinazione di giorni torna al centesimo. La più vicina: incassi POS ${elencoGiorni(giorniProp)} = <b>${euro(prop.somma)}</b>, ${prop.somma < resto ? `mancano <b>${euro(resto - prop.somma)}</b>` : `<b>${euro(prop.somma - resto)}</b> di troppo`}. Non ho spuntato niente: forse c'è un incasso non registrato.</div>`) : ''}
          <ul class="elenco bk-cand">${candidati.map(m => `<li><label><input type="checkbox" value="${esc(m.id)}"${spuntati.has(m.id) ? ' checked' : ''}> <span>${dataIt(m.data)} · ${esc(m.descrizione)}<br><small class="muto">${esc(descMov(m))}</small></span></label><b class="num">${segno(effettoSuBanca(m, banca))}</b></li>`).join('')}</ul>
          <div class="riga-bottoni"><span class="muto" id="cSomma"></span><button type="button" class="b b-pri" id="cAgg" disabled>Abbina</button></div>`
        : '<p class="muto">Nessun movimento del conto corrente, già registrato e non abbinato, che possa corrispondere.</p>'}`}
        <div class="err" id="pErr" role="alert"></div>
        <div class="riga-bottoni bk-piede">
          <span>${st.mov.length ? '' : '<button type="button" class="b b-peri" id="togliRiga">Elimina la riga</button>'}</span>
          <button type="button" class="b" id="chiudi">Chiudi</button>
        </div>`;

      const $ = s => box.querySelector(s);
      disegnaPos = () => {
        const p = $('#bkPos');
        if (!p) return;
        p.querySelectorAll('[data-ap]').forEach(d => { if (d.open) aperti.add(d.dataset.ap); else aperti.delete(d.dataset.ap); });
        p.innerHTML = riquadroPos(db, r, perId, incassiPal.righe, ctx.modalita === 'google' && !!db.impostazioni.ponteId && !incassiPal.letto, aperti);
        p.querySelectorAll('[data-ap]').forEach(d => d.ontoggle = () => { if (d.open) aperti.add(d.dataset.ap); else aperti.delete(d.dataset.ap); });
      };
      disegnaPos();
      const err = t => { $('#pErr').textContent = t; };
      const leggi = (campo) => { const n = leggiImporto($(campo).value); return Number.isFinite(n) && n > 0 && n <= resto + 0.005 ? n : NaN; };
      const firma = verso === 'E' ? 1 : -1;
      $('#chiudi').onclick = () => ctx.chiudiFinestra();
      box.querySelectorAll('[data-modo]').forEach(b => b.onclick = () => { modo = b.dataset.modo; disegnaF(); });
      const ur = $('#usaRegola');
      if (ur) ur.onclick = () => { collega(ctx, r, movimentoRegola(db, r, regola), true); disegnaF(); };
      box.querySelectorAll('[data-lis]').forEach(b => b.onclick = () => {
        const v = tutteVoci.find(x => x.id === b.dataset.lis);
        $('#pImp').value = v.prezzo ? String(v.prezzo).replace('.', ',') : String(resto).replace('.', ',');
        if (v.categoria) $('#pCat').value = v.categoria;
        $('#pDes').value = v.nome;
        aggCtb();
      });
      const contributo = () => verso === 'E' && $('#pCat') ? tipoContributo(db, { categoria: $('#pCat').value }) : null;
      const aggCtb = () => {
        const c = $('#pCtb');
        if (!c) return;
        const t = contributo(), rend = !!t && (t.id === 'cinque' || t.id === 'pubblico');
        c.hidden = !t;
        $('#pProgL').hidden = !t || t.id === 'donazione';
        $('#pScadL').hidden = !rend;
        if (t && t.id === 'cinque' && !$('#pScad').value) $('#pScad').value = `${Number(r.data.slice(0, 4)) + 1}${r.data.slice(4)}`;
      };
      if ($('#pCat')) { $('#pCat').addEventListener('change', aggCtb); aggCtb(); }
      const aggNum = () => { const n = $('#pNum'); if (n) n.placeholder = doc.tipo || doc.file || doc.allegato ? `Se lo lasci vuoto: ${numAuto(doc.tipo, r.data)}` : 'Es. 123/2026'; };
      const disegnaAll = () => {
        const a = $('#pAll');
        if (!a) return;
        const url = linkDocumento(doc.allegato);
        a.innerHTML = doc.file ? `<span class="sp-file">📎 ${esc(doc.file.name)} <button type="button" class="link" id="pTogli">togli</button></span>`
          : doc.allegato ? `<span class="sp-file">📎 ${url ? `<a href="${esc(url)}" data-allegato="${esc(doc.allegato)}">Apri il documento</a>` : 'Documento allegato (simulazione)'} <button type="button" class="link" id="pTogli">togli</button></span>`
          : `<label class="b sp-scegli">Scegli foto o PDF<input type="file" id="pFile" accept="image/*,application/pdf" hidden></label>`;
        const t = $('#pTogli'); if (t) t.onclick = () => { doc.file = null; doc.allegato = ''; disegnaAll(); };
        const i = $('#pFile'); if (i) i.onchange = () => { doc.file = i.files[0] || null; disegnaAll(); };
        aggNum();
      };
      disegnaAll();
      box.querySelectorAll('[data-doc]').forEach(b => b.onclick = () => {
        doc.tipo = doc.tipo === b.dataset.doc ? '' : b.dataset.doc;
        box.querySelectorAll('[data-doc]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.doc === doc.tipo)));
        aggNum();
      });
      const pa = $('#pAgg');
      if (pa) pa.onclick = async () => {
        const imp = leggi('#pImp');
        if (!$('#pCat').value) return err('Scegli la categoria.');
        if (!imp) return err(`Scrivi un importo tra 0,01 e ${euro(resto)}.`);
        const t = contributo(), da = t ? $('#pDa').value.trim() : '';
        if (t && !da) return err('Scrivi da chi arriva il contributo.');
        const descrizione = $('#pDes').value.trim(), extra = {};
        if (verso === 'U') {
          if (doc.file) {
            pa.disabled = true; pa.textContent = 'Carico il documento…'; err('');
            try { doc.allegato = await caricaDocumento(doc.file, `${r.data} ${descrizione || r.descrizione}`); doc.file = null; }
            catch (er) { err('Documento non caricato: ' + er.message); pa.disabled = false; pa.textContent = 'Aggiungi'; return; }
          }
          const numero = $('#pNum').value.trim();
          Object.assign(extra, { tipoDoc: doc.tipo, documento: numero || (doc.tipo || doc.allegato ? numAuto(doc.tipo, r.data) : ''), allegato: doc.allegato });
        }
        const mov = movimentoBanca(db, r, prossimoN(db, r), { categoria: $('#pCat').value, importo: firma * imp, descrizione, ...extra });
        collega(ctx, r, mov, true);
        if (t) {
          const chi = ctx.utente.nome, rend = t.id === 'cinque' || t.id === 'pubblico';
          salva('contributi', { id: 'ctb-' + mov.id, movimento: mov.id, da, progetto: t.id === 'donazione' ? '' : $('#pProg').value.trim(), scadenza: rend ? $('#pScad').value : '',
            spese: '', ricevuta: '', ricevutaIl: '', rendicontatoIl: '', inseritoDa: chi, inseritoIl: new Date().toISOString(), eliminato: false }, chi, `Contributo da ${da}`);
        }
        doc = { tipo: '', file: null, allegato: '' };
        disegnaF();
      };
      const ga = $('#gAgg');
      if (ga) ga.onclick = () => {
        const imp = leggi('#gImp');
        if (!imp) return err(`Scrivi un importo tra 0,01 e ${euro(resto)}.`);
        collega(ctx, r, movimentoBanca(db, r, prossimoN(db, r), { conto: $('#gConto').value, importo: firma * imp }), true);
        disegnaF();
      };
      const gc = $('#gConto');
      const aggPal = () => {
        const c = contoGiro(gc.value), s = testoCassa(gc.value), box2 = $('#gPal');
        box2.hidden = !c && !s;
        if (s && !c) box2.innerHTML = s;
        if (c) { const v = leggiImporto($('#gImp').value); box2.innerHTML = testoContanti(c, Number.isFinite(v) ? v : 0); }
      };
      if (gc) { gc.addEventListener('change', aggPal); $('#gImp').addEventListener('input', aggPal); aggPal(); }
      const caselle = [...box.querySelectorAll('.bk-cand input')];
      const ca = $('#cAgg');
      const somma = () => {
        const tot = caselle.filter(x => x.checked).reduce((t, x) => t + Math.abs(effettoSuBanca(perId[x.value], banca)), 0);
        const ok = tot > 0 && tot <= resto + 0.005;
        ca.disabled = !ok;
        $('#cSomma').textContent = tot ? `Selezionati ${euro(tot)}${tot > resto + 0.005 ? ' · troppo' : ''}` : '';
      };
      caselle.forEach(c => c.onchange = somma);
      if (ca) somma();
      if (ca) ca.onclick = () => {
        let rr = r;
        caselle.filter(x => x.checked).forEach(x => { rr = collega(ctx, rr, perId[x.value], false); });
        disegnaF();
      };
      box.querySelectorAll('[data-togli]').forEach(b => b.onclick = () => {
        const mid = b.dataset.togli, chi = ctx.utente.nome, m = perId[mid];
        if (String(mid).startsWith('bnk-')) { elimina('movimenti', mid, chi, `${m.descrizione} ${euro(m.importo)} (tolto dalla riga dell'estratto)`); togliContributo(ctx, mid); }
        salva('banca', { ...r, collegati: collegatiDi(r).filter(x => x !== mid).join(' '), modificatoDa: chi, modificatoIl: new Date().toISOString() }, chi, `Estratto ${dataIt(r.data)}: tolto ${m.descrizione}`);
        disegnaF();
      });
      const tr = $('#togliRiga');
      if (tr) tr.onclick = () => {
        if (tr.dataset.conferma !== '1') { tr.dataset.conferma = '1'; tr.textContent = 'Conferma: elimina la riga'; return; }
        elimina('banca', r.id, ctx.utente.nome, `Estratto ${dataIt(r.data)} ${euro(r.importo)} ${r.descrizione.slice(0, 40)}`);
        ctx.chiudiFinestra(); ctx.avviso('Riga dell\'estratto eliminata.');
      };
    };
    const pid = String(db.impostazioni.ponteId || ''), chiave = ctx.modalita + '|' + pid, ora = Date.now();
    if (palestra.chiave !== chiave) palestra = { voci: null, letto: false, chiave, quando: 0 };
    if (incassiPal.chiave !== chiave) incassiPal = { righe: null, letto: false, chiave, quando: 0 };
    if (ctx.modalita !== 'google') { const p = ponteSimulazione(); incassiPal = { righe: p && p.righe.length ? p.righe : null, letto: true, chiave, quando: ora }; }
    disegnaF();
    const ridisegnaSe = (prima, dopo) => { if (prima !== dopo && fin.open && box.isConnected) disegnaF(); };
    if (ctx.modalita === 'google' && pid && ora - palestra.quando > DURATA) {
      const prima = JSON.stringify(palestra.voci);
      palestra.quando = ora;
      leggiListinoPonte(pid)
        .then(v => { if (palestra.chiave === chiave) palestra = { voci: v.length ? v : null, letto: true, chiave, quando: ora }; })
        .catch(() => { if (palestra.chiave === chiave) palestra = { ...palestra, letto: true, quando: 0 }; })
        .then(() => ridisegnaSe(prima, JSON.stringify(palestra.voci)));
    }
    if (ctx.modalita === 'google' && pid && ora - incassiPal.quando > DURATA) {
      const prima = JSON.stringify(incassiPal.righe);
      incassiPal.quando = ora;
      leggiPonteTutto(pid)
        .then(p => { if (incassiPal.chiave === chiave) incassiPal = { righe: p.transazioni && p.transazioni.length ? p.transazioni : p.serate, letto: true, chiave, quando: ora }; })
        .catch(() => { if (incassiPal.chiave === chiave) incassiPal = { ...incassiPal, letto: true, quando: 0 }; })
        .then(() => { const dopo = JSON.stringify(incassiPal.righe); if (prima === dopo && fin.open && box.isConnected) disegnaPos(); else ridisegnaSe(prima, dopo); });
    }
    fin.addEventListener('close', () => ctx.ridisegna(), { once: true });
  });
}
