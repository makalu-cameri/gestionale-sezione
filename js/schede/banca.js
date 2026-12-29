import { salva, salvaMolti, salvaImpostazioni, elimina, leggiPonteTutto, caricaDocumento, linkDocumento, ponteSimulazione } from '../dati.js';
import {
  euro, esc, dataIt, oggi, sedeAttive, nuovoId, leggiImporto, MESI, listinoSede, vociSedeTutte, daContributi, gratis, annoTessera, vociDavanti, GRUPPI_SEDE, gruppoSede, CONSEGNA, consegnaDi,
  leggiEstratto, improntaBanca, contoBanca, collegatiDi, incassiDi, effettoSuBanca, statoBanca, regolaPer, regoleBanca, movimentoBanca, traUnAnno, dataPos, POS_TRANSITO, nomeTransito,
  categoriePalestra, contantiPrimaDi, TIPI_DOC, SCELTE_DOC, tipoContributo, saldi, contabili, nomeCompleto, tondo, titoloMovimento } from '../modello.js';
import { apriRegistrazione, registraVisita } from './sede.js';
import { donazioneQui } from './contributi.js';
import { spesaQui } from './spese.js';
import { origine } from '../origine.js';

let f = { stato: '', mese: '', q: '' };
const scelte = new Set();
let ritorno = null;
let ultima = null;
window.addEventListener('hashchange', () => { ultima = null; });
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

