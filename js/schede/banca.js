import { salva, salvaMolti, elimina, leggiListinoPonte, leggiPonteTutto, caricaDocumento, linkDocumento, ponteSimulazione } from '../dati.js';
import {
  euro, esc, dataIt, nuovoId, leggiImporto, MESI, listinoSede, gratis, annoTessera,
  leggiEstratto, improntaBanca, contoBanca, collegatiDi, incassiDi, effettoSuBanca, statoBanca, regolaPer, movimentoBanca, dataPos, POS_TRANSITO,
  LISTINO_PALESTRA_BASE, categoriePalestra, contantiPrimaDi, TIPI_DOC, tipoContributo, saldi, nomeCompleto
} from '../modello.js';
import { apriRegistrazione } from './sede.js';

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
const transito = (m, banca) => m.tipo === 'G' && ((m.conto === POS_TRANSITO && m.contoDest === banca) || (m.conto === banca && m.contoDest === POS_TRANSITO));
const fonteDi = m => (/^(sed|pal|rim|cnt)-/.exec(String(m.id)) || [])[1] || '';
const piatto = t => ` ${String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
const PAROLE_BANCA = new Set(['bon', 'da', 'vs', 'favore', 'bonif', 'del', 'di', 'de', 'la', 'le', 'pos', 'inc', 'per']);
const GENERICHE = new Set(['vostra', 'vostro', 'disposizione', 'disp', 'favore', 'bonif', 'bonifico', 'bon', 'addebito', 'accredito', 'pagamento', 'pag', 'carte', 'credit', 'credito', 'sdd', 'rif', 'fatt', 'fattura', 'srl', 'spa', 'snc', 'sas', 'per', 'del', 'della', 'dei', 'delle', 'dal', 'alla', 'inc', 'pos', 'causale', 'ordinante', 'sepa', 'core', 'commissioni', 'comm', 'canone']);
const paroleDi = t => new Set(piatto(t).trim().split(' ').filter(w => w.length >= 3 && !/\d/.test(w) && !GENERICHE.has(w)));
const spostaGiorno = (d, n) => { const x = new Date(d + 'T12:00:00Z'); if (isNaN(x)) return ''; x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const giornoCorto = (d, rif) => String(d).slice(0, 4) === String(rif).slice(0, 4) ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : dataIt(d);
const soldiC = c => `${c < 0 ? '−' : ''}${euro(Math.abs(c) / 100)}`;
const cifra = n => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2).replace('.', ',');
const rifDoc = m => !m.documento || ['Estratto conto', 'Serata in sede', 'Ponte palestra'].includes(m.documento) ? '' : m.documento === numAuto(m.tipoDoc, m.data) ? m.documento : [nomeDoc(m.tipoDoc), m.documento].filter(Boolean).join(' ');
const elencoNomi = l => l.length <= 3 ? (l.length > 1 ? `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}` : l.join('')) : `${l.slice(0, 2).join(', ')} e altri ${l.length - 2}`;
const quanti = (n, uno, tanti) => `${n} ${n === 1 ? uno : tanti}`;
const trovaCognome = (x, desc) => x.tipo === 'sede' && !!x.cognomeP.trim() && !PAROLE_BANCA.has(x.cognomeP.trim()) && desc.includes(x.cognomeP);
const nomeContoDi = (db, id) => (db.conti.find(c => c.id === id) || {}).nome || id || '';
const proposte = new Map();

function cassaProbabile(db, r, resto) {
  const banca = contoBanca(db), casse = db.conti.filter(c => c.tipo === 'cassa' && c.id !== banca).map(c => c.id);
  const t = String(r.descrizione).toLowerCase();
  if (casse.includes('cassa_pal') && /palestra/.test(t)) return 'cassa_pal';
  if (casse.includes('cassa') && /sede/.test(t)) return 'cassa';
  const c = casse.includes('cassa_pal') && incassiPal.righe ? contantiPrimaDi(db, incassiPal.righe, r.data) : null;
  if (c && (!casse.includes('cassa') || Math.abs(c.contanti - resto) < Math.abs((saldi(db, r.data).cassa || 0) - resto))) return 'cassa_pal';
  return casse.includes('cassa') ? 'cassa' : casse[0] || '';
}

function raggruppa(righe, prendi) {
  const padre = new Map(), primo = new Map();
  const su = x => { let y = x; while (padre.get(y) !== y) y = padre.get(y); while (padre.get(x) !== y) { const n = padre.get(x); padre.set(x, y); x = n; } return y; };
  for (const r of righe) {
    padre.set(r, r);
    for (const k of prendi(r)) { const p = primo.get(k); if (!p) primo.set(k, r); else { const a = su(p), b = su(r); if (a !== b) padre.set(b, a); } }
  }
  const gruppi = new Map();
  for (const r of righe) { const g = su(r); let x = gruppi.get(g); if (!x) gruppi.set(g, x = { righe: [], chiavi: [] }); x.righe.push(r); }
  const visti = new Set();
  for (const r of righe) { const x = gruppi.get(su(r)); for (const k of prendi(r)) if (!visti.has(k)) { visti.add(k); x.chiavi.push(k); } }
  return { di: r => padre.has(r) ? gruppi.get(su(r)) : { righe: [r], chiavi: [] }, radice: k => primo.has(k) ? gruppi.get(su(primo.get(k))) : null };
}

const confermati = r => incassiDi(r).filter(k => k[0] !== '?');
const proposti_ = r => incassiDi(r).filter(k => k[0] === '?').map(k => k.slice(1));

function indice(db, via) {
  const banca = contoBanca(db), perId = {};
  for (const m of db.movimenti) perId[m.id] = m;
  const vive = db.banca.filter(r => !r.eliminato);
  const collegati = new Set();
  for (const r of vive) for (const id of collegatiDi(r)) collegati.add(id);
  const gruppi = raggruppa(vive, confermati);
  const usati = new Map(), proposti = new Map();
  for (const r of vive) for (const k of confermati(r)) if (!usati.has(k)) usati.set(k, gruppi.di(r));
  for (const k of via || []) if (k.startsWith('d:')) collegati.add(k.slice(2)); else if (!usati.has(k)) usati.set(k, { righe: [], chiavi: [] });
  const tutti = raggruppa(vive, r => [...confermati(r), ...proposti_(r).filter(k => !usati.has(k))]);
  for (const r of vive) for (const k of proposti_(r)) if (!usati.has(k) && !proposti.has(k)) proposti.set(k, r);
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
  const altrove = (v, met) => [...(v.cat[met] || [])].some(c => { const m = perId[`sed-${v.data}-${c}-${met.toLowerCase()}`]; return m && !m.eliminato && (m.conto !== POS_TRANSITO || collegati.has(m.id)); });
  const voci = [], perData = new Map(), perDiff = new Map(), perDp = new Map(), perCognome = new Map();
  const metti = (mappa, k, x) => { const l = mappa.get(k); if (l) l.push(x); else mappa.set(k, [x]); };
  for (const v of visite.values()) {
    if (!v.vive) continue;
    v.ok = { POS: (v.cent.POS || 0) > 0 && !altrove(v, 'POS'), Bonifico: (v.cent.Bonifico || 0) > 0 && !altrove(v, 'Bonifico') };
    if (!v.ok.POS && !v.ok.Bonifico) continue;
    v.cognomeP = piatto(v.cognome);
    v.cerca = piatto(`${v.nome} ${Object.values(v.voci).flat().join(' ')}`);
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
      const x = { k: 'm:' + id, tipo: 'pal', data: m.data, m, met: metodoMov(db, m) || 'POS', c: cent(m.importo), cerca: piatto(m.descrizione) };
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
  const ix = { db, banca, perId, collegati, gruppi, tutti, usati, proposti, visite, voci, perData, perDiff, perCognome, transitoC: db.conti.some(c => c.id === POS_TRANSITO), divise: new Map() };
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
      if (mov.length !== 1 || mov[0].tipo === 'G' || !mov[0].categoria || cent(effettoSuBanca(mov[0], banca)) !== cent(r.importo)) continue;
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
  if (x.tipo === 'sede') return met ? (x.ok[met] ? x.cent[met] : 0) : (x.ok.POS ? x.cent.POS : 0) + (x.ok.Bonifico ? x.cent.Bonifico : 0);
  if (x.tipo === 'pal') return !met || x.met === met ? x.c : 0;
  return x.c;
}

function voceDi(ix, k, met) {
  const t = k.slice(0, 2), id = k.slice(2);
  if (t === 'v:') {
    const v = ix.visite.get(id);
    if (!v || !v.vive) return { k, tipo: 'sede', morta: true, titolo: 'Registrazione eliminata', sotto: v ? [v.nome, v.data ? `Serata in sede ${dataIt(v.data)}` : ''].filter(Boolean).join(' · ') : '', c: 0 };
    const c = met ? v.cent[met] || 0 : (v.cent.POS || 0) + (v.cent.Bonifico || 0);
    const altri = Object.keys(v.cent).filter(x => x !== met);
    const voci = met ? v.voci[met] || [] : [...(v.voci.POS || []), ...(v.voci.Bonifico || [])];
    return { k, tipo: 'sede', id, data: v.data, titolo: v.nome || 'Senza nome', voci, c, zero: !c && !altri.length, nota: c ? '' : altri.length ? `Ora pagata con ${altri.join(', ').toLowerCase()}: non conta` : 'Ora è a 0,00 €: non conta' };
  }
  if (t === 'm:') {
    const m = ix.perId[id];
    if (!m || m.eliminato) return { k, tipo: 'mov', morta: true, titolo: 'Movimento eliminato', sotto: m ? m.descrizione : '', c: 0 };
    if (m.conto !== POS_TRANSITO && effettoSuBanca(m, ix.banca)) return { k, tipo: 'banca', m, data: m.data, c: cent(effettoSuBanca(m, ix.banca)) };
    if (m.conto !== POS_TRANSITO) return { k, tipo: id.startsWith('pal-') ? 'pal' : 'diff', m, data: m.data, c: 0, nota: 'Non è più sul conto di transito: non conta' };
    return { k, tipo: id.startsWith('pal-') ? 'pal' : 'diff', m, data: m.data, c: m.tipo === 'E' ? cent(m.importo) : m.tipo === 'U' ? -cent(m.importo) : 0 };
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
  const vicini = cand.sort((x, y) => Math.abs(giorni(x.m.data, r.data)) - Math.abs(giorni(y.m.data, r.data))).slice(0, 25);
  const ids = ricorda(`g|${R}|${vicini.map(x => x.m.id + ':' + x.e).join(',')}`, () => {
    const c = combinazioni(vicini.map(x => ({ x: x.m, c: Math.abs(x.e) })), Math.abs(R));
    return c.n === 1 && c.voci.length > 1 ? c.voci.sort((p, q) => p.data.localeCompare(q.data)).map(m => m.id) : null;
  });
  return ids ? { tipo: 'gia', mov: ids.map(id => ix.perId[id]) } : null;
}

function propostaCome(ix, r) {
  const parole = paroleDi(r.descrizione);
  if (!parole.size) return null;
  const arch = ix.archivio(), visti = new Set(), tipo = r.importo > 0 ? 'E' : 'U';
  let meglio = null;
  for (const w of parole) for (const x of arch.get(w) || []) {
    if (visti.has(x)) continue;
    visti.add(x);
    if (x.r.id === r.id || x.m.tipo !== tipo) continue;
    let comuni = 0;
    for (const p of parole) if (x.parole.has(p)) comuni++;
    if (comuni / (parole.size + x.parole.size - comuni) < 0.6) continue;
    const c = ix.db.categorie.find(z => z.id === x.m.categoria);
    if (!c || c.attiva === false || c.tipo !== tipo) continue;
    const punti = (x.r.data <= r.data ? '1' : '0') + x.r.data;
    if (!meglio || punti > meglio.punti) meglio = { punti, x };
  }
  return meglio ? { tipo: 'come', riga: meglio.x.r, m: meglio.x.m } : null;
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
        const parte = { tipo: p.tipo, dp: p.dp, righe: u.righe, chiavi, voci: vv, giri, B: u.target, S, D, scarto: u.target - S - D, divisa: unita.some((w, j) => j !== i && mie[j].length) ? { n: unita.length, altre: unita.filter((w, j) => j !== i).map(w => ({ c: w.target, n: regs(mie[unita.indexOf(w)]) })), scelte: d.scelte } : null };
        if (p.tipo === 'salvata') Object.assign(parte, { nuove: nuove.map(voce), prese, spesi: p.spesi, resta: restaDi(ix, u.righe, giri, p.spesi) });
        esito.set(u.g, parte);
      });
    }
  }
  ix.divise.set(chiave, esito);
  return esito;
}

function parteDi(ix, p, r) {
  const d = divisione(ix, p);
  return d ? d.get(ix.gruppi.di(r)) || null : p;
}

function analizza(ix, r) {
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
  if (!a.prop && !st.fatto) a.prop = propostaGia(ix, r, R);
  if (!a.prop && accreditoPos(r)) { const p = ix.posDi(dataPos(r)); if (p && p.righe.includes(r)) a.prop = parteDi(ix, p, r); }
  const buco = gs ? gs.scarto + g.righe.reduce((t, x) => t + (x.importo > 0 ? Math.max(0, ix.st(x).R) : 0), 0) : 0;
  if (!a.prop && inGruppo && buco) { const extra = mancantiDi(ix, serataDi(g.righe), buco, new Set(g.chiavi)); if (extra.length) a.prop = propostaDi(ix, g.righe, g.chiavi, extra, gs.met, [], new Map()); }
  if (!a.prop && !inGruppo && usaReg && r.importo > 0 && libero > 0 && !accreditoPos(r)) {
    if (met === 'Bonifico') { const sim = similiDi(ix, r); a.cognome = sim.length > 0; if (sim.length) a.prop = propostaNome(ix, r, libero, sim); }
  }
  if (!a.prop && !st.fatto) {
    if (String(r.causale) === '780' && r.importo > 0) { const c = cassaProbabile(db, r, Math.abs(st.residuo)); if (c) a.prop = { tipo: 'versamento', conto: c }; }
    if (!a.prop && !st.mov.length) { const x = regolaPer(db, r); if (x) a.prop = { tipo: 'regola', g: x }; }
    if (!a.prop && !a.cognome) a.prop = propostaCome(ix, r);
  }
  a.stato = a.prop ? 'proposta' : !st.fatto ? (st.mov.length ? 'resto' : 'da') : inGruppo ? (gs.scarto === 0 ? 'ok' : 'diff') : T && !accreditoPos(r) && (a.cognome || esisteVicina(ix, r, T, met)) ? 'scegliere' : 'ok';
  return a;
}

function titoloVoce(x) {
  if (x.titolo) return x.titolo;
  if (x.tipo === 'sede') return x.nome || 'Senza nome';
  const d = String(x.m.descrizione || '');
  if (x.tipo === 'pal') return d.split(' · ')[1] || d || 'Palestra';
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
  if (x.tipo === 'banca') return `Già registrato il ${dataIt(x.data)}`;
  const p = /\(([^)]*)\)\s*$/.exec(String(x.m.descrizione || ''));
  return p ? p[1] : dataIt(x.data);
}

function nomeDiretto(db, m, banca) {
  if (m.tipo === 'G') { const entra = m.contoDest === banca; return `${entra ? 'Da' : 'Verso'} ${nomeContoDi(db, entra ? m.conto : m.contoDest)}`; }
  return (db.categorie.find(c => c.id === m.categoria) || {}).nome || 'Senza categoria';
}

const notaDivisa = d => {
  const n = d.altre.reduce((t, x) => t + x.n, 0), dove = d.altre.length === 1 ? `sulla riga da ${soldiC(d.altre[0].c)}` : `sulle righe da ${elencoNomi(d.altre.map(x => soldiC(x.c)))}`;
  return [`${n > 1 ? `Le altre ${n} sono ${dove}` : n === 1 ? `L'altra è ${dove}` : `Nessuna registrazione ${dove}`}.`, d.scelte ? 'Più scelte possibili: «Modifica».' : ''].filter(Boolean);
};

const esitoDi = p => ({ sc: Math.min(0, p.scarto || 0), resta: (p.resta || 0) + Math.max(0, p.scarto || 0) });

const scartoTesto = c => c < 0 ? `in banca ${soldiC(-c)} in meno` : `in banca ${soldiC(c)} in più degli incassi registrati`;

function parolePropostaDi(ix, a) {
  const { db, banca } = ix, p = a.prop;
  if (!p) return '';
  const { sc, resta } = esitoDi(p), su = resta ? ` · ${soldiC(p.S + p.D)} su ${soldiC(p.B + (p.resta || 0))}` : '';
  if (p.tipo === 'pos') { const nomi = p.divisa ? elencoNomi(p.voci.filter(v => v.tipo !== 'diff' && !v.morta && !v.zero).map(titoloVoce)) : ''; return `incassi POS del ${giornoCorto(p.dp, a.r.data)}${nomi ? ' · ' + nomi : ''}${sc ? ' · ' + scartoTesto(sc) : su}`; }
  if (p.tipo === 'nome') return elencoNomi(p.voci.map(titoloVoce)) + (p.righe.length > 1 ? ` · ${p.righe.length} bonifici insieme` : '') + (su || (sc ? ' · ' + scartoTesto(sc) : p.voci.length === 1 && p.righe.length === 1 ? ' · ' + vociVisita(p.voci[0], 'Bonifico').join(', ') : ''));
  if (p.tipo === 'salvata') return elencoNomi(p.nuove.map(titoloVoce)) + su;
  if (p.tipo === 'gia') return p.mov.length === 1 ? `già registrato · ${p.mov[0].descrizione}` : `già registrati · ${quanti(p.mov.length, 'movimento', 'movimenti')}`;
  if (p.tipo === 'versamento') return `versamento dalla ${nomeContoDi(db, p.conto)}`;
  if (p.tipo === 'passaggio') return `passaggio in banca · ${soldiC(p.giri[0].c)} da ${nomeContoDi(db, POS_TRANSITO) || 'POS e bonifici in transito'}`;
  if (p.tipo === 'regola') return p.g.conto ? `da ${nomeContoDi(db, p.g.conto)}` : (db.categorie.find(c => c.id === p.g.categoria) || {}).nome || '';
  if (p.tipo === 'come') return `come il ${giornoCorto(p.riga.data, a.r.data)} · ${nomeDiretto(db, p.m, banca)}`;
  return '';
}

function testoRiga(ix, a) {
  const { db, banca } = ix, rif = a.r.data, parti = [];
  const sedi = a.voci.filter(v => v.tipo === 'sede' && !v.morta);
  if (sedi.length) parti.push(`Serata in sede ${[...new Set(sedi.map(v => v.data))].sort().map(d => giornoCorto(d, rif)).join(', ')} · ${elencoNomi(sedi.map(v => v.titolo))}`);
  const pal = a.voci.filter(v => v.tipo === 'pal' && !v.morta);
  if (pal.length) parti.push(`Palestra · ${quanti(pal.length, 'pagamento', 'pagamenti')}`);
  const morte = a.voci.filter(v => v.morta).length;
  if (morte) parti.push(quanti(morte, 'registrazione eliminata', 'registrazioni eliminate'));
  const dir = [...new Set(a.diretti.map(m => fonteDi(m) === 'sed' || fonteDi(m) === 'pal' ? m.descrizione : [nomeDiretto(db, m, banca), rifDoc(m)].filter(Boolean).join(' · ')))];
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
  disegna(el, ctx, azioni) { disegna(el, ctx, azioni); }
};

function disegna(el, ctx, azioni) {
  const { db } = ctx;
  const banca = contoBanca(db);
  const ix = indice(db), perId = ix.perId;
  const anno = String(ctx.anno);
  const tutte = db.banca.filter(r => !r.eliminato && String(r.data || '').startsWith(anno)).sort((a, b) => b.data.localeCompare(a.data) || String(b.id).localeCompare(String(a.id)));
  const info = new Map(tutte.map(r => [r, analizza(ix, r)]));
  const daFare = tutte.filter(r => info.get(r).stato !== 'ok');
  const conRegola = daFare.filter(r => info.get(r).prop && info.get(r).prop.tipo === 'regola');
  const pronte = daFare.filter(r => info.get(r).stato === 'proposta').length;
  const scegliere = daFare.filter(r => info.get(r).stato === 'scegliere').length;
  const differenze = daFare.filter(r => info.get(r).stato === 'diff').length;
  const entrate = tutte.reduce((t, r) => t + (r.importo > 0 ? r.importo : 0), 0);
  const uscite = tutte.reduce((t, r) => t + (r.importo < 0 ? -r.importo : 0), 0);

  azioni.innerHTML = `${conRegola.length ? `<button class="b" id="regole" type="button">Applica regole (${conRegola.length})</button>` : ''}<button class="b b-pri" id="incolla" type="button">+ Incolla estratto</button>`;
  azioni.querySelector('#incolla').onclick = () => apriIncolla(ctx);
  const br = azioni.querySelector('#regole');
  if (br) br.onclick = () => { const n = applicaRegole(ctx, conRegola); ctx.avviso(`${n} ${n === 1 ? 'riga sistemata' : 'righe sistemate'} con le regole.`); ctx.ridisegna(); };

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
    : s.stato === 'diff' ? `<span class="pillola warn">differenza ${euro(Math.abs(s.scarto) / 100)}</span>`
    : `<span class="pillola warn">${s.stato === 'resto' ? 'resto ' + euro(Math.abs(s.st.residuo)) : 'da sistemare'}</span>`;
  const notaDaFare = [pronte ? `di cui ${pronte} con proposta pronta` : '', scegliere ? `${scegliere} da scegliere` : '', differenze ? `${differenze} con differenza` : ''].filter(Boolean).join(' · ');

  el.innerHTML = `<div class="griglia" style="gap:16px">
    ${!banca ? '<div class="spiega warn">Manca un conto di tipo "Banca": crealo in Amministrazione › Conti e casse.</div>' : ''}
    <div class="griglia g4">
      <div class="carta cifra"><span class="et">Righe dell'estratto ${anno}</span><span class="val num">${tutte.length}</span><span class="nota"><span class="e">+${euro(entrate)}</span> · <span class="u">−${euro(uscite)}</span></span></div>
      <div class="carta cifra"><span class="et">Da sistemare</span><span class="val num ${daFare.length ? 'u' : 'e'}">${daFare.length}</span><span class="nota">${notaDaFare || (daFare.length ? 'da ripartire a mano' : 'tutto a posto')}</span></div>
      <div class="carta cifra"><span class="et">Sistemate</span><span class="val num">${tutte.length ? Math.round((tutte.length - daFare.length) / tutte.length * 100) : 0}%</span><span class="nota">${tutte.length - daFare.length} su ${tutte.length}</span></div>
    </div>
    ${tutte.length || db.banca.some(r => !r.eliminato) ? `
    <div class="filtri" style="margin:0">
      <div class="seg" role="group" aria-label="Stato">
        <button type="button" data-stato="da" aria-pressed="${f.stato === 'da'}">Da sistemare</button><button type="button" data-stato="fatti" aria-pressed="${f.stato === 'fatti'}">Sistemate</button><button type="button" data-stato="" aria-pressed="${!f.stato}">Tutte</button>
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
  const quanteMov = ids => ids.reduce((t, id) => t + collegatiDi(db.banca.find(x => x.id === id)).filter(m => String(m).startsWith('bnk-') && perId[m] && !perId[m].eliminato).length, 0);
  const elenco = () => {
    const w = $('#bkLista');
    if (!w) return;
    const visibili = filtra(), selVis = visibili.filter(r => scelte.has(r.id));
    w.innerHTML = `
      ${visibili.length ? `<div class="bk-sel">
          <label><input type="checkbox" id="selTutte"${visibili.every(r => scelte.has(r.id)) ? ' checked' : ''}> Seleziona tutte (${visibili.length})</label>
          ${selVis.length ? `<span class="muto">${selVis.length} ${selVis.length === 1 ? 'selezionata' : 'selezionate'}</span><button type="button" class="b b-peri" id="eliminaSel">Elimina selezionate</button><button type="button" class="link" id="deseleziona">Annulla selezione</button>` : ''}
        </div>
        <div class="bk-elenco">${visibili.map(r => { const s = info.get(r), t = testi.get(r).t; return `<div class="bk-riga${scelte.has(r.id) ? ' scelta' : ''}" data-id="${esc(r.id)}">
          <input type="checkbox" class="bk-cb" data-sel="${esc(r.id)}"${scelte.has(r.id) ? ' checked' : ''} aria-label="Seleziona la riga">
          <button type="button" class="bk-apri" data-apri="${esc(r.id)}">
            <span class="bk-data num">${dataIt(r.data)}<small>caus. ${esc(r.causale || '–')}</small></span>
            <span class="bk-des"><b>${esc(r.descrizione || '(senza descrizione)')}</b><small${t.ass ? ' class="bk-ass-testo"' : ''}>${esc(t.testo)}</small></span>
            <span class="bk-imp num ${r.importo > 0 ? 'e' : 'u'}">${segno(r.importo)}</span>
            <span class="bk-stato">${pillola(s)}</span>
          </button>
          <button type="button" class="bk-cestino" data-cestino="${esc(r.id)}" title="Elimina la riga" aria-label="Elimina la riga">${CESTINO}</button>
        </div>`; }).join('')}</div>` : `<div class="vuoto">${f.stato === 'da' ? `Nessuna riga da sistemare${f.mese || f.q.trim() ? ' con questi filtri' : ` nel ${anno}`}.` : f.stato || f.mese || f.q.trim() ? 'Nessuna riga con questi filtri.' : `Nessuna riga dell'estratto nel ${anno}.`}</div>`}`;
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
      ctx.avviso(`${ids.length === 1 ? 'Eliminata 1 riga' : `Eliminate ${ids.length} righe`}${n ? ` e ${n} ${n === 1 ? 'movimento' : 'movimenti'}` : ''} (restano nel registro modifiche).`);
      ctx.ridisegna();
    };
    w.querySelectorAll('[data-cestino]').forEach(b => b.onclick = () => {
      const id = b.dataset.cestino, mv = quanteMov([id]);
      if (b.dataset.conferma !== '1') {
        w.querySelectorAll('[data-cestino][data-conferma="1"]').forEach(x => { x.dataset.conferma = ''; x.classList.remove('conferma'); x.innerHTML = CESTINO; });
        b.dataset.conferma = '1'; b.classList.add('conferma'); b.textContent = mv ? `Elimina (+${mv} ${mv === 1 ? 'movimento' : 'movimenti'})` : 'Elimina?'; return;
      }
      const n = eliminaRighe(ctx, [id]);
      ctx.avviso(`Riga eliminata${n ? ` con ${n} ${n === 1 ? 'movimento' : 'movimenti'}` : ''} (resta nel registro modifiche).`);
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
  return [p.tipo, (p.chiavi || []).join(','), (p.righe || []).map(x => x.id).join(','), (p.giri || []).map(x => x.r.id + ':' + x.c).join(','), (p.mov || []).map(m => m.id).join(','), p.conto || '', p.g ? JSON.stringify(p.g) : '', p.m ? p.m.id : ''].join('|');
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
  const lista = p.chiavi.filter(k => !kPrese.has(k));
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
  const { db } = ctx;
  const r0 = db.banca.find(x => x.id === idRiga && !x.eliminato);
  if (!r0) { ctx.avviso('Questa riga dell\'estratto non c\'è più: forse è stata eliminata.'); ctx.ridisegna(); return; }
  const id = r0.id;
  let modo = null, area = null, mod = '', cerca = '', fermo = 0, toccato = false, via = false, base = '', avviso = '';
  let doc = { tipo: '', file: null, allegato: '' }, edoc = { tipo: '', file: null, allegato: '' };
  const spunte = new Set(), spunteMov = new Set(), tolte = new Map();
  const escluse = () => new Set(tolte.keys());
  let preGiro = '', nuova = false;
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
    const vai = fn => { via = true; ctx.chiudiFinestra(); fn(); };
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
      const contoGiro = cid => cid === 'cassa_pal' && incassiPal.righe ? contantiPrimaDi(db, incassiPal.righe, r.data) : null;
      const testoContanti = (c, versato) => c ? `Contanti incassati in palestra ${c.da ? `dopo il versamento del ${dataIt(c.da)}` : 'finora'}: <b>${euro(c.contanti)}</b>. Versati <b>${euro(versato)}</b>.` : '';
      const listino = listinoSede(db, annoTessera(r.data)).filter(v => v.attiva !== false && !gratis(v));
      const catPal = categoriePalestra(db);
      let listinoPal = (palestra.voci || LISTINO_PALESTRA_BASE).map((v, i) => ({ id: 'pal' + i, nome: v.nome, prezzo: v.prezzo, categoria: catPal[v.attivita] || '' }));
      let tutteVoci = [...listino, ...listinoPal];
      const cats = db.categorie.filter(c => c.tipo === verso && c.attiva !== false).sort((x, y) => x.nome.localeCompare(y.nome));
      const altri = db.conti.filter(c => c.id !== banca);
      const deposito = String(r.causale) === '780';
      const casse = altri.filter(c => c.tipo === 'cassa').map(c => c.id);
      const contoIniziale = preGiro || (pos || a.inGruppo ? POS_TRANSITO : deposito ? cassaProbabile(db, r, resto) : 'cassa');
      const testoCassa = cid => deposito && cid !== 'cassa_pal' && casse.includes(cid) ? `Saldo di ${esc(nomeConto[cid] || '')} al ${dataIt(r.data)}: <b>${euro(saldi(db, r.data)[cid] || 0)}</b>.` : '';
      const descMov = m => nomeDiretto(db, m, banca);
      const metodo = a.metodo;
      const regUtile = a.usaReg && r.importo > 0 && (accreditoPos(r) || a.met === 'POS' || a.met === 'Bonifico' || a.inGruppo || esisteVicina(ix, r, Math.max(a.libero, 1), a.met));
      const modoNat = () => fatto ? 'reg' : regUtile && !(a.inGruppo && !accreditoPos(r)) ? 'reg' : deposito ? 'giro' : pos && !ix.transitoC ? 'abbina' : 'voce';
      if (nuova) { nuova = false; if (!fatto) { area = 'associa'; modo = 'voce'; } }
      if (area === null) {
        area = p ? '' : !fatto || a.stato === 'scegliere' ? 'associa' : '';
        modo = modoNat();
      }
      if (!fatto && modo === 'reg' && !(a.usaReg && r.importo > 0)) modo = 'voce';
      const mostraProp = p && !area && !mod;
      const az = (...b) => `<span class="bk-az">${b.filter(Boolean).join('')}</span>`;
      const bApri = k => `<button type="button" class="link" data-apri-k="${esc(k)}">Apri e modifica</button>`;
      const bMod = mid => `<button type="button" class="link" data-mod="${esc(mid)}">Apri e modifica</button>`;
      const contributoDi = m => (db.contributi || []).find(c => c.movimento === m.id && !c.eliminato) || null;
      const quiDentro = m => String(m.id).startsWith('bnk-') || !(fonteDi(m) || contributoDi(m) || m.tipo === 'U');
      const casella = (k, si, nome) => `<label class="bk-spunta"><input type="checkbox" data-spunta="${esc(k)}"${si ? ' checked' : ''} aria-label="${esc(nome)}"></label>`;
      const nomeT = nomeConto[POS_TRANSITO] || 'POS e bonifici in transito';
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
        const opz = db.categorie.filter(c => c.tipo === m.tipo && (c.attiva !== false || c.id === m.categoria)).sort((x, y) => x.nome.localeCompare(y.nome));
        return `<div class="bk-mod">
          <div class="due">
            <label class="campo">Categoria<select id="eCat"><option value="">– scegli –</option>${opz.map(c => `<option value="${esc(c.id)}"${c.id === m.categoria ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
            <label class="campo">Importo<input type="text" inputmode="decimal" id="eImp" value="${cifra(m.importo)}"></label>
          </div>
          <label class="campo">Descrizione<input type="text" id="eDes" value="${esc(m.descrizione)}" maxlength="200"></label>
          ${m.tipo === 'U' ? `
          <div class="campo">Documento<div class="seg" role="group" aria-label="Tipo di documento">${TIPI_DOC.map(([k, n]) => `<button type="button" data-edoc="${k}" aria-pressed="${edoc.tipo === k}">${n}</button>`).join('')}</div></div>
          <div class="due">
            <label class="campo">Numero del documento<input type="text" id="eNum" maxlength="60" value="${esc(m.documento && m.documento !== numAuto(m.tipoDoc, m.data) ? m.documento : '')}" placeholder="Es. 123/2026"></label>
            <div class="campo">Foto o PDF del documento<div id="eAll"></div></div>
          </div>` : `
          <div id="eCtb" hidden>
            <div class="due">
              <label class="campo">Da chi<input type="text" id="eDa" maxlength="120" value="${esc(c0 ? c0.da : '')}"></label>
              <label class="campo" id="eProgL">Progetto o finalità<input type="text" id="eProg" maxlength="200" value="${esc(c0 ? c0.progetto : '')}" placeholder="facoltativo"></label>
            </div>
            <label class="campo" id="eScadL" hidden>Da rendicontare entro<input type="date" id="eScad" value="${esc(c0 ? c0.scadenza : '')}"></label>
          </div>`}
          <div class="err" id="eErr" role="alert"></div>
          <div class="riga-bottoni"><button type="button" class="b" id="eAnnulla">Annulla</button><button type="button" class="b b-pri" id="eSalva">Salva</button></div>
        </div>`;
      };

      const pre = p && p.tipo === 'come' && mostraProp ? { categoria: p.m.categoria, descrizione: p.m.descrizione, tipoDoc: p.m.tipoDoc || '', da: ((db.contributi || []).find(c => c.movimento === p.m.id && !c.eliminato) || {}).da || '' } : { categoria: '', descrizione: r.descrizione, tipoDoc: '', da: '' };
      if (pre.tipoDoc && !doc.tipo && !doc.scelto) doc.tipo = pre.tipoDoc;
      const moduloVoce = () => `
        ${verso === 'E' ? `<div class="bk-listini">
          <div><span class="bk-lis-tit">Listino sede</span><div class="sede-voci">${listino.map(v => `<button type="button" class="chip" data-lis="${esc(v.id)}">${esc(v.nome)} <small>${v.prezzo ? euro(v.prezzo) : 'importo libero'}</small></button>`).join('')}</div></div>
          <div id="lisPal"></div>
        </div>` : ''}
        <div class="due">
          <label class="campo">Categoria<select id="pCat"><option value="">– scegli –</option>${cats.map(c => `<option value="${esc(c.id)}"${c.id === pre.categoria ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
          <label class="campo">Importo<input type="text" inputmode="decimal" id="pImp" value="${cifra(resto)}"></label>
        </div>
        <label class="campo">Descrizione<input type="text" id="pDes" value="${esc(pre.descrizione)}" maxlength="200"></label>
        ${verso === 'U' ? `
        <div class="campo">Documento<div class="seg" role="group" aria-label="Tipo di documento">${TIPI_DOC.map(([k, n]) => `<button type="button" data-doc="${k}" aria-pressed="${doc.tipo === k}">${n}</button>`).join('')}</div></div>
        <div class="due">
          <label class="campo">Numero del documento (facoltativo)<input type="text" id="pNum" maxlength="60" placeholder="Es. 123/2026"></label>
          <div class="campo">Foto o PDF del documento<div id="pAll"></div></div>
        </div>` : `
        <div id="pCtb" hidden>
          <div class="due">
            <label class="campo">Da chi<input type="text" id="pDa" maxlength="120" value="${esc(pre.da)}"></label>
            <label class="campo" id="pProgL">Progetto o finalità<input type="text" id="pProg" maxlength="200" placeholder="facoltativo"></label>
          </div>
          <label class="campo" id="pScadL" hidden>Da rendicontare entro<input type="date" id="pScad"></label>
        </div>`}`;

      const liDiretto = (m, tolta) => `<li${tolta ? ' class="bk-tolta"' : ''}><div class="bk-ass-r bk-con-spunta">${casella('d:' + m.id, !tolta, nomeDiretto(db, m, banca))}<span class="bk-ass-t"><b>${esc(nomeDiretto(db, m, banca))}</b><small>${esc([m.descrizione, rifDoc(m)].filter(Boolean).join(' · '))}${m.allegato ? ` · <a href="#" data-allegato="${esc(m.allegato)}" data-titolo="${esc(m.descrizione || 'Documento')}">documento</a>` : ''}</small></span><b class="num">${soldiC(cent(effettoSuBanca({ ...m, eliminato: false }, banca)))}</b>${az(m.eliminato || mod === m.id || (tolta && quiDentro(m)) ? '' : quiDentro(m) ? bMod(m.id) : bApri('d:' + m.id))}</div>${mod === m.id ? editorHtml(m) : ''}</li>`;
      const liVoce = (v, tolta) => `<li${v.morta || tolta ? ` class="${[v.morta ? 'bk-morta' : '', tolta ? 'bk-tolta' : ''].filter(Boolean).join(' ')}"` : ''}><div class="bk-ass-r bk-con-spunta">${casella(v.k, !tolta, titoloVoce(v))}<span class="bk-ass-t"><b>${esc(titoloVoce(v))}</b><small>${esc([sottoVoce(v, r.data, a.met), v.nota].filter(Boolean).join(' · '))}</small></span>${v.morta ? '' : `<b class="num">${soldiC(v.c)}</b>`}${az(v.morta ? '' : bApri(v.k))}</div></li>`;
      const liProp = x => `<li><div class="bk-ass-r"><span class="bk-ass-t"><b>${esc(titoloVoce(x))}</b><small>${esc([sottoVoce(x, r.data, metodo), x.nota].filter(Boolean).join(' · '))}</small></span><b class="num">${soldiC(x.c)}</b>${az(bApri(x.k))}</div></li>`;
      const liSemplice = (t, s, c, k) => `<li><div class="bk-ass-r"><span class="bk-ass-t"><b>${esc(t)}</b>${s ? `<small>${esc(s)}</small>` : ''}</span><b class="num">${soldiC(c)}</b>${k ? az(bApri(k)) : ''}</div></li>`;
      const conti_ = (S, D, B, sc, resta = 0) => `Incassati <b class="num">${soldiC(S)}</b>${sc || resta ? '' : ` · in banca <b class="num">${soldiC(B)}</b>`}${D ? ` · differenza registrata <b class="num">${soldiC(D)}</b>` : ''}${sc ? ' · ' + scartoTesto(sc) : ''}${resta ? ` · restano <b class="num">${soldiC(resta)}</b> da associare` : sc ? '' : ' · torna tutto'}`;
      const restoR = x => x.importo > 0 ? Math.max(0, ix.st(x).R) : 0;
      const arrivi = (righe, giri) => righe.slice().sort((x, y) => String(x.data).localeCompare(String(y.data))).map(x => `${giornoCorto(x.data, r.data)} ${soldiC(ix.st(x).T + (giri ? (giri.find(g => g.r === x) || { c: 0 }).c : restoR(x)))}${x.id === r.id ? ' (questa)' : ''}`).join(' · ');

      const propHtml = () => {
        if (!mostraProp) return '';
        const bott = conferma => `<div class="riga-bottoni bk-prop-b"><button type="button" class="b b-pri" id="${conferma}">Conferma</button></div>`;
        if (p.tipo === 'come') return `<div class="bk-prop"><small>Proposta: come il ${giornoCorto(p.riga.data, r.data)} · ${esc(nomeDiretto(db, p.m, banca))}</small><div class="bk-prop-modulo">${moduloVoce()}</div>${bott('pAgg')}</div>`;
        let titolo = '', righe = [], sotto = '', testa = '';
        if (p.voci) {
          titolo = p.tipo === 'pos' ? `Proposta: incassi POS del ${giornoCorto(p.dp, r.data)}` : p.tipo === 'nome' ? (p.righe.length > 1 ? 'Proposta: stesso nome, bonifici insieme' : p.scarto || p.resta ? 'Proposta: stesso nome' : 'Proposta: stesso nome e stesso importo') : 'Proposta da confermare';
          righe = (p.tipo === 'salvata' ? p.nuove : p.voci).filter(v => v.c && !v.morta).map(liProp);
          if ((p.tipo !== 'nome' && (p.S || p.D || p.B || p.scarto || p.resta)) || p.scarto || p.resta || p.righe.length > 1) { const e = esitoDi(p); sotto += `<p class="bk-conti ${p.scarto || p.resta ? 'no' : 'ok'}">${conti_(p.S, p.D, p.B, e.sc, e.resta)}</p>`; }
          if (p.divisa) testa += `<p class="bk-arrivi">${notaDivisa(p.divisa).map(esc).join('<br>')}</p>`;
          if (p.righe.length > 1) { const v = `<p class="bk-arrivi">Vale per ${p.righe.length} righe: ${arrivi(p.righe, p.giri)}</p>`; if (p.righe.every(accreditoPos)) testa += v; else sotto += v; }
        } else if (p.tipo === 'gia') {
          titolo = p.mov.length === 1 ? 'Già registrato, stesso importo' : 'Già registrati, stesso importo';
          righe = p.mov.map(m => liSemplice(m.descrizione, `${descMov(m)} · ${dataIt(m.data)}`, cent(effettoSuBanca(m, banca)), 'd:' + m.id));
        } else if (p.tipo === 'passaggio') {
          titolo = 'Proposta: passaggio in banca';
          righe = [liSemplice('Passaggio in banca', `da ${nomeT}`, p.giri[0].c)];
        } else if (p.tipo === 'versamento') {
          titolo = 'Proposta: versamento di contanti';
          righe = [liSemplice(`Dalla ${nomeConto[p.conto] || ''}`, '', a.R)];
        } else if (p.tipo === 'regola') {
          titolo = 'Proposta dalle regole';
          righe = [liSemplice(p.g.conto ? `Da ${nomeConto[p.g.conto] || ''}` : nomeCat[p.g.categoria] || '', r.descrizione, a.atteso)];
        }
        return `<div class="bk-prop"><small>${titolo}</small>${testa}<ul class="bk-ass">${righe.join('')}</ul>${sotto}${bott('pConferma')}</div>`;
      };

      const nomeB = nomeConto[banca] || banca;
      const euroF = n => euro(n).replace(/\s/g, '\u00a0');
      const giroInfo = m => { const e = cent(effettoSuBanca(m, banca)), su = e >= 0; return `<p><b>${su ? `${a.metodo === 'POS' ? 'Incassi POS arrivati' : a.metodo === 'Bonifico' ? 'Bonifici arrivati' : 'Arrivati'} in banca: ${euroF(e / 100)}.` : `Usciti dalla banca: ${euroF(-e / 100)}.`}</b> Spostati da «${esc(su ? nomeT : nomeB)}» a «${esc(su ? nomeB : nomeT)}».</p>`; };
      const tot = (cls, testo, i) => i ? `<div class="bk-tot bk-con-i ${cls}"><span>${testo}</span><button type="button" class="bk-i" id="bkInfo" aria-label="Dettagli del passaggio in banca" aria-expanded="false">i</button><div class="perche bk-info" id="bkInfoBox" hidden>${a.giri.map(giroInfo).join('')}</div></div>` : `<div class="bk-tot ${cls}">${testo}</div>`;
      const elenco = [...a.diretti.map(m => liDiretto(m)), ...a.voci.map(v => liVoce(v))], chiaviE = [...a.diretti.map(m => 'd:' + m.id), ...a.voci.map(v => v.k)];
      [...tolte.values()].sort((x, y) => x.pos - y.pos).forEach(t => {
        const m = t.k.startsWith('d:') ? db.movimenti.find(x => x.id === t.k.slice(2)) : null;
        const h = t.k.startsWith('d:') ? (m ? liDiretto(m, true) : '') : liVoce(voceDi(ix, t.k, t.met), true);
        if (!h) return;
        const i = Math.min(Math.max(0, t.pos), elenco.length);
        elenco.splice(i, 0, h); chiaviE.splice(i, 0, t.k);
      });
      const nessuna = a.T && !a.inGruppo && a.stato === 'ok';
      const barre = [];
      const restaG = a.piu ? a.g.righe.reduce((t, x) => t + restoR(x), 0) : 0;
      if (a.piu) barre.push(`<p class="bk-arrivi">Arrivato in banca in ${a.g.righe.length} righe: ${arrivi(a.g.righe)}</p>${tot(a.gs.scarto === 0 && !restaG ? 'ok' : '', conti_(a.gs.S, a.gs.D, a.gs.T, Math.min(0, a.gs.scarto), restaG + Math.max(0, a.gs.scarto)), st.fatto && a.giri.length > 0)}`);
      if (!a.piu || !st.fatto) {
        const X = a.piu ? cent(st.coperto) : a.associati, ok = X === a.atteso && st.fatto && (!a.inGruppo || a.scarto === 0);
        barre.push(tot(ok ? 'ok' : nessuna ? 'neutro' : '', `Associati <b class="num">${soldiC(sgn * X)}</b> su ${euro(Math.abs(a.atteso) / 100)}${a.inGruppo && !a.piu && a.scarto < 0 ? ` · ${scartoTesto(a.scarto)}` : ''}`, a.giri.length > 0));
      }

      const libere = () => {
        if (!a.usaReg) return [];
        const vic = new Set(vicineDi(ix, r, Math.max(a.libero, 1), a.met).map(x => x.k)), desc = piatto(r.descrizione), serata = dp && accreditoPos(r), rif = serata ? dp : r.data, nel = new Set(a.g.chiavi);
        const diSerata = x => !!serata && (x.data === rif || (x.tipo === 'diff' && (ix.perDiff.get(rif) || []).includes(x)));
        const vive = db.banca.filter(x => !x.eliminato), qui = new Set([r, ...a.g.righe, ...(p && p.righe ? p.righe : [])]), nostre = new Set(p && p.chiavi ? p.chiavi : []);
        const legata = new Map(), proposta = new Map();
        for (const x of vive) for (const mid of collegatiDi(x)) if (!legata.has(mid)) legata.set(mid, [x]);
        for (const x of vive) {
          if (qui.has(x) || !(x.importo > 0)) continue;
          const q = analizza(ix, x).prop;
          if (q) for (const k of [...(q.chiavi || []), ...(q.mov || []).map(m => 'm:' + m.id)]) if (!nostre.has(k) && !proposta.has(k)) proposta.set(k, q.righe || [x]);
        }
        const suBanca = db.movimenti.filter(m => !m.eliminato && String(m.id).startsWith('pal-') && m.tipo === 'E' && m.conto !== POS_TRANSITO && effettoSuBanca(m, banca) > 0)
          .map(m => ({ k: 'm:' + m.id, tipo: 'pal', data: m.data, m, met: metodoMov(db, m) || 'POS', c: cent(effettoSuBanca(m, banca)), cerca: piatto(m.descrizione), suBanca: true }));
        return [...ix.voci, ...suBanca].filter(x => !nel.has(x.k) && !tolte.has(x.k) && !(x.suBanca && tolte.has('d:' + x.m.id)) && importoDi(x, metodo) !== 0)
          .map(x => {
            const gia = x.suBanca ? legata.get(String(x.m.id)) || null : ix.usati.has(x.k) ? ix.usati.get(x.k).righe : null;
            if (gia && gia.includes(r)) return null;
            const pr = gia ? null : proposta.get(x.k) || null, s = diSerata(x), stato = gia ? 3e6 : pr ? 2e6 : 0, gg = Math.min(1e6, Math.abs(giorni(x.data, rif)));
            return { x, c: importoDi(x, metodo), spunta: !gia, dove: gia ? ['gia', gia] : pr ? ['prop', pr] : null, p: s ? stato : trovaCognome(x, desc) ? 8e6 + stato + gg : 16e6 + (gia ? 64e6 : 0) + (vic.has(x.k) ? 0 : 4e6) + (pr ? 2e6 : 0) + gg };
          })
          .filter(Boolean)
          .sort((u, w) => u.p - w.p || Math.abs(u.c - a.libero) - Math.abs(w.c - a.libero));
      };
      const doveRighe = l => { const s = [...l].sort((x, y) => String(x.data).localeCompare(String(y.data))); return `${s.length > 1 ? 'righe' : 'riga'} del ${elencoNomi([...new Set(s.map(x => giornoCorto(x.data, r.data)))])} da ${elencoNomi(s.map(x => soldiC(cent(x.importo))))}`; };
      const segnale = y => y.dove ? `<small><span class="pillola ${y.dove[0] === 'gia' ? 'ok' : 'bk-pronta'}">${y.dove[0] === 'gia' ? 'già associata' : 'proposta'}</span> ${esc(doveRighe(y.dove[1]))}</small>` : '';
      const tutteLibere = area === 'associa' && modo === 'reg' ? libere() : [];
      const sommaScelte = () => tutteLibere.filter(y => y.spunta && spunte.has(y.x.k)).reduce((t, y) => t + y.c, 0);
      const testoSomma = () => {
        const s = sommaScelte();
        if (!spunte.size) return a.libero > 0 ? `Da associare: ${soldiC(a.libero)}` : '';
        return `Selezionate ${soldiC(s)}${a.libero > 0 ? ` · ${s === a.libero ? 'torna' : s < a.libero ? `mancano ${soldiC(a.libero - s)}` : `${soldiC(s - a.libero)} in più`}` : ''}`;
      };
      const elencoScegli = () => {
        const n = piatto(cerca).trim(), crudo = cerca.trim().replace('.', ',');
        const trova = y => !cerca.trim() || (n && y.x.cerca.includes(` ${n}`)) || (crudo && `${cifra(Math.abs(y.c) / 100)} ${(Math.abs(y.c) / 100).toFixed(2).replace('.', ',')}`.includes(crudo));
        const scelte_ = tutteLibere.filter(y => y.spunta && spunte.has(y.x.k));
        const altre = tutteLibere.filter(y => !scelte_.includes(y) && trova(y));
        const mostra = [...scelte_, ...altre.slice(0, 40)];
        return `${mostra.length ? `<ul class="elenco bk-reg">${mostra.map(y => `<li><label>${y.spunta ? `<input type="checkbox" value="${esc(y.x.k)}"${spunte.has(y.x.k) ? ' checked' : ''}> ` : ''}<span><b>${esc(titoloVoce(y.x))}</b><small>${esc(sottoVoce(y.x, r.data, metodo))}</small>${segnale(y)}</span></label><b class="num">${soldiC(y.c)}</b></li>`).join('')}</ul>` : `<p class="bk-nota">${cerca.trim() ? 'Nessuna registrazione trovata.' : 'Non ci sono registrazioni da associare.'}</p>`}
          ${altre.length > 40 ? `<small class="muto">Altre ${altre.length - 40}: cerca per nome o importo.</small>` : ''}`;
      };
      const scegliHtml = () => tutteLibere.length || spunte.size ? `<div class="bk-scegli">
          <p class="bk-spiega">Chi ha pagato con POS o bonifico: spunta e associo.</p>
          <input type="search" id="cCerca" placeholder="Cerca nome o importo" value="${esc(cerca)}" aria-label="Cerca tra le registrazioni">
          <div id="cElenco">${elencoScegli()}</div>
          <div class="riga-bottoni"><span class="muto" id="cSomma">${testoSomma()}</span><button type="button" class="b b-pri" id="cAssocia"${spunte.size ? '' : ' disabled'}>Associa</button></div>
        </div>` : '<p class="bk-nota">Non ci sono registrazioni da associare.</p>';

      const SPIEGA = {
        voce: verso === 'E' ? 'Soldi nuovi: quota, gita, donazione… Se sono più cose, aggiungile una alla volta.' : 'Una spesa nuova: scegli la categoria e allega il documento.',
        giro: 'Soldi che passano da un conto all\'altro della Sezione: non entrano nel bilancio.',
        abbina: 'Movimenti già scritti a mano, in Spese, in Cassa o dalla palestra: sceglili e li collego.'
      };
      const modi = fatto ? [] : [r.importo > 0 && a.usaReg ? ['reg', 'Serata in sede e palestra'] : null, ['voce', verso === 'E' ? 'Entrata nuova' : 'Uscita nuova'], ['giro', 'Spostamento tra conti'], ['abbina', `Già registrato${candidati.length ? ` (${candidati.length})` : ''}`]].filter(Boolean);
      const contenuto = () => {
        if (modo === 'reg') return a.usaReg ? scegliHtml() : '';
        if (modo === 'voce') return `${verso === 'E' ? '<div class="bk-vai"><button type="button" class="b" data-vai="sede">Serata in sede</button><button type="button" class="b" data-vai="contributi">Donazioni</button></div>' : ''}<p class="bk-spiega">${SPIEGA.voce}</p>${moduloVoce()}<div class="riga-bottoni"><span></span><button type="button" class="b b-pri" id="pAgg">Aggiungi</button></div>`;
        if (modo === 'giro') return `<p class="bk-spiega">${SPIEGA.giro}</p>
          <div class="due">
            <label class="campo">${verso === 'E' ? 'Dal conto' : 'Verso il conto'}<select id="gConto">${altri.filter(c => !manca || c.id !== POS_TRANSITO).map(c => `<option value="${esc(c.id)}"${c.id === contoIniziale ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
            <label class="campo">Importo<input type="text" inputmode="decimal" id="gImp" value="${cifra(resto)}"></label>
          </div>
          <div class="spiega" id="gPal"${contoGiro(contoIniziale) || testoCassa(contoIniziale) ? '' : ' hidden'}></div>
          <div class="riga-bottoni"><span></span><button type="button" class="b b-pri" id="gAgg">Aggiungi</button></div>`;
        return `<p class="bk-spiega">${SPIEGA.abbina}</p>${candidati.length ? `
          <ul class="elenco bk-cand">${candidati.map(m => `<li><label><input type="checkbox" value="${esc(m.id)}"${spunteMov.has(m.id) || (propPos && propPos.esatta && propPos.mov.includes(m)) ? ' checked' : ''}> <span>${dataIt(m.data)} · ${esc(m.descrizione)}<br><small class="muto">${esc(descMov(m))}</small></span></label><b class="num">${segno(effettoSuBanca(m, banca))}</b></li>`).join('')}</ul>
          <div class="riga-bottoni"><span class="muto" id="cSommaD"></span><button type="button" class="b b-pri" id="cAgg" disabled>Abbina</button></div>`
          : '<p class="bk-nota">Nessun movimento già registrato che possa corrispondere.</p>'}`;
      };
      const areaHtml = area !== 'associa' ? ''
        : fatto ? `<div class="bk-area">${a.usaReg ? scegliHtml() : '<p class="bk-nota">L\'importo è già tutto associato: per aggiungere altro, prima togli o riduci un movimento.</p>'}</div>`
        : `<div class="bk-area"><div class="seg bk-modi" role="group" aria-label="Che cos'è">${modi.map(([k, t]) => `<button type="button" data-modo="${k}" aria-pressed="${modo === k}">${t}</button>`).join('')}</div>${contenuto()}</div>`;

      box.innerHTML = `
        <h2>Riga dell'estratto</h2>
        <div class="bk-testa">
          <div><span class="muto">${dataIt(r.data)} · causale ${esc(r.causale || '–')}</span><b>${esc(r.descrizione)}</b></div>
          <span class="num ${r.importo > 0 ? 'e' : 'u'}">${segno(r.importo)}</span>
        </div>
        <h3 class="bk-sez">Movimenti associati</h3>
        ${elenco.length ? `<ul class="bk-ass">${elenco.join('')}</ul>` : mostraProp ? '' : `<p class="bk-nota">${nessuna ? 'Nessuna registrazione di quei giorni da associare.' : 'Nessun movimento associato.'}</p>`}
        ${propHtml()}
        ${barre.join('')}
        ${!p && !fatto && area === 'associa' ? '' : `<button type="button" class="b bk-associa" id="associa" aria-expanded="${area === 'associa'}">Modifica</button>`}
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
      const dopo = () => { area = null; mod = ''; spunte.clear(); spunteMov.clear(); cerca = ''; preGiro = ''; doc = { tipo: '', file: null, allegato: '' }; disegnaF(); };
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
        mod = '';
        if (!apre) area = '';
        else {
          area = 'associa'; modo = modoNat();
          if (p) {
            spunte.clear(); spunteMov.clear(); preGiro = '';
            if (p.chiavi) p.chiavi.forEach(k => { if (!a.g.chiavi.includes(k)) spunte.add(k); });
            if (p.tipo === 'gia') { modo = 'abbina'; p.mov.forEach(m => spunteMov.add(m.id)); }
            if (p.tipo === 'versamento') { modo = 'giro'; preGiro = p.conto; }
            if (p.tipo === 'passaggio') { modo = 'giro'; preGiro = POS_TRANSITO; }
            if (p.tipo === 'regola') { modo = p.g.conto ? 'giro' : 'voce'; preGiro = p.g.conto || ''; }
            if (p.tipo === 'come') modo = 'voce';
            if (fatto) modo = 'reg';
          }
        }
        disegnaF();
        if (apre) inVista('.bk-area');
      };
      box.querySelectorAll('[data-modo]').forEach(b => b.onclick = () => { modo = b.dataset.modo; disegnaF(); });

      const pc = $('#pConferma');
      if (pc) pc.onclick = () => {
        const ix2 = indice(db, escluse()), r2 = fresca(), a2 = analizza(ix2, r2);
        if (firmaProp(a2.prop) !== firmaProp(p)) { avviso = 'La proposta è cambiata: controlla prima di confermare.'; disegnaF(); return; }
        const q = a2.prop;
        if (q.tipo === 'gia') { let rr = r2; for (const m of q.mov) rr = collega(ctx, rr, m, false); }
        else if (q.tipo === 'versamento') collega(ctx, r2, movimentoBanca(db, r2, prossimoN(db, r2), { conto: q.conto, importo: a2.st.residuo }), true);
        else if (q.tipo === 'regola') collega(ctx, r2, movimentoRegola(db, r2, q.g), true);
        else if (q.tipo === 'passaggio') allinea(ctx, [r2.id], true);
        else scriviProposta(ctx, ix2, q);
        nuova = true;
        dopo();
      };
      const associa = keys => {
        if (!keys.length) return;
        const ix2 = indice(db, escluse()), a2 = analizza(ix2, fresca());
        const vb = keys.map(k => voceDi(ix2, k, '')).filter(v => v && v.tipo === 'banca'), kb = new Set(vb.map(v => v.k)), regs = keys.filter(k => !kb.has(k));
        const gia = [...regs.filter(k => ix2.usati.has(k) && ix2.usati.get(k) !== a2.g), ...vb.filter(v => ix2.collegati.has(String(v.m.id)))];
        if (gia.length) { avviso = `${gia.length === 1 ? 'Una registrazione è già associata' : `${gia.length} registrazioni sono già associate`} a un'altra riga: controlla l'elenco.`; disegnaF(); return; }
        const cb = vb.reduce((t, v) => t + v.c, 0), capB = Math.max(0, a2.R) + (a2.R >= 0 ? mancaDi(ix2, a2, true) : 0);
        if (cb > capB) { avviso = capB > 0 ? `Restano solo ${soldiC(capB)} da associare.` : 'L\'importo è già tutto associato: per aggiungere altro, prima togli o riduci un movimento.'; disegnaF(); return; }
        let rr = fresca();
        for (const v of vb) rr = collega(ctx, rr, v.m, false);
        const R = a2.R - cb;
        const ora = new Date().toISOString();
        const ids = new Set([id, ...a2.g.righe.map(x => x.id)]);
        const gruppo = [...ids].map(i => db.banca.find(x => x.id === i)).filter(x => x && !x.eliminato);
        const lista = [...new Set([...gruppo.flatMap(confermati), ...regs])];
        const cg = ix2.conti(lista, a2.metodo), altri = gruppo.filter(x => x.id !== id).reduce((t, x) => t + ix2.st(x).T, 0);
        const T1 = rr.importo > 0 && ix2.transitoC && lista.length ? passaggioDi({ T: a2.T, R }, cg.S + cg.D) : a2.T;
        const chiusa = gruppo.every(x => x.id === id ? T1 === a2.T + R : ix2.st(x).fatto) && altri + T1 === cg.S + cg.D;
        const rec = gruppo.map(x => ({ ...x, incassi: [...lista, ...(chiusa ? [] : proposti_(x).filter(k => !lista.includes(k) && !kb.has(k)).map(k => '?' + k))].join(' '), modificatoDa: chi, modificatoIl: ora }));
        const altre = db.banca.filter(x => !x.eliminato && !ids.has(x.id) && proposti_(x).some(k => keys.includes(k))).map(x => ({ ...x, incassi: incassiDi(x).filter(k => !(k[0] === '?' && keys.includes(k.slice(1)))).join(' '), modificatoDa: chi, modificatoIl: ora }));
        salvaMolti('banca', [...rec, ...altre], chi, `Estratto ${dataIt(rr.data)} ${euro(rr.importo)}: ${quanti(keys.length, 'registrazione associata', 'registrazioni associate')}${rec.length > 1 ? ` (${quanti(rec.length, 'riga', 'righe')})` : ''}`);
        allinea(ctx, [id], a2.inGruppo);
        dopo();
      };
      const legaScegli = () => {
        box.querySelectorAll('.bk-reg input').forEach(c => c.onchange = () => {
          if (c.checked) spunte.add(c.value); else spunte.delete(c.value);
          $('#cSomma').textContent = testoSomma();
          $('#cAssocia').disabled = !spunte.size;
        });
      };
      const cc = $('#cCerca');
      if (cc) {
        cc.oninput = () => { cerca = cc.value; $('#cElenco').innerHTML = elencoScegli(); legaScegli(); };
        legaScegli();
        $('#cAssocia').onclick = () => associa([...spunte].filter(k => tutteLibere.some(y => y.spunta && y.x.k === k)));
      }

      box.querySelectorAll('[data-apri-k]').forEach(b => b.onclick = () => {
        const k = b.dataset.apriK, idm = k.slice(2);
        if (k.startsWith('v:')) { vai(() => { if (!apriRegistrazione(ctx, idm)) ctx.avviso('Questa registrazione non c\'è più.'); }); return; }
        const m = perId[idm];
        if (!m) return;
        const fnt = fonteDi(m), ctb = contributoDi(m);
        vai(() => {
          if (fnt === 'sed') apriRegistrazione(ctx, '', m.data);
          else if (fnt === 'pal') ctx.vai('palestra');
          else if (fnt === 'rim') ctx.vai('spese', { apri: m.id });
          else if (fnt === 'cnt') ctx.vai('cassa', String(m.id).startsWith('cnt-sposta-') ? { sposta: m.id } : null);
          else if (ctb) ctx.vai('contributi', { apri: m.id });
          else if (m.tipo === 'U') ctx.vai('spese', { apri: m.id });
          else ctx.vai('prima-nota', { q: m.descrizione });
        });
      });
      box.querySelectorAll('[data-vai]').forEach(b => b.onclick = () => {
        const d = accreditoPos(r) && dp ? dp : r.data;
        vai(() => { if (b.dataset.vai === 'sede') apriRegistrazione(ctx, '', d); else ctx.vai('contributi'); });
      });

      const togli = (k, pos) => {
        const rr = fresca(), ora = new Date().toISOString(), mid = k.startsWith('d:') ? k.slice(2) : '', m = mid ? perId[mid] : null;
        if (mid && !m) return;
        const righe = [...new Set([id, ...a.g.righe.map(x => x.id)])], prima = foto(idsFoto(righe, mid));
        if (!mid) salvaMolti('banca', a.g.righe.map(x => db.banca.find(y => y.id === x.id)).filter(x => incassiDi(x).includes(k)).map(x => ({ ...x, incassi: incassiDi(x).filter(t => t !== k).join(' '), modificatoDa: chi, modificatoIl: ora })), chi, `Estratto ${dataIt(rr.data)} ${euro(rr.importo)}: tolta una registrazione associata`);
        else {
          if (mid.startsWith('bnk-')) { elimina('movimenti', mid, chi, `${m.descrizione} ${euro(m.importo)} (tolto dalla riga dell'estratto)`); togliContributo(ctx, mid); }
          salvaRiga(rr, { collegati: collegatiDi(rr).filter(x => x !== mid).join(' ') }, `tolto ${m.descrizione}`);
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
        const ix2 = indice(db, new Set([...tolte.keys()].filter(x => x !== k))), a2 = analizza(ix2, rr);
        const m = mid ? db.movimenti.find(x => x.id === mid) : null;
        if (mid && (!m || (m.eliminato && !mid.startsWith('bnk-')))) { tolte.delete(k); dopo(); return; }
        if (mid ? !m.eliminato && ix2.collegati.has(mid) : ix2.usati.has(k)) { avviso = 'Una registrazione è già associata a un\'altra riga: controlla l\'elenco.'; disegnaF(); return; }
        const v = mid ? null : voceDi(ix2, k, t.met), c = mid ? cent(effettoSuBanca({ ...m, eliminato: false }, banca)) : v && !v.morta ? v.c : 0;
        const R2 = a2.R + (a2.R >= 0 ? mancaDi(ix2, a2, !!mid) : 0);
        if (c && (Math.sign(c) !== Math.sign(R2) || Math.abs(c) > Math.abs(R2))) { avviso = R2 && Math.sign(c) === Math.sign(R2) ? `Restano solo ${soldiC(Math.abs(R2))} da associare.` : 'L\'importo è già tutto associato: per aggiungere altro, prima togli o riduci un movimento.'; disegnaF(); return; }
        const dove = (l, x, i) => { const n = [...l]; n.splice(i < 0 ? n.length : Math.min(i, n.length), 0, x); return n.join(' '); };
        if (mid) {
          if (m.eliminato) {
            salva('movimenti', { ...m, eliminato: false, modificatoDa: chi, modificatoIl: ora }, chi, `${m.descrizione} ${euro(m.importo)}`);
            for (const j of Object.values(t.prima.contributi)) { const c0 = JSON.parse(j); const c1 = c0 && (db.contributi || []).find(x => x.id === c0.id); if (c0 && c0.movimento === mid && !c0.eliminato && c1 && c1.eliminato) salva('contributi', { ...c0, modificatoDa: chi, modificatoIl: ora }, chi, `Contributo da ${c0.da}`); }
          }
          salvaRiga(rr, { collegati: dove(collegatiDi(rr), mid, collegatiDi(JSON.parse(t.prima.banca[id])).indexOf(mid)) }, `rimesso ${m.descrizione}`);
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

      box.querySelectorAll('[data-mod]').forEach(b => b.onclick = () => {
        const m = perId[b.dataset.mod];
        if (!m) return;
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
          $('#eProgL').hidden = !t || t.id === 'donazione';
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
          if (tN && !da) return eErr('Scrivi da chi arriva il contributo.');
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
          const extra = m.tipo === 'U' ? { tipoDoc: edoc.tipo, documento: $('#eNum').value.trim() || (edoc.tipo || allegato ? numAuto(edoc.tipo, m.data) : ''), allegato } : {};
          salva('movimenti', { ...m, categoria: cat, importo: imp, descrizione: des, ...extra, modificatoDa: chi, modificatoIl: ora }, chi, `${des} ${euro(imp)}`);
          if (togliCtb) elimina('contributi', c0.id, chi, 'tolto: la categoria non è più un contributo');
          else if (tN) {
            const don = tN.id === 'donazione', rend = tN.id === 'cinque' || tN.id === 'pubblico';
            const nuovoC = { ...(c0 || { id: 'ctb-' + m.id, movimento: m.id, ricevuta: '', ricevutaIl: '', rendicontatoIl: '', spese: '', inseritoDa: chi, inseritoIl: ora }), eliminato: false, da,
              progetto: don ? '' : $('#eProg').value.trim(), scadenza: rend ? $('#eScad').value : don ? '' : (c0 ? c0.scadenza : ''), ...(don ? { rendicontatoIl: '', spese: '' } : {}), ...(c0 ? { modificatoDa: chi, modificatoIl: ora } : {}) };
            if (!c0 || ['da', 'progetto', 'scadenza', 'rendicontatoIl', 'spese'].some(x => String(nuovoC[x] || '') !== String(c0[x] || ''))) salva('contributi', nuovoC, chi, `Contributo da ${da}`);
          }
          riallinea();
          mod = ''; dopo();
        };
      }

      const disegnaLisPal = () => {
        const w = $('#lisPal');
        if (!w) return;
        listinoPal = (palestra.voci || LISTINO_PALESTRA_BASE).map((v, i) => ({ id: 'pal' + i, nome: v.nome, prezzo: v.prezzo, categoria: catPal[v.attivita] || '' }));
        tutteVoci = [...listino, ...listinoPal];
        w.innerHTML = `<span class="bk-lis-tit">Listino palestra <small class="muto">${palestra.voci ? 'letto dal gestionale della palestra' : ctx.modalita === 'google' && db.impostazioni.ponteId && !palestra.letto ? 'lettura in corso…' : 'prezzi di base'}</small></span><div class="sede-voci">${listinoPal.map(v => `<button type="button" class="chip" data-lis="${esc(v.id)}">${esc(v.nome)} <small>${euro(v.prezzo)}</small></button>`).join('')}</div>`;
        box.querySelectorAll('[data-lis]').forEach(b => b.onclick = () => {
          const v = tutteVoci.find(x => x.id === b.dataset.lis);
          if (!v) return;
          $('#pImp').value = v.prezzo ? cifra(v.prezzo) : cifra(resto);
          if (v.categoria) $('#pCat').value = v.categoria;
          $('#pDes').value = v.nome;
          aggCtb();
        });
      };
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
      disegnaLisPal();
      if ($('#pCat')) { $('#pCat').addEventListener('change', aggCtb); aggCtb(); }
      const aggNum = () => { const n = $('#pNum'); if (n) n.placeholder = doc.tipo || doc.file || doc.allegato ? `Se lo lasci vuoto: ${numAuto(doc.tipo, r.data)}` : 'Es. 123/2026'; };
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
      const pa = $('#pAgg');
      if (pa) pa.onclick = async () => {
        const imp = leggi('#pImp');
        if (!$('#pCat').value) return err('Scegli la categoria.');
        if (!imp) return err(`Scrivi un importo tra 0,01 e ${euro(resto)}.`);
        const t = contributo(), da = t ? $('#pDa').value.trim() : '';
        if (t && !da) return err('Scrivi da chi arriva il contributo.');
        const descrizione = $('#pDes').value.trim(), extra = {};
        const testo0 = pa.textContent;
        if (verso === 'U') {
          if (doc.file) {
            pa.disabled = true; pa.textContent = 'Carico il documento…'; err('');
            try { doc.allegato = await caricaDocumento(doc.file, `${r.data} ${descrizione || r.descrizione}`); doc.file = null; }
            catch (er) { err('Documento non caricato: ' + er.message); pa.disabled = false; pa.textContent = testo0; return; }
          }
          const numero = $('#pNum').value.trim();
          Object.assign(extra, { tipoDoc: doc.tipo, documento: numero || (doc.tipo || doc.allegato ? numAuto(doc.tipo, r.data) : ''), allegato: doc.allegato });
        }
        const rr = fresca();
        const mov = movimentoBanca(db, rr, prossimoN(db, rr), { categoria: $('#pCat').value, importo: firma * imp, descrizione, ...extra });
        collega(ctx, rr, mov, true);
        if (t) {
          const rend = t.id === 'cinque' || t.id === 'pubblico';
          salva('contributi', { id: 'ctb-' + mov.id, movimento: mov.id, da, progetto: t.id === 'donazione' ? '' : $('#pProg').value.trim(), scadenza: rend ? $('#pScad').value : '',
            spese: '', ricevuta: '', ricevutaIl: '', rendicontatoIl: '', inseritoDa: chi, inseritoIl: new Date().toISOString(), eliminato: false }, chi, `Contributo da ${da}`);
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
        ca.onclick = () => { let rr = fresca(); caselle.filter(x => x.checked).forEach(x => { rr = collega(ctx, rr, perId[x.value], false); }); riallinea(); dopo(); };
      }
      const tr = $('#togliRiga');
      if (tr) tr.onclick = () => {
        if (tr.dataset.conferma !== '1') { tr.dataset.conferma = '1'; tr.textContent = 'Conferma: elimina la riga'; return; }
        elimina('banca', r.id, chi, `Estratto ${dataIt(r.data)} ${euro(r.importo)} ${r.descrizione.slice(0, 40)}`);
        ctx.chiudiFinestra(); ctx.avviso('Riga dell\'estratto eliminata.');
      };
      aggiornaPonte = () => {
        disegnaLisPal();
        aggPal();
      };
      fermo = performance.now() + 350;
      base = fotoCampi();
    };
    const pid = String(db.impostazioni.ponteId || ''), chiave = ctx.modalita + '|' + pid, ora = Date.now();
    if (palestra.chiave !== chiave) palestra = { voci: null, letto: false, chiave, quando: 0 };
    if (incassiPal.chiave !== chiave) incassiPal = { righe: null, letto: false, chiave, quando: 0 };
    if (ctx.modalita !== 'google') { const p = ponteSimulazione(); incassiPal = { righe: p && p.righe.length ? p.righe : null, letto: true, chiave, quando: ora }; }
    disegnaF();
    const ridisegnaSe = (prima, dopo) => { if (!fin.open || !box.isConnected) return; if (prima !== dopo && !toccato) disegnaF(); else aggiornaPonte(); };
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
        .then(() => ridisegnaSe(prima, JSON.stringify(incassiPal.righe)));
    }
    fin.addEventListener('close', () => { ascolto.abort(); if (!via) ctx.ridisegna(); }, { once: true });
  });
}