export function metodoMov(db, m) {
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

export function metodoRiga(r) {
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

const RE_PRIMA = /\s*\[prima (\S+) (-?\d+) (\S+)\]/g;
const primaDi = (r, mid) => { for (const x of String((r && r.nota) || '').matchAll(RE_PRIMA)) if (x[1] === mid) return { c: Number(x[2]), conto: x[3] }; return null; };
const senzaPrima = (r, mid) => String(r.nota || '').replace(RE_PRIMA, (t, i) => i === mid ? '' : t).trim();
const conPrima = (r, m) => `${senzaPrima(r, m.id)} [prima ${m.id} ${cent(m.importo)} ${m.conto}]`.trim();

function togliContributo(ctx, mid) {
  const c = (ctx.db.contributi || []).find(x => x.movimento === mid && !x.eliminato);
  if (c) elimina('contributi', c.id, ctx.utente.nome, `tolto con il movimento dell'estratto conto`);
}

export function togliSpesa(ctx, m) {
  const { db } = ctx, chi = ctx.utente.nome;
  if (db.movimenti.some(x => !x.eliminato && [tornaDa(x), resoDi(x)].includes(m.id))) return 'Una parte di questi soldi è tornata indietro: togli prima quella, in Banca.';
  for (const r of db.banca.filter(x => !x.eliminato && collegatiDi(x).includes(m.id))) {
    salva('banca', { ...r, collegati: collegatiDi(r).filter(x => x !== m.id).join(' '), nota: senzaPrima(r, m.id), modificatoDa: chi, modificatoIl: new Date().toISOString() }, chi, `Estratto ${dataIt(r.data)} ${euro(r.importo)}: tolto ${m.descrizione}`);
  }
  elimina('movimenti', m.id, chi, `${m.descrizione} ${euro(m.importo)}`);
  togliContributo(ctx, m.id);
  return '';
}

function eliminaRighe(ctx, ids) {
  const { db } = ctx, chi = ctx.utente.nome;
  let mov = 0;
  const copie = [];
  if (ids.some(id => db.movimenti.some(m => !m.eliminato && eMancanti(m) && numBnk(m.id, id) && ricevutiDi(db, m.id).some(x => !ids.some(j => numBnk(x.id, j)))))) { ctx.avviso('I mancanti di questa riga li hai già ricevuti con un\'altra riga: togli prima la spunta lì.'); return null; }
  for (const id of ids) {
    const r = db.banca.find(x => x.id === id && !x.eliminato);
    if (!r) continue;
    copie.push(['banca', { ...r }]);
    for (const mid of new Set([...collegatiDi(r), ...db.movimenti.filter(m => !m.eliminato && numBnk(m.id, r.id)).map(m => m.id)])) {
      if (String(mid).startsWith('bnk-') && db.movimenti.some(m => m.id === mid && !m.eliminato)) { copie.push(['movimenti', { ...db.movimenti.find(m => m.id === mid) }]); const ct = (db.contributi || []).find(x => x.movimento === mid && !x.eliminato); if (ct) copie.push(['contributi', { ...ct }]); elimina('movimenti', mid, chi, `tolto con la riga dell'estratto ${dataIt(r.data)}`); togliContributo(ctx, mid); mov++; }
    }
    elimina('banca', r.id, chi, `Estratto ${dataIt(r.data)} ${euro(r.importo)} ${r.descrizione.slice(0, 40)}`);
    scelte.delete(id);
  }
  if (copie.length) ultima = { r: copie[0][1], copie };
  return mov;
}
function annullaElimina(ctx) {
  const chi = ctx.utente.nome; ultima.copie.forEach(([tab, x]) => salva(tab, { ...x, eliminato: false }, chi, `Rimessa la riga dell'estratto ${dataIt(ultima.r.data)} ${euro(ultima.r.importo)}`)); ultima = null;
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

function regoleNuove(ctx) {
  const { db } = ctx, ora = JSON.stringify(regoleBanca(db));
  if (db.impostazioni.bancaRegoleFatte === ora) return;
  const tolte = new Set(db.movimenti.filter(m => m.eliminato && String(m.id).startsWith('bnk-')).map(m => m.id));
  const righe = db.banca.filter(r => !r.eliminato && ![...tolte].some(id => id.startsWith(`bnk-${r.id}-`)));
  const n = applicaRegole(ctx, righe);
  salvaImpostazioni({ bancaRegoleFatte: ora }, ctx.utente.nome);
  if (n) ctx.avviso(`${n} ${n === 1 ? 'riga sistemata' : 'righe sistemate'} con le regole.`, true);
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
const transito = (m, banca) => m.tipo === 'G' && ((m.conto === POS_TRANSITO && m.contoDest === banca) || (m.conto === banca && m.contoDest === POS_TRANSITO));
const fonteDi = m => (/^(sed|pal|rim|cnt)-/.exec(String(m.id)) || [])[1] || '';
const piatto = t => ` ${String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
const PAROLE_BANCA = new Set(['bon', 'da', 'vs', 'favore', 'bonif', 'del', 'di', 'de', 'la', 'le', 'pos', 'inc', 'per']);
const GENERICHE = new Set(['vostra', 'vostro', 'disposizione', 'disp', 'favore', 'bonif', 'bonifico', 'bon', 'addebito', 'accredito', 'pagamento', 'pag', 'carte', 'credit', 'credito', 'sdd', 'rif', 'fatt', 'fattura', 'srl', 'spa', 'snc', 'sas', 'per', 'del', 'della', 'dei', 'delle', 'dal', 'alla', 'inc', 'pos', 'causale', 'ordinante', 'sepa', 'core', 'commissioni', 'comm', 'canone']);
const paroleDi = t => new Set(piatto(t).trim().split(' ').filter(w => w.length >= 3 && !/\d/.test(w) && !GENERICHE.has(w)));
const spostaGiorno = (d, n) => { const x = new Date(d + 'T12:00:00Z'); if (isNaN(x)) return ''; x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const giornoSett = (d, grande) => { const x = new Date(d + 'T12:00:00Z'); if (isNaN(x)) return ''; const g = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'][x.getUTCDay()]; return grande ? g[0].toUpperCase() + g.slice(1) : g; };
const giornoCorto = (d, rif) => String(d).slice(0, 4) === String(rif).slice(0, 4) ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : dataIt(d);
const soldiC = c => `${c < 0 ? '−' : ''}${euro(Math.abs(c) / 100)}`;
const cifra = n => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2).replace('.', ',');
const rifDoc = m => !m.documento || ['Estratto conto', 'Serata in sede', 'Ponte palestra'].includes(m.documento) ? '' : m.documento === numAuto(m.tipoDoc, m.data) ? m.documento : [nomeDoc(m.tipoDoc), m.documento].filter(Boolean).join(' ');
const elencoNomi = l => l.length <= 3 ? (l.length > 1 ? `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}` : l.join('')) : `${l.slice(0, 2).join(', ')} e altri ${l.length - 2}`;
const quanti = (n, uno, tanti) => `${n} ${n === 1 ? uno : tanti}`;
const trovaCognome = (x, desc) => x.tipo === 'sede' && !!x.cognomeP.trim() && !PAROLE_BANCA.has(x.cognomeP.trim()) && desc.includes(x.cognomeP);
const nomeContoDi = (db, id) => (db.conti.find(c => c.id === id) || {}).nome || id || '';
const daConto = (db, id) => id === POS_TRANSITO ? `«${nomeTransito(db)}»` : nomeContoDi(db, id);
const proposte = new Map();

function cassaProbabile(db, r, resto) {
  const banca = contoBanca(db), casse = casseVere(db).map(c => c.id);
  const t = String(r.descrizione).toLowerCase();
  if (casse.includes('cassa_pal') && /palestra/.test(t)) return 'cassa_pal';
  if (casse.includes('cassa') && /sede/.test(t)) return 'cassa';
  const c = casse.includes('cassa_pal') && incassiPal.righe ? contantiPrimaDi(db, incassiPal.righe, r.data) : null;
  if (c && (!casse.includes('cassa') || Math.abs(c.contanti - resto) < Math.abs((saldi(db, r.data).cassa || 0) - resto))) return 'cassa_pal';
  return casse.includes('cassa') ? 'cassa' : casse[0] || '';
}

function raggruppa(righe, prendi, nome = k => k) {
  const padre = new Map(), primo = new Map();
  const su = x => { let y = x; while (padre.get(y) !== y) y = padre.get(y); while (padre.get(x) !== y) { const n = padre.get(x); padre.set(x, y); x = n; } return y; };
  for (const r of righe) {
    padre.set(r, r);
    for (const k of prendi(r)) { const p = primo.get(k); if (!p) primo.set(k, r); else { const a = su(p), b = su(r); if (a !== b) padre.set(b, a); } }
  }
  const gruppi = new Map();
  for (const r of righe) { const g = su(r); let x = gruppi.get(g); if (!x) gruppi.set(g, x = { righe: [], chiavi: [] }); x.righe.push(r); }
  const visti = new Set();
  for (const r of righe) { const x = gruppi.get(su(r)); for (const k of prendi(r)) if (!visti.has(k)) { visti.add(k); x.chiavi.push(nome(k)); } }
  return { di: r => padre.has(r) ? gruppi.get(su(r)) : { righe: [r], chiavi: [] }, radice: k => primo.has(k) ? gruppi.get(su(primo.get(k))) : null };
}

const confermati = r => incassiDi(r).filter(k => k[0] !== '?');
const proposti_ = r => incassiDi(r).filter(k => k[0] === '?').map(k => k.slice(1));
const baseDi = k => { const i = k.indexOf('='); return i < 0 ? k : k.slice(0, i); };
const pezzoDi = k => { const i = k.indexOf('='); return i < 0 ? null : Math.round(Number(k.slice(i + 1))) || 0; };
const SALE = '\u0001';
const conSale = r => confermati(r).map(k => k.includes('=') ? r.id + SALE + k : k);
const senzaSale = k => { const i = k.indexOf(SALE); return i < 0 ? k : k.slice(i + 1); };
const gettone = (v, c = v.c) => c === (v.pieno === undefined ? v.c : v.pieno) && !v.parziale ? baseDi(v.k) : `${baseDi(v.k)}=${c}`;
const notaPezzo = (ix, v, r, extra = []) => {
  const l = [...new Set([...extra, ...((ix.pezzi.get(v.base || v.k) || {}).righe || [])])].filter(x => x.id !== r.id);
  return `di ${soldiC(v.pieno)}${l.length ? `, il resto è ${l.length > 1 ? 'sulle righe' : 'sulla riga'} da ${elencoNomi(l.map(x => soldiC(cent(x.importo))))}` : ''}`;
};

function indice(db, via) {
  const banca = contoBanca(db), perId = {};
  for (const m of db.movimenti) perId[m.id] = m;
  const vive = db.banca.filter(r => !r.eliminato);
  const collegati = new Set();
  for (const r of vive) for (const id of collegatiDi(r)) collegati.add(id);
  const gruppi = raggruppa(vive, conSale, senzaSale);
  const usati = new Map(), proposti = new Map();
  for (const r of vive) for (const k of confermati(r)) if (!usati.has(k)) usati.set(k, gruppi.di(r));
  for (const k of via || []) if (k.startsWith('d:')) collegati.add(k.slice(2)); else if (!usati.has(k)) usati.set(k, { righe: [], chiavi: [] });
  const pezzi = new Map(), spartite = [];
  for (const r of vive) {
    const met = accreditoPos(r) ? 'POS' : metodoRiga(r);
    for (const k of confermati(r)) { const n = pezzoDi(k); if (n === null) continue; const b = baseDi(k); let x = pezzi.get(b); if (!x) pezzi.set(b, x = { c: {}, righe: [] }); x.c[met] = (x.c[met] || 0) + n; x.righe.push(r); }
  }
  for (const k of via || []) if (k.includes('=') && !usati.has(baseDi(k))) usati.set(baseDi(k), { righe: [], chiavi: [] });
  const presiDi = k => { const p = pezzi.get(k); return p ? Object.values(p.c).reduce((t, n) => t + n, 0) : 0; };
  const visite = new Map();
  for (const x of db.sede || []) {
    const k = String(x.visita || x.id);
    let v = visite.get(k);
    if (!v) visite.set(k, v = { k: 'v:' + k, id: k, tipo: 'sede', data: x.data, nome: '', cognome: '', vive: 0, cent: {}, voci: {}, cat: {} });
    if (x.eliminato) { if (!v.vive && !v.nome) Object.assign(v, { nome: nomeCompleto(x), cognome: x.cognome || '', data: x.data }); continue; }
    if (!v.vive) Object.assign(v, { nome: nomeCompleto(x), cognome: x.cognome || '', data: x.data });
    v.vive++;
    const c = cent(x.importo);
    if (!x.metodo || !c) continue;
    v.cent[x.metodo] = (v.cent[x.metodo] || 0) + c;
    (v.voci[x.metodo] || (v.voci[x.metodo] = [])).push(x.descrizione);
    (v.cat[x.metodo] || (v.cat[x.metodo] = new Set())).add(x.categoria || 'senza');
  }
  for (const v of visite.values()) {
    const p = pezzi.get(v.k);
    v.lib = { POS: Math.max(0, (v.cent.POS || 0) - (p ? p.c.POS || 0 : 0)), Bonifico: Math.max(0, (v.cent.Bonifico || 0) - (p ? p.c.Bonifico || 0 : 0)) };
    if (p && v.vive && !v.lib.POS && !v.lib.Bonifico && !usati.has(v.k)) { usati.set(v.k, { righe: p.righe, chiavi: [] }); v.spartita = true; spartite.push(v); }
  }
  for (const [k, p] of pezzi) if (k.startsWith('m:') && !usati.has(k)) { const m = perId[k.slice(2)]; if (m && !m.eliminato && cent(m.importo) - presiDi(k) <= 0) usati.set(k, { righe: p.righe, chiavi: [] }); }
  const tutti = raggruppa(vive, r => [...conSale(r), ...proposti_(r).filter(k => !usati.has(k))], senzaSale);
  for (const r of vive) for (const k of proposti_(r)) if (!usati.has(k) && !proposti.has(k)) proposti.set(k, r);
  const altrove = (v, met) => [...(v.cat[met] || [])].some(c => { const m = perId[`sed-${v.data}-${c}-${met.toLowerCase()}`]; return m && !m.eliminato && (m.conto !== POS_TRANSITO || collegati.has(m.id)); });
  const voci = [], perData = new Map(), perDiff = new Map(), perDp = new Map(), perCognome = new Map();
  const metti = (mappa, k, x) => { const l = mappa.get(k); if (l) l.push(x); else mappa.set(k, [x]); };
  for (const v of visite.values()) {
    if (!v.vive) continue;
    v.cognomeP = piatto(v.cognome);
    v.cerca = piatto(`${v.nome} ${Object.values(v.voci).flat().join(' ')}`);
    v.ok = { POS: v.lib.POS > 0 && !altrove(v, 'POS'), Bonifico: v.lib.Bonifico > 0 && !altrove(v, 'Bonifico') };
    if (!v.ok.POS && !v.ok.Bonifico) continue;
    voci.push(v);
    metti(perData, v.data, v);
    const w = v.cognomeP.trim().split(' ')[0];
    if (w && v.ok.Bonifico) metti(perCognome, w, v);
  }
  for (const m of db.movimenti) {
    const id = String(m.id);
    if (m.eliminato || m.conto !== POS_TRANSITO || collegati.has(id) || (m.tipo !== 'E' && m.tipo !== 'U') || id.startsWith('sed-')) continue;
    if (id.startsWith('pal-')) {
      if (m.tipo !== 'E') continue;
      const x = { k: 'm:' + id, tipo: 'pal', data: m.data, m, met: metodoMov(db, m) || 'POS', c: cent(m.importo) - presiDi('m:' + id), cerca: piatto(m.descrizione) };
      if (x.c <= 0) continue;
      voci.push(x); metti(perData, m.data, x);
      continue;
    }
    const x = { k: 'm:' + id, tipo: 'diff', data: m.data, m, c: m.tipo === 'E' ? cent(m.importo) : -cent(m.importo), cerca: piatto(m.descrizione) };
    voci.push(x);
    for (const [, g, mm, a] of String(m.descrizione || '').matchAll(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g)) metti(perDiff, `${a}-${mm}-${g}`, x);
  }
  for (const r of vive) if (accreditoPos(r)) metti(perDp, dataPos(r), r);
  const stati = new Map(), statiG = new Map(), pos = new Map();
  let liberi = null, archivio = null;
  const ix = { db, banca, perId, collegati, gruppi, tutti, usati, proposti, pezzi, spartite, visite, voci, perData, perDiff, perCognome, transitoC: db.conti.some(c => c.id === POS_TRANSITO), divise: new Map() };
  ix.st = r => {
    let s = stati.get(r);
    if (!s) {
      s = statoBanca(db, r, perId);
      s.giri = s.mov.filter(m => transito(m, banca));
      s.diretti = s.mov.filter(m => !transito(m, banca));
      s.T = sommaCent(s.giri, m => effettoSuBanca(m, banca));
      s.R = cent(s.residuo);
      stati.set(r, s);
    }
    return s;
  };
  ix.metodoDi = righe => { const l = [...new Set(righe.map(r => accreditoPos(r) ? 'POS' : metodoRiga(r)))]; return l.length === 1 ? l[0] : ''; };
  ix.conti = (chiavi, met) => {
    const voci = chiavi.map(k => voceDi(ix, k, met)).filter(Boolean);
    let S = 0, D = 0;
    for (const v of voci) if (!v.morta) { if (v.tipo === 'diff') D += v.c; else if (v.tipo !== 'banca') S += v.c; }
    return { voci, S, D };
  };
  ix.statoGruppo = g => {
    let s = statiG.get(g);
    if (!s) {
      const met = ix.metodoDi(g.righe);
      s = { ...ix.conti(g.chiavi, met), met, T: g.righe.reduce((t, r) => t + ix.st(r).T, 0) };
      s.scarto = s.T - s.S - s.D;
      statiG.set(g, s);
    }
    return s;
  };
  ix.valida = k => {
    if (usati.has(k)) return false;
    const v = voceDi(ix, k, '');
    return !!v && !v.morta && !(v.tipo === 'banca' && collegati.has(v.m.id));
  };
  ix.viva = r => proposti_(r).some(k => { if (!ix.valida(k)) return false; const v = voceDi(ix, k, ''), R = ix.st(r).R; return v.tipo !== 'banca' || (!!v.c && Math.sign(v.c) === Math.sign(R) && Math.abs(v.c) <= Math.abs(R)); });
  ix.posDi = dp => {
    if (pos.has(dp)) return pos.get(dp);
    let esito = null;
    const righe = ix.transitoC ? (perDp.get(dp) || []).filter(r => { const s = ix.st(r); return (s.T > 0 || s.R > 0) && !ix.viva(r); }) : [];
    const senza = righe.filter(r => !confermati(r).length);
    if (senza.length) {
      const gg = [...new Set(righe.filter(r => confermati(r).length).map(r => gruppi.di(r)))].filter(g => ix.statoGruppo(g).scarto !== 0 && !g.righe.some(ix.viva));
      const scrivi = [...new Set([...gg.flatMap(g => g.righe), ...senza])];
      const dentro = new Set(scrivi);
      const tenute = [...new Set(gg.flatMap(g => g.chiavi))];
      const giri = senza.filter(r => ix.st(r).R > 0).map(r => ({ r, c: ix.st(r).R }));
      const B = scrivi.reduce((t, r) => t + ix.st(r).T, 0) + giri.reduce((t, x) => t + x.c, 0);
      const fuori = x => usati.has(x.k) || (proposti.has(x.k) && !dentro.has(proposti.get(x.k)));
      const base = [...new Set([...(perData.get(dp) || []).filter(x => importoDi(x, 'POS') > 0), ...(perDiff.get(dp) || [])])].filter(x => !fuori(x));
      const cg = ix.conti(tenute, 'POS');
      const manca = B - cg.S - cg.D - base.reduce((t, x) => t + importoDi(x, 'POS'), 0);
      let dopo = [];
      if (manca > 0) {
        const extra = [1, 2].flatMap(n => (perData.get(spostaGiorno(dp, n)) || []).filter(x => importoDi(x, 'POS') > 0 && !fuori(x) && !base.includes(x)));
        const uno = extra.filter(x => importoDi(x, 'POS') === manca);
        if (extra.length && extra.reduce((t, x) => t + importoDi(x, 'POS'), 0) === manca) dopo = extra;
        else if (uno.length === 1) dopo = uno;
      }
      const chiavi = [...tenute, ...base.map(x => x.k), ...dopo.map(x => x.k)];
      if (chiavi.length) {
        const c = ix.conti(chiavi, 'POS');
        for (const v of c.voci) if (v.data && v.data !== dp && v.tipo !== 'diff') v.nota = `registrata il ${giornoCorto(v.data, dp)}`;
        esito = { tipo: 'pos', dp, righe: scrivi, chiavi, voci: c.voci, giri, B, S: c.S, D: c.D, scarto: B - c.S - c.D };
        esito = serataConPalestra(ix, esito, tenute);
      }
    }
    pos.set(dp, esito);
    return esito;
  };
  let famiglie = null;
  ix.famiglie = () => {
    if (famiglie) return famiglie;
    famiglie = new Map();
    const perFirma = new Map();
    for (const r of vive) {
      if (!ix.transitoC || !(r.importo > 0) || accreditoPos(r) || metodoRiga(r) !== 'Bonifico' || confermati(r).length || ix.viva(r)) continue;
      const s = ix.st(r), L = s.T + (s.R > 0 ? s.R : 0);
      if (L <= 0) continue;
      const simili = similiDi(ix, r);
      if (!simili.length) continue;
      metti(perFirma, simili.map(x => x.k).sort().join(' '), { r, L, simili });
    }
    for (const l of perFirma.values()) {
      if (l.length < 2 || l[0].simili.reduce((t, x) => t + importoDi(x, 'Bonifico'), 0) !== l.reduce((t, x) => t + x.L, 0)) continue;
      const f = { righe: l.map(x => x.r), chiavi: l[0].simili.map(x => x.k) };
      for (const x of l) famiglie.set(x.r, f);
    }
    return famiglie;
  };
  ix.liberi = () => liberi || (liberi = db.movimenti.filter(m => !m.eliminato && !collegati.has(m.id)).map(m => ({ m, e: cent(effettoSuBanca(m, banca)) })).filter(x => x.e).sort((a, b) => a.m.data < b.m.data ? -1 : a.m.data > b.m.data ? 1 : 0));
  ix.archivio = () => {
    if (archivio) return archivio;
    archivio = new Map();
    for (const r of vive) {
      const mov = collegatiDi(r).map(id => perId[id]).filter(m => m && !m.eliminato);
      if (mov.length !== 1 || mov[0].tipo === 'G' || !mov[0].categoria || riceveDa(mov[0]) || cent(effettoSuBanca(mov[0], banca)) !== cent(r.importo)) continue;
      const parole = paroleDi(r.descrizione);
      const x = { r, m: mov[0], parole };
      for (const w of parole) metti(archivio, w, x);
    }
    return archivio;
  };
  return ix;
}

function giriPer(ix, righe, S, D, meno) {
  let manca = S + D - righe.reduce((t, r) => t + ix.st(r).T, 0);
  const out = [];
  for (const r of [...righe].sort((a, b) => String(a.data).localeCompare(String(b.data)))) {
    const R = ix.st(r).R - (meno ? meno.get(r.id) || 0 : 0);
    if (!(R > 0) || !(r.importo > 0) || !ix.transitoC) continue;
    const c = accreditoPos(r) ? R : Math.min(R, Math.max(0, manca));
    if (c > 0) { out.push({ r, c }); manca -= c; }
  }
  return out;
}

const restaDi = (ix, righe, giri, meno) => righe.reduce((t, r) => { const R = ix.st(r).R - (meno ? meno.get(r.id) || 0 : 0); return R > 0 && r.importo > 0 && ix.transitoC ? t + R - giri.filter(g => g.r === r).reduce((s, g) => s + g.c, 0) : t; }, 0);

function prendiBanca(ix, righe) {
  const prese = [], spesi = new Map(), presi = new Set();
  for (const x of righe) for (const k of proposti_(x)) {
    if (ix.usati.has(k)) continue;
    const v = voceDi(ix, k, '');
    if (!v || v.morta || v.tipo !== 'banca' || ix.collegati.has(v.m.id) || presi.has(v.m.id)) continue;
    const resto = ix.st(x).R - (spesi.get(x.id) || 0);
    if (!v.c || Math.sign(v.c) !== Math.sign(resto) || Math.abs(v.c) > Math.abs(resto)) continue;
    presi.add(v.m.id);
    spesi.set(x.id, (spesi.get(x.id) || 0) + v.c);
    prese.push({ r: x, k, m: v.m, c: v.c });
  }
  return { prese, spesi };
}

function importoDi(x, met) {
  if (x.tipo === 'sede') return met ? (x.ok[met] ? x.lib[met] : 0) : (x.ok.POS ? x.lib.POS : 0) + (x.ok.Bonifico ? x.lib.Bonifico : 0);
  if (x.tipo === 'pal') return !met || x.met === met ? x.c : 0;
  return x.c;
}

function voceDi(ix, chiave, met) {
  const k = baseDi(chiave), n = pezzoDi(chiave), t = k.slice(0, 2), id = k.slice(2), p = ix.pezzi.get(k);
  const taglia = (v, presi) => {
    if (n === null && !presi) return v;
    if (v.morta || v.tipo === 'banca' || !(v.c > 0)) return n === null ? v : { ...v, k: chiave, base: k };
    return n === null ? { ...v, c: Math.max(0, v.c - presi), pieno: v.c, parziale: true } : { ...v, k: chiave, base: k, c: n, pieno: v.c, parziale: n !== v.c };
  };
  if (t === 'v:') {
    const v = ix.visite.get(id);
    if (!v || !v.vive) return taglia({ k, tipo: 'sede', morta: true, titolo: 'Registrazione eliminata', sotto: v ? [v.nome, v.data ? `Serata in sede ${dataIt(v.data)}` : ''].filter(Boolean).join(' · ') : '', c: 0 }, 0);
    const c = met ? v.cent[met] || 0 : (v.cent.POS || 0) + (v.cent.Bonifico || 0);
    const altri = Object.keys(v.cent).filter(x => x !== met);
    const voci = met ? v.voci[met] || [] : [...(v.voci.POS || []), ...(v.voci.Bonifico || [])];
    const presi = !p ? 0 : met ? p.c[met] || 0 : Object.values(p.c).reduce((x, y) => x + y, 0);
    return taglia({ k, tipo: 'sede', id, data: v.data, titolo: v.nome || 'Senza nome', voci, c, zero: !c && !altri.length, nota: c ? '' : altri.length ? `Ora pagata con ${altri.join(', ').toLowerCase()}: non conta` : 'Ora è a 0,00 €: non conta' }, presi);
  }
  if (t === 'm:') {
    const m = ix.perId[id];
    if (!m || m.eliminato) return taglia({ k, tipo: 'mov', morta: true, titolo: m && eMancanti(m) ? nomeMancanti(m) : 'Movimento eliminato', sotto: m && !eMancanti(m) ? m.descrizione : '', c: 0 }, 0);
    if (m.conto !== POS_TRANSITO && effettoSuBanca(m, ix.banca)) return { k, tipo: 'banca', m, data: m.data, c: cent(effettoSuBanca(m, ix.banca)) };
    if (m.conto !== POS_TRANSITO) return taglia({ k, tipo: id.startsWith('pal-') ? 'pal' : 'diff', m, data: m.data, c: 0, nota: 'Non è più in arrivo in banca: non conta' }, 0);
    return taglia({ k, tipo: id.startsWith('pal-') ? 'pal' : 'diff', m, data: m.data, c: m.tipo === 'E' ? cent(m.importo) : m.tipo === 'U' ? -cent(m.importo) : 0 }, p ? Object.values(p.c).reduce((x, y) => x + y, 0) : 0);
  }
  return null;
}

const finestre = new Map();
function giorniAttorno(d, da, a) {
  const k = `${d}|${da}|${a}`;
  let l = finestre.get(k);
  if (!l) { l = []; for (let n = da; n <= a; n++) l.push(spostaGiorno(d, n)); if (finestre.size > 5000) finestre.clear(); finestre.set(k, l); }
  return l;
}

function similiDi(ix, r) {
  const desc = piatto(r.descrizione), out = [], visti = new Set();
  for (const w of desc.trim().split(' ')) for (const x of ix.perCognome.get(w) || []) {
    if (visti.has(x)) continue;
    visti.add(x);
    if (!trovaCognome(x, desc) || importoDi(x, 'Bonifico') <= 0 || ix.usati.has(x.k) || (ix.proposti.has(x.k) && ix.proposti.get(x.k) !== r)) continue;
    const d = Math.abs(giorni(x.data, r.data));
    if (d <= 45) out.push({ x, d });
  }
  return out.sort((p, q) => p.d - q.d).map(y => y.x);
}

function esisteVicina(ix, r, tetto, met) {
  if (tetto <= 0) return false;
  const bon = met === 'Bonifico';
  for (const g of giorniAttorno(r.data, bon ? -45 : -10, bon ? 45 : 0)) for (const x of ix.perData.get(g) || []) {
    if (ix.usati.has(x.k) || (ix.proposti.has(x.k) && ix.proposti.get(x.k) !== r)) continue;
    const c = importoDi(x, met);
    if (c > 0 && c <= tetto) return true;
  }
  return false;
}

function vicineDi(ix, r, tetto, met) {
  const out = [], visti = new Set();
  const libero = x => !visti.has(x.k) && !ix.usati.has(x.k) && (!ix.proposti.has(x.k) || ix.proposti.get(x.k) === r);
  const dp = accreditoPos(r) ? dataPos(r) : '';
  if (dp) {
    for (const x of ix.perData.get(dp) || []) if (libero(x) && importoDi(x, 'POS') > 0) { visti.add(x.k); out.push(x); }
    for (const x of ix.perDiff.get(dp) || []) if (libero(x)) { visti.add(x.k); out.push(x); }
    return out;
  }
  if (tetto <= 0) return out;
  const bon = met === 'Bonifico', desc = bon ? piatto(r.descrizione) : '';
  for (const g of giorniAttorno(r.data, bon ? -45 : -10, bon ? 45 : 0)) {
    for (const x of ix.perData.get(g) || []) {
      const c = importoDi(x, met);
      if (!libero(x) || c <= 0) continue;
      if (c <= tetto || (bon && trovaCognome(x, desc))) { visti.add(x.k); out.push(x); }
    }
  }
  return out;
}

function combinazioni(elenco, obiettivo) {
  let stati = new Map([[0, { n: 1, via: null }]]);
  for (const y of elenco.filter(z => z.c).sort((a, b) => a.c - b.c)) {
    const nuovi = new Map(stati);
    for (const [s, st] of stati) {
      const t = s + y.c;
      if (obiettivo >= 0 && y.c > 0 && t > obiettivo) continue;
      const g = nuovi.get(t);
      nuovi.set(t, g ? { n: Math.min(2, g.n + st.n), via: g.via } : { n: st.n, via: { x: y.x, prima: st.via } });
    }
    if (nuovi.size > 20000) return { n: 2 };
    stati = nuovi;
  }
  const f = stati.get(obiettivo);
  if (!f) return { n: 0 };
  if (f.n > 1) return { n: 2 };
  const voci = [];
  for (let v = f.via; v; v = v.prima) voci.push(v.x);
  return { n: 1, voci: voci.reverse() };
}

function ricorda(firma, calcola) {
  if (proposte.has(firma)) return proposte.get(firma);
  const esito = calcola();
  if (proposte.size > 3000) proposte.clear();
  proposte.set(firma, esito);
  return esito;
}

function propostaDaChiavi(ix, righe, chiavi, met) {
  const c = ix.conti(chiavi, met);
  const giri = giriPer(ix, righe, c.S, c.D);
  const B = righe.reduce((t, r) => t + ix.st(r).T, 0) + giri.reduce((t, x) => t + x.c, 0);
  return { tipo: 'nome', righe, chiavi, voci: c.voci, giri, B, S: c.S, D: c.D, scarto: B - c.S - c.D, resta: restaDi(ix, righe, giri) };
}

function propostaNome(ix, r, L, simili) {
  if (!simili.length) return null;
  const esito = ricorda(`n|${r.data}|${r.descrizione}|${L}|${simili.map(x => x.k + ':' + x.cognomeP + ':' + x.data + ':' + importoDi(x, 'Bonifico')).join(',')}`, () => {
    const gruppi = new Map();
    for (const x of simili) { const l = gruppi.get(x.cognomeP); if (l) l.push(x); else gruppi.set(x.cognomeP, [x]); }
    let n = 0, voci = null;
    for (const l of gruppi.values()) {
      const c = combinazioni(l.map(x => ({ x, c: importoDi(x, 'Bonifico') })), L);
      n += c.n;
      if (c.n === 1) voci = c.voci;
      if (n > 1) break;
    }
    const ordina = l => l.sort((x, y) => simili.indexOf(x) - simili.indexOf(y)).map(x => x.k);
    if (n === 1) return { chiavi: ordina(voci) };
    if (n > 1 || gruppi.size > 1) {
      const dist = x => Math.abs(giorni(x.data, r.data));
      for (const d of [...new Set(simili.map(dist))].sort((p, q) => p - q)) {
        const c = combinazioni(simili.filter(x => dist(x) <= d).map(x => ({ x, c: importoDi(x, 'Bonifico') })), L);
        if (c.n === 1) return { chiavi: ordina(c.voci) };
        if (c.n > 1) return null;
      }
    }
    if (n > 1 || gruppi.size !== 1) return null;
    const l = [...gruppi.values()][0], d = Math.min(...l.map(x => Math.abs(giorni(x.data, r.data))));
    return { chiavi: l.filter(x => Math.abs(giorni(x.data, r.data)) === d).map(x => x.k), vicino: true };
  });
  if (!esito) return null;
  if (esito.vicino) { const f = ix.famiglie().get(r); if (f) return propostaDaChiavi(ix, f.righe, f.chiavi, 'Bonifico'); }
  return propostaDaChiavi(ix, [r], esito.chiavi, 'Bonifico');
}

function giaRegistrati(ix, r, R) {
  const { db } = ix, l = ix.liberi(), da = spostaGiorno(r.data, -45), a = spostaGiorno(r.data, 10);
  let i = 0, j = l.length;
  while (i < j) { const h = (i + j) >> 1; if (l[h].m.data < da) i = h + 1; else j = h; }
  const out = [];
  for (; i < l.length && l[i].m.data <= a; i++) {
    const x = l[i];
    if (Math.sign(x.e) !== Math.sign(R) || Math.abs(x.e) > Math.abs(R) || !adatto(db, r, x.m, 10)) continue;
    out.push(x);
  }
  return out;
}

function propostaGia(ix, r, R) {
  const cand = giaRegistrati(ix, r, R);
  if (!cand.length) return null;
  const esatti = cand.filter(x => x.e === R).sort((x, y) => Math.abs(giorni(x.m.data, r.data)) - Math.abs(giorni(y.m.data, r.data)));
  if (esatti.length && (esatti.length === 1 || Math.abs(giorni(esatti[0].m.data, r.data)) < Math.abs(giorni(esatti[1].m.data, r.data)))) return { tipo: 'gia', mov: [esatti[0].m] };
  if (esatti.length) return null;
  const insieme = R > 0 ? sommaPalestra(palestraDi(ix, dataIncasso(r), metIncasso(r), [r]), R, metIncasso(r) === 'POS') : null;
  if (insieme) return { tipo: 'gia', mov: insieme };
  const vicini = cand.sort((x, y) => Math.abs(giorni(x.m.data, r.data)) - Math.abs(giorni(y.m.data, r.data))).slice(0, 25);
  const ids = ricorda(`g|${R}|${vicini.map(x => x.m.id + ':' + x.e).join(',')}`, () => {
    const c = combinazioni(vicini.map(x => ({ x: x.m, c: Math.abs(x.e) })), Math.abs(R));
    return c.n === 1 && c.voci.length > 1 ? c.voci.sort((p, q) => p.data.localeCompare(q.data)).map(m => m.id) : null;
  });
  return ids ? { tipo: 'gia', mov: ids.map(id => ix.perId[id]) } : null;
}

const cifreDi = c => String(Math.abs(c)).split('').sort().join('');
const importoVicino = (x, y) => { const d = Math.abs(Math.abs(x) - Math.abs(y)); return d > 0 && ((d <= 1000 && d * 10 <= Math.abs(y)) || cifreDi(x) === cifreDi(y)); };

function propostaQuasi(ix, r, R) {
  if (R >= 0) return null;
  const { db, banca } = ix, casse = new Set(db.conti.filter(c => c.tipo === 'cassa').map(c => c.id));
  const altrove = (m, e) => db.banca.some(x => !x.eliminato && x.id !== r.id && x.importo < 0 && ix.st(x).R === e && giorni(m.data, x.data) >= -45 && giorni(m.data, x.data) <= 10);
  const l = db.movimenti.filter(m => {
    if (m.eliminato || m.tipo !== 'U' || ix.collegati.has(m.id)) return false;
    const g = giorni(m.data, r.data), e = -cent(m.importo);
    if (m.conto === banca ? g < -45 || g > 10 || !importoVicino(e, R) || altrove(m, e) : !casse.has(m.conto) || Math.abs(g) > 10 || e !== R) return false;
    if (!stessoNome(r, m)) return false;
    const o = origine(db, m);
    return !(o && (o.fissi || o.soloLettura));
  }).sort((x, y) => Math.abs(cent(x.importo) + R) - Math.abs(cent(y.importo) + R) || Math.abs(giorni(x.data, r.data)) - Math.abs(giorni(y.data, r.data))).slice(0, 4);
  return l.length ? { tipo: 'quasi', mov: l } : null;
}

const aChi = d => { const x = /\bfavore\s+(.+?)(?=\s+notprovide|\s+-\s|$)/i.exec(String(d || '')); return x ? piatto(x[1]).trim() : ''; };
const NON_NOMI = new Set(['carta', 'ita', 'internet', 'debit', 'boll', 'cbill', 'utenze', 'varie', 'spese', 'spesa', 'rimborso', 'rimborsi', 'notprovide', 'saldo', 'acconto', 'data', 'add', 'tot']);
const paroleNome = t => new Set(piatto(t).trim().split(' ').filter(w => w.length >= 3 && (!/\d/.test(w) || /^[a-z]\d{2,3}$/.test(w)) && !GENERICHE.has(w) && !NON_NOMI.has(w)));
const stessoNome = (r, m) => { const t = String(r.descrizione || ''), i = t.indexOf(' - '), qui = paroleNome(aChi(t) || (i >= 0 ? t.slice(i + 3) : t)); for (const w of paroleNome(m.descrizione)) if (qui.has(w)) return true; return false; };

function propostaRimborso(ix, r, R) {
  if (R >= 0) return null;
  const { db } = ix, t = String(r.descrizione || ''), i = t.indexOf(' - '), qui = paroleNome(aChi(t) || (i >= 0 ? t.slice(i + 3) : t));
  const stesso = x => { const n = [...paroleNome(x.socio)]; return n.length > 0 && n.every(w => qui.has(w)); };
  const l = (db.anticipi || []).filter(x => !x.eliminato && !(x.movimento && db.movimenti.some(m => m.id === x.movimento && !m.eliminato)) && cent(x.importo) === -R && stesso(x));
  return l.length === 1 ? { tipo: 'rimborso', ant: l[0] } : null;
}

function propostaCome(ix, r) {
  const parole = paroleDi(r.descrizione);
  if (!parole.size) return null;
  const chi = aChi(r.descrizione), arch = ix.archivio(), visti = new Set(), tipo = r.importo > 0 ? 'E' : 'U';
  const simili = [];
  for (const w of parole) for (const x of arch.get(w) || []) {
    if (visti.has(x)) continue;
    visti.add(x);
    if (x.r.id === r.id || x.m.tipo !== tipo) continue;
    let comuni = 0;
    for (const p of parole) if (x.parole.has(p)) comuni++;
    if (!(chi && chi === aChi(x.r.descrizione)) && comuni / (parole.size + x.parole.size - comuni) < 0.6) continue;
    const c = ix.db.categorie.find(z => z.id === x.m.categoria);
    if (!c || c.attiva === false || c.tipo !== tipo) continue;
    const punti = (x.r.data <= r.data ? '1' : '0') + x.r.data;
    simili.push({ punti, x });
  }
  if (!simili.length) return null;
  simili.sort((p, q) => p.punti < q.punti ? 1 : p.punti > q.punti ? -1 : 0);
  const l = simili.map(y => y.x), primo = l[0], scelte = l.filter((x, i) => l.findIndex(y => y.m.categoria === x.m.categoria) === i);
  const uguali = l.length > 1 && l.every(x => x.m.descrizione === primo.m.descrizione);
  return { tipo: 'come', riga: primo.r, m: primo.m, scelte: scelte.length > 1 ? scelte : null, descrizione: uguali ? primo.m.descrizione : String(primo.m.descrizione || '').split(' · ')[0], doc: primo.m.tipoDoc !== 'nessuno' && l.every(x => x.m.tipoDoc === primo.m.tipoDoc) ? primo.m.tipoDoc || '' : '' };
}

function propostaSalvata(ix, r) {
  const g = ix.tutti.di(r);
  const { prese, spesi } = prendiBanca(ix, g.righe), presa = new Set(prese.map(x => x.r.id + '|' + x.k));
  const buona = (x, k) => ix.valida(k) && (voceDi(ix, k, '').tipo !== 'banca' || presa.has(x.id + '|' + k));
  const righe = g.righe.filter(x => confermati(x).length || proposti_(x).some(k => buona(x, k)));
  if (!righe.includes(r)) return null;
  const met = ix.metodoDi(righe);
  const valide = [...new Set(righe.flatMap(x => proposti_(x).filter(k => buona(x, k))))].filter(k => { const v = voceDi(ix, k, met); return v.tipo === 'banca' || v.c; });
  if (!valide.length) return null;
  const p = propostaDi(ix, righe, righe.flatMap(confermati), valide, met, prese, spesi);
  const extra = mancantiDi(ix, serataDi(righe), p.scarto, new Set(p.chiavi));
  return extra.length ? propostaDi(ix, righe, righe.flatMap(confermati), [...valide, ...extra], met, prese, spesi) : p;
}

function propostaDi(ix, righe, fisse, nuove, met, prese, spesi) {
  const chiavi = [...new Set([...fisse, ...nuove])];
  const c = ix.conti(chiavi.filter(k => { const v = voceDi(ix, k, met); return v && v.tipo !== 'banca'; }), met);
  const T = righe.reduce((t, x) => t + ix.st(x).T, 0);
  const giri = giriPer(ix, righe, c.S, c.D, spesi);
  const B = T + giri.reduce((t, x) => t + x.c, 0);
  return { tipo: 'salvata', righe, chiavi, nuove: nuove.map(k => voceDi(ix, k, met)), voci: c.voci, giri, B, S: c.S, D: c.D, scarto: B - c.S - c.D, resta: restaDi(ix, righe, giri, spesi), prese, spesi };
}

const serataDi = righe => { const dp = righe.length && righe.every(accreditoPos) ? dataPos(righe[0]) : ''; return dp && righe.every(x => dataPos(x) === dp) ? dp : ''; };

function mancantiDi(ix, dp, scarto, gia) {
  if (!dp || !scarto) return [];
  const voci = [...new Set([...(ix.perData.get(dp) || []).filter(x => importoDi(x, 'POS') > 0), ...(ix.perDiff.get(dp) || [])])]
    .filter(x => !gia.has(x.k) && !ix.usati.has(x.k) && !ix.proposti.has(x.k) && importoDi(x, 'POS')).map(x => ({ k: x.k, c: importoDi(x, 'POS') }));
  if (!voci.length) return [];
  return ricorda(`m|${scarto}|${voci.map(v => `${v.k}:${v.c}`).join(',')}`, () => {
    const s = Math.sign(scarto), tetto = Math.abs(scarto), preso = [];
    let meglio = null, passi = 0;
    const passo = (j, t) => {
      if (++passi > 20000) return;
      const v = t * s;
      if (v > 0 && v <= tetto && (!meglio || v > meglio.v || (v === meglio.v && preso.length < meglio.l.length))) meglio = { v, l: preso.slice() };
      if (j === voci.length) return;
      preso.push(voci[j]); passo(j + 1, t + voci[j].c); preso.pop();
      passo(j + 1, t);
    };
    passo(0, 0);
    return meglio ? meglio.l.map(v => v.k) : [];
  });
}

const confronta = (x, y) => { for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i]; return x.length - y.length; };

function cercaDivisione(unita, voci) {
  const n = unita.length, tot = voci.reduce((t, x) => t + x.c, 0), somma = unita.reduce((t, u) => t + u.need, 0);
  let passi = 0;
  for (const resto of tot === somma ? [n - 1] : [...unita.keys()].reverse()) {
    const esatte = [...unita.keys()].filter(i => i !== resto), sol = [];
    const livello = (h, liberi, scelta) => {
      if (h === esatte.length) { const x = scelta.slice(); x[resto] = liberi; sol.push(x); return; }
      const u = esatte[h], need = unita[u].need, L = liberi.length, piu = Array(L + 1).fill(0), meno = Array(L + 1).fill(0), preso = [];
      for (let j = L - 1; j >= 0; j--) { piu[j] = piu[j + 1] + Math.max(0, liberi[j].c); meno[j] = meno[j + 1] + Math.min(0, liberi[j].c); }
      const passo = (j, t) => {
        if (++passi > 50000 || sol.length >= 300 || t + piu[j] < need || t + meno[j] > need) return;
        if (j === L) { scelta[u] = preso.slice(); livello(h + 1, liberi.filter(x => !preso.includes(x)), scelta); return; }
        preso.push(liberi[j]); passo(j + 1, t + liberi[j].c); preso.pop();
        passo(j + 1, t);
      };
      passo(0, 0);
    };
    livello(0, voci, Array(n).fill(null));
    if (passi > 50000) return null;
    if (!sol.length) continue;
    sol.sort((x, y) => confronta(x.map(l => l.length), y.map(l => l.length)) || x.reduce((c, l, u) => c || confronta(l.map(v => v.i), y[u].map(v => v.i)), 0));
    return { resto, parti: sol[0].map(l => l.map(v => v.k)), scelte: sol.length > 1 };
  }
  return null;
}

function divisione(ix, p) {
  if (!p || (p.tipo !== 'salvata' && p.tipo !== 'pos') || p.righe.length < 2 || !p.righe.every(accreditoPos)) return null;
  const chiave = `${p.tipo}|${p.righe.map(x => x.id).join(',')}|${p.chiavi.join(',')}`;
  if (ix.divise.has(chiave)) return ix.divise.get(chiave);
  let esito = null;
  const gg = [...new Set(p.righe.map(x => ix.gruppi.di(x)))];
  if (gg.length > 1) {
    const giro = x => (p.giri.find(g => g.r === x) || { c: 0 }).c;
    const fisse = new Set(gg.flatMap(g => g.chiavi));
    const unita = gg.map(g => {
      const righe = g.righe.filter(x => p.righe.includes(x)), f = ix.conti(g.chiavi, 'POS'), target = righe.reduce((t, x) => t + ix.st(x).T + giro(x), 0);
      return { g, righe, target, need: target - f.S - f.D, prima: righe.map(x => `${x.data}|${x.id}`).sort()[0] };
    }).sort((u, w) => u.target - w.target || (u.prima < w.prima ? -1 : u.prima > w.prima ? 1 : 0));
    const ordine = ix.ordine || (ix.ordine = new Map(ix.voci.map((x, i) => [x.k, i])));
    const voci = p.chiavi.filter(k => !fisse.has(k)).map(k => voceDi(ix, k, 'POS')).filter(v => v && !v.morta && v.tipo !== 'banca')
      .sort((x, y) => (ordine.has(x.k) ? ordine.get(x.k) : 1e9) - (ordine.has(y.k) ? ordine.get(y.k) : 1e9) || (x.k < y.k ? -1 : x.k > y.k ? 1 : 0));
    const piene = voci.filter(v => v.c).map((v, i) => ({ k: v.k, c: v.c, i })), vuote = voci.filter(v => !v.c).map(v => v.k);
    const d = ricorda(`d|${unita.map(u => `${u.righe.map(x => x.id).join('+')}:${u.target}:${u.need}`).join(',')}|${piene.map(v => `${v.k}:${v.c}`).join(',')}`, () => cercaDivisione(unita, piene));
    if (d) {
      esito = new Map();
      const perK = new Map([...(p.voci || []), ...(p.nuove || [])].map(v => [v.k, v]));
      const voce = k => perK.get(k) || voceDi(ix, k, 'POS');
      const mie = unita.map((u, i) => [...d.parti[i], ...(i === d.resto ? vuote : [])]);
      const regs = l => l.filter(k => voce(k).tipo !== 'diff').length;
      unita.forEach((u, i) => {
        const prese = (p.prese || []).filter(x => u.righe.includes(x.r));
        const nuove = [...mie[i], ...prese.map(x => x.k)];
        if (!nuove.length) { esito.set(u.g, null); return; }
        const chiavi = [...u.g.chiavi, ...nuove];
        const vv = chiavi.map(voce).filter(v => v && v.tipo !== 'banca');
        let S = 0, D = 0;
        for (const v of vv) if (!v.morta) { if (v.tipo === 'diff') D += v.c; else S += v.c; }
        const giri = p.giri.filter(x => u.righe.includes(x.r));
        const parte = { tipo: p.tipo, dp: p.dp, righe: u.righe, chiavi, voci: vv, giri, B: u.target, S, D, scarto: u.target - S - D, divisa: unita.some((w, j) => j !== i && mie[j].length) ? { n: unita.length, altre: unita.filter((w, j) => j !== i).map(w => { const sue = (p.prese || []).filter(x => w.righe.includes(x.r)); return { c: w.target + sue.reduce((t, x) => t + x.c, 0), n: regs(mie[unita.indexOf(w)]) + sue.length }; }), scelte: d.scelte ? fraseScelte(mie[i].map(voce), mie.flatMap((l, j) => j === i ? [] : l.map(voce))) : '' } : null };
        if (p.tipo === 'salvata') Object.assign(parte, { nuove: nuove.map(voce), prese, spesi: p.spesi, resta: restaDi(ix, u.righe, giri, p.spesi) });
        esito.set(u.g, parte);
      });
    }
  }
  ix.divise.set(chiave, esito);
  return esito;
}

function sparti(unita, piene) {
  let out = new Map(unita.map(u => [u.r.id, []]));
  const manco = unita.reduce((t, u) => t + u.need, 0) - piene.reduce((t, v) => t + v.c, 0);
  if (!unita.length) return out;
  if (manco) {
    const posto = new Map(unita.map(u => [u.r.id, u.need])), fuori = [];
    for (const v of piene.slice().sort((x, y) => y.c - x.c)) {
      const u = unita.find(x => posto.get(x.r.id) >= v.c);
      if (!u) { fuori.push(v); continue; }
      out.get(u.r.id).push({ v, c: v.c }); posto.set(u.r.id, posto.get(u.r.id) - v.c);
    }
    if (!fuori.length) return out;
    if (manco < 0) { for (const v of fuori) out.get(unita[unita.length - 1].r.id).push({ v, c: v.c }); return out; }
    out = new Map(unita.map(u => [u.r.id, []]));
  } else {
    const perK = new Map(piene.map(v => [v.k, v]));
    const d = cercaDivisione(unita, piene.map((v, i) => ({ k: v.k, c: v.c, i })));
    if (d) { unita.forEach((u, i) => d.parti[i].forEach(k => out.get(u.r.id).push({ v: perK.get(k), c: perK.get(k).c }))); return out; }
  }
  let liberi = piene.map(v => ({ v, c: v.c }));
  for (const u of unita.slice(0, -1)) {
    let manca = u.need;
    for (const x of liberi.slice().sort((p, q) => q.c - p.c)) if (x.c > 0 && x.c <= manca) { out.get(u.r.id).push({ v: x.v, c: x.c }); manca -= x.c; x.c = 0; }
    if (manca) { const x = liberi.filter(y => y.c > manca).sort((p, q) => p.c - q.c)[0]; if (x) { out.get(u.r.id).push({ v: x.v, c: manca }); x.c -= manca; } else if (!manco) return null; }
    liberi = liberi.filter(x => x.c);
  }
  out.set(unita[unita.length - 1].r.id, liberi);
  return out;
}

function quoteDi(ix, righe, voci, giri) {
  const unita = righe.map(r => ({ r, need: ix.st(r).T + giri.filter(g => g.r === r).reduce((t, g) => t + g.c, 0) })).filter(u => u.need > 0).sort((x, y) => x.need - y.need || (x.r.id < y.r.id ? -1 : 1));
  const piene = voci.filter(v => v && v.c && !v.morta && v.tipo !== 'banca').sort((x, y) => x.k < y.k ? -1 : 1);
  if (unita.length < 2 || unita.reduce((t, u) => t + u.need, 0) < piene.reduce((t, v) => t + v.c, 0)) return null;
  return sparti(unita, piene);
}

function soloPer(ix, p, r) {
  if (!p || !p.voci || p.righe.length < 2 || p.righe.some(x => ix.gruppi.di(x).righe.length > 1)) return p;
  const met = ix.metodoDi(p.righe), prese = p.prese || [], kPrese = new Set(prese.map(x => x.k));
  const fisse = new Set(p.righe.flatMap(confermati));
  const nuove = p.chiavi.filter(k => !fisse.has(k) && !kPrese.has(k)).map(k => voceDi(ix, k, met)).filter(v => v && !v.morta && v.tipo !== 'banca' && v.c).sort((x, y) => x.k < y.k ? -1 : 1);
  const spesi = x => prese.filter(y => y.r.id === x.id).reduce((t, y) => t + y.c, 0);
  const unita = p.righe.map(x => { const s = ix.st(x), c = ix.conti(confermati(x), met); return { r: x, need: s.T + Math.max(0, s.R - spesi(x)) - c.S - c.D }; }).filter(u => u.need > 0).sort((x, y) => x.need - y.need || (x.r.id < y.r.id ? -1 : 1));
  const q = sparti(unita, nuove);
  if (!q) return p;
  const mie = q.get(r.id) || [], miePrese = prese.filter(x => x.r.id === r.id);
  if (!mie.length && !miePrese.length) return null;
  const sp = new Map();
  if (spesi(r)) sp.set(r.id, spesi(r));
  const out = propostaDi(ix, [r], confermati(r), [...mie.map(({ v, c }) => gettone(v, c)), ...miePrese.map(x => x.k)], met, miePrese, sp);
  if (p.dp) out.dp = p.dp;
  const altre = v => p.righe.filter(x => x.id !== r.id && (q.get(x.id) || []).some(y => baseDi(y.v.k) === baseDi(v.k)));
  const nota = v => v && v.parziale && v.pieno ? { ...v, nota: notaPezzo(ix, v, r, altre(v)) } : v;
  out.nuove = out.nuove.map(nota); out.voci = out.voci.map(nota);
  return out;
}

function soloSue(ix, r, righe, voci, giri) {
  const q = quoteDi(ix, righe, voci, giri);
  if (!q || !q.get(r.id)) return null;
  return q.get(r.id).map(({ v, c }) => {
    if (c === v.c) return v;
    const altre = righe.filter(x => x !== r && (q.get(x.id) || []).some(y => y.v.k === v.k));
    return { ...v, c, nota: `di ${soldiC(v.c)}, il resto è ${altre.length > 1 ? 'sulle righe' : 'sulla riga'} da ${elencoNomi(altre.map(x => soldiC(cent(x.importo))))}` };
  });
}

function parteDi(ix, p, r) {
  const d = divisione(ix, p);
  return d ? d.get(ix.gruppi.di(r)) || null : p;
}

const metIncasso = r => accreditoPos(r) ? 'POS' : metodoRiga(r);
const dataIncasso = r => accreditoPos(r) ? dataPos(r) : r.data;
const vocePal = m => String(m.descrizione || '').split(' · ')[1] || 'Palestra';
const titoloPal = m => { const t = titoloMovimento(m); return t === m.descrizione ? vocePal(m) : t; };

function palestraDi(ix, data, met, righe) {
  if (!data) return [];
  return ix.liberi().filter(x => x.e > 0 && x.m.data === data && String(x.m.id).startsWith('pal-') && metodoMov(ix.db, x.m) === met && (!ix.proposti.has('m:' + x.m.id) || righe.includes(ix.proposti.get('m:' + x.m.id))));
}

function sommaPalestra(cand, need, tutti) {
  if (!cand.length || need <= 0) return null;
  if (tutti && cand.reduce((t, x) => t + x.e, 0) === need) return cand.map(x => x.m);
  const tipi = new Map();
  for (const x of cand) { const k = `${x.e}|${vocePal(x.m)}`; if (tipi.has(k)) tipi.get(k).mov.push(x.m); else tipi.set(k, { c: x.e, mov: [x.m] }); }
  let stati = new Map([[0, { q: 0, n: 1, l: [] }]]);
  for (const { c, mov } of tipi.values()) {
    const nuovi = new Map();
    for (const [v, st] of stati) for (let q = 0; q <= mov.length && v + q * c <= need; q++) {
      const w = v + q * c, y = { q: st.q + q, n: st.n, l: q ? [...st.l, ...mov.slice(0, q)] : st.l }, g = nuovi.get(w);
      if (!g || y.q < g.q) nuovi.set(w, y); else if (y.q === g.q) g.n += y.n;
    }
    if (nuovi.size > 5000) return null;
    stati = nuovi;
  }
  const f = stati.get(need);
  return f && f.n === 1 ? f.l : null;
}

const nomiPalestra = (q, rif) => { q.nuove = q.nuove.map(v => v && v.tipo === 'banca' && String(v.m.id).startsWith('pal-') ? { ...v, titolo: titoloPal(v.m), sotto: `Palestra ${giornoCorto(v.m.data, rif)}` } : v); return q; };

function mancaA(ix, a) {
  const p = a.prop;
  if (!a.metodo || !(a.r.importo > 0) || a.piu) return null;
  if (p && ((p.tipo !== 'nome' && p.tipo !== 'salvata') || p.righe.length !== 1 || p.scarto < 0)) return null;
  const daR = p ? p.resta || 0 : 0, daT = p ? p.scarto : a.inGruppo ? Math.max(0, a.scarto) : 0;
  if (!!daR === !!daT || (daT && sommaCent(mieDi(ix, a.r), m => m.importo) < daT)) return null;
  return { c: daR || daT, daT };
}

function conPalestra(ix, a) {
  const { r, prop: p } = a, manca = mancaA(ix, a), data = dataIncasso(r), met = metIncasso(r);
  if (!manca) return null;
  const cand = palestraDi(ix, data, met, [r]), mov = sommaPalestra(cand, manca.c, met === 'POS');
  if (!mov) return null;
  for (const x of ix.db.banca) {
    if (x.eliminato || x.id === r.id || !(x.importo > 0) || metIncasso(x) !== met || dataIncasso(x) !== data) continue;
    const b = analizza(ix, x, true), m = mancaA(ix, b), l = m && sommaPalestra(cand, m.c, met === 'POS');
    if ([...(b.prop && b.prop.mov ? b.prop.mov : []), ...(l || [])].some(y => mov.includes(y))) return null;
  }
  const prese = mov.map(m => ({ r, k: 'm:' + m.id, m, c: cent(effettoSuBanca(m, ix.banca)) })), spesi = new Map(p && p.spesi ? p.spesi : []);
  if (!manca.daT) spesi.set(r.id, (spesi.get(r.id) || 0) + manca.c);
  const nuove = !p ? [] : p.tipo === 'nome' ? p.chiavi : p.nuove.map(v => v.k);
  const q = propostaDi(ix, [r], a.inGruppo ? a.g.chiavi : [], [...nuove, ...prese.map(x => x.k)], met, [...(p && p.prese ? p.prese : []), ...prese], spesi);
  if (manca.daT) { q.B -= manca.daT; q.scarto -= manca.daT; q.daT = manca.daT; }
  return q.scarto || q.resta ? null : nomiPalestra(q, r.data);
}

function serataConPalestra(ix, p, tenute) {
  const mov = p.scarto > 0 ? sommaPalestra(palestraDi(ix, p.dp, 'POS', p.righe), p.scarto, true) : null;
  if (!mov) return p;
  const pezzi = mov.map(m => ({ m, k: 'm:' + m.id, c: cent(effettoSuBanca(m, ix.banca)) })).sort((x, y) => y.c - x.c);
  const righe = p.righe.filter(r => ix.st(r).R > 0).sort((x, y) => ix.st(x).R - ix.st(y).R), posto = new Map(righe.map(r => [r.id, ix.st(r).R]));
  const nuove = [...p.chiavi.filter(k => !tenute.includes(k)), ...pezzi.map(x => x.k)], scelta = [];
  let prove = 0, prima = null;
  const crea = () => {
    const prese = pezzi.map((x, i) => ({ r: scelta[i], ...x })), spesi = new Map();
    for (const x of prese) spesi.set(x.r.id, (spesi.get(x.r.id) || 0) + x.c);
    const q = nomiPalestra({ ...propostaDi(ix, p.righe, tenute, nuove, 'POS', prese, spesi), dp: p.dp }, p.righe[0].data);
    ix.divise.delete(`${q.tipo}|${q.righe.map(x => x.id).join(',')}|${q.chiavi.join(',')}`);
    return q;
  };
  const prova = i => {
    if (prove > 200) return null;
    if (i === pezzi.length) {
      prove++;
      const q = crea();
      if (q.scarto || q.resta) return null;
      prima = prima || scelta.slice();
      const d = q.righe.length > 1 ? divisione(ix, q) : null;
      return q.righe.length === 1 || (d && [...d.values()].every(x => !x || !x.scarto)) ? q : null;
    }
    for (const r of righe) if (posto.get(r.id) >= pezzi[i].c) {
      posto.set(r.id, posto.get(r.id) - pezzi[i].c); scelta[i] = r;
      const q = prova(i + 1);
      if (q) return q;
      posto.set(r.id, posto.get(r.id) + pezzi[i].c);
    }
    return null;
  };
  const q = prova(0);
  if (q || !prima) return q || p;
  prima.forEach((r, i) => { scelta[i] = r; });
  return crea();
}

function analizza(ix, r, base) {
  const { db, banca } = ix;
  const st = ix.st(r), giri = st.giri, diretti = st.diretti, T = st.T, R = st.R;
  const met = metodoRiga(r), metodo = accreditoPos(r) ? 'POS' : met;
  const g = ix.gruppi.di(r), inGruppo = g.chiavi.length > 0;
  const gs = inGruppo ? ix.statoGruppo(g) : null;
  const voci = gs ? gs.voci : [];
  const totale = sommaCent(diretti, m => effettoSuBanca(m, banca));
  const usaReg = (r.importo > 0 && ix.transitoC) || T !== 0 || inGruppo;
  const libero = (gs ? gs.scarto : T) + (r.importo > 0 && ix.transitoC && R > 0 ? R : 0);
  const a = { r, st, giri, diretti, T, R, met, metodo, g, gs, inGruppo, voci, totale, libero, usaReg, atteso: cent(r.importo), cognome: false, prop: null, scarto: gs ? gs.scarto : 0, piu: inGruppo && g.righe.length > 1 };
  a.associati = totale + (gs && !a.piu ? gs.S + gs.D : 0);
  a.prop = propostaSalvata(ix, r);
  if (a.prop) a.prop = parteDi(ix, a.prop, r);
  if (!a.prop && inGruppo && ix.transitoC && r.importo > 0 && R > 0 && gs.scarto === -R) a.prop = { tipo: 'passaggio', righe: [r], giri: [{ r, c: R }] };
  if (!a.prop && !st.fatto) a.prop = (!st.mov.length ? propostaRimborso(ix, r, R) : null) || propostaGia(ix, r, R);
  if (!a.prop && accreditoPos(r)) { const p = ix.posDi(dataPos(r)); if (p && p.righe.includes(r)) a.prop = parteDi(ix, p, r); }
  const buco = gs ? gs.scarto + g.righe.reduce((t, x) => t + (x.importo > 0 ? Math.max(0, ix.st(x).R) : 0), 0) : 0;
  if (!a.prop && inGruppo && buco) { const extra = mancantiDi(ix, serataDi(g.righe), buco, new Set(g.chiavi)); if (extra.length) a.prop = propostaDi(ix, g.righe, g.chiavi, extra, gs.met, [], new Map()); }
  if (!a.prop && !inGruppo && usaReg && r.importo > 0 && libero > 0 && !accreditoPos(r)) {
    if (met === 'Bonifico') { const sim = similiDi(ix, r); a.cognome = sim.length > 0; if (sim.length) a.prop = propostaNome(ix, r, libero, sim); }
  }
  if (!inGruppo && ix.transitoC && !st.mov.length && r.importo > 0 && R > 0 && met === 'Bonifico' && !accreditoPos(r) && (!a.prop || (a.prop.tipo === 'nome' && (a.prop.scarto || a.prop.resta)))) { const pm = propostaMancanti(ix, r, R); if (pm) a.prop = pm; }
  if (a.prop && a.prop.voci && a.prop.righe.length > 1) a.prop = soloPer(ix, a.prop, r);
  if (!a.prop && !st.fatto) {
    if (String(r.causale) === '780' && r.importo > 0) { const c = cassaProbabile(db, r, Math.abs(st.residuo)); if (c) a.prop = { tipo: 'versamento', conto: c }; }
    if (!a.prop && !st.mov.length) { const x = regolaPer(db, r); if (x) a.prop = { tipo: 'regola', g: x }; }
    if (!a.prop && !a.cognome) {
      const come = propostaCome(ix, r), quasi = !st.mov.length ? propostaQuasi(ix, r, R) : null, tipi = come && (come.scelte ? come.scelte.map(x => x.m.categoria) : [come.m.categoria]);
      const buoni = quasi && (tipi ? quasi.mov.filter(m => tipi.includes(m.categoria)) : quasi.mov);
      a.prop = buoni && buoni.length ? { ...quasi, mov: buoni } : come;
    }
  }
  if (!base) a.prop = conPalestra(ix, a) || a.prop;
  if (a.prop && a.prop.voci && a.prop.righe.length > 1 && !a.prop.scarto && !a.prop.resta) a.prop = { ...a.prop, mie: soloSue(ix, r, a.prop.righe, a.prop.voci, a.prop.giri || []) };
  if (a.piu && !a.prop && gs.scarto >= 0) a.mie = soloSue(ix, r, g.righe, voci, []);
  const conNota = l => l && l.map(v => v && v.parziale && v.pieno && !v.nota ? { ...v, nota: notaPezzo(ix, v, r) } : v);
  if (a.prop && a.prop.voci) a.prop = { ...a.prop, voci: conNota(a.prop.voci), ...(a.prop.nuove ? { nuove: conNota(a.prop.nuove) } : {}) };
  a.voci = conNota(a.voci);
  if (a.prop && a.prop.tipo === 'come' && r.importo > 0 && usaReg) {
    const sue = new Set([...vociSedeTutte(db).map(v => v.categoria), ...Object.values(categoriePalestra(db)), 'pal_soci', 'pal_terzi'].filter(Boolean));
    if ([a.prop.m, ...(a.prop.scelte || []).map(x => x.m)].some(m => sue.has(m.categoria))) a.prop = null;
  }
  a.stato = a.prop ? 'proposta' : !st.fatto ? (st.mov.length ? 'resto' : 'da') : inGruppo ? (gs.scarto === 0 ? 'ok' : 'diff') : T && !accreditoPos(r) && (a.cognome || esisteVicina(ix, r, T, met)) ? 'scegliere' : 'ok';
  return a;
}

export function inArrivo(db) {
  const ix = indice(db), out = [];
  for (const r of db.banca) {
    if (r.eliminato) continue;
    const a = analizza(ix, r), p = a.prop;
    let R = a.R;
    if (p && p.daT) out.push({ data: r.data, conto: ix.banca, c: -p.daT }, { data: r.data, conto: POS_TRANSITO, c: p.daT });
    if (!R || (p && p.tipo === 'gia')) continue;
    if (p && p.prese) R -= p.prese.filter(x => x.r.id === r.id).reduce((t, x) => t + x.c, 0);
    if (!p && giaRegistrati(ix, r, R).some(x => x.e === R)) continue;
    if (!R) continue;
    out.push({ data: r.data, conto: ix.banca, c: R });
    if (p && p.tipo === 'quasi' && p.mov.length === 1) out.push({ data: r.data, conto: p.mov[0].conto, c: cent(p.mov[0].importo) });
    if (p && p.giri) { const g = p.giri.filter(x => x.r.id === r.id).reduce((t, x) => t + x.c, 0); if (g) out.push({ data: r.data, conto: POS_TRANSITO, c: -g }); }
    if (p && p.tipo === 'versamento') out.push({ data: r.data, conto: p.conto, c: -R });
    if (p && p.tipo === 'mancanti' && !p.m0) out.push({ data: r.data, conto: POS_TRANSITO, c: -R });
    if (p && p.tipo === 'regola' && p.g.conto) out.push({ data: r.data, conto: p.g.conto, c: -R });
  }
  return out;
}

function saldiCon(db, finoA, arrivi) {
  const s = saldi(db, finoA);
  for (const x of arrivi) if (!finoA || x.data <= finoA) s[x.conto] = Math.round((s[x.conto] || 0) * 100 + x.c) / 100;
  return s;
}

export const saldiScritti = (db, finoA) => saldiCon(db, finoA, inArrivo(db));

export const casseVere = db => db.conti.filter(c => c.tipo === 'cassa' && c.id !== POS_TRANSITO);

export const conteDi = (db, id) => (db.conte || []).filter(c => !c.eliminato && c.conto === id)
  .sort((a, b) => String(b.data).localeCompare(String(a.data)) || String(b.inseritoIl).localeCompare(String(a.inseritoIl)));

export const dopoDi = c => String(c.dopo || '').split(' ').filter(x => x && (!x.startsWith('cnt-') || x.startsWith('cnt-sposta-')));
export const dopoConta = (m, c) => m.data > c.data || (m.data === c.data && dopoDi(c).includes(String(m.id)));
export function contantiDopo(db, c) {
  if (!dopoDi(c).length) return 0;
  return contabili(db).reduce((t, m) => m.data !== c.data || !dopoConta(m, c) ? t : t + (m.tipo === 'G' ? (m.contoDest === c.conto ? cent(m.importo) : 0) - (m.conto === c.conto ? cent(m.importo) : 0) : m.conto === c.conto ? (m.tipo === 'E' ? 1 : -1) * cent(m.importo) : 0), 0) / 100;
}

export function daAssociare(db) {
  const ix = indice(db), out = new Map(), piu = (id, c) => { if (c > 0) out.set(id, (out.get(id) || 0) + c); };
  for (const m of db.movimenti) if (!m.eliminato && (m.conto === ix.banca || m.contoDest === ix.banca) && !ix.collegati.has(m.id)) piu(m.id, cent(m.importo));
  for (const x of ix.voci) if (x.tipo !== 'sede' && !ix.usati.has(x.k)) piu(x.m.id, Math.abs(x.c));
  const resta = new Map();
  for (const v of ix.voci) if (v.tipo === 'sede' && !ix.usati.has(v.k)) resta.set(v.id, { POS: v.ok.POS ? v.lib.POS : 0, Bonifico: v.ok.Bonifico ? v.lib.Bonifico : 0 });
  for (const x of db.sede || []) {
    const l = x.eliminato ? null : resta.get(String(x.visita || x.id)), c = l ? Math.min(l[x.metodo] || 0, cent(x.importo)) : 0;
    if (c > 0) { l[x.metodo] -= c; piu(`sed-${x.data}-${x.categoria || 'senza'}-${x.metodo.toLowerCase()}`, c); }
  }
  return out;
}

export function saldiVeri(db, finoA) {
  const arrivi = inArrivo(db), s = saldiCon(db, finoA, arrivi);
  for (const c of casseVere(db)) {
    const u = conteDi(db, c.id).find(x => !finoA || x.data <= finoA);
    if (u) s[c.id] = Math.round((Number(u.contato) + (s[c.id] || 0) - (saldiCon(db, u.data, arrivi)[c.id] || 0) + contantiDopo(db, u)) * 100) / 100;
  }
  return s;
}

export function soldiPerGiorno(db, giorni) {
  const passi = new Map(), piu = (g, id, c) => { const p = passi.get(g) || {}; p[id] = (p[id] || 0) + c; passi.set(g, p); };
  for (const m of contabili(db)) {
    const c = cent(m.importo);
    if (m.tipo === 'E') piu(m.data, m.conto, c);
    else if (m.tipo === 'U') piu(m.data, m.conto, -c);
    else if (m.tipo === 'G') { piu(m.data, m.conto, -c); piu(m.data, m.contoDest, c); }
  }
  for (const x of inArrivo(db)) piu(x.data, x.conto, x.c);
  const conte = new Map();
  for (const c of casseVere(db)) for (const u of conteDi(db, c.id)) if (!conte.has(u.data + c.id)) conte.set(u.data + c.id, { data: u.data, conto: c.id, c: cent(u.contato) + cent(contantiDopo(db, u)) });
  const ordine = [...new Set([...passi.keys(), ...[...conte.values()].map(x => x.data)])].sort(), s = {}, out = [];
  for (const c of db.conti) s[c.id] = cent(c.saldoIniziale);
  let i = 0;
  for (const g of giorni) {
    for (; i < ordine.length && ordine[i] <= g; i++) {
      const p = passi.get(ordine[i]) || {};
      for (const id in p) s[id] = (s[id] || 0) + p[id];
      for (const u of conte.values()) if (u.data === ordine[i]) s[u.conto] = u.c;
    }
    out.push({ data: g, conti: { ...s }, tot: db.conti.reduce((t, c) => t + (s[c.id] || 0), 0) });
  }
  return out;
}

function titoloVoce(x) {
  if (x.titolo) return x.titolo;
  if (x.tipo === 'diff' && eMancanti(x.m)) return nomeMancanti(x.m);
  if (x.tipo === 'sede') return x.nome || 'Senza nome';
  const d = String(x.m.descrizione || '');
  if (x.tipo === 'pal') return titoloPal(x.m);
  if (x.tipo === 'banca') return d || 'Movimento';
  return d.replace(/\s*\(.*\)\s*$/, '') || 'Differenza';
}

function vociVisita(x, met) {
  return x.tipo === 'sede' && !Array.isArray(x.voci) ? (met ? x.voci[met] || [] : [...(x.voci.POS || []), ...(x.voci.Bonifico || [])]) : x.voci || [];
}

function sottoVoce(x, rif, met) {
  if (x.sotto !== undefined) return x.sotto;
  if (x.tipo === 'sede') { const v = vociVisita(x, met); return `Serata in sede ${giornoCorto(x.data, rif)}${v.length ? ' · ' + v.join(', ') : ''}`; }
  if (x.tipo === 'pal') return `Palestra ${giornoCorto(x.data, rif)}`;
  if (x.tipo === 'banca') return `Già scritta il ${dataIt(x.data)}`;
  if (x.tipo === 'diff' && eMancanti(x.m)) return '';
  const p = /\(([^)]*)\)\s*$/.exec(String(x.m.descrizione || ''));
  return p ? p[1] : dataIt(x.data);
}

function nomeDiretto(db, m, banca) {
  if (m.tipo === 'G') { const entra = m.contoDest === banca; if (casseVere(db).some(c => c.id === (entra ? m.conto : m.contoDest))) return `Contanti ${entra ? 'dalla' : 'alla'} ${nomeContoDi(db, entra ? m.conto : m.contoDest)}`; return `${entra ? 'Da' : 'Verso'} ${daConto(db, entra ? m.conto : m.contoDest)}`; }
  if (m.tipo === 'E' && (db.categorie.find(c => c.id === m.categoria) || {}).tipo === 'U') return 'Soldi tornati indietro';
  if (resoDi(m)) return 'Quota ridata';
  if (riceveDa(m)) { const m0 = db.movimenti.find(x => x.id === riceveDa(m) && !x.eliminato); if (m0) return nomeMancanti(m0); }
  return (db.categorie.find(c => c.id === m.categoria) || {}).nome || 'Senza categoria';
}
const riceveDa = m => (/\[ricevuti ([^\]]+)\]/.exec(m.nota || '') || [])[1] || '';
const eMancanti = m => !!m && m.tipo === 'U' && m.conto === POS_TRANSITO && !/^(sed|pal)-/.test(String(m.id));
const ricevutiDi = (db, id) => db.movimenti.filter(m => !m.eliminato && riceveDa(m) === id);
const statoMancanti = (db, m) => { const l = ricevutiDi(db, m.id), c = sommaCent(l, x => x.importo); return { l, c, resta: cent(m.importo) - c }; };
const doveMancanti = m => { const d = String(m.descrizione || ''), p = /POS del (\d{2}\/\d{2})/.exec(d); return p ? `POS del ${p[1]}` : /^Mancanti · /.test(d) ? d.slice(11).replace(/\/\d{4}$/, '') : d.replace(/\s*\(.*\)\s*$/, ''); };
const nomeMancanti = m => `${euro(m.importo)} mancanti · ${doveMancanti(m)}`;
const doveDa = (rr, metodo, voci) => { const persone = voci.filter(v => v.tipo === 'sede' && !v.morta); return accreditoPos(rr) || metodo === 'POS' ? `POS del ${dataIt(dataPos(rr) || rr.data)}` : persone.length === 1 ? persone[0].titolo : `bonifico del ${dataIt(rr.data)}`; };
function segnaMancanti(ctx, ix2, a2) {
  const { db } = ctx, chi = ctx.utente.nome, rr = a2.r, ora = new Date().toISOString();
  const dove = doveDa(rr, a2.metodo, a2.voci);
  const libero = db.movimenti.find(m => !m.eliminato && eMancanti(m) && !db.banca.some(x => !x.eliminato && confermati(x).includes('m:' + m.id)) && cent(m.importo) === -a2.scarto && doveMancanti(m) === doveMancanti({ descrizione: `Mancanti · ${dove}` }) && statoMancanti(db, m).resta > 0);
  const mov = libero || { id: `bnk-${rr.id}-${prossimoN(db, rr)}`, data: rr.data, descrizione: `Mancanti · ${dove}`, importo: -a2.scarto / 100, tipo: 'U', categoria: categoriaMancanti(ix2, a2), conto: POS_TRANSITO, contoDest: '', documento: 'Estratto conto', tipoDoc: 'altro', allegato: '', nota: `Dall'estratto conto: causale ${rr.causale}`, eliminato: false, inseritoDa: chi, inseritoIl: ora };
  if (!libero) salva('movimenti', mov, chi, `${mov.descrizione} ${euro(mov.importo)}`);
  salvaMolti('banca', a2.g.righe.map(x => db.banca.find(y => y.id === x.id)).filter(x => x && !x.eliminato).map(x => ({ ...x, incassi: [...incassiDi(x), 'm:' + mov.id].join(' '), modificatoDa: chi, modificatoIl: ora })), chi, `Estratto ${dataIt(rr.data)} ${euro(rr.importo)}: ${euro(mov.importo)} mancanti`);
  return mov;
}
function propostaMancanti(ix, r, R) {
  const { db } = ix, desc = piatto(r.descrizione), cand = [], visti = new Set();
  for (const x of db.banca) {
    if (x.eliminato || x.id === r.id || !(x.importo > 0)) continue;
    const g = ix.gruppi.di(x);
    if (!g.chiavi.length || visti.has(g) || g.righe.includes(r)) continue;
    visti.add(g);
    if (!g.chiavi.some(k => { const v = k.startsWith('v:') ? ix.visite.get(baseDi(k).slice(2)) : null; return !!v && v.vive > 0 && trovaCognome(v, desc); })) continue;
    const gs = ix.statoGruppo(g), r0 = g.righe[0];
    if (gs.scarto === -R && g.righe.every(y => ix.st(y).fatto)) { cand.push({ r0, nome: `${euro(R / 100)} mancanti · ${doveMancanti({ descrizione: `Mancanti · ${doveDa(r0, gs.met, gs.voci)}` })}` }); continue; }
    for (const k of g.chiavi) { const m = k.startsWith('m:') ? ix.perId[baseDi(k).slice(2)] : null; if (m && !m.eliminato && eMancanti(m) && statoMancanti(db, m).resta === R) cand.push({ r0, m0: m, nome: `${euro(R / 100)} mancanti · ${doveMancanti(m)}` }); }
  }
  return cand.length === 1 ? { tipo: 'mancanti', ...cand[0] } : null;
}
function categoriaMancanti(ix, a) {
  const tot = new Map(), piu = (c, n) => { if (c) tot.set(c, (tot.get(c) || 0) + n); }, met = a.gs ? a.gs.met : a.metodo;
  for (const v of a.voci) {
    if (v.morta) continue;
    if (v.tipo === 'sede') { for (const x of sedeAttive(ix.db)) if (x.visita === v.id && (!met || x.metodo === met)) piu(x.categoria, cent(x.importo)); }
    else if (v.tipo === 'pal' && v.m) piu(v.m.categoria, v.c);
  }
  return ([...tot].sort((x, y) => y[1] - x[1])[0] || [''])[0];
}
const rigaDiMancanti = (ix, id) => ix.db.banca.find(x => !x.eliminato && confermati(x).some(k => baseDi(k) === 'm:' + id)) || null;
const categoriaPer = (ix, m) => { if (m.categoria) return m.categoria; const r = rigaDiMancanti(ix, m.id); return r ? categoriaMancanti(ix, analizza(ix, r)) : ''; };
const tornaDa = m => (/\[torna da ([^\]]+)\]/.exec(m.nota || '') || [])[1] || '';
const resoDi = m => (/\[reso di ([^\]]+)\]/.exec(m.nota || '') || [])[1] || '';
const ridati = (db, id) => Math.round(db.movimenti.reduce((t, m) => t + (!m.eliminato && resoDi(m) === id ? m.importo : 0), 0) * 100) / 100;
const tornati = (db, id) => Math.round(db.movimenti.reduce((t, m) => t + (!m.eliminato && tornaDa(m) === id ? m.importo : 0), 0) * 100) / 100;

const fraseScelte = (mie, altre) => {
  const persone = l => l.filter(v => v && v.tipo !== 'diff' && !v.morta && v.c), qui = persone(mie), la = persone(altre);
  const doppi = qui.filter(v => la.some(x => x.c === v.c));
  const nomi = doppi.length === 1 ? la.filter(x => x.c === doppi[0].c).map(titoloVoce) : [];
  if (!nomi.length || nomi.length > 3) return 'Potrebbero essere anche altre persone: il totale è lo stesso.';
  const chi = nomi.length > 1 ? `${nomi.slice(0, -1).join(', ')} o ${nomi[nomi.length - 1]}` : nomi[0];
  return qui.length === 1 ? `Potrebbe essere anche ${chi}: stesso importo.` : `Al posto di ${titoloVoce(doppi[0])} potrebbe esserci ${chi}: stesso importo.`;
};

const notaDivisa = d => {
  const n = d.altre.reduce((t, x) => t + x.n, 0), dove = d.altre.length === 1 ? `sulla riga da ${soldiC(d.altre[0].c)}` : `sulle righe da ${elencoNomi(d.altre.map(x => soldiC(x.c)))}`;
  return [`${n > 1 ? `Le altre ${n} sono ${dove}` : n === 1 ? `L'altra è ${dove}` : `Nessuna registrazione ${dove}`}.`, d.scelte || ''].filter(Boolean);
};

const esitoDi = p => ({ sc: Math.min(0, p.scarto || 0), resta: (p.resta || 0) + Math.max(0, p.scarto || 0) });

const scartoTesto = c => c < 0 ? `in banca ${soldiC(-c)} in meno` : `restano ${soldiC(c)} da associare`;

function parolePropostaDi(ix, a) {
  const { db, banca } = ix, p = a.prop;
  if (!p) return '';
  if (p.mie) return elencoNomi(p.mie.map(titoloVoce));
  const { sc, resta } = esitoDi(p), su = resta ? ` · ${soldiC(p.S + p.D)} su ${soldiC(p.B + (p.resta || 0))}` : '';
  if (p.tipo === 'pos') { const nomi = p.divisa ? elencoNomi(p.voci.filter(v => v.tipo !== 'diff' && !v.morta && !v.zero).map(titoloVoce)) : ''; return `incassi POS del ${giornoCorto(p.dp, a.r.data)}${nomi ? ' · ' + nomi : ''}${sc ? ' · ' + scartoTesto(sc) : su}`; }
  if (p.tipo === 'nome') return elencoNomi(p.voci.map(titoloVoce)) + (p.righe.length > 1 ? ` · ${p.righe.length} bonifici insieme` : '') + (su || (sc ? ' · ' + scartoTesto(sc) : p.voci.length === 1 && p.righe.length === 1 ? ' · ' + vociVisita(p.voci[0], 'Bonifico').join(', ') : ''));
  if (p.tipo === 'salvata') return elencoNomi(p.nuove.map(titoloVoce)) + su;
  if (p.tipo === 'gia') return p.mov.length === 1 ? `già scritta · ${p.mov[0].descrizione}` : `già scritte · ${a.R < 0 ? quanti(p.mov.length, 'uscita', 'uscite') : quanti(p.mov.length, 'entrata', 'entrate')}`;
  if (p.tipo === 'quasi') return p.mov.length === 1 ? `${p.mov[0].descrizione} · in Spese ${p.mov[0].conto === banca ? euro(p.mov[0].importo) : `«${nomeContoDi(db, p.mov[0].conto)}»`}` : p.mov.map(m => m.descrizione).join(' o ');
  if (p.tipo === 'rimborso') return `rimborso a ${p.ant.socio} · ${p.ant.descrizione}`;
  if (p.tipo === 'mancanti') return p.nome;
  if (p.tipo === 'versamento') return `contanti dalla ${nomeContoDi(db, p.conto)}`;
  if (p.tipo === 'passaggio') return `passaggio in banca · ${soldiC(p.giri[0].c)} da ${daConto(db, POS_TRANSITO)}`;
  if (p.tipo === 'regola') return p.g.conto ? `da ${daConto(db, p.g.conto)}` : (db.categorie.find(c => c.id === p.g.categoria) || {}).nome || '';
  if (p.tipo === 'come' && p.scelte) return p.scelte.map(x => nomeDiretto(db, x.m, banca)).join(' o ');
  if (p.tipo === 'come') return `come il ${giornoCorto(p.riga.data, a.r.data)} · ${nomeDiretto(db, p.m, banca)}`;
  return '';
}

function testoRiga(ix, a) {
  const { db, banca } = ix, rif = a.r.data, parti = [];
  const mostrate = a.mie || a.voci;
  const sedi = mostrate.filter(v => v.tipo === 'sede' && !v.morta);
  if (sedi.length) parti.push(`Serata in sede ${[...new Set(sedi.map(v => v.data))].sort().map(d => giornoCorto(d, rif)).join(', ')} · ${elencoNomi(sedi.map(v => v.titolo))}`);
  const pal = mostrate.filter(v => v.tipo === 'pal' && !v.morta);
  if (pal.length) parti.push(`Palestra · ${quanti(pal.length, 'pagamento', 'pagamenti')}`);
  const manc = mostrate.filter(v => v.tipo === 'diff' && !v.morta && eMancanti(v.m));
  const aperti = manc.reduce((t, v) => t + Math.max(0, statoMancanti(db, v.m).resta), 0);
  if (aperti) parti.push(`${soldiC(aperti)} mancanti`);
  const morte = a.voci.filter(v => v.morta).length;
  if (morte) parti.push(quanti(morte, 'registrazione eliminata', 'registrazioni eliminate'));
  const dir = [...new Set(a.diretti.map(m => fonteDi(m) === 'sed' || fonteDi(m) === 'pal' || riceveDa(m) ? m.descrizione : [nomeDiretto(db, m, banca), rifDoc(m)].filter(Boolean).join(' · ')))];
  if (dir.length) parti.push(dir.length > 2 ? `${dir.slice(0, 2).join(' + ')} e altri ${dir.length - 2}` : dir.join(' + '));
  if (a.prop) return { testo: `${parti.length ? parti.join(' · ') + ' · ' : ''}Proposta: ${parolePropostaDi(ix, a)}`, ass: true };
  if (parti.length) return { testo: parti.join(' · '), ass: true };
  if (a.giri.length) return { testo: a.giri.map(m => nomeDiretto(db, m, banca)).join(' · '), ass: false };
  return { testo: '', ass: false };
}

function cercaDi(a) {
  const nomi = [...a.voci.map(v => `${v.titolo || ''} ${v.sotto || ''} ${(v.voci || []).join(' ')} ${v.m ? v.m.descrizione : ''}`), ...a.diretti.map(m => `${m.descrizione} ${m.documento || ''}`)];
  const p = a.prop;
  if (p && p.voci) nomi.push(...p.voci.map(x => `${x.titolo || ''} ${x.m ? x.m.descrizione : ''}`));
  if (p && p.mov) nomi.push(...p.mov.map(m => m.descrizione));
  return nomi.join(' ').toLowerCase();
}

export default {
  id: 'banca',
  titolo: 'Banca',
  piena: false,
  disegna(el, ctx, azioni) { regoleNuove(ctx); disegna(el, ctx, azioni); if (ctx.filtro && ctx.filtro.riga) { const x = ctx.filtro.riga; ctx.filtro = null; ritorno = null; if (ctx.db.banca.some(r => r.id === x && !r.eliminato)) apriRiga(ctx, x); } if (ritorno) { const x = ritorno; ritorno = null; if (Date.now() - x.quando < 18e5 && ctx.db.banca.some(r => r.id === x.id && !r.eliminato)) apriRiga(ctx, x.id); } }
};

export function righeConNomi(db, prima, fine) {
  const ix = indice(db), nomeCat = id => (db.categorie.find(c => c.id === id) || {}).nome || '';
  const deiSoci = v => (db.sede || []).filter(x => !x.eliminato && x.metodo !== 'Contanti' && String(x.visita || x.id) === v.id).map(x => nomeCat(x.categoria));
  return db.banca.filter(r => !r.eliminato && r.data > prima && r.data <= fine).map(r => {
    const a = analizza(ix, r), voci = (a.mie || a.voci).filter(v => !v.morta && v.c);
    const nomi = voci.map(v => `${titoloVoce(v)} ${soldiC(v.c)}`), dir = a.diretti.map(m => m.tipo === 'G' ? nomeDiretto(db, m, ix.banca) : titoloMovimento(m)).filter(t => t !== r.descrizione);
    const testo = a.prop ? `Da confermare: ${testoRiga(ix, a).testo.replace(/^.*?Proposta: /, '')}` : [...new Set([...nomi, ...dir])].join(', ') || (a.stato === 'ok' ? a.giri.map(m => nomeDiretto(db, m, ix.banca)).join(', ') : '');
    const categorie = [...new Set([...voci.flatMap(v => v.tipo === 'sede' ? deiSoci(v) : v.m ? [nomeCat(v.m.categoria)] : []), ...a.diretti.map(m => m.tipo === 'G' ? 'Spostamento' : nomeCat(m.categoria))].filter(Boolean))];
    return { r, testo, categorie, ok: a.stato === 'ok', movimenti: a.diretti };
  });
}

export function righeDaSistemare(db, anno) {
  const ix = indice(db);
  return db.banca.filter(r => !r.eliminato && String(r.data || '').startsWith(String(anno)) && analizza(ix, r).stato !== 'ok').length;
}

function disegna(el, ctx, azioni) {
  const { db } = ctx;
  const banca = contoBanca(db);
  const ix = indice(db), perId = ix.perId;
  const anno = String(ctx.anno);
  const tutte = db.banca.filter(r => !r.eliminato && String(r.data || '').startsWith(anno)).sort((a, b) => b.data.localeCompare(a.data) || String(b.id).localeCompare(String(a.id)));
  const info = new Map(tutte.map(r => [r, analizza(ix, r)]));
  const daFare = tutte.filter(r => info.get(r).stato !== 'ok');
  const pronte = daFare.filter(r => info.get(r).stato === 'proposta').length;
  const scegliere = daFare.filter(r => info.get(r).stato === 'scegliere').length;
  const differenze = daFare.filter(r => ['diff', 'resto'].includes(info.get(r).stato)).length;
  const entrate = tutte.reduce((t, r) => t + (r.importo > 0 ? r.importo : 0), 0);
  const uscite = tutte.reduce((t, r) => t + (r.importo < 0 ? -r.importo : 0), 0);

  azioni.innerHTML = '<button class="b b-pri" id="incolla" type="button">+ Incolla estratto</button>';
  azioni.querySelector('#incolla').onclick = () => apriIncolla(ctx);

  const testi = new Map(tutte.map(r => { const s = info.get(r), imp = Math.abs(r.importo); return [r, { t: testoRiga(ix, s), cerca: `${r.descrizione} ${r.causale} ${String(imp).replace('.', ',')} ${imp.toFixed(2)} ${imp.toFixed(2).replace('.', ',')} ${euro(imp)} ${cercaDi(s)}`.toLowerCase() }]; }));
  const filtra = () => {
    const q = f.q.trim().toLowerCase();
    return tutte.filter(r => {
      const s = info.get(r);
      if (f.stato === 'da' && s.stato === 'ok') return false;
      if (f.stato === 'fatti' && s.stato !== 'ok') return false;
      if (f.mese && r.data.slice(5, 7) !== f.mese) return false;
      return !q || testi.get(r).cerca.includes(q);
    });
  };

  const pillola = s => s.stato === 'ok' ? '<span class="pillola ok">sistemata</span>'
    : s.stato === 'proposta' ? '<span class="pillola bk-pronta">proposta pronta</span>'
    : s.stato === 'scegliere' ? '<span class="pillola warn">da scegliere</span>'
    : s.stato === 'diff' ? `<span class="pillola no">${s.scarto < 0 ? 'mancano' : 'restano'} ${euro(Math.abs(s.scarto) / 100)}</span>`
    : s.stato === 'resto' ? `<span class="pillola no">restano ${euro(Math.abs(s.st.residuo))}</span>`
    : '<span class="pillola warn">da sistemare</span>';

  el.innerHTML = `<div class="griglia" style="gap:16px">
    ${!banca ? '<div class="spiega warn">Manca un conto di tipo "Banca": crealo in Amministrazione › Conti e casse.</div>' : ''}
    ${tondo({
      grande: true,
      sx: ['Soldi', [['Entrati', euro(entrate), '', 'pf-e'], ['Usciti', euro(uscite), '', 'pf-u']]],
      tot: ['Righe', tutte.length],
      dx: ['A che punto sono', [['Sistemate', tutte.length - daFare.length], ['Con proposta pronta', pronte], ['Da fare a mano', daFare.length - pronte]]],
      sotto: [[scegliere ? `${scegliere} da scegliere` : '', differenze ? `${differenze} a metà` : ''].filter(Boolean).join(' · ')]
    })}
    ${tutte.length || db.banca.some(r => !r.eliminato) ? `
    <div class="filtri" style="margin:0">
      <div class="seg" role="group" aria-label="Stato">
        <button type="button" data-stato="" aria-pressed="${!f.stato}">Tutte</button><button type="button" data-stato="da" aria-pressed="${f.stato === 'da'}">Da sistemare</button><button type="button" data-stato="fatti" aria-pressed="${f.stato === 'fatti'}">Sistemate</button>
      </div>
      <select id="fMese" aria-label="Mese"><option value="">Tutto l'anno</option>${MESI.map((m, i) => `<option value="${String(i + 1).padStart(2, '0')}"${f.mese === String(i + 1).padStart(2, '0') ? ' selected' : ''}>${m}</option>`).join('')}</select>
      <input type="search" id="fQ" placeholder="Cerca descrizione, nome, causale, importo…" value="${esc(f.q)}" aria-label="Cerca">
    </div>
    <div class="carta" style="padding:4px 0" id="bkLista"></div>
` : `<div class="carta vuoto-grande">
      <h2>Incolla le righe dell'estratto conto</h2>
      <p class="muto">Dal file che arriva per mail, seleziona le colonne da <b>Data contabile</b> a <b>Descrizione</b> (B–G nel brogliaccio), copia e incolla qui.
      Il gestionale riconosce le righe già caricate, sistema da solo commissioni e incassi POS, e per il resto ti aiuta a ripartire ogni importo.</p>
      <button class="b b-pri" type="button" id="incolla2">+ Incolla estratto</button>
    </div>`}
  </div>`;

  const $ = s => el.querySelector(s);
  const quanteMov = ids => ids.reduce((t, id) => t + new Set([...collegatiDi(db.banca.find(x => x.id === id)).filter(m => String(m).startsWith('bnk-') && perId[m] && !perId[m].eliminato), ...db.movimenti.filter(m => !m.eliminato && numBnk(m.id, id)).map(m => m.id)]).size, 0);
  const elenco = () => {
    const w = $('#bkLista');
    if (!w) return;
    const visibili = filtra(), selVis = visibili.filter(r => scelte.has(r.id));
    w.innerHTML = `
      ${ultima ? `<div class="bk-sel"><span>Riga del <b>${dataIt(ultima.r.data).slice(0, 5)}</b> da <b class="num">${segno(ultima.r.importo)}</b> eliminata</span><button type="button" class="b" id="annullaEl">Annulla</button></div>` : ''}
      ${visibili.length ? `
        <div class="bk-elenco">${visibili.map(r => { const s = info.get(r), t = testi.get(r).t; return `<div class="bk-riga" style="grid-template-columns:minmax(0,1fr) auto" data-id="${esc(r.id)}">
          <button type="button" class="bk-apri" data-apri="${esc(r.id)}">
            <span class="bk-data num">${dataIt(r.data)}<small>caus. ${esc(r.causale || '–')}</small></span>
            <span class="bk-des"><b>${esc(r.descrizione || '(senza descrizione)')}</b><small${t.ass ? ' class="bk-ass-testo"' : ''}>${esc(t.testo)}</small></span>
            <span class="bk-imp num ${r.importo > 0 ? 'e' : 'u'}">${segno(r.importo)}</span>
            <span class="bk-stato">${pillola(s)}</span>
          </button>
          <button type="button" class="bk-cestino" data-cestino="${esc(r.id)}" title="Elimina la riga" aria-label="Elimina la riga">${CESTINO}</button>
        </div>`; }).join('')}</div>` : `<div class="vuoto">${f.stato === 'da' ? `Nessuna riga da sistemare${f.mese || f.q.trim() ? ' con questi filtri' : ` nel ${anno}`}.` : f.stato || f.mese || f.q.trim() ? 'Nessuna riga con questi filtri.' : `Nessuna riga dell'estratto nel ${anno}.`}</div>`}`;
    const an = w.querySelector('#annullaEl'); if (an) an.onclick = () => { annullaElimina(ctx); ctx.avviso('Riga rimessa.', true); ctx.ridisegna(); };
    w.querySelectorAll('[data-apri]').forEach(b => b.onclick = () => apriRiga(ctx, b.dataset.apri));
    w.querySelectorAll('[data-sel]').forEach(c => c.onchange = () => { if (c.checked) scelte.add(c.dataset.sel); else scelte.delete(c.dataset.sel); elenco(); });
    const st = w.querySelector('#selTutte');
    if (st) st.onchange = () => { visibili.forEach(r => st.checked ? scelte.add(r.id) : scelte.delete(r.id)); elenco(); };
    const ds = w.querySelector('#deseleziona'); if (ds) ds.onclick = () => { scelte.clear(); elenco(); };
    const es = w.querySelector('#eliminaSel');
    if (es) es.onclick = () => {
      const ids = selVis.map(r => r.id), mv = quanteMov(ids);
      if (es.dataset.conferma !== '1') { es.dataset.conferma = '1'; es.textContent = `Conferma: elimina ${ids.length} ${ids.length === 1 ? 'riga' : 'righe'}${mv ? ` e ${mv} ${mv === 1 ? 'movimento creato' : 'movimenti creati'}` : ''}`; return; }
      const n = eliminaRighe(ctx, ids);
      if (n === null) { ctx.ridisegna(); return; }
      ctx.avviso(`${ids.length === 1 ? 'Eliminata 1 riga' : `Eliminate ${ids.length} righe`}${n ? ` e ${n} ${n === 1 ? 'movimento' : 'movimenti'}` : ''} (restano nel registro modifiche).`, true);
      ctx.ridisegna();
    };
    w.querySelectorAll('[data-cestino]').forEach(b => b.onclick = () => {
      const id = b.dataset.cestino, mv = quanteMov([id]);
      if (b.dataset.conferma !== '1') {
        w.querySelectorAll('[data-cestino][data-conferma="1"]').forEach(x => { x.dataset.conferma = ''; x.classList.remove('conferma'); x.innerHTML = CESTINO; });
        b.dataset.conferma = '1'; b.classList.add('conferma'); b.textContent = mv ? `Elimina (+${mv} ${mv === 1 ? 'movimento' : 'movimenti'})` : 'Elimina?'; return;
      }
      const n = eliminaRighe(ctx, [id]);
      if (n === null) { ctx.ridisegna(); return; }
      ctx.avviso(`Riga eliminata${n ? ` con ${n} ${n === 1 ? 'movimento' : 'movimenti'}` : ''} (resta nel registro modifiche).`, true);
      ctx.ridisegna();
    });
  };
  elenco();
  el.querySelectorAll('[data-stato]').forEach(b => b.onclick = () => { f.stato = b.dataset.stato; el.querySelectorAll('[data-stato]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.stato === f.stato))); elenco(); });
  const m = $('#fMese'); if (m) m.onchange = () => { f.mese = m.value; elenco(); };
  const fq = $('#fQ');
  if (fq) fq.oninput = () => { f.q = fq.value; elenco(); };
  const i2 = $('#incolla2'); if (i2) i2.onclick = () => apriIncolla(ctx);
}

function apriIncolla(ctx) {
  ultima = null;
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
        <div class="spiega">${righe.length === 1 ? `Riconosciuta <b>1</b> riga del ${dataIt(date[0])}` : `Riconosciute <b>${righe.length}</b> righe dal ${dataIt(date[0])} al ${dataIt(date[date.length - 1])}`}:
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
        const rec = { id: nuovoId('b'), ...x.r, impronta: improntaBanca(x.r), collegati: x.pn ? x.pn.id : '', nota: '', inseritoDa: chi, inseritoIl: ora, modificatoDa: '', modificatoIl: '', eliminato: false, incassi: '' };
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

function firmaProp(p) {
  if (!p) return '';
  return [p.tipo, (p.chiavi || []).join(','), (p.righe || []).map(x => x.id).join(','), (p.giri || []).map(x => x.r.id + ':' + x.c).join(','), (p.mov || []).map(m => m.id).join(','), p.conto || '', p.g ? JSON.stringify(p.g) : '', p.m ? p.m.id : '', p.ant ? p.ant.id : '', p.r0 ? p.r0.id : '', p.m0 ? p.m0.id : '', p.tipo === 'quasi' ? p.mov.map(m => m.importo + m.conto).join(',') : ''].join('|');
}

function scriviProposta(ctx, ix, p) {
  const { db } = ctx, chi = ctx.utente.nome, ora = new Date().toISOString();
  const fresca = id => db.banca.find(x => x.id === id);
  const nuovi = new Map(), spesi = new Map();
  const aggiungi = (id, mid, c) => { nuovi.set(id, [...(nuovi.get(id) || []), mid]); spesi.set(id, (spesi.get(id) || 0) + c); };
  const prese = p.prese || [];
  const presa = new Set(prese.map(x => x.r.id + '|' + x.k)), kPrese = new Set(prese.map(x => x.k));
  for (const { r, m, c } of prese) aggiungi(r.id, m.id, c);
  const prima = p.righe.some(x => confermati(fresca(x.id)).length);
  const diBanca = k => { const v = voceDi(ix, k, ''); return !!v && v.tipo === 'banca'; };
  const met = ix.metodoDi(p.righe);
  const lista = p.chiavi.filter(k => !kPrese.has(k)).map(k => { if (k.includes('=')) return k; const v = voceDi(ix, k, met); return v && v.parziale && v.c > 0 ? `${k}=${v.c}` : k; });
  const ids = new Set(p.righe.map(x => x.id));
  const rec = p.righe.map(x => { const rr = fresca(x.id); return { ...rr, collegati: [...collegatiDi(rr), ...(nuovi.get(rr.id) || [])].join(' '), incassi: [...lista, ...proposti_(rr).filter(k => !lista.includes(k) && diBanca(k) && !presa.has(rr.id + '|' + k)).map(k => '?' + k)].join(' '), modificatoDa: chi, modificatoIl: ora }; });
  const altre = db.banca.filter(x => !x.eliminato && !ids.has(x.id) && proposti_(x).some(k => lista.includes(k))).map(x => ({ ...x, incassi: incassiDi(x).filter(k => !(k[0] === '?' && lista.includes(k.slice(1)))).join(' '), modificatoDa: chi, modificatoIl: ora }));
  salvaMolti('banca', [...rec, ...altre], chi, `Estratto: ${quanti(lista.length, 'incasso associato', 'incassi associati')} a ${quanti(rec.length, 'riga', 'righe')}`);
  allinea(ctx, p.righe.map(x => x.id), prima);
}

const numBnk = (mid, rid) => { const t = String(mid), p = `bnk-${rid}-`; return t.startsWith(p) && /^\d+$/.test(t.slice(p.length)) ? Number(t.slice(p.length)) : 0; };
const passaggioDi = (s, V) => V > 0 ? Math.max(0, s.T + s.R) : 0;
const mieDi = (ix, r) => ix.st(r).giri.filter(m => numBnk(m.id, r.id) && m.conto === POS_TRANSITO && m.contoDest === ix.banca);
const mancaDi = (ix, a, diretto) => a.r.importo > 0 && a.inGruppo && a.scarto > 0 ? (diretto ? Math.min(a.scarto, sommaCent(mieDi(ix, a.r), m => m.importo)) : a.scarto) : 0;

function allinea(ctx, ids, prima) {
  const { db } = ctx, chi = ctx.utente.nome, ix = indice(db);
  if (!ix.transitoC) return;
  const righe = ids.map(i => db.banca.find(x => x.id === i && !x.eliminato)).filter(Boolean).sort((x, y) => String(x.data).localeCompare(String(y.data)) || String(x.id).localeCompare(String(y.id)));
  if (!righe.length) return;
  const g = ix.gruppi.di(righe[0]);
  if (!prima && !g.chiavi.length) return;
  const gs = g.chiavi.length ? ix.statoGruppo(g) : null, V = gs ? gs.S + gs.D : 0, ora = new Date().toISOString();
  for (const r of righe.filter(x => ix.gruppi.di(x) === g)) {
    const s = ix.st(r);
    const mie = mieDi(ix, r);
    const ora_ = sommaCent(mie, m => m.importo), fisso = s.T - ora_;
    const voglio = r.importo > 0 ? Math.max(0, passaggioDi(s, V) - fisso) : ora_;
    if (voglio === ora_) continue;
    if (voglio > ora_) {
      const m = mie[mie.length - 1];
      if (!m) {
        const morto = db.movimenti.filter(x => x.eliminato && numBnk(x.id, r.id) && x.tipo === 'G' && x.conto === POS_TRANSITO && x.contoDest === ix.banca).pop();
        collega(ctx, r, movimentoBanca(db, r, morto ? numBnk(morto.id, r.id) : prossimoN(db, r), { conto: POS_TRANSITO, importo: voglio / 100 }), true);
        continue;
      }
      const imp = (cent(m.importo) + voglio - ora_) / 100;
      salva('movimenti', { ...m, importo: imp, modificatoDa: chi, modificatoIl: ora }, chi, `${m.descrizione} ${euro(imp)}`);
      continue;
    }
    let meno = ora_ - voglio;
    const tolti = [];
    for (const m of [...mie].reverse()) {
      if (!meno) break;
      const c = cent(m.importo);
      if (c <= meno) { elimina('movimenti', m.id, chi, `${m.descrizione} ${euro(m.importo)} (tolto dalla riga dell'estratto)`); tolti.push(m.id); meno -= c; continue; }
      salva('movimenti', { ...m, importo: (c - meno) / 100, modificatoDa: chi, modificatoIl: ora }, chi, `${m.descrizione} ${euro((c - meno) / 100)}`);
      meno = 0;
    }
    if (tolti.length) { const rr = db.banca.find(x => x.id === r.id); salva('banca', { ...rr, collegati: collegatiDi(rr).filter(x => !tolti.includes(x)).join(' '), modificatoDa: chi, modificatoIl: ora }, chi, `Estratto ${dataIt(rr.data)} ${euro(rr.importo)}: passaggio in banca ricalcolato`); }
  }
}

function apriRiga(ctx, idRiga) {
  ultima = null;
  const { db } = ctx;
  const r0 = db.banca.find(x => x.id === idRiga && !x.eliminato);
  if (!r0) { ctx.avviso('Questa riga dell\'estratto non c\'è più: forse è stata eliminata.'); ctx.ridisegna(); return; }
  const id = r0.id;
  let ridai = false, torna = false, altra = false, dona = false, scrive = false, spe = '', idAltra = '', rende = false, idRende = '', qRende = '', qTorna = '', idTorna = '', modo = null, area = null, mod = '', cerca = '', fermo = 0, toccato = false, via = false, base = '', avviso = '', quale = '';
  let doc = { tipo: '', file: null, allegato: '' }, edoc = { tipo: '', file: null, allegato: '' };
  const idRidai = new Set(), spunte = new Set(), spunteMov = new Set(), tolte = new Map();
  const escluse = () => new Set(tolte.keys());
  let preGiro = '', nuova = false, ricevo = '', catM = '', cassaM = '', dataM = '', impM = '';
  const vuota = () => ({ visita: '', nome: '', cognome: '', voci: {}, metodo: '', nota: '', consegna: {}, gruppo: '', imposto: false });
  let chiE = vuota(), chiApri = false;
  let aggiornaPonte = () => {};
  ctx.apriFinestra('<div class="modulo bk-finestra" id="bk"></div>', fin => {
    const box = fin.querySelector('#bk');
    const ascolto = new AbortController(), signal = ascolto.signal;
    let chiudiI = null;
    const fotoCampi = () => [...box.querySelectorAll('input,select,textarea')].filter(x => x.id !== 'cCerca').map(x => x.type === 'checkbox' ? x.checked : x.type === 'file' ? x.files.length : x.value).join('\u0001')
      + [...box.querySelectorAll('[data-doc],[data-edoc]')].map(x => x.getAttribute('aria-pressed')).join('') + (doc.file ? 1 : 0) + (edoc.file ? 1 : 0) + edoc.allegato + doc.allegato;
    const sporco = () => fotoCampi() !== base;
    box.addEventListener('click', e => { if (performance.now() < fermo) { e.preventDefault(); e.stopPropagation(); } }, { capture: true, signal });
    ['input', 'change', 'pointerdown'].forEach(t => box.addEventListener(t, () => { toccato = true; }, { signal }));
    fin.addEventListener('click', e => { if (e.target.closest('.x-chiudi') && !fin.querySelector('.salva-chiedi') && !sporco()) { e.stopPropagation(); ctx.chiudiFinestra(); } }, { capture: true, signal });
    fin.addEventListener('cancel', e => { if (chiudiI) { e.preventDefault(); e.stopImmediatePropagation(); chiudiI(); return; } if (!fin.querySelector('.salva-chiedi') && !sporco()) { e.preventDefault(); e.stopImmediatePropagation(); ctx.chiudiFinestra(); } }, { capture: true, signal });
    const vai = fn => { via = true; ctx.chiudiFinestra(); fn(); ritorno = { id, quando: Date.now() }; };
    const dueTocchi = (b, testo) => {
      const ora = performance.now();
      if (b.dataset.conferma === '1') return ora - Number(b.dataset.quando) > 400;
      b.dataset.conferma = '1'; b.dataset.quando = String(ora); b.textContent = testo; b.classList.add('bk-conferma');
      return false;
    };
    const fresca = () => db.banca.find(x => x.id === id);
    const TAB = ['movimenti', 'contributi', 'banca'];
    const idsFoto = (righe, mid) => {
      const mov = new Set(db.movimenti.filter(m => numBnk(m.id, id)).map(m => m.id));
      if (mid) mov.add(mid);
      return { banca: righe, movimenti: [...mov], contributi: (db.contributi || []).filter(c => mov.has(c.movimento)).map(c => c.id) };
    };
    const foto = ids => Object.fromEntries(TAB.map(t => [t, Object.fromEntries(ids[t].map(i => [i, JSON.stringify((db[t] || []).find(x => x.id === i) || null)]))]));

    const disegnaF = () => {
      if (chiudiI) chiudiI();
      const r = fresca();
      if (!r || r.eliminato) { ctx.chiudiFinestra(); return; }
      for (const t of tolte.values()) if (t.k.startsWith('d:') ? collegatiDi(r).includes(t.k.slice(2)) : confermati(r).includes(t.k)) tolte.delete(t.k);
      const ix = indice(db, escluse()), a = analizza(ix, r);
      const { banca, perId } = ix, st = a.st, p = a.prop;
      const manca = st.fatto ? mancaDi(ix, a, true) : 0, fatto = st.fatto && !manca, residuo = manca ? manca / 100 : st.residuo;
      const verso = residuo > 0 || (residuo === 0 && r.importo > 0) ? 'E' : 'U';
      const resto = Math.abs(residuo);
      const nomeCat = Object.fromEntries(db.categorie.map(c => [c.id, c.nome]));
      const nomeConto = Object.fromEntries(db.conti.map(c => [c.id, c.nome]));
      let candidati = fatto ? [] : db.movimenti.filter(m => {
        if (m.eliminato || ix.collegati.has(m.id)) return false;
        const e = effettoSuBanca(m, banca);
        if (!e || Math.sign(e) !== Math.sign(residuo) || Math.abs(e) > resto + 0.005) return false;
        return giorni(m.data, r.data) >= -45 && adatto(db, r, m, 10);
      }).sort((x, y) => (Math.abs(Math.abs(effettoSuBanca(x, banca)) - resto) < 0.005 ? -1 : 0) - (Math.abs(Math.abs(effettoSuBanca(y, banca)) - resto) < 0.005 ? -1 : 0) || Math.abs(giorni(x.data, r.data)) - Math.abs(giorni(y.data, r.data))).slice(0, 25);
      const dp = dataPos(r), pos = /^(90|92)$/.test(String(r.causale)) || !!dp;
      const propPos = pos && !fatto && residuo > 0 && !ix.transitoC ? propostaPos(db, r, resto, ix.collegati, banca, dp) : null;
      if (propPos) candidati = [...propPos.mov, ...candidati.filter(m => !propPos.mov.includes(m))];
      const unite = verso === 'E' && r.importo > 0 && a.usaReg;
      if (unite && p && p.tipo === 'gia') candidati = [...p.mov, ...candidati.filter(m => !p.mov.includes(m))];
      const contoGiro = cid => cid === 'cassa_pal' && incassiPal.righe ? contantiPrimaDi(db, incassiPal.righe, r.data) : null;
      const testoContanti = (c, versato) => c ? `Contanti incassati in palestra ${c.da ? `dopo il versamento del ${dataIt(c.da)}` : 'finora'}: <b>${euro(c.contanti)}</b>. Versati <b>${euro(versato)}</b>.` : '';
      const catPal = categoriePalestra(db);
      const cats = db.categorie.filter(c => c.tipo === verso && c.attiva !== false).sort((x, y) => x.nome.localeCompare(y.nome));
      const altri = db.conti.filter(c => c.id !== banca);
      const deposito = String(r.causale) === '780';
      const casse = altri.filter(c => c.tipo === 'cassa').map(c => c.id);
      const contoIniziale = preGiro || (pos || a.inGruppo ? POS_TRANSITO : deposito ? cassaProbabile(db, r, resto) : 'cassa');
      const testoCassa = cid => deposito && cid !== 'cassa_pal' && casse.includes(cid) ? `Saldo di ${esc(nomeConto[cid] || '')} al ${dataIt(r.data)}: <b>${euro(saldi(db, r.data)[cid] || 0)}</b>.` : '';
      const descMov = m => nomeDiretto(db, m, banca);
      const metodo = a.metodo;
      const modoNat = () => fatto ? 'reg' : deposito ? 'giro' : a.usaReg && r.importo > 0 ? 'reg' : pos && !ix.transitoC ? 'abbina' : 'voce';
      const appena = nuova && !fatto;
      nuova = false;
      if (appena) { area = 'associa'; modo = 'voce'; }
      if (area === null) {
        if (fatto) chiApri = false;
        area = chiApri ? 'associa' : p ? '' : !fatto || a.stato === 'scegliere' ? 'associa' : '';
        modo = chiApri ? 'voce' : modoNat();
      }
      if (!fatto && modo === 'reg' && !(a.usaReg && r.importo > 0)) modo = 'voce';
      const chiQui = chiApri && !fatto && !mod && area === 'associa' && modo === 'voce' && verso === 'E' && a.usaReg;
      const mostraProp = p && !area && !mod;
      const az = (...b) => `<span class="bk-az">${b.filter(Boolean).join('')}</span>`;
      const bApri = k => `<button type="button" class="link" data-apri-k="${esc(k)}">Apri e modifica</button>`;
      const bMod = mid => `<button type="button" class="link" data-mod="${esc(mid)}">Apri e modifica</button>`;
      const contributoDi = m => (db.contributi || []).find(c => c.movimento === m.id && !c.eliminato) || null;
      const quiDentro = m => String(m.id).startsWith('bnk-') || !(fonteDi(m) || contributoDi(m) || m.tipo === 'U');
      const casella = (k, si, nome) => `<label class="bk-spunta"><input type="checkbox" data-spunta="${esc(k)}"${si ? ' checked' : ''} aria-label="${esc(nome)}"></label>`;
      const nomeT = nomeTransito(db);
      const sgn = a.atteso < 0 ? -1 : 1;

      const editorHtml = m => {
        if (m.tipo === 'G') {
          const lato = m.contoDest === banca ? m.conto : m.contoDest;
          return `<div class="bk-mod">
            <div class="due">
              <label class="campo">${m.contoDest === banca ? 'Dal conto' : 'Verso il conto'}<select id="eConto">${altri.map(c => `<option value="${esc(c.id)}"${c.id === lato ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
              <label class="campo">Importo<input type="text" inputmode="decimal" id="eImp" value="${cifra(m.importo)}"></label>
            </div>
            <div class="err" id="eErr" role="alert"></div>
            <div class="riga-bottoni"><button type="button" class="b" id="eAnnulla">Annulla</button><button type="button" class="b b-pri" id="eSalva">Salva</button></div>
          </div>`;
        }
        const c0 = contributoDi(m);
        const opz = db.categorie.filter(c => (c.tipo === m.tipo && c.attiva !== false) || c.id === m.categoria).sort((x, y) => x.nome.localeCompare(y.nome));
        return `<div class="bk-mod">
          <div class="due">
            <label class="campo">Categoria<select id="eCat"><option value="">– scegli –</option>${opz.map(c => `<option value="${esc(c.id)}"${c.id === m.categoria ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
            <label class="campo">Importo<input type="text" inputmode="decimal" id="eImp" value="${cifra(m.importo)}"></label>
          </div>
          <label class="campo">Descrizione<input type="text" id="eDes" value="${esc(m.descrizione)}" maxlength="200"></label>
          ${m.tipo === 'U' ? `
          <div class="campo">Documento<div class="seg" role="group" aria-label="Tipo di documento">${SCELTE_DOC.map(([k, n]) => `<button type="button" data-edoc="${k}" aria-pressed="${edoc.tipo === k}">${n}</button>`).join('')}</div></div>
          <div class="due sp-docdati">
            <label class="campo">Numero del documento<input type="text" id="eNum" maxlength="60" value="${esc(m.documento && m.documento !== numAuto(m.tipoDoc, m.data) ? m.documento : '')}" placeholder="Es. 123/2026"></label>
            <div class="campo">Foto o PDF del documento<div id="eAll"></div></div>
          </div>` : `
          <div id="eCtb" hidden>
            <div class="due">
              <label class="campo">Da chi (facoltativo)<input type="text" id="eDa" maxlength="120" value="${esc(c0 ? c0.da : '')}"></label>
              <label class="campo" id="eProgL">Progetto o finalità<input type="text" id="eProg" maxlength="200" value="${esc(c0 ? c0.progetto : '')}" placeholder="facoltativo"></label>
            </div>
            <label class="campo" id="eScadL" hidden>Da rendicontare entro<input type="date" id="eScad" value="${esc(c0 ? c0.scadenza : '')}"></label>
          </div>`}
          <div class="err" id="eErr" role="alert"></div>
          <div class="riga-bottoni"><button type="button" class="b" id="eAnnulla">Annulla</button><button type="button" class="b b-pri" id="eSalva">Salva</button></div>
        </div>`;
      };

      const pre = p && p.tipo === 'come' && mostraProp ? { categoria: p.scelte ? '' : p.m.categoria, descrizione: p.descrizione, tipoDoc: p.doc, num: p.m.documento === 'Estratto conto' ? p.m.documento : '', da: p.scelte ? '' : ((db.contributi || []).find(c => c.movimento === p.m.id && !c.eliminato) || {}).da || '' } : { categoria: '', descrizione: r.descrizione, tipoDoc: '', num: '', da: '' };
      if (pre.tipoDoc && !doc.tipo && !doc.scelto) doc.tipo = pre.tipoDoc;
      const chiGiorno = accreditoPos(r) && dp ? dp : r.data;
      const chiVoci = listinoSede(db, annoTessera(chiGiorno)).filter(v => (v.attiva !== false && !gratis(v) && !daContributi(db, v)) || chiE.voci[v.id]);
      const chiTot = () => Object.values(chiE.voci).reduce((t, x) => t + cent(leggiImporto(x.importo) || 0), 0);
      const chiConto = () => { const t = chiTot(), d = cent(resto) - t; return !t ? `Da registrare ${soldiC(cent(resto))}` : `${soldiC(t)} su ${soldiC(cent(resto))} · ${!d ? 'torna tutto' : d > 0 ? `restano ${soldiC(d)}` : `${soldiC(-d)} in più della riga`}`; };
      const chiCls = () => { const t = chiTot(); return !t ? 'muto' : t === cent(resto) ? 'bk-somma ok' : 'bk-somma'; };
      const chiHtml = () => {
        const inEvidenza = vociDavanti(), davanti = chiVoci.filter(v => inEvidenza.has(v.id));
        const gruppi = GRUPPI_SEDE.map(g => ({ ...g, voci: chiVoci.filter(v => !inEvidenza.has(v.id) && gruppoSede(v) === g.id) })).filter(g => g.voci.length);
        const aperto = gruppi.find(g => g.id === chiE.gruppo);
        const consegne = Object.keys(CONSEGNA).filter(k => chiVoci.some(v => chiE.voci[v.id] && consegnaDi(v) === k));
        const senza = consegne.length === 2 && chiE.consegna.tessera === 'no';
        if (senza && chiE.consegna.bollino !== 'no') { chiE.consegna.bollino = 'no'; chiE.imposto = true; }
        const tasto = (v, classe) => `<button type="button" class="${classe}" data-voce="${esc(v.id)}" aria-pressed="${!!chiE.voci[v.id]}">${classe === 'chip' ? esc(v.nome) : `<span>${esc(v.nome)}</span>`}${v.prezzo ? ` <small>${euro(v.prezzo)}</small>` : ''}</button>`;
        return `<div class="due">
            <label class="campo">Nome<input type="text" id="kNome" list="kNomi" value="${esc(chiE.nome)}" maxlength="60" autocomplete="off"></label>
            <label class="campo">Cognome<input type="text" id="kCognome" list="kCognomi" value="${esc(chiE.cognome)}" maxlength="60" autocomplete="off"></label>
          </div>
          <div class="campo"><span>Cosa fa</span>
            <div class="sede-davanti">${davanti.map(v => tasto(v, 'sede-grande')).join('')}</div>
            <div class="sede-gruppi">${gruppi.map(g => { const n = g.voci.filter(v => chiE.voci[v.id]).length; return `<button type="button" class="sede-gruppo" data-gruppo="${g.id}" aria-expanded="${g === aperto}">${esc(g.nome)} ${g === aperto ? '▴' : '▾'}${n ? ` <b>${n}</b>` : ''}</button>`; }).join('')}</div>
            ${aperto ? `<div class="sede-aperto sede-voci" role="group" aria-label="${esc(aperto.nome)}">${aperto.voci.map(v => tasto(v, 'chip')).join('')}</div>` : ''}
          </div>
          ${Object.keys(chiE.voci).length ? `<div class="sede-righe">${chiVoci.filter(v => chiE.voci[v.id]).map(v => { const b = chiE.voci[v.id], libera = !v.prezzo; return `<div class="sede-riga${libera ? ' libera' : ''}"><span>${esc(v.nome)}</span>${libera ? `<input type="text" data-dett="${esc(v.id)}" value="${esc(b.dett || '')}" placeholder="${v.id === 'gita' ? 'Quale gita o rifugio' : 'Descrizione'}" maxlength="80" aria-label="Descrizione ${esc(v.nome)}">` : ''}<input type="text" inputmode="decimal" data-imp="${esc(v.id)}" value="${esc(b.importo)}" placeholder="€" aria-label="Importo ${esc(v.nome)}"><button type="button" class="sede-togli" data-togli-voce="${esc(v.id)}" aria-label="Togli ${esc(v.nome)}">×</button></div>`; }).join('')}</div>` : ''}
          ${consegne.map(k => `<div class="campo"><span>${CONSEGNA[k].titolo}</span><div class="seg sino" role="group" aria-label="${CONSEGNA[k].titolo}">${[['si', 'Sì'], ['no', 'No']].map(([val, t]) => `<button type="button" data-cons="${k}" data-val="${val}" aria-pressed="${chiE.consegna[k] === val}"${senza && k === 'bollino' && val === 'si' ? ' disabled' : ''}>${t}</button>`).join('')}</div>${senza && k === 'bollino' ? '<small class="muto">Senza tessera non si consegna il bollino.</small>' : ''}</div>`).join('')}
          <div class="riga-bottoni bk-fermo"><span class="${chiCls()}" id="kConto">${chiConto()}</span><button type="button" class="b b-pri" id="kRegistra">Registra${chiTot() ? ` · ${soldiC(chiTot())}` : ''}</button></div>`;
      };
      const chiBox = () => {
        if (!chiQui) return '';
        const nomi = k => [...new Set(sedeAttive(db).filter(x => x.cognome).map(x => x[k]).filter(Boolean))].sort((x, y) => x.localeCompare(y)).map(n => `<option value="${esc(n)}">`).join('');
        return `<div class="bk-chi"><h3>${a.metodo === 'Bonifico' ? 'Chi ha pagato con bonifico' : 'Chi ha pagato con il POS'}</h3><datalist id="kNomi">${nomi('nome')}</datalist><datalist id="kCognomi">${nomi('cognome')}</datalist><div id="kCorpo">${chiHtml()}</div></div>`;
      };
      const moduloVoce = () => `
        <div class="due">
          <label class="campo">Categoria<select id="pCat"><option value="">– scegli –</option>${cats.map(c => `<option value="${esc(c.id)}"${c.id === pre.categoria ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
          <label class="campo">Importo<input type="text" inputmode="decimal" id="pImp" value="${cifra(resto)}"></label>
        </div>
        <label class="campo">Descrizione<input type="text" id="pDes" value="${esc(pre.descrizione)}" maxlength="200"></label>
        ${verso === 'U' ? `
        <div class="campo">Documento<div class="seg" role="group" aria-label="Tipo di documento">${SCELTE_DOC.map(([k, n]) => `<button type="button" data-doc="${k}" aria-pressed="${doc.tipo === k}">${n}</button>`).join('')}</div></div>
        <div class="due sp-docdati">
          <label class="campo">Numero del documento (facoltativo)<input type="text" id="pNum" maxlength="60" placeholder="Es. 123/2026" value="${esc(pre.num)}"></label>
          <div class="campo">Foto o PDF del documento<div id="pAll"></div></div>
        </div>` : `
        <div id="pCtb" hidden>
          <div class="due">
            <label class="campo">Da chi (facoltativo)<input type="text" id="pDa" maxlength="120" value="${esc(pre.da)}"></label>
            <label class="campo" id="pProgL">Progetto o finalità<input type="text" id="pProg" maxlength="200" placeholder="facoltativo"></label>
          </div>
          <label class="campo" id="pScadL" hidden>Da rendicontare entro<input type="date" id="pScad"></label>
        </div>`}`;

      const liDiretto = (m, tolta) => `<li${tolta ? ' class="bk-tolta"' : ''}><div class="bk-ass-r bk-con-spunta">${casella('d:' + m.id, !tolta, nomeDiretto(db, m, banca))}<span class="bk-ass-t"><b>${esc(nomeDiretto(db, m, banca))}</b><small>${esc(riceveDa(m) && nomeDiretto(db, m, banca) !== (nomeCat[m.categoria] || 'Senza categoria') ? `ricevuti con questo ${a.metodo === 'POS' ? 'POS' : 'bonifico'}` : [m.descrizione, rifDoc(m)].filter(Boolean).join(' · '))}${m.allegato ? ` · <a href="#" data-allegato="${esc(m.allegato)}" data-titolo="${esc(m.descrizione || 'Documento')}">documento</a>` : ''}</small></span><b class="num">${soldiC(cent(effettoSuBanca({ ...m, eliminato: false }, banca)))}</b>${az(m.eliminato || mod === m.id || (tolta && quiDentro(m)) ? '' : quiDentro(m) ? bMod(m.id) : bApri('d:' + m.id))}</div>${mod === m.id ? editorHtml(m) : ''}</li>`;
      const liVoce = (v, tolta) => v.tipo === 'diff' && v.m && !v.morta && eMancanti(v.m) ? liManc(v, tolta) : `<li${v.morta || tolta ? ` class="${[v.morta ? 'bk-morta' : '', tolta ? 'bk-tolta' : ''].filter(Boolean).join(' ')}"` : ''}><div class="bk-ass-r bk-con-spunta">${casella(v.k, !tolta, titoloVoce(v))}<span class="bk-ass-t"><b>${esc(titoloVoce(v))}</b><small>${esc([sottoVoce(v, r.data, a.met), v.nota].filter(Boolean).join(' · '))}</small></span>${v.morta ? '' : `<b class="num">${soldiC(v.c)}</b>`}${az(v.morta ? '' : bApri(v.k))}</div></li>`;
      const comeRic = x => { if (x.conto !== banca) return `il ${dataIt(x.data).slice(0, 5)} in contanti · ${nomeConto[x.conto] || ''}`; const b = db.banca.find(y => !y.eliminato && collegatiDi(y).includes(x.id)); return `il ${dataIt(x.data).slice(0, 5)} con ${b && (accreditoPos(b) || metodoRiga(b) === 'POS') ? 'POS' : 'bonifico'}`; };
      const casseM = casseVere(db);
      const ricevoHtml = () => { const m0 = db.movimenti.find(x => x.id === ricevo && !x.eliminato); return `<div class="bk-mod">
          <div class="due">
            <label class="campo">Quando<input type="date" id="mData" value="${esc(dataM || oggi())}" max="${oggi()}"></label>
            <label class="campo">Importo<input type="text" inputmode="decimal" id="mImp" value="${esc(impM || (m0 ? cifra(statoMancanti(db, m0).resta / 100) : ''))}"></label>
          </div>
          <div class="campo">Dove sono finiti<div class="seg" role="group" aria-label="Cassa">${casseM.map((c, i) => `<button type="button" data-mcassa="${esc(c.id)}" aria-pressed="${(cassaM || (casseM[0] || {}).id) === c.id}">${esc(c.nome)}</button>`).join('')}</div></div>
          <div class="err" id="mErr" role="alert"></div>
          <div class="riga-bottoni"><button type="button" class="b" id="mAnnulla">Annulla</button><button type="button" class="b b-pri" id="mRegistra">Registra</button></div>
        </div>`; };
      const catHtml = m => `<div class="bk-mod">
          <label class="campo">Categoria<select id="mCat"><option value="">– scegli –</option>${db.categorie.filter(c => c.tipo === 'E' && (c.attiva !== false || c.id === m.categoria)).sort((x, y) => x.nome.localeCompare(y.nome)).map(c => `<option value="${esc(c.id)}"${c.id === m.categoria ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
          <div class="riga-bottoni"><button type="button" class="b" id="mAnnulla">Annulla</button><button type="button" class="b b-pri" id="mSalvaCat">Salva</button></div>
        </div>`;
      const liManc = (v, tolta) => {
        const m = v.m, s = statoMancanti(db, m), ric = s.resta <= 0;
        return `<li${tolta ? ' class="bk-tolta"' : ''}><div class="bk-ass-r bk-con-spunta${tolta || ric ? '' : ' bk-larga'}">${casella(v.k, !tolta, nomeMancanti(m))}<span class="bk-ass-t"><b>${esc(nomeMancanti(m))}</b><small><span class="pillola ${ric ? 'ok' : 'warn'}">${ric ? 'ricevuti' : s.c > 0 ? `da ricevere ${euro(s.resta / 100)}` : 'da ricevere'}</span> ${esc(s.l.length ? (ric ? '' : 'ricevuti ') + s.l.map(x => (!ric || s.l.length > 1 ? euro(x.importo) + ' ' : '') + comeRic(x)).join(' · ') : nomeCat[m.categoria] || '')}</small></span><b class="num">${soldiC(v.c)}</b>${az(tolta ? '' : `${ric ? '' : `<button type="button" class="link" data-ricevuti="${esc(m.id)}">Li ho ricevuti</button>`}<button type="button" class="link" data-cat-m="${esc(m.id)}">Apri e modifica</button>`)}</div>${tolta ? '' : ricevo === m.id ? ricevoHtml() : catM === m.id ? catHtml(m) : ''}</li>`;
      };
      const liProp = x => `<li><div class="bk-ass-r"><span class="bk-ass-t"><b>${esc(titoloVoce(x))}</b><small>${esc([sottoVoce(x, r.data, metodo), x.nota].filter(Boolean).join(' · '))}</small></span><b class="num">${soldiC(x.c)}</b>${az(bApri(x.k))}</div></li>`;
      const liSemplice = (t, s, c, k) => `<li><div class="bk-ass-r"><span class="bk-ass-t"><b>${esc(t)}</b>${s ? `<small>${esc(s)}</small>` : ''}</span><b class="num">${soldiC(c)}</b>${k ? az(bApri(k)) : ''}</div></li>`;
      const conti_ = (S, D, B, sc, resta = 0) => `Incassati <b class="num">${soldiC(S)}</b>${sc || resta ? '' : ` · in banca <b class="num">${soldiC(B)}</b>`}${D < 0 ? ` · mancanti <b class="num">${soldiC(-D)}</b>` : D > 0 ? ` · in più <b class="num">${soldiC(D)}</b>` : ''}${sc ? ' · ' + scartoTesto(sc) : ''}${resta ? ` · restano <b class="num">${soldiC(resta)}</b> da associare` : sc ? '' : ' · torna tutto'}`;
      const restoR = x => x.importo > 0 ? Math.max(0, ix.st(x).R) : 0;
      const arrivi = (righe, giri) => righe.slice().sort((x, y) => String(x.data).localeCompare(String(y.data))).map(x => `${giornoCorto(x.data, r.data)} ${soldiC(ix.st(x).T + (giri ? (giri.find(g => g.r === x) || { c: 0 }).c : restoR(x)))}${x.id === r.id ? ' (questa)' : ''}`).join(' · ');

      const verde = () => mostraProp && p && p.tipo !== 'come' && p.tipo !== 'quasi' && !(p.voci && (p.scarto || p.resta));
      const unica = () => mostraProp && p && p.tipo !== 'come' && !a.associati && !a.piu && !(p.righe && p.righe.length > 1);
      const propHtml = () => {
        if (!mostraProp) return '';
        const bott = conferma => `<div class="riga-bottoni bk-prop-b"><button type="button" class="b b-pri" id="${conferma}">Conferma</button></div>`;
        if (p.tipo === 'come') return `<div class="bk-prop"><small>${p.scelte ? (verso === 'U' ? 'Già pagato in passato: che spesa è?' : 'Già arrivato in passato: che entrata è?') : `Proposta: come il ${giornoCorto(p.riga.data, r.data)} · ${esc(nomeDiretto(db, p.m, banca))}`}</small>${p.scelte ? `<div class="sede-voci bk-scelte">${p.scelte.map(x => `<button type="button" class="chip" data-tipo="${esc(x.m.categoria)}" aria-pressed="false">${esc(nomeDiretto(db, x.m, banca))} <small>${giornoCorto(x.r.data, r.data)}</small></button>`).join('')}</div>` : ''}<div class="bk-prop-modulo">${moduloVoce()}</div>${bott('pAgg')}</div>`;
        if (p.tipo === 'quasi') {
          const nb = t => t.replace(/\s/g, '\u00a0'), m = p.mov.length === 1 ? p.mov[0] : p.mov.find(x => x.id === quale), qui = nb(euro(Math.abs(a.R) / 100));
          const nota = !m ? '' : m.conto === banca ? `<p class="bk-conti no">In Spese hai scritto <b class="num">${nb(euro(m.importo))}</b>, dalla banca sono usciti <b class="num">${qui}</b></p><p class="bk-arrivi">Se confermi, in Spese diventa ${qui}.</p>`
            : `<p class="bk-conti no">In Spese è pagata con «${esc(nomeConto[m.conto] || '')}», ma i soldi sono usciti dalla banca</p><p class="bk-arrivi">Se confermi, in Spese diventa «${esc(nomeConto[banca] || '')}».</p>`;
          return `<div class="bk-prop"><small>${p.mov.length === 1 ? 'È questa spesa?' : 'È una di queste spese?'}</small>${p.mov.length === 1 ? '' : `<div class="sede-voci bk-scelte">${p.mov.map(x => `<button type="button" class="chip" data-quale="${esc(x.id)}" aria-pressed="${x.id === quale}">${esc(x.descrizione)} <small>${euro(x.importo)}</small></button>`).join('')}</div>`}${m ? `<ul class="bk-ass">${liSemplice(m.descrizione, `${nomeCat[m.categoria] || ''} · ${dataIt(m.data)}`, -cent(m.importo), 'd:' + m.id)}</ul>${nota}` : ''}${bott('pConferma')}</div>`;
        }
        let titolo = '', righe = [], sotto = '', testa = '';
        if (p.voci) {
          titolo = p.tipo === 'pos' || p.dp ? `Proposta: incassi POS del ${giornoCorto(p.dp, r.data)}` : p.tipo === 'nome' ? (p.righe.length > 1 ? 'Proposta: stesso nome, bonifici insieme' : p.scarto || p.resta ? 'Proposta: stesso nome' : 'Proposta: stesso nome e stesso importo') : 'Proposta da confermare';
          righe = (p.tipo === 'salvata' ? p.nuove : p.voci).filter(v => v.c && !v.morta).map(liProp);
          if ((p.tipo !== 'nome' && (p.S || p.D || p.B || p.scarto || p.resta)) || p.scarto || p.resta || p.righe.length > 1) { const e = esitoDi(p); sotto += `<p class="bk-conti ${p.scarto || p.resta ? 'no' : 'ok'}">${conti_(p.S, p.D, p.B, e.sc, e.resta)}</p>`; }
          if (p.divisa) testa += `<p class="bk-arrivi">${notaDivisa(p.divisa).map(esc).join('<br>')}</p>`;
          if (p.mie) { righe = p.mie.map(liProp); sotto = ''; }
          else if (p.righe.length > 1) { const v = `<p class="bk-arrivi">Vale per ${p.righe.length} righe: ${arrivi(p.righe, p.giri)}</p>`; if (p.righe.every(accreditoPos)) testa += v; else sotto += v; }
        } else if (p.tipo === 'gia') {
          titolo = verso === 'U' ? (p.mov.length === 1 ? 'Uscita già scritta, stesso importo' : 'Uscite già scritte, stesso importo') : p.mov.length === 1 ? 'Entrata già scritta, stesso importo' : 'Entrate già scritte, stesso importo';
          righe = p.mov.map(m => liSemplice(String(m.id).startsWith('pal-t-') ? titoloPal(m) : m.descrizione, String(m.id).startsWith('pal-t-') ? `Palestra ${giornoCorto(m.data, r.data)}` : `${descMov(m)} · ${dataIt(m.data)}`, cent(effettoSuBanca(m, banca)), 'd:' + m.id));
        } else if (p.tipo === 'passaggio') {
          titolo = 'Proposta: passaggio in banca';
          righe = [liSemplice('Passaggio in banca', `da «${nomeT}»`, p.giri[0].c)];
        } else if (p.tipo === 'versamento') {
          titolo = 'Proposta: contanti portati in banca';
          righe = [liSemplice(`Dalla ${nomeConto[p.conto] || ''}`, '', a.R)];
        } else if (p.tipo === 'mancanti') {
          titolo = 'Proposta: stesso nome, soldi mancanti';
          righe = [liSemplice(p.nome, `mancavano alla riga del ${giornoCorto(p.r0.data, r.data)} da ${euro(p.r0.importo)}`, a.R)];
        } else if (p.tipo === 'rimborso') {
          titolo = `Proposta: rimborso a ${esc(p.ant.socio)}`;
          righe = [liSemplice(p.ant.descrizione, `Spesa pagata dal socio · ${dataIt(p.ant.data)}`, a.R)];
        } else if (p.tipo === 'regola') {
          titolo = 'Proposta dalle regole';
          righe = [liSemplice(p.g.conto ? `Da ${daConto(db, p.g.conto)}` : nomeCat[p.g.categoria] || '', r.descrizione, a.atteso)];
        }
        if (verde() && (p.mie || (!a.piu && !(p.righe && p.righe.length > 1)))) sotto = `<p class="bk-conti ok"><b class="num">${soldiC(Math.abs(a.atteso))}</b> su ${soldiC(Math.abs(a.atteso))} · torna tutto</p>`;
        return `<div class="bk-prop"><small>${titolo}</small>${testa}<ul class="bk-ass">${righe.join('')}</ul>${sotto}${bott('pConferma')}</div>`;
      };

      const nomeB = nomeConto[banca] || banca;
      const euroF = n => euro(n).replace(/\s/g, '\u00a0');
      const giroInfo = m => { const e = cent(effettoSuBanca(m, banca)), su = e >= 0; return `<p><b>${su ? `${a.metodo === 'POS' ? 'Incassi POS arrivati' : a.metodo === 'Bonifico' ? 'Bonifici arrivati' : 'Arrivati'} in banca: ${euroF(e / 100)}.` : `Usciti dalla banca: ${euroF(-e / 100)}.`}</b> Spostati da «${esc(su ? nomeT : nomeB)}» a «${esc(su ? nomeB : nomeT)}».</p>`; };
      const tot = (cls, testo, i) => i ? `<div class="bk-tot bk-con-i ${cls}"><span>${testo}</span><button type="button" class="bk-i" id="bkInfo" aria-label="Dettagli del passaggio in banca" aria-expanded="false">i</button><div class="perche bk-info" id="bkInfoBox" hidden>${a.giri.map(giroInfo).join('')}</div></div>` : `<div class="bk-tot ${cls}">${testo}</div>`;
      const elenco = [...a.diretti.map(m => liDiretto(m)), ...(a.mie || a.voci).map(v => liVoce(v))], chiaviE = [...a.diretti.map(m => 'd:' + m.id), ...(a.mie || a.voci).map(v => v.k)];
      [...tolte.values()].sort((x, y) => x.pos - y.pos).forEach(t => {
        const m = t.k.startsWith('d:') ? db.movimenti.find(x => x.id === t.k.slice(2)) : null;
        const h = t.k.startsWith('d:') ? (m ? liDiretto(m, true) : '') : liVoce(voceDi(ix, t.k, t.met), true);
        if (!h) return;
        const i = Math.min(Math.max(0, t.pos), elenco.length);
        elenco.splice(i, 0, h); chiaviE.splice(i, 0, t.k);
      });
      const nessuna = a.T && !a.inGruppo && a.stato === 'ok';
      const segnabili = !mostraProp && !mod && area !== 'associa' && r.importo > 0 && a.inGruppo && st.fatto && a.scarto < 0 ? -a.scarto : 0;
      const barre = [];
      const restaG = a.piu ? a.g.righe.reduce((t, x) => t + restoR(x), 0) : 0;
      if (a.mie) { const X = a.totale + a.mie.reduce((t, v) => t + v.c, 0); barre.push(tot(X === a.atteso ? 'ok' : '', `Associati <b class="num">${soldiC(sgn * X)}</b> su ${euro(Math.abs(a.atteso) / 100)}${X && Math.abs(a.atteso) > Math.abs(X) ? ` · restano ${soldiC(Math.abs(a.atteso) - Math.abs(X))} da associare` : ''}`, a.giri.length > 0)); }
      else if (a.piu && !verde()) barre.push(`<p class="bk-arrivi">Arrivato in banca in ${a.g.righe.length} righe: ${arrivi(a.g.righe)}</p>${tot(a.gs.scarto === 0 && !restaG ? 'ok' : '', conti_(a.gs.S, a.gs.D, a.gs.T, Math.min(0, a.gs.scarto), restaG + Math.max(0, a.gs.scarto)), st.fatto && a.giri.length > 0)}`);
      if (!a.mie && !verde() && !unica() && (!a.piu || !st.fatto)) {
        const X = a.piu ? cent(st.coperto) : a.associati, ok = X === a.atteso && st.fatto && (!a.inGruppo || a.scarto === 0);
        barre.push(tot(ok ? 'ok' : nessuna ? 'neutro' : '', `Associati <b class="num">${soldiC(sgn * X)}</b> su ${euro(Math.abs(a.atteso) / 100)}${a.inGruppo && !a.piu && a.scarto < 0 ? ` · ${scartoTesto(a.scarto)}` : !ok && X && Math.abs(a.atteso) > Math.abs(X) ? ` · restano ${soldiC(Math.abs(a.atteso) - Math.abs(X))} da associare` : ''}`, a.giri.length > 0));
      }

      const daQuando = accreditoPos(r) && dp ? dp : r.data, margine = accreditoPos(r) && dp ? 10 : 45, dalG = spostaGiorno(daQuando, -margine), alG = spostaGiorno(daQuando, margine), annoR = String(r.data).slice(0, 4);
      const vicina = d => d >= dalG && d <= alG;
      const libere = () => {
        if (!a.usaReg) return [];
        const vic = new Set(vicineDi(ix, r, Math.max(a.libero, 1), a.met).map(x => x.k)), desc = piatto(r.descrizione), serata = dp && accreditoPos(r), rif = serata ? dp : r.data, nel = new Set(a.g.chiavi);
        const diSerata = x => !!serata && (x.data === rif || (x.tipo === 'diff' && (ix.perDiff.get(rif) || []).includes(x)));
        const vive = db.banca.filter(x => !x.eliminato), qui = new Set([r, ...a.g.righe, ...(p && p.righe ? p.righe : [])]), nostre = new Set(p && p.chiavi ? p.chiavi.map(baseDi) : []);
        const legata = new Map(), proposta = new Map();
        for (const x of vive) for (const mid of collegatiDi(x)) if (!legata.has(mid)) legata.set(mid, [x]);
        for (const x of vive) {
          if (qui.has(x) || !(x.importo > 0)) continue;
          const q = analizza(ix, x).prop;
          if (q) for (const k of [...(q.chiavi || []).map(baseDi), ...(q.mov || []).map(m => 'm:' + m.id)]) if (!nostre.has(k)) proposta.set(k, [...new Set([...(proposta.get(k) || []), ...(q.righe || [x])])]);
        }
        const suBanca = db.movimenti.filter(m => !m.eliminato && String(m.id).startsWith('pal-') && m.tipo === 'E' && m.conto !== POS_TRANSITO && effettoSuBanca(m, banca) > 0)
          .map(m => ({ k: 'm:' + m.id, tipo: 'pal', data: m.data, m, met: metodoMov(db, m) || 'POS', c: cent(effettoSuBanca(m, banca)), cerca: piatto(m.descrizione), suBanca: true }));
        if (unite) for (const m of candidati) if (!suBanca.some(x => x.m.id === m.id)) suBanca.push({ k: 'm:' + m.id, tipo: 'banca', data: m.data, m, met: '', c: cent(effettoSuBanca(m, banca)), sotto: [dataIt(m.data), nomeDiretto(db, m, banca)].filter(t => t !== m.descrizione).join(' · '), cerca: piatto(m.descrizione), suBanca: true });
        const tolteB = new Set([...tolte.keys()].map(baseDi)), vale = x => x.tipo === 'banca' ? x.c : x.spartita ? (metodo ? x.cent[metodo] || 0 : (x.cent.POS || 0) + (x.cent.Bonifico || 0)) : importoDi(x, metodo);
        return [...ix.voci, ...ix.spartite, ...suBanca].filter(x => !nel.has(x.k) && !tolteB.has(x.k) && !(x.suBanca && tolte.has('d:' + x.m.id)) && !(x.m && eMancanti(x.m) && ix.usati.has(x.k)) && vale(x) !== 0)
          .map(x => {
            const gia = x.suBanca ? legata.get(String(x.m.id)) || null : ix.usati.has(x.k) ? ix.usati.get(x.k).righe : null;
            if (gia && gia.includes(r)) return null;
            const sua = nostre.has(x.k) || (p && p.mov && p.mov.includes(x.m)), lontana = !sua && !vicina(x.data);
            if (lontana && String(x.data).slice(0, 4) !== annoR) return null;
            const pr = gia ? null : proposta.get(x.k) || null, s = diSerata(x), stato = gia ? 3e6 : pr ? 2e6 : 0, gg = Math.min(1e6, Math.abs(giorni(x.data, rif)));
            return { x, lontana, c: vale(x), spunta: !gia, dove: gia ? ['gia', gia] : pr ? ['prop', pr] : null, p: s ? stato : x.tipo === 'banca' && x.c === a.libero ? 4e6 + stato + gg : trovaCognome(x, desc) ? 8e6 + stato + gg : 16e6 + (gia ? 64e6 : 0) + (vic.has(x.k) || x.tipo === 'banca' ? 0 : 4e6) + (pr ? 2e6 : 0) + gg };
          })
          .filter(Boolean)
          .sort((u, w) => u.p - w.p || Math.abs(u.c - a.libero) - Math.abs(w.c - a.libero));
      };
      const doveRighe = l => { const s = [...l].sort((x, y) => String(x.data).localeCompare(String(y.data))); return `${s.length > 1 ? 'righe' : 'riga'} del ${elencoNomi([...new Set(s.map(x => giornoCorto(x.data, r.data)))])} da ${elencoNomi(s.map(x => soldiC(cent(x.importo))))}`; };
      const segnale = y => y.manc ? '<small><span class="pillola warn">da ricevere</span></small>' : y.dove ? `<small><span class="pillola ${y.dove[0] === 'gia' ? 'ok' : 'bk-pronta'}">${y.dove[0] === 'gia' ? 'già associata' : 'già proposta'}</span> ${esc(doveRighe(y.dove[1]))}</small>` : '';
      const mieP = p && p.mie ? new Map(p.mie.map(v => [v.k, v])) : null;
      const pezziP = p && p.voci && !p.mie ? new Map(p.voci.filter(v => v && v.base && String(v.k).includes('=')).map(v => [v.base, v])) : new Map();
      if (appena && unite && libere().some(y => y.spunta && !y.dove && !y.lontana && y.c === a.libero)) modo = 'reg';
      const mancAperti = area === 'associa' && modo === 'reg' && r.importo > 0 ? db.movimenti.filter(m => !m.eliminato && eMancanti(m) && ix.usati.has('m:' + m.id) && !a.g.chiavi.includes('m:' + m.id)).map(m => ({ m, s: statoMancanti(db, m) })).filter(o => o.s.resta > 0).map(o => ({ x: { k: 'a:' + o.m.id, tipo: 'manc', m: o.m, data: o.m.data, titolo: nomeMancanti(o.m), sotto: '', cerca: ' ' + piatto(o.m.descrizione) }, c: o.s.resta, spunta: true, dove: null, manc: true })) : [];
      const tutteLibere = [...mancAperti, ...(area === 'associa' && modo === 'reg' ? libere() : []).map(y => pezziP.has(y.x.k) && y.spunta ? { ...y, c: pezziP.get(y.x.k).c, x: { ...y.x, k: pezziP.get(y.x.k).k, nota: pezziP.get(y.x.k).nota, pezzo: true } } : !mieP ? y : mieP.has(y.x.k) ? { ...y, c: mieP.get(y.x.k).c, x: { ...y.x, nota: mieP.get(y.x.k).nota } } : p.chiavi.includes(y.x.k) ? { ...y, dove: ['prop', p.righe.filter(z => z.id !== r.id)] } : y)];
      const sommaScelte = () => tutteLibere.filter(y => y.spunta && spunte.has(y.x.k)).reduce((t, y) => t + y.c, 0);
      const testoSomma = () => {
        const s = sommaScelte();
        if (!spunte.size) return a.libero > 0 ? `Da associare: ${soldiC(a.libero)}` : '';
        return `Scelte ${soldiC(s)}${a.libero > 0 ? ` · ${s === a.libero ? 'torna tutto' : s < a.libero ? `restano ${soldiC(a.libero - s)} da associare` : `${soldiC(s - a.libero)} in più della riga`}` : ''}`;
      };
      const clsSomma = () => !spunte.size || !(a.libero > 0) ? 'muto' : sommaScelte() === a.libero ? 'bk-somma ok' : 'bk-somma';
      const elencoScegli = () => {
        const n = piatto(cerca).trim(), crudo = cerca.trim().replace('.', ',');
        const trova = y => (!cerca.trim() && !y.lontana) || (n && y.x.cerca.includes(` ${n}`)) || (crudo && `${cifra(Math.abs(y.c) / 100)} ${(Math.abs(y.c) / 100).toFixed(2).replace('.', ',')}`.includes(crudo));
        const scelte_ = tutteLibere.filter(y => y.spunta && spunte.has(y.x.k));
        const altre = tutteLibere.filter(y => !scelte_.includes(y) && trova(y));
        const mostra = [...scelte_, ...altre.slice(0, 40)];
        return `${mostra.length ? `<ul class="elenco bk-reg">${mostra.map(y => `<li><label>${y.spunta ? `<input type="checkbox" value="${esc(y.x.k)}"${spunte.has(y.x.k) ? ' checked' : ''}> ` : ''}<span><b>${esc(titoloVoce(y.x))}</b><small>${esc([sottoVoce(y.x, r.data, metodo), (mieP && mieP.has(y.x.k)) || y.x.pezzo ? y.x.nota : ''].filter(Boolean).join(' · '))}</small>${segnale(y)}</span></label><b class="num">${soldiC(y.c)}</b></li>`).join('')}</ul>` : `<p class="bk-nota">${cerca.trim() ? 'Nessuna registrazione trovata.' : 'Nessuna entrata in questi giorni.'}</p>`}
          ${altre.length > 40 ? `<small class="muto">Altre ${altre.length - 40}: cerca per nome o importo.</small>` : ''}${cerca.trim() ? '' : `<small class="muto">Dal ${giornoCorto(dalG, r.data)} al ${giornoCorto(alG, r.data)}. Per le altre del ${annoR}: cerca nome o importo.</small>`}`;
      };
      const scegliHtml = () => `<div class="bk-scegli">
          <p class="bk-spiega">${metodo === 'POS' ? 'Chi ha pagato con il POS' : metodo === 'Bonifico' ? 'Chi ha pagato con bonifico' : 'Chi ha pagato con POS o bonifico'}: spunta e associo.</p>
          <input type="search" id="cCerca" placeholder="Cerca nome o importo" value="${esc(cerca)}" aria-label="Cerca tra le registrazioni">
          <div id="cElenco">${elencoScegli()}</div>
          <div class="riga-bottoni bk-fermo"><span class="${clsSomma()}" id="cSomma">${testoSomma()}</span><button type="button" class="b b-pri" id="cAssocia"${spunte.size ? '' : ' disabled'}>Associa</button></div>
        </div>`;

      const SPIEGA = {
        voce: verso === 'E' ? 'Soldi nuovi: quota, gita… Se sono più cose, aggiungile una alla volta.' : 'Una spesa nuova: scegli la categoria e allega il documento.',
        giro: verso === 'E' ? 'Soldi che erano già in cassa: non sono un nuovo incasso.' : 'Soldi che passano in cassa: non sono una spesa.',
        abbina: verso === 'U' ? 'Le uscite che hai già scritto: spunta quella giusta.' : 'Le entrate che hai già scritto: spunta quella giusta.'
      };
      const modi = fatto ? [] : [r.importo > 0 && a.usaReg ? ['reg', 'Scegli tra le entrate'] : null, ['voce', verso === 'E' ? 'Entrata nuova' : 'Uscita nuova'], candidati.length && !unite ? ['abbina', `Scegli tra le ${verso === 'U' ? 'spese' : 'entrate'} (${candidati.length})`] : null, ['giro', verso === 'U' ? 'Contanti presi dalla banca' : 'Contanti portati in banca']].filter(Boolean);
      if (modo === 'abbina' && (unite || !candidati.length)) modo = unite ? 'reg' : 'voce';
      const parole = x => new Set(String(x || '').toLowerCase().split(/[^a-zàèéìòù]+/).filter(w => w.length > 4 && !/^rimbors|^bonif|^favore|^dispos|^vostr/.test(w)));
      const spese = verso !== 'E' ? [] : db.movimenti.filter(m => !m.eliminato && m.tipo === 'U' && m.categoria && m.categoria !== 'banca_spese' && m.data <= r.data && giorni(r.data, m.data) <= 400 && m.importo - tornati(db, m.id) > 0.004).map(m => {
        const mie = parole(r.descrizione), sue = parole(m.descrizione); return { m, p: [...sue].filter(w => mie.has(w)).length, resta: Math.round((m.importo - tornati(db, m.id)) * 100) / 100 };
      }).sort((x, y) => y.p - x.p || y.m.data.localeCompare(x.m.data));
      const tornaElenco = () => { const q = qTorna.trim().toLowerCase(); const l = spese.filter(x => !q || `${x.m.descrizione} ${nomeCat[x.m.categoria] || ''} ${cifra(x.m.importo)}`.toLowerCase().includes(q)); return `<ul class="elenco bk-reg">${l.slice(0, 3).map(x => `<li><label><input type="radio" name="torna" value="${esc(x.m.id)}"${idTorna === x.m.id ? ' checked' : ''}> <span><b>${esc(x.m.descrizione)}</b><small>${dataIt(x.m.data)} · ${esc(nomeCat[x.m.categoria] || '')}</small></span></label><b class="num">${euro(x.m.importo)}</b></li>`).join('')}</ul>${l.length > 3 ? `<p class="bk-nota">Altre ${l.length - 3}: cerca per nome o importo.</p>` : ''}`; };
      const tornaHtml = () => `<p class="bk-spiega">Per quale spesa ti hanno ridato i soldi?</p><input type="search" id="tCerca" placeholder="Cerca nome o importo" value="${esc(qTorna)}"><div id="tElenco">${tornaElenco()}</div><div class="riga-bottoni"><span class="muto">${euro(resto)} tornati indietro</span><button type="button" class="b b-pri" id="tAgg"${idTorna ? '' : ' disabled'}>Associa</button></div>`;
      const aperte = verso !== 'U' ? [] : (db.anticipi || []).filter(x => !x.eliminato && !(x.movimento && db.movimenti.some(m => m.id === x.movimento && !m.eliminato))).map(x => { const mie = parole(r.descrizione); return { x, p: [...parole(x.socio)].filter(w => mie.has(w)).length }; }).sort((a, b) => b.p - a.p || b.x.data.localeCompare(a.x.data)).map(y => y.x);
      const quote = verso !== 'U' ? [] : sedeAttive(db).filter(x => Number(x.importo) > 0 && x.data <= r.data && giorni(r.data, x.data) <= 400 && Number(x.importo) - ridati(db, x.id) > 0.004).map(x => ({ x, nome: nomeCompleto(x), p: piatto(x.cognome).trim() && piatto(r.descrizione).includes(piatto(x.cognome)) ? 1 : 0, resta: Math.round((Number(x.importo) - ridati(db, x.id)) * 100) / 100 })).sort((a, b) => b.p - a.p || (cent(b.resta) === cent(resto)) - (cent(a.resta) === cent(resto)) || b.x.data.localeCompare(a.x.data));
      const rendeElenco = () => { const q = qRende.trim().toLowerCase(); const l = quote.filter(y => !q || `${y.nome} ${y.x.descrizione} ${cifra(y.x.importo)}`.toLowerCase().includes(q)); return l.length ? `<ul class="elenco bk-reg">${l.slice(0, 3).map(y => `<li><label><input type="radio" name="rende" value="${esc(y.x.id)}"${idRende === y.x.id ? ' checked' : ''}> <span><b>${esc(y.nome)}</b><small>Serata in sede ${dataIt(y.x.data)} · ${esc(y.x.descrizione)}</small></span></label><b class="num">${euro(y.resta)}</b></li>`).join('')}</ul>${l.length > 3 ? `<p class="bk-nota">Altre ${l.length - 3}: cerca per nome o importo.</p>` : ''}` : '<p class="bk-nota">Nessuna registrazione trovata.</p>'; };
      const rendeHtml = () => `<p class="bk-spiega">Quale quota stai ridando?</p><input type="search" id="qCerca" placeholder="Cerca nome o importo" value="${esc(qRende)}"><div id="qElenco">${rendeElenco()}</div><div class="riga-bottoni"><span class="muto">${euro(resto)} ridati</span><button type="button" class="b b-pri" id="qAgg"${idRende ? '' : ' disabled'}>Associa</button></div>`;
      const sommaR = () => Math.round(aperte.filter(x => idRidai.has(x.id)).reduce((n, x) => n + Number(x.importo), 0) * 100) / 100;
      const testoR = () => { const n = sommaR(), d = Math.round((resto - n) * 100) / 100; return !n ? `Da associare: ${euro(resto)}` : `Scelte ${euro(n)} · ${!d ? 'torna tutto' : d > 0 ? `restano ${euro(d)} da associare` : `${euro(-d)} in più della riga`}`; };
      const ridaiHtml = () => aperte.length ? `<p class="bk-spiega">Quale spesa stai ridando al socio?</p><ul class="elenco bk-reg">${aperte.map(x => `<li><label><input type="checkbox" data-ridai="${esc(x.id)}"${idRidai.has(x.id) ? ' checked' : ''}> <span><b>${esc(x.socio)}</b><small>${esc(x.descrizione)} · ${dataIt(x.data)}</small></span></label><b class="num">${euro(Number(x.importo))}</b></li>`).join('')}</ul><div class="riga-bottoni bk-fermo"><span class="muto" id="rSomma">${testoR()}</span><button type="button" class="b b-pri" id="rAgg"${sommaR() && sommaR() <= resto ? '' : ' disabled'}>Associa</button></div>` : '<p class="bk-nota">Nessuna spesa pagata da un socio. Prima scrivila in Spese.</p>';
      const idPal = new Set(['pal_soci', 'pal_terzi', ...Object.values(catPal).filter(Boolean)]), idSede = new Set(vociSedeTutte(db).map(v => v.categoria).filter(Boolean));
      const altreCat = verso !== 'E' ? [] : cats.filter(c => !tipoContributo(db, { categoria: c.id }) && !idPal.has(c.id) && !idSede.has(c.id));
      const altraHtml = () => `<p class="bk-spiega">Che entrata è?</p><div class="sede-voci bk-scelte">${altreCat.map(c => `<button type="button" class="chip" data-altra="${esc(c.id)}" aria-pressed="${idAltra === c.id}">${esc(c.nome)}</button>`).join('')}</div><div class="riga-bottoni"><span class="muto">${euro(resto)}</span><button type="button" class="b b-pri" id="aAgg"${idAltra ? '' : ' disabled'}>Associa</button></div>`;
      const contenuto = () => {
        if (modo === 'reg') return a.usaReg ? scegliHtml() : '';
        if (modo === 'voce') return `<p class="bk-spiega">Non è ancora scritta? Scegli dove scriverla.</p><div class="bk-vai">${verso === 'E' ? `<button type="button" class="b${a.usaReg ? ' bk-associa' : ''}" data-vai="sede"${a.usaReg ? ` aria-expanded="${chiQui}"` : ''}>Serata in sede · ${dataIt(accreditoPos(r) && dp ? dp : r.data).slice(0, 5)}</button><button type="button" class="b bk-spento" id="palSpento" aria-disabled="true">Palestra</button><button type="button" class="b bk-associa" id="dApri" aria-expanded="${dona}">Donazioni</button><button type="button" class="b bk-associa" id="tApri" aria-expanded="${torna}">Soldi tornati indietro</button>${altreCat.length ? `<button type="button" class="b bk-associa" id="aApri" aria-expanded="${altra}">Altra entrata</button>` : ''}` : `<button type="button" class="b bk-associa" id="sApri" aria-expanded="${scrive}">Spese</button><button type="button" class="b bk-associa" id="rApri" aria-expanded="${ridai}">Rimborso a un socio</button><button type="button" class="b bk-associa" id="qApri" aria-expanded="${rende}">Quota ridata</button>`}</div>${verso === 'E' ? '<p class="bk-spiega" id="palNota" role="status"></p>' : ''}${chiBox()}${dona && verso === 'E' ? '<div id="dPosto"></div>' : torna && verso === 'E' ? tornaHtml() : altra && verso === 'E' ? altraHtml() : scrive && verso === 'U' ? '<div id="sPosto"></div>' : ridai && verso === 'U' ? ridaiHtml() : rende && verso === 'U' ? rendeHtml() : ''}`;
        if (modo === 'giro') return `<p class="bk-spiega">${SPIEGA.giro}</p>
          <div class="due">
            <label class="campo">${verso === 'E' ? 'Da quale cassa' : 'In quale cassa'}<select id="gConto">${altri.filter(c => c.tipo === 'cassa' && (c.id !== POS_TRANSITO || c.id === contoIniziale)).map(c => `<option value="${esc(c.id)}"${c.id === contoIniziale ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
            <label class="campo">Importo<input type="text" inputmode="decimal" id="gImp" value="${cifra(resto)}"></label>
          </div>
          <div class="spiega" id="gPal"${contoGiro(contoIniziale) || testoCassa(contoIniziale) ? '' : ' hidden'}></div>
          <div class="riga-bottoni"><span></span><button type="button" class="b b-pri" id="gAgg">Aggiungi</button></div>`;
        return `<p class="bk-spiega">${SPIEGA.abbina}</p>${candidati.length ? `
          <ul class="elenco bk-cand">${candidati.map(m => `<li><label><input type="checkbox" value="${esc(m.id)}"${spunteMov.has(m.id) || (propPos && propPos.esatta && propPos.mov.includes(m)) ? ' checked' : ''}> <span>${dataIt(m.data)} · ${esc(m.descrizione)}<br><small class="muto">${esc(descMov(m))}</small></span></label><b class="num">${segno(effettoSuBanca(m, banca))}</b></li>`).join('')}</ul>
          <div class="riga-bottoni bk-fermo"><span class="muto" id="cSommaD"></span><button type="button" class="b b-pri" id="cAgg" disabled>Associa</button></div>`
          : '<p class="bk-nota">Niente di già scritto con questo importo.</p>'}`;
      };
      const areaHtml = area !== 'associa' ? ''
        : fatto ? `<div class="bk-area">${a.usaReg ? scegliHtml() : '<p class="bk-nota">L\'importo è già tutto associato: per aggiungere altro, prima togli o riduci un movimento.</p>'}</div>`
        : `<div class="bk-area"><div class="seg bk-modi" role="group" aria-label="Che cos'è">${modi.map(([k, t]) => `<button type="button" data-modo="${k}" aria-pressed="${modo === k}">${t}</button>`).join('')}</div>${contenuto()}</div>`;

      box.innerHTML = `
        <h2>Riga dell'estratto</h2>
        <div class="bk-testa">
          <div><span class="muto">${giornoSett(r.data, true)} ${dataIt(r.data)}${accreditoPos(r) && dp ? ` · POS di ${giornoSett(dp)} ${giornoCorto(dp, r.data)}` : ''} · causale ${esc(r.causale || '–')}</span><b>${esc(r.descrizione)}</b></div>
          <span class="num ${r.importo > 0 ? 'e' : 'u'}">${segno(r.importo)}</span>
        </div>
        <h3 class="bk-sez">Movimenti associati</h3>
        ${elenco.length ? `<ul class="bk-ass">${elenco.join('')}</ul>` : mostraProp ? '' : `<p class="bk-nota">${nessuna ? 'Nessuna registrazione di quei giorni da associare.' : 'Nessun movimento associato.'}</p>`}
        ${propHtml()}
        ${barre.join('')}
        ${!p && !fatto && area === 'associa' ? '' : `<div class="bk-fila"><button type="button" class="b bk-associa" id="associa" aria-expanded="${area === 'associa'}">Modifica</button>${segnabili ? `<button type="button" class="b b-pri" id="segnaM">Segna ${soldiC(segnabili)} come mancanti</button>` : ''}</div>`}
        ${areaHtml}
        <div class="err" id="pErr" role="alert">${esc(avviso)}</div>
        <div class="riga-bottoni bk-piede">
          <span>${st.mov.length ? '' : '<button type="button" class="b b-peri" id="togliRiga">Elimina la riga</button>'}</span>
          <button type="button" class="b" id="chiudi">Chiudi</button>
        </div>`;
      avviso = '';

      const $ = s => box.querySelector(s);
      const err = t => { $('#pErr').textContent = t; };
      const chi = ctx.utente.nome;
      const salvaRiga = (rr, campi, cosa) => { const agg = { ...rr, ...campi, modificatoDa: chi, modificatoIl: new Date().toISOString() }; salva('banca', agg, chi, `Estratto ${dataIt(rr.data)} ${euro(rr.importo)}: ${cosa}`); return agg; };
      const dopo = strada => {
        area = null; mod = ''; spe = ''; scrive = false; ricevo = ''; catM = ''; spunte.clear(); spunteMov.clear(); cerca = ''; preGiro = ''; doc = { tipo: '', file: null, allegato: '' };
        if (strada && !chiApri) { const a3 = analizza(indice(db, escluse()), fresca()); if (a3.stato !== 'ok' && !a3.prop) { area = 'associa'; modo = strada; } }
        disegnaF();
      };
      const leggi = campo => { const n = leggiImporto($(campo).value); return Number.isFinite(n) && n > 0 && n <= resto + 0.005 ? n : NaN; };
      const riallinea = () => { if (r.importo > 0 && a.inGruppo) allinea(ctx, [id], true); };
      const firma = verso === 'E' ? 1 : -1;
      $('#chiudi').onclick = () => ctx.chiudiFinestra();
      const inVista = s => box.querySelector(s)?.scrollIntoView({ block: 'nearest' });
      const bi = $('#bkInfo');
      if (bi) bi.onclick = () => {
        if (chiudiI) { chiudiI(); return; }
        const pop = $('#bkInfoBox');
        const fuori = e => { if (!pop.contains(e.target) && !bi.contains(e.target)) chiudiI(); };
        const tasto = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); chiudiI(); bi.focus({ preventScroll: true }); } };
        chiudiI = () => { chiudiI = null; fin.removeEventListener('pointerdown', fuori, true); fin.removeEventListener('keydown', tasto, true); pop.hidden = true; bi.setAttribute('aria-expanded', 'false'); };
        fin.addEventListener('pointerdown', fuori, { capture: true, signal });
        fin.addEventListener('keydown', tasto, { capture: true, signal });
        pop.hidden = false;
        bi.setAttribute('aria-expanded', 'true');
        pop.scrollIntoView({ block: 'nearest' });
      };
      const ba = $('#associa');
      if (ba) ba.onclick = () => {
        const apre = area !== 'associa';
        chiApri = false;
        mod = '';
        if (!apre) area = '';
        else {
          area = 'associa'; modo = modoNat();
          if (p) {
            spunte.clear(); spunteMov.clear(); preGiro = '';
            if (p.mie) p.mie.forEach(v => spunte.add(v.k)); else if (p.chiavi) p.chiavi.forEach(k => { if (!a.g.chiavi.includes(k)) spunte.add(k); });
            if (p.tipo === 'gia') { modo = unite ? 'reg' : 'abbina'; p.mov.forEach(m => { if (unite) spunte.add('m:' + m.id); else spunteMov.add(m.id); }); }
            if (p.tipo === 'rimborso') { modo = 'voce'; ridai = true; idRidai.clear(); idRidai.add(p.ant.id); }
            if (p.tipo === 'mancanti' && p.m0) spunte.add('a:' + p.m0.id);
            if (p.tipo === 'versamento') { modo = 'giro'; preGiro = p.conto; }
            if (p.tipo === 'passaggio') { modo = 'giro'; preGiro = POS_TRANSITO; }
            if (p.tipo === 'regola') { modo = p.g.conto ? 'giro' : 'voce'; preGiro = p.g.conto || ''; }
            if (p.tipo === 'come' || p.tipo === 'quasi') modo = 'voce';
            if (fatto) modo = 'reg';
          }
        }
        disegnaF();
        if (apre) inVista('.bk-area');
      };
      box.querySelectorAll('[data-modo]').forEach(b => b.onclick = () => { modo = b.dataset.modo; chiApri = false; torna = false; ridai = false; altra = false; dona = false; scrive = false; rende = false; disegnaF(); });
      if ($('#rApri')) $('#rApri').onclick = () => { ridai = !ridai; rende = false; scrive = false; disegnaF(); };
      if ($('#sApri')) $('#sApri').onclick = () => { scrive = !scrive; ridai = false; rende = false; disegnaF(); inVista('#sApri'); };
      if ($('#qApri')) $('#qApri').onclick = () => { rende = !rende; ridai = false; scrive = false; disegnaF(); };
      const ascoltaQ = () => box.querySelectorAll('[name="rende"]').forEach(i => i.onchange = () => { idRende = i.value; $('#qAgg').disabled = false; });
      if ($('#qCerca')) { ascoltaQ(); $('#qCerca').oninput = e => { qRende = e.target.value; $('#qElenco').innerHTML = rendeElenco(); ascoltaQ(); }; }
      if ($('#qAgg')) $('#qAgg').onclick = () => {
        const y = quote.find(z => z.x.id === idRende); if (!y) return;
        const rr = fresca(), mov = movimentoBanca(db, rr, prossimoN(db, rr), { categoria: y.x.categoria || '', importo: -Math.min(resto, y.resta), descrizione: `Quota ridata a ${y.nome}: ${y.x.descrizione}`, tipoDoc: 'altro', documento: 'Estratto conto' });
        collega(ctx, rr, { ...mov, nota: `${mov.nota} [reso di ${y.x.id}]` }, true); idRende = ''; qRende = ''; rende = false; riallinea(); dopo('voce');
      };
      box.querySelectorAll('[data-ridai]').forEach(i => i.onchange = () => { if (i.checked) idRidai.add(i.dataset.ridai); else idRidai.delete(i.dataset.ridai); $('#rSomma').textContent = testoR(); $('#rAgg').disabled = !(sommaR() && sommaR() <= resto); });
      if ($('#rAgg')) $('#rAgg').onclick = () => {
        let rr = fresca(); const ora = new Date().toISOString();
        for (const x of aperte.filter(y => idRidai.has(y.id))) {
          const id = `bnk-${rr.id}-${prossimoN(db, rr)}`;
          rr = collega(ctx, rr, { id, data: r.data, descrizione: `Rimborso a ${x.socio}: ${x.descrizione}`, importo: Number(x.importo), tipo: 'U', categoria: x.categoria, conto: banca, contoDest: '', documento: x.documento, tipoDoc: x.tipoDoc, allegato: x.allegato, nota: x.nota, eliminato: false }, true);
          salva('anticipi', { ...x, movimento: id, modificatoDa: chi, modificatoIl: ora }, chi, `Rimborsata a ${x.socio}`);
        }
        idRidai.clear(); ridai = false; riallinea(); dopo('voce');
      };
      if ($('#tApri')) $('#tApri').onclick = () => { torna = !torna; altra = false; dona = false; chiApri = false; disegnaF(); };
      if ($('#aApri')) $('#aApri').onclick = () => { altra = !altra; torna = false; dona = false; chiApri = false; disegnaF(); };
      if ($('#dApri')) $('#dApri').onclick = () => { dona = !dona; torna = false; altra = false; chiApri = false; disegnaF(); inVista('#dApri'); };
      box.querySelectorAll('[data-altra]').forEach(b => b.onclick = () => { idAltra = b.dataset.altra; box.querySelectorAll('[data-altra]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); $('#aAgg').disabled = false; });
      if ($('#aAgg')) $('#aAgg').onclick = () => {
        if (!altreCat.some(c => c.id === idAltra)) return;
        const rr = fresca(); collega(ctx, rr, movimentoBanca(db, rr, prossimoN(db, rr), { categoria: idAltra, importo: resto, descrizione: r.descrizione }), true);
        idAltra = ''; altra = false; riallinea(); dopo('voce');
      };
      const ascoltaT = () => box.querySelectorAll('[name="torna"]').forEach(i => i.onchange = () => { idTorna = i.value; $('#tAgg').disabled = false; });
      if ($('#tCerca')) { ascoltaT(); $('#tCerca').oninput = e => { qTorna = e.target.value; $('#tElenco').innerHTML = tornaElenco(); ascoltaT(); }; }
      if ($('#tAgg')) $('#tAgg').onclick = () => {
        const x = spese.find(y => y.m.id === idTorna); if (!x) return;
        const rr = fresca(), mov = movimentoBanca(db, rr, prossimoN(db, rr), { categoria: x.m.categoria, importo: Math.min(resto, x.resta), descrizione: x.m.descrizione });
        collega(ctx, rr, { ...mov, nota: `${mov.nota} [torna da ${x.m.id}]` }, true); idTorna = ''; torna = false; riallinea(); dopo('voce');
      };

      box.querySelectorAll('[data-quale]').forEach(b => b.onclick = () => { quale = b.dataset.quale; disegnaF(); });
      const pc = $('#pConferma');
      if (pc) pc.onclick = () => {
        const ix2 = indice(db, escluse()), r2 = fresca(), a2 = analizza(ix2, r2);
        if (firmaProp(a2.prop) !== firmaProp(p)) { avviso = 'La proposta è cambiata: controlla prima di confermare.'; disegnaF(); return; }
        const q = a2.prop;
        if (q.tipo === 'quasi') {
          const m = q.mov.length === 1 ? q.mov[0] : q.mov.find(x => x.id === quale);
          if (!m) return err('Scegli la spesa.');
          const giusta = { ...m, importo: Math.abs(a2.R) / 100, conto: banca, modificatoDa: chi, modificatoIl: new Date().toISOString() };
          salva('movimenti', giusta, chi, `${m.descrizione}: corretta come in banca, ${euro(giusta.importo)}`);
          collega(ctx, { ...r2, nota: conPrima(r2, m) }, giusta, false);
        } else if (q.tipo === 'gia') { let rr = r2; for (const m of q.mov) rr = collega(ctx, rr, m, false); }
        else if (q.tipo === 'rimborso') {
          const x = q.ant, idR = `bnk-${r2.id}-${prossimoN(db, r2)}`;
          collega(ctx, r2, { id: idR, data: r2.data, descrizione: `Rimborso a ${x.socio}: ${x.descrizione}`, importo: Number(x.importo), tipo: 'U', categoria: x.categoria, conto: banca, contoDest: '', documento: x.documento, tipoDoc: x.tipoDoc, allegato: x.allegato, nota: x.nota, eliminato: false }, true);
          salva('anticipi', { ...x, movimento: idR, modificatoDa: chi, modificatoIl: new Date().toISOString() }, chi, `Rimborsata a ${x.socio}`);
        }
        else if (q.tipo === 'mancanti') {
          let m0 = q.m0 ? db.movimenti.find(x => x.id === q.m0.id && !x.eliminato) : null;
          if (!q.m0) {
            const r0 = db.banca.find(x => x.id === q.r0.id && !x.eliminato), a0 = r0 ? analizza(ix2, r0) : null;
            if (!(a0 && a0.inGruppo && a0.scarto === -a2.R)) { avviso = 'La proposta è cambiata: controlla prima di confermare.'; disegnaF(); return; }
            m0 = segnaMancanti(ctx, ix2, a0); allinea(ctx, [r0.id], true);
          }
          if (!m0) { avviso = 'La proposta è cambiata: controlla prima di confermare.'; disegnaF(); return; }
          const cat = categoriaPer(indice(db, escluse()), m0), rr = fresca();
          if (cat && !m0.categoria) salva('movimenti', { ...m0, categoria: cat, modificatoDa: chi, modificatoIl: new Date().toISOString() }, chi, `${m0.descrizione}: categoria`);
          const mov = movimentoBanca(db, rr, prossimoN(db, rr), { categoria: cat, importo: a2.R / 100, descrizione: `Mancanti ricevuti · ${doveMancanti(m0)}` });
          collega(ctx, rr, { ...mov, nota: `${mov.nota} [ricevuti ${m0.id}]` }, true);
        }
        else if (q.tipo === 'versamento') collega(ctx, r2, movimentoBanca(db, r2, prossimoN(db, r2), { conto: q.conto, importo: a2.st.residuo }), true);
        else if (q.tipo === 'regola') collega(ctx, r2, movimentoRegola(db, r2, q.g), true);
        else if (q.tipo === 'passaggio') allinea(ctx, [r2.id], true);
        else scriviProposta(ctx, ix2, q);
        nuova = true;
        dopo();
      };
      const associa = tutteK => {
        if (!tutteK.length) return;
        const ka = tutteK.filter(k => k.startsWith('a:')), keys = tutteK.filter(k => !k.startsWith('a:'));
        const ix2 = indice(db, escluse()), a2 = analizza(ix2, fresca());
        const vb = keys.map(k => voceDi(ix2, k, '')).filter(v => v && v.tipo === 'banca'), kb = new Set(vb.map(v => v.k)), regs = keys.filter(k => !kb.has(k)).map(k => { if (k.includes('=')) return k; const v = voceDi(ix2, k, a2.metodo); return v && v.parziale && v.c > 0 ? `${k}=${v.c}` : k; });
        const gia = [...regs.filter(k => ix2.usati.has(k) && ix2.usati.get(k) !== a2.g), ...vb.filter(v => ix2.collegati.has(String(v.m.id)))];
        const troppi = regs.filter(k => k.includes('=') && ((voceDi(ix2, baseDi(k), a2.metodo) || {}).c || 0) < pezzoDi(k));
        if (troppi.length) { avviso = 'Una registrazione è già associata a un\'altra riga: controlla l\'elenco.'; disegnaF(); return; }
        if (gia.length) { avviso = `${gia.length === 1 ? 'Una registrazione è già associata' : `${gia.length} registrazioni sono già associate`} a un'altra riga: controlla l'elenco.`; disegnaF(); return; }
        const cb = vb.reduce((t, v) => t + v.c, 0), capB = Math.max(0, a2.R) + (a2.R >= 0 ? mancaDi(ix2, a2, true) : 0);
        if (ka.length && capB - cb <= 0) { avviso = 'L\'importo è già tutto associato: per aggiungere altro, prima togli o riduci un movimento.'; disegnaF(); return; }
        if (cb > capB) { avviso = capB > 0 ? `Restano solo ${soldiC(capB)} da associare.` : 'L\'importo è già tutto associato: per aggiungere altro, prima togli o riduci un movimento.'; disegnaF(); return; }
        let rr = fresca();
        for (const v of vb) rr = collega(ctx, rr, v.m, false);
        let cr = 0;
        for (const k of ka) {
          const m0 = db.movimenti.find(x => x.id === k.slice(2) && !x.eliminato);
          const n = m0 ? Math.min(capB - cb - cr, statoMancanti(db, m0).resta) : 0;
          if (n <= 0) continue;
          const cat = categoriaPer(ix2, m0);
          if (cat && !m0.categoria) salva('movimenti', { ...m0, categoria: cat, modificatoDa: chi, modificatoIl: new Date().toISOString() }, chi, `${m0.descrizione}: categoria`);
          const mov = movimentoBanca(db, rr, prossimoN(db, rr), { categoria: cat, importo: n / 100, descrizione: `Mancanti ricevuti · ${doveMancanti(m0)}` });
          rr = collega(ctx, rr, { ...mov, nota: `${mov.nota} [ricevuti ${m0.id}]` }, true);
          cr += n;
        }
        if (!keys.length) { allinea(ctx, [id], a2.inGruppo); dopo('reg'); return; }
        const R = a2.R - cb - cr;
        const ora = new Date().toISOString();
        const ids = new Set([id, ...a2.g.righe.map(x => x.id)]);
        const gruppo = [...ids].map(i => db.banca.find(x => x.id === i)).filter(x => x && !x.eliminato);
        const intere = [...new Set([...gruppo.flatMap(confermati), ...regs])].filter(k => !k.includes('=')), pezziNuovi = regs.filter(k => k.includes('='));
        const suoi = x => { const l = [...confermati(x).filter(k => k.includes('=')), ...(x.id === id ? pezziNuovi : [])], somma = new Map(); for (const k of l) somma.set(baseDi(k), (somma.get(baseDi(k)) || 0) + pezzoDi(k)); return [...somma].filter(([b]) => !intere.includes(b)).map(([b, n]) => `${b}=${n}`); };
        const lista = [...intere, ...gruppo.flatMap(suoi)];
        const cg = ix2.conti(lista, a2.metodo), altri = gruppo.filter(x => x.id !== id).reduce((t, x) => t + ix2.st(x).T, 0);
        const T1 = rr.importo > 0 && ix2.transitoC && lista.length ? passaggioDi({ T: a2.T, R }, cg.S + cg.D) : a2.T;
        const chiusa = gruppo.every(x => x.id === id ? T1 === a2.T + R : ix2.st(x).fatto) && altri + T1 === cg.S + cg.D;
        const rec = gruppo.map(x => ({ ...x, incassi: [...intere, ...suoi(x), ...(chiusa ? [] : proposti_(x).filter(k => !lista.includes(k) && !kb.has(k)).map(k => '?' + k))].join(' '), modificatoDa: chi, modificatoIl: ora }));
        const altre = db.banca.filter(x => !x.eliminato && !ids.has(x.id) && proposti_(x).some(k => keys.includes(k))).map(x => ({ ...x, incassi: incassiDi(x).filter(k => !(k[0] === '?' && keys.includes(k.slice(1)))).join(' '), modificatoDa: chi, modificatoIl: ora }));
        salvaMolti('banca', [...rec, ...altre], chi, `Estratto ${dataIt(rr.data)} ${euro(rr.importo)}: ${quanti(keys.length, 'registrazione associata', 'registrazioni associate')}${rec.length > 1 ? ` (${quanti(rec.length, 'riga', 'righe')})` : ''}`);
        allinea(ctx, [id], a2.inGruppo);
        dopo('reg');
      };
      const legaScegli = () => {
        box.querySelectorAll('.bk-reg input').forEach(c => c.onchange = () => {
          if (c.checked) spunte.add(c.value); else spunte.delete(c.value);
          $('#cSomma').textContent = testoSomma(); $('#cSomma').className = clsSomma();
          $('#cAssocia').disabled = !spunte.size;
        });
      };
      const cc = $('#cCerca');
      if (cc) {
        cc.oninput = () => { cerca = cc.value; $('#cElenco').innerHTML = elencoScegli(); legaScegli(); };
        legaScegli();
        $('#cAssocia').onclick = () => associa([...spunte].filter(k => tutteLibere.some(y => y.spunta && y.x.k === k)));
      }

      const mostraSpesa = mid => { spe = spe === mid ? '' : mid; mod = ''; disegnaF(); inVista('#spQui'); };
      box.querySelectorAll('[data-apri-k]').forEach(b => b.onclick = () => {
        const k = b.dataset.apriK, idm = k.slice(2);
        if (k.startsWith('v:')) { vai(() => { if (!apriRegistrazione(ctx, idm, '', '', id)) ctx.avviso('Questa registrazione non c\'è più.'); }); return; }
        const m = perId[idm];
        if (!m) return;
        const fnt = fonteDi(m), ctb = contributoDi(m);
        if (fnt === 'rim' || (m.tipo === 'U' && !ctb && !['sed', 'pal', 'cnt'].includes(fnt))) { mostraSpesa(m.id); return; }
        vai(() => {
          if (fnt === 'sed') apriRegistrazione(ctx, '', m.data);
          else if (fnt === 'pal') ctx.vai('palestra');
          else if (fnt === 'cnt') ctx.vai('cassa', String(m.id).startsWith('cnt-sposta-') ? { sposta: m.id } : null);
          else if (ctb) ctx.vai('contributi', { apri: m.id });
          else ctx.vai('prima-nota', { q: m.descrizione });
        });
      });
      if ($('#palSpento')) $('#palSpento').onclick = () => { $('#palNota').textContent = 'Registrala nel gestionale della palestra: poi arriva qui da sola.'; };
      box.querySelectorAll('[data-vai]').forEach(b => b.onclick = () => {
        const d = accreditoPos(r) && dp ? dp : r.data;
        if (b.dataset.vai === 'sede' && a.usaReg) { chiApri = !chiApri; torna = false; altra = false; dona = false; disegnaF(); inVista('.bk-chi'); return; }
        vai(() => { if (b.dataset.vai === 'sede') apriRegistrazione(ctx, '', d, a.metodo); });
      });

      const togli = (k, pos) => {
        const rr = fresca(), ora = new Date().toISOString(), mid = k.startsWith('d:') ? k.slice(2) : '', m = mid ? perId[mid] : null;
        if (mid && !m) return;
        const mm = !mid && k.startsWith('m:') ? perId[k.slice(2)] : null, eM = !!mm && eMancanti(mm), ric = eM ? ricevutiDi(db, mm.id) : [], miei = eM ? [...(numBnk(mm.id, id) ? [mm] : []), ...ric] : [];
        if (ric.some(x => !numBnk(x.id, id))) { avviso = 'Questi soldi li hai già ricevuti con un\'altra riga: togli prima quella.'; disegnaF(); return; }
        if (!mid && !eM) {
          const mc = a.voci.filter(v => v.tipo === 'diff' && !v.morta && v.m && eMancanti(v.m)), tot = mc.reduce((s, v) => s - v.c, 0), altri = a.voci.filter(v => !mc.includes(v) && v.k !== k).reduce((s, v) => s + v.c, 0);
          if (tot > 0 && altri < tot) { avviso = `Prima togli la spunta ai ${soldiC(tot)} mancanti.`; disegnaF(); return; }
        }
        const righe = [...new Set([id, ...a.g.righe.map(x => x.id)])], prima = foto(idsFoto(righe, mid));
        for (const x of miei) elimina('movimenti', x.id, chi, `${x.descrizione} ${euro(x.importo)} (tolto dalla riga dell'estratto)`);
        if (!mid) salvaMolti('banca', a.g.righe.map(x => db.banca.find(y => y.id === x.id)).filter(x => incassiDi(x).includes(k)).map(x => ({ ...x, incassi: incassiDi(x).filter(t => t !== k).join(' '), modificatoDa: chi, modificatoIl: ora })), chi, `Estratto ${dataIt(rr.data)} ${euro(rr.importo)}: tolta una registrazione associata`);
        else {
          if (mid.startsWith('bnk-')) { elimina('movimenti', mid, chi, `${m.descrizione} ${euro(m.importo)} (tolto dalla riga dell'estratto)`); togliContributo(ctx, mid); }
          const era = !mid.startsWith('bnk-') && !m.eliminato ? primaDi(rr, mid) : null;
          if (era) salva('movimenti', { ...m, importo: era.c / 100, conto: era.conto, modificatoDa: chi, modificatoIl: ora }, chi, `${m.descrizione}: rimessa com'era, ${euro(era.c / 100)}`);
          salvaRiga(rr, { collegati: collegatiDi(rr).filter(x => x !== mid).join(' '), ...(primaDi(rr, mid) ? { nota: senzaPrima(rr, mid) } : {}) }, `tolto ${m.descrizione}`);
        }
        allinea(ctx, [id], a.inGruppo);
        tolte.set(k, { k, pos, met: a.gs ? a.gs.met : a.metodo, gruppo: a.inGruppo, prima, dopo: foto(idsFoto(righe, mid)) });
        nuova = true;
        dopo();
      };
      const rimetti = k => {
        const t = tolte.get(k), mid = k.startsWith('d:') ? k.slice(2) : '', ora = new Date().toISOString(), rr = fresca();
        const righe = Object.keys(t.prima.banca);
        const ids = Object.fromEntries(TAB.map(x => [x, [...new Set([...Object.keys(t.prima[x]), ...Object.keys(t.dopo[x]), ...idsFoto(righe, mid)[x]])]]));
        const ora_ = foto(ids), cosa = `Estratto ${dataIt(rr.data)} ${euro(rr.importo)}: ${mid ? `rimesso ${(perId[mid] || {}).descrizione || ''}` : 'rimessa una registrazione associata'}`;
        if (TAB.every(x => ids[x].every(i => ora_[x][i] === (t.dopo[x][i] || 'null')))) {
          const cambiati = x => ids[x].filter(i => ora_[x][i] !== (t.prima[x][i] || 'null'));
          for (const tab of ['movimenti', 'contributi']) for (const i of cambiati(tab)) {
            const v = JSON.parse(t.prima[tab][i] || 'null'), c = JSON.parse(ora_[tab][i]);
            if (v) salva(tab, { ...v, modificatoDa: chi, modificatoIl: ora }, chi, tab === 'movimenti' ? `${v.descrizione} ${euro(v.importo)}` : `Contributo da ${v.da}`);
            else if (c && !c.eliminato) elimina(tab, i, chi, tab === 'movimenti' ? `${c.descrizione} ${euro(c.importo)} (tolto dalla riga dell'estratto)` : `Contributo da ${c.da}`);
          }
          salvaMolti('banca', cambiati('banca').map(i => JSON.parse(t.prima.banca[i])).filter(Boolean).map(x => ({ ...x, modificatoDa: chi, modificatoIl: ora })), chi, cosa);
          tolte.delete(k);
          allinea(ctx, [id], t.gruppo);
          dopo();
          return;
        }
        const rifare = !mid && k.startsWith('m:') ? Object.entries(t.prima.movimenti).map(([i, j]) => ({ v: JSON.parse(j || 'null'), c: db.movimenti.find(x => x.id === i) })).filter(o => o.v && !o.v.eliminato && o.c && o.c.eliminato && (o.v.id === k.slice(2) || riceveDa(o.v) === k.slice(2))).map(o => o.v) : [], m0R = rifare.find(x => x.id === k.slice(2));
        const ix2 = indice(db, new Set([...tolte.keys()].filter(x => x !== k))), a2 = analizza(ix2, rr);
        const m = mid ? db.movimenti.find(x => x.id === mid) : null;
        if (mid && (!m || (m.eliminato && !mid.startsWith('bnk-')))) { tolte.delete(k); dopo(); return; }
        if (mid ? !m.eliminato && ix2.collegati.has(mid) : ix2.usati.has(k) || (k.includes('=') && ((voceDi(ix2, baseDi(k), t.met) || {}).c || 0) < pezzoDi(k))) { avviso = 'Una registrazione è già associata a un\'altra riga: controlla l\'elenco.'; disegnaF(); return; }
        const era = mid && !mid.startsWith('bnk-') ? primaDi(JSON.parse(t.prima.banca[id] || 'null'), mid) : null, v0 = era ? JSON.parse(t.prima.movimenti[mid] || 'null') : null;
        const mR = era && v0 && !m.eliminato && cent(m.importo) === era.c && m.conto === era.conto ? { ...m, importo: v0.importo, conto: v0.conto } : null;
        const v = mid ? null : voceDi(ix2, k, t.met), c = mid ? cent(effettoSuBanca({ ...(mR || m), eliminato: false }, banca)) : m0R ? -cent(m0R.importo) : v && !v.morta ? v.c : 0;
        const R2 = a2.R + (a2.R >= 0 ? mancaDi(ix2, a2, !!mid) : 0);
        if (c && (Math.sign(c) !== Math.sign(R2) || Math.abs(c) > Math.abs(R2))) { avviso = R2 && Math.sign(c) === Math.sign(R2) ? `Restano solo ${soldiC(Math.abs(R2))} da associare.` : 'L\'importo è già tutto associato: per aggiungere altro, prima togli o riduci un movimento.'; disegnaF(); return; }
        const dove = (l, x, i) => { const n = [...l]; n.splice(i < 0 ? n.length : Math.min(i, n.length), 0, x); return n.join(' '); };
        for (const x of rifare) salva('movimenti', { ...x, modificatoDa: chi, modificatoIl: ora }, chi, `${x.descrizione} ${euro(x.importo)}`);
        if (mid) {
          if (m.eliminato) {
            salva('movimenti', { ...m, eliminato: false, modificatoDa: chi, modificatoIl: ora }, chi, `${m.descrizione} ${euro(m.importo)}`);
            for (const j of Object.values(t.prima.contributi)) { const c0 = JSON.parse(j); const c1 = c0 && (db.contributi || []).find(x => x.id === c0.id); if (c0 && c0.movimento === mid && !c0.eliminato && c1 && c1.eliminato) salva('contributi', { ...c0, modificatoDa: chi, modificatoIl: ora }, chi, `Contributo da ${c0.da}`); }
          }
          if (mR) salva('movimenti', { ...mR, modificatoDa: chi, modificatoIl: ora }, chi, `${m.descrizione}: corretta come in banca, ${euro(mR.importo)}`);
          salvaRiga(rr, { collegati: dove(collegatiDi(rr), mid, collegatiDi(JSON.parse(t.prima.banca[id])).indexOf(mid)), ...(mR ? { nota: conPrima(rr, m) } : {}) }, `rimesso ${m.descrizione}`);
        } else {
          const rec = righe.map(i => ({ p: JSON.parse(t.prima.banca[i]), x: db.banca.find(y => y.id === i && !y.eliminato) })).filter(o => o.p && o.x && confermati(o.p).includes(k) && !incassiDi(o.x).includes(k));
          salvaMolti('banca', rec.map(o => ({ ...o.x, incassi: dove(incassiDi(o.x), k, incassiDi(o.p).indexOf(k)), modificatoDa: chi, modificatoIl: ora })), chi, cosa);
        }
        tolte.delete(k);
        allinea(ctx, [id], t.gruppo);
        dopo();
      };
      box.querySelectorAll('[data-spunta]').forEach(c => c.onchange = () => {
        const k = c.dataset.spunta;
        if (tolte.has(k)) { if (c.checked) rimetti(k); }
        else if (!c.checked) togli(k, chiaviE.indexOf(k));
      });

      const sm = $('#segnaM');
      if (sm) sm.onclick = () => {
        const rr = fresca(), ix2 = indice(db, escluse()), a2 = analizza(ix2, rr);
        if (!(a2.inGruppo && a2.scarto < 0)) { disegnaF(); return; }
        for (const k2 of [...tolte.keys()]) { const mx = k2.startsWith('m:') ? db.movimenti.find(x => x.id === k2.slice(2)) : null; if (mx && eMancanti(mx)) tolte.delete(k2); }
        segnaMancanti(ctx, ix2, a2);
        allinea(ctx, [id], true);
        dopo();
      };
      box.querySelectorAll('[data-ricevuti]').forEach(b => b.onclick = () => { ricevo = ricevo === b.dataset.ricevuti ? '' : b.dataset.ricevuti; impM = ''; catM = ''; mod = ''; area = ''; disegnaF(); inVista('.bk-mod'); });
      box.querySelectorAll('[data-cat-m]').forEach(b => b.onclick = () => { catM = catM === b.dataset.catM ? '' : b.dataset.catM; ricevo = ''; mod = ''; area = ''; disegnaF(); inVista('.bk-mod'); });
      box.querySelectorAll('[data-mcassa]').forEach(b => b.onclick = () => { cassaM = b.dataset.mcassa; dataM = $('#mData') ? $('#mData').value : dataM; impM = $('#mImp') ? $('#mImp').value : impM; disegnaF(); });
      if ($('#mAnnulla')) $('#mAnnulla').onclick = () => { ricevo = ''; catM = ''; impM = ''; disegnaF(); };
      if ($('#mRegistra')) $('#mRegistra').onclick = () => {
        const m0 = db.movimenti.find(x => x.id === ricevo && !x.eliminato), d = $('#mData').value, cassa = cassaM || (casseM[0] || {}).id;
        if (!m0) { ricevo = ''; disegnaF(); return; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > oggi()) { $('#mErr').textContent = 'Scrivi il giorno in cui li hai ricevuti.'; return; }
        if (!cassa) { $('#mErr').textContent = 'Manca una cassa: creala in Amministrazione.'; return; }
        const tutti = statoMancanti(db, m0).resta, ora = new Date().toISOString(), rr = fresca(), cat = categoriaPer(indice(db, escluse()), m0);
        if (tutti <= 0) { ricevo = ''; disegnaF(); return; }
        const n = $('#mImp') ? Math.round(leggiImporto($('#mImp').value) * 100) : tutti;
        if (!(n > 0 && n <= tutti)) { $('#mErr').textContent = `Scrivi un importo tra 0,01 e ${euro(tutti / 100)}.`; return; }
        if (cat && !m0.categoria) salva('movimenti', { ...m0, categoria: cat, modificatoDa: chi, modificatoIl: ora }, chi, `${m0.descrizione}: categoria`);
        salva('movimenti', { id: `bnk-${rr.id}-${prossimoN(db, rr)}`, data: d, descrizione: `Mancanti ricevuti · ${doveMancanti(m0)}`, importo: n / 100, tipo: 'E', categoria: cat, conto: cassa, contoDest: '', documento: '', tipoDoc: '', allegato: '', nota: `[ricevuti ${m0.id}]`, eliminato: false, inseritoDa: chi, inseritoIl: ora }, chi, `Mancanti ricevuti ${euro(n / 100)}`);
        ricevo = ''; dataM = ''; impM = ''; dopo();
      };
      if ($('#mSalvaCat')) $('#mSalvaCat').onclick = () => {
        const m0 = db.movimenti.find(x => x.id === catM && !x.eliminato), cat = $('#mCat').value, ora = new Date().toISOString();
        if (m0) for (const x of [m0, ...ricevutiDi(db, m0.id)]) if (x.categoria !== cat) salva('movimenti', { ...x, categoria: cat, modificatoDa: chi, modificatoIl: ora }, chi, `${x.descrizione}: categoria`);
        catM = ''; dopo();
      };

      box.querySelectorAll('[data-mod]').forEach(b => b.onclick = () => {
        const m = perId[b.dataset.mod];
        if (!m) return;
        if (m.tipo === 'U' && m.conto === banca && !/\[reso di /.test(m.nota || '') && (db.categorie.find(c => c.id === m.categoria) || { tipo: 'U' }).tipo === 'U') {
          mostraSpesa(m.id);
          return;
        }
        mod = m.id; area = '';
        edoc = { tipo: m.tipoDoc || '', file: null, allegato: m.allegato || '' };
        disegnaF();
        inVista('.bk-mod');
        box.querySelector('.bk-mod select, .bk-mod input')?.focus({ preventScroll: true });
      });

      const em = mod ? perId[mod] : null;
      if (em) {
        const eErr = t => { $('#eErr').textContent = t; };
        const es = $('#eSalva');
        box.querySelector('.bk-mod').addEventListener('input', () => { if (es.dataset.conferma) { es.dataset.conferma = ''; es.textContent = 'Salva'; es.classList.remove('bk-conferma'); } });
        $('#eAnnulla').onclick = () => { mod = ''; disegnaF(); };
        const aggCtbE = () => {
          const c = $('#eCtb');
          if (!c) return;
          const t = tipoContributo(db, { categoria: $('#eCat').value }), rend = !!t && (t.id === 'cinque' || t.id === 'pubblico');
          c.hidden = !t;
          $('#eProgL').hidden = !t;
          $('#eScadL').hidden = !rend;
          if (t && t.id === 'cinque' && !$('#eScad').value) $('#eScad').value = `${Number(em.data.slice(0, 4)) + 1}${em.data.slice(4)}`;
        };
        if ($('#eCat')) { $('#eCat').addEventListener('change', aggCtbE); aggCtbE(); }
        const disegnaAllE = () => {
          const w = $('#eAll');
          if (!w) return;
          const url = linkDocumento(edoc.allegato);
          w.innerHTML = edoc.file ? `<span class="sp-file">📎 ${esc(edoc.file.name)} <button type="button" class="link" id="eTogliAll">togli</button></span>`
            : edoc.allegato ? `<span class="sp-file">📎 ${url ? `<a href="${esc(url)}" data-allegato="${esc(edoc.allegato)}">Apri il documento</a>` : 'Documento allegato (simulazione)'} <button type="button" class="link" id="eTogliAll">togli</button></span>`
            : `<label class="b sp-scegli">Scegli foto o PDF<input type="file" id="eFile" accept="image/*,application/pdf" hidden></label>`;
          const t = $('#eTogliAll'); if (t) t.onclick = () => { edoc.file = null; edoc.allegato = ''; disegnaAllE(); };
          const i = $('#eFile'); if (i) i.onchange = () => { edoc.file = i.files[0] || null; disegnaAllE(); };
        };
        disegnaAllE();
        box.querySelectorAll('[data-edoc]').forEach(b => b.onclick = () => {
          edoc.tipo = edoc.tipo === b.dataset.edoc ? '' : b.dataset.edoc;
          box.querySelectorAll('[data-edoc]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.edoc === edoc.tipo)));
        });
        es.onclick = async () => {
          const m = perId[mod], rr = fresca();
          if (!m || m.eliminato) { mod = ''; disegnaF(); return; }
          const ec = cent(effettoSuBanca(m, banca));
          const max = Math.abs(ec) + Math.sign(ec) * a.R + (ec > 0 ? manca : 0);
          const imp = leggiImporto($('#eImp').value), impC = cent(imp), cambiaImp = impC !== cent(m.importo);
          if (!(imp > 0)) return eErr('Scrivi un importo maggiore di zero (es. 25,50).');
          if (cambiaImp && impC > max) return eErr(`Al massimo ${euro(max / 100)}: oltre, la riga non torna più.`);
          const ora = new Date().toISOString();
          if (m.tipo === 'G') {
            const lato = m.contoDest === banca ? 'conto' : 'contoDest', nuovo = $('#eConto').value, cambiaConto = nuovo !== m[lato];
            if (!cambiaImp && !cambiaConto) { mod = ''; disegnaF(); return; }
            const mie = confermati(rr);
            const restaT = a.T - (transito(m, banca) ? ec : 0) + (nuovo === POS_TRANSITO ? Math.sign(ec) * impC : 0);
            const svuota = mie.length > 0 && restaT === 0;
            if (!dueTocchi(es, `Cambiano i saldi dei conti${svuota ? ` e si ${mie.length === 1 ? 'toglie la registrazione associata' : `tolgono ${mie.length} registrazioni associate`} a questa riga` : ''}: conferma`)) return;
            salva('movimenti', { ...m, importo: imp, [lato]: nuovo, modificatoDa: chi, modificatoIl: ora }, chi, `${m.descrizione} ${euro(imp)}`);
            if (svuota) salvaRiga(rr, { incassi: incassiDi(rr).filter(t => t[0] === '?').join(' ') }, 'tolte le registrazioni associate');
            riallinea();
            mod = ''; dopo();
            return;
          }
          const cat = $('#eCat').value, des = $('#eDes').value.trim();
          if (!cat) return eErr('Scegli la categoria.');
          if (!des) return eErr('Scrivi una descrizione.');
          const tN = m.tipo === 'E' ? tipoContributo(db, { categoria: cat }) : null, c0 = contributoDi(m);
          const da = tN ? $('#eDa').value.trim() : '';
          const togliCtb = !!c0 && !tN;
          if (cambiaImp || cat !== m.categoria) {
            const testo = ['Cambia il bilancio', togliCtb ? (c0.ricevuta ? `si toglie il contributo con la ricevuta n. ${c0.ricevuta}` : 'si toglie il contributo') : '', c0 && tN && cambiaImp && c0.ricevuta ? `la ricevuta n. ${c0.ricevuta} ha il vecchio importo` : ''].filter(Boolean).join(', ') + ': conferma';
            if (!dueTocchi(es, testo)) return;
          }
          let allegato = edoc.allegato;
          if (m.tipo === 'U' && edoc.file) {
            es.disabled = true; es.textContent = 'Carico il documento…'; eErr('');
            try { allegato = await caricaDocumento(edoc.file, `${m.data} ${des}`); edoc.file = null; }
            catch (er) { es.disabled = false; es.textContent = 'Salva'; return eErr('Documento non caricato: ' + er.message); }
          }
          const extra = m.tipo === 'U' ? { tipoDoc: edoc.tipo, documento: edoc.tipo === 'nessuno' ? '' : $('#eNum').value.trim() || (allegato || m.documento === numAuto(m.tipoDoc, m.data) ? numAuto(edoc.tipo, m.data) : ''), allegato } : {};
          salva('movimenti', { ...m, categoria: cat, importo: imp, descrizione: des, ...extra, modificatoDa: chi, modificatoIl: ora }, chi, `${des} ${euro(imp)}`);
          if (togliCtb) elimina('contributi', c0.id, chi, 'tolto: la categoria non è più un contributo');
          else if (tN) {
            const don = tN.id === 'altro', rend = tN.id === 'cinque' || tN.id === 'pubblico';
            const nuovoC = { ...(c0 || { id: 'ctb-' + m.id, movimento: m.id, ricevuta: '', ricevutaIl: '', rendicontatoIl: '', spese: '', inseritoDa: chi, inseritoIl: ora }), eliminato: false, da,
              progetto: $('#eProg').value.trim(), scadenza: rend ? $('#eScad').value : don ? '' : (c0 ? c0.scadenza : ''), ...(don ? { rendicontatoIl: '', spese: '' } : {}), ...(c0 ? { modificatoDa: chi, modificatoIl: ora } : {}) };
            if (!c0 || ['da', 'progetto', 'scadenza', 'rendicontatoIl', 'spese'].some(x => String(nuovoC[x] || '') !== String(c0[x] || ''))) salva('contributi', nuovoC, chi, da ? `Contributo da ${da}` : 'Contributo');
          }
          riallinea();
          mod = ''; dopo();
        };
      }

      const legaChi = () => {
        const corpo = $('#kCorpo');
        if (!corpo) return;
        const leggiChi = () => {
          chiE.nome = $('#kNome').value; chiE.cognome = $('#kCognome').value;
          corpo.querySelectorAll('[data-imp]').forEach(i => { chiE.voci[i.dataset.imp].importo = i.value; });
          corpo.querySelectorAll('[data-dett]').forEach(i => { chiE.voci[i.dataset.dett].dett = i.value; });
        };
        const rifai = sel => { corpo.innerHTML = chiHtml(); legaChi(); err(''); if (sel) corpo.querySelector(sel)?.focus({ preventScroll: true }); };
        corpo.oninput = () => { leggiChi(); $('#kConto').textContent = chiConto(); $('#kConto').className = chiCls(); $('#kRegistra').textContent = `Registra${chiTot() ? ` · ${soldiC(chiTot())}` : ''}`; };
        corpo.onkeydown = e => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); $('#kRegistra').click(); } };
        const cambia = k => { leggiChi(); const v = chiVoci.find(x => x.id === k); if (chiE.voci[k]) delete chiE.voci[k]; else chiE.voci[k] = { importo: v.prezzo ? cifra(v.prezzo) : '', dett: '' }; return v; };
        corpo.querySelectorAll('[data-voce]').forEach(b => b.onclick = () => { const v = cambia(b.dataset.voce); rifai(!v.prezzo && chiE.voci[v.id] ? `[data-dett="${v.id}"]` : `[data-voce="${v.id}"]`); });
        corpo.querySelectorAll('[data-togli-voce]').forEach(b => b.onclick = () => { cambia(b.dataset.togliVoce); rifai('[data-voce]'); });
        corpo.querySelectorAll('[data-gruppo]').forEach(b => b.onclick = () => { leggiChi(); chiE.gruppo = chiE.gruppo === b.dataset.gruppo ? '' : b.dataset.gruppo; rifai(`[data-gruppo="${b.dataset.gruppo}"]`); });
        corpo.querySelectorAll('[data-cons]').forEach(b => b.onclick = () => {
          leggiChi(); chiE.consegna[b.dataset.cons] = b.dataset.val;
          if (b.dataset.cons === 'bollino') chiE.imposto = false;
          else if (b.dataset.val === 'si' && corpo.querySelector('[data-cons="bollino"]') && (!chiE.consegna.bollino || chiE.imposto)) { chiE.consegna.bollino = 'si'; chiE.imposto = false; }
          rifai(`[data-cons="${b.dataset.cons}"][data-val="${b.dataset.val}"]`);
        });
        $('#kRegistra').onclick = () => {
          leggiChi();
          const fattoV = registraVisita(ctx, { ...chiE, metodo: a.metodo === 'Bonifico' ? 'Bonifico' : 'POS' }, chiVoci, chiGiorno);
          if (fattoV.err) { err(fattoV.err); if (fattoV.campo) corpo.querySelector({ nome: '#kNome', cognome: '#kCognome' }[fattoV.campo] || `[data-imp="${fattoV.campo}"]`)?.focus(); return; }
          chiE = vuota(); chiApri = true;
          associa(['v:' + fattoV.visita]);
        };
      };
      legaChi();
      const contributo = () => verso === 'E' && $('#pCat') ? tipoContributo(db, { categoria: $('#pCat').value }) : null;
      const aggCtb = () => {
        const c = $('#pCtb');
        if (!c) return;
        const t = contributo(), rend = !!t && (t.id === 'cinque' || t.id === 'pubblico');
        c.hidden = !t;
        $('#pProgL').hidden = !t;
        $('#pScadL').hidden = !rend;
        const s5 = traUnAnno(r.data);
        if (!$('#pScad').value || $('#pScad').value === s5) $('#pScad').value = t && t.id === 'cinque' ? s5 : '';
      };
      if ($('#pCat')) { $('#pCat').addEventListener('change', aggCtb); aggCtb(); }
      const aggNum = () => { const n = $('#pNum'); if (n) n.placeholder = doc.file || doc.allegato ? `Se lo lasci vuoto: ${numAuto(doc.tipo, r.data)}` : 'Es. 123/2026'; };
      const disegnaAll = () => {
        const w = $('#pAll');
        if (!w) return;
        const url = linkDocumento(doc.allegato);
        w.innerHTML = doc.file ? `<span class="sp-file">📎 ${esc(doc.file.name)} <button type="button" class="link" id="pTogli">togli</button></span>`
          : doc.allegato ? `<span class="sp-file">📎 ${url ? `<a href="${esc(url)}" data-allegato="${esc(doc.allegato)}">Apri il documento</a>` : 'Documento allegato (simulazione)'} <button type="button" class="link" id="pTogli">togli</button></span>`
          : `<label class="b sp-scegli">Scegli foto o PDF<input type="file" id="pFile" accept="image/*,application/pdf" hidden></label>`;
        const t = $('#pTogli'); if (t) t.onclick = () => { doc.file = null; doc.allegato = ''; disegnaAll(); };
        const i = $('#pFile'); if (i) i.onchange = () => { doc.file = i.files[0] || null; disegnaAll(); };
        aggNum();
      };
      disegnaAll();
      box.querySelectorAll('[data-doc]').forEach(b => b.onclick = () => {
        doc.tipo = doc.tipo === b.dataset.doc ? '' : b.dataset.doc;
        doc.scelto = true;
        box.querySelectorAll('[data-doc]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.doc === doc.tipo)));
        aggNum();
      });
      box.querySelectorAll('[data-tipo]').forEach(b => b.onclick = () => { const c = $('#pCat'); c.value = b.dataset.tipo; c.dispatchEvent(new Event('change', { bubbles: true })); });
      if ($('#pCat')) $('#pCat').addEventListener('change', () => { err(''); box.querySelectorAll('[data-tipo]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tipo === $('#pCat').value))); });
      const pa = $('#pAgg');
      if (pa) pa.onclick = async () => {
        const imp = leggi('#pImp');
        if (!$('#pCat').value) return err('Scegli la categoria.');
        if (!imp) return err(`Scrivi un importo tra 0,01 e ${euro(resto)}.`);
        const t = contributo(), da = t ? $('#pDa').value.trim() : '';
        const descrizione = $('#pDes').value.trim(), extra = {};
        const testo0 = pa.textContent;
        if (verso === 'U') {
          if (doc.file) {
            pa.disabled = true; pa.textContent = 'Carico il documento…'; err('');
            try { doc.allegato = await caricaDocumento(doc.file, `${r.data} ${descrizione || r.descrizione}`); doc.file = null; }
            catch (er) { err('Documento non caricato: ' + er.message); pa.disabled = false; pa.textContent = testo0; return; }
          }
          const numero = doc.tipo === 'nessuno' ? '' : $('#pNum').value.trim();
          Object.assign(extra, { tipoDoc: doc.tipo, documento: numero || (doc.allegato ? numAuto(doc.tipo, r.data) : ''), allegato: doc.allegato });
        }
        const rr = fresca();
        const mov = movimentoBanca(db, rr, prossimoN(db, rr), { categoria: $('#pCat').value, importo: firma * imp, descrizione, ...extra });
        collega(ctx, rr, mov, true);
        if (t) {
          const rend = t.id === 'cinque' || t.id === 'pubblico';
          salva('contributi', { id: 'ctb-' + mov.id, movimento: mov.id, da, progetto: $('#pProg').value.trim(), scadenza: rend ? $('#pScad').value : '',
            spese: '', ricevuta: '', ricevutaIl: '', rendicontatoIl: '', inseritoDa: chi, inseritoIl: new Date().toISOString(), eliminato: false }, chi, da ? `Contributo da ${da}` : 'Contributo');
        }
        riallinea();
        dopo();
      };
      const ga = $('#gAgg');
      if (ga) ga.onclick = () => {
        const imp = leggi('#gImp');
        if (!imp) return err(`Scrivi un importo tra 0,01 e ${euro(resto)}.`);
        const rr = fresca();
        collega(ctx, rr, movimentoBanca(db, rr, prossimoN(db, rr), { conto: $('#gConto').value, importo: firma * imp }), true);
        riallinea();
        dopo();
      };
      const gc = $('#gConto');
      const aggPal = () => {
        if (!gc || !gc.isConnected) return;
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
        ca.disabled = !(tot > 0 && tot <= resto + 0.005);
        $('#cSommaD').textContent = tot ? `Selezionati ${euro(tot)}${tot > resto + 0.005 ? ' · troppo' : ''}` : '';
      };
      caselle.forEach(c => c.onchange = somma);
      if (ca) {
        somma();
        ca.onclick = () => { let rr = fresca(); caselle.filter(x => x.checked).forEach(x => { rr = collega(ctx, rr, perId[x.value], false); }); riallinea(); dopo('abbina'); };
      }
      const tr = $('#togliRiga');
      if (tr) tr.onclick = () => {
        if (tr.dataset.conferma !== '1') { tr.dataset.conferma = '1'; tr.textContent = 'Conferma: elimina la riga'; return; }
        if (eliminaRighe(ctx, [r.id]) === null) { tr.dataset.conferma = ''; tr.textContent = 'Elimina la riga'; return; }
        ctx.chiudiFinestra(); ctx.avviso('Riga dell\'estratto eliminata.', true);
      };
      aggiornaPonte = () => {
        aggPal();
      };
      const chiusa = { chiudi: () => { spe = ''; scrive = false; disegnaF(); }, dopo: () => { riallinea(); dopo(); } };
      if ($('#sPosto')) spesaQui(ctx, $('#sPosto'), null, { data: r.data, importo: resto, conto: banca }, resto, { chiudi: chiusa.chiudi, dopo: () => { riallinea(); dopo('voce'); }, scritta: mid => { const m = db.movimenti.find(x => x.id === mid && !x.eliminato), rr = fresca(); if (m && rr) collega(ctx, rr, m, false); } });
      const ms = spe && db.movimenti.find(x => x.id === spe && !x.eliminato), li = ms && [...box.querySelectorAll('[data-mod],[data-apri-k]')].find(b => b.dataset.mod === spe || b.dataset.apriK === 'd:' + spe);
      if (li) {
        const posto = document.createElement('div');
        posto.className = 'bk-mod'; posto.id = 'spQui';
        li.closest('li').append(posto); li.hidden = true;
        spesaQui(ctx, posto, ms, null, String(spe).startsWith('bnk-') ? Math.max(cent(ms.importo), cent(ms.importo) - a.R) / 100 : 0, chiusa);
      } else spe = '';
      if ($('#dPosto')) donazioneQui(ctx, $('#dPosto'), { data: r.data, importo: resto.toFixed(2), conto: banca }, (campi, nota) => {
        const rr = fresca();
        if (!rr) return null;
        const mov = movimentoBanca(db, rr, prossimoN(db, rr), campi);
        collega(ctx, rr, nota ? { ...mov, nota: `${nota} · ${mov.nota}` } : mov, true);
        return mov;
      }, () => { dona = false; riallinea(); dopo('voce'); });
      fermo = performance.now() + 350;
      base = fotoCampi();
    };
    const pid = String(db.impostazioni.ponteId || ''), chiave = ctx.modalita + '|' + pid, ora = Date.now();
    if (incassiPal.chiave !== chiave) incassiPal = { righe: null, letto: false, chiave, quando: 0 };
    if (ctx.modalita !== 'google') { const p = ponteSimulazione(); incassiPal = { righe: p && p.righe.length ? p.righe : null, letto: true, chiave, quando: ora }; }
    disegnaF();
    const ridisegnaSe = (prima, dopo) => { if (!fin.open || !box.isConnected) return; if (prima !== dopo && !toccato) disegnaF(); else aggiornaPonte(); };
    if (ctx.modalita === 'google' && pid && ora - incassiPal.quando > DURATA) {
      const prima = JSON.stringify(incassiPal.righe);
      incassiPal.quando = ora;
      leggiPonteTutto(pid)
        .then(p => { if (incassiPal.chiave === chiave) incassiPal = { righe: p.transazioni && p.transazioni.length ? p.transazioni : p.serate, letto: true, chiave, quando: ora }; })
        .catch(() => { if (incassiPal.chiave === chiave) incassiPal = { ...incassiPal, letto: true, quando: 0 }; })
        .then(() => ridisegnaSe(prima, JSON.stringify(incassiPal.righe)));
    }
    fin.addEventListener('close', () => { ascolto.abort(); if (!via) ctx.ridisegna(); }, { once: true });
  });
}

