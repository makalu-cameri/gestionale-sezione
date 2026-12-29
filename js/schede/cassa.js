import { salva, elimina } from '../dati.js';
import { contabili, euro, esc, dataIt, leggiImporto, nuovoId, titoloMovimento } from '../modello.js';
import { inArrivo, saldiVeri, saldiScritti, casseVere, conteDi, dopoDi, dopoConta, contantiDopo } from './banca.js';

const BANCONOTE = [10000, 5000, 2000, 1000, 500];
const MONETE = [200, 100, 50, 20, 10, 5, 2, 1];
const TAGLI = [...BANCONOTE, ...MONETE];

const r2 = n => Math.round(n * 100) / 100;
const zero = d => Math.abs(d) < 0.005;
const giorno = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const nomeTaglio = c => c >= 100 ? `${c / 100} €` : `${(c / 100).toFixed(2).replace('.', ',')} €`;
const chiave = c => String(c / 100);
const conSegno = v => zero(v) ? euro(0) : (v > 0 ? '+' : '−') + euro(Math.abs(v));
const attesoAl = (db, data, id) => r2(saldiVeri(db, data)[id] || 0);
const movimentoVivo = (db, c) => c.movimento ? db.movimenti.find(m => m.id === c.movimento && !m.eliminato) : null;
const PILLOLA = { ok: 'ok', no: 'no', piu: 'warn' };
const SPOSTA = 'cnt-sposta-';
const spostamento = m => m.tipo === 'G' && String(m.id).startsWith(SPOSTA);
const nomeDi = (db, id) => (db.conti.find(c => c.id === id) || {}).nome || id || '?';
const ultimaConta = (db, id) => conteDi(db, id)[0];
const corto = d => dataIt(d).slice(0, d.slice(0, 4) === giorno().slice(0, 4) ? 5 : 10);

function primaDellaConta(db, data, ids, superate = []) {
  return [...new Set(ids)].filter(Boolean).map(id => {
    const c = ultimaConta(db, id);
    return c && data <= c.data && !(data === c.data && superate.includes(c.id)) ? `${esc(nomeDi(db, id))}: è prima della conta del ${dataIt(c.data)}, quindi oggi non cambia.` : '';
  }).filter(Boolean);
}

export function effetto(m, id) {
  const imp = Number(m.importo) || 0;
  if (m.tipo === 'E' && m.conto === id) return imp;
  if (m.tipo === 'U' && m.conto === id) return -imp;
  if (m.tipo === 'G') return (m.contoDest === id ? imp : 0) - (m.conto === id ? imp : 0);
  return 0;
}

function esito(d) {
  if (zero(d)) return { testo: 'Torna', frase: 'Torna: ci sono proprio i soldi che dovevano esserci.', classe: 'ok', col: 'e' };
  if (d < 0) return { testo: `Mancano ${euro(-d)}`, frase: `Mancano ${euro(-d)} rispetto a quelli che dovevano esserci.`, classe: 'no', col: 'u' };
  return { testo: `Ci sono ${euro(d)} in più`, frase: `Ci sono ${euro(d)} in più rispetto a quelli che dovevano esserci.`, classe: 'piu', col: 'warn-testo' };
}

const tuttiMov = db => [...contabili(db).map(m => ({ m })), ...inArrivo(db).map(x => ({ m: { id: '', tipo: 'G', data: x.data, descrizione: x.c < 0 ? 'Contanti portati in banca' : 'Contanti presi dalla banca' }, arrivo: x }))];
const valoreIn = (x, id) => x.arrivo ? (x.arrivo.conto === id ? r2(x.arrivo.c / 100) : 0) : r2(effetto(x.m, id));
const VOCI_CONTO = [['entrati', 'Entrati'], ['spesi', 'Spesi'], ['banca', 'Portati in banca'], ['presi', 'Presi dalla banca'], ['spostati', 'Spostati tra le casse']];
const POSSIBILI = {
  meno: ['una spesa pagata in contanti e non registrata', 'soldi portati in banca e non segnati', 'un incasso segnato «contanti» ma pagato con POS o bonifico'],
  piu: ['un incasso in contanti non registrato', 'una spesa scritta «contanti» ma pagata in un altro modo', 'soldi segnati come portati in banca ma rimasti qui']
};

function gruppiDi(db, id, tieni) {
  const banche = new Set(db.conti.filter(x => x.tipo === 'banca').map(x => x.id)), gruppi = {};
  for (const x of tuttiMov(db)) {
    if (!tieni(x.m)) continue;
    const v = valoreIn(x, id);
    if (!v) continue;
    const k = x.m.tipo === 'E' ? 'entrati' : x.m.tipo === 'U' ? 'spesi' : x.arrivo || banche.has(v < 0 ? x.m.contoDest : x.m.conto) ? (v < 0 ? 'banca' : 'presi') : 'spostati';
    (gruppi[k] = gruppi[k] || []).push({ ...x, v });
  }
  const di = k => ({ mov: (gruppi[k] || []).sort((p, q) => q.m.data.localeCompare(p.m.data) || String(q.m.id).localeCompare(String(p.m.id))), tot: r2((gruppi[k] || []).reduce((t, x) => t + x.v, 0)) });
  return Object.fromEntries(VOCI_CONTO.map(([k]) => [k, di(k)]));
}

const differenzaConta = m => String(m.id).startsWith('cnt-') && !spostamento(m);
const daSpiegare = m => differenzaConta(m) && !m.categoria;

const VOCI_BANCA = [['pos', 'Arrivati con POS e bonifico'], ['versati', 'Contanti portati in banca'], ['entrati', 'Altre entrate'], ['spesi', 'Usciti'], ['prelevati', 'Contanti presi dalla banca'], ['altri', 'Spostati'], ['arrivo', 'Da sistemare in Banca']];
const VOCI_POS = [['entrati', 'Pagati con POS o bonifico'], ['spesi', 'Usciti'], ['altri', 'Arrivati in banca'], ['arrivo', 'Da sistemare in Banca']];

export function passaggi(db, conto, prima, fine) {
  const id = conto.id, inizio = r2(saldiVeri(db, prima)[id] || 0), finale = r2(saldiVeri(db, fine)[id] || 0), dentro = m => m.data > prima && m.data <= fine;
  const casse = new Set(casseVere(db).map(c => c.id)), cassa = casse.has(id);
  let voci;
  if (cassa) {
    const g = gruppiDi(db, id, m => dentro(m) && !daSpiegare(m));
    voci = VOCI_CONTO.map(([k, nome]) => ({ nome: k === 'entrati' ? 'Incassati' : nome, ...g[k] }));
  } else {
    const tipo = Object.fromEntries(db.conti.map(c => [c.id, c.tipo])), g = {};
    for (const x of tuttiMov(db)) {
      const v = dentro(x.m) ? valoreIn(x, id) : 0;
      if (!v) continue;
      const altro = v > 0 ? x.m.conto : x.m.contoDest;
      const k = x.arrivo ? 'arrivo' : x.m.tipo === 'E' ? 'entrati' : x.m.tipo === 'U' ? 'spesi' : conto.tipo !== 'banca' ? 'altri' : casse.has(altro) ? (v > 0 ? 'versati' : 'prelevati') : tipo[altro] !== 'banca' ? 'pos' : 'altri';
      (g[k] = g[k] || []).push({ ...x, v });
    }
    voci = (conto.tipo === 'banca' ? VOCI_BANCA : VOCI_POS).map(([k, nome]) => ({ nome, tot: r2((g[k] || []).reduce((t, x) => t + x.v, 0)), mov: (g[k] || []).sort((p, q) => q.m.data.localeCompare(p.m.data)) }));
  }
  voci = voci.filter(x => x.mov.length);
  return { cassa, inizio, finale, voci, resto: r2(finale - inizio - voci.reduce((t, x) => t + x.tot, 0)) };
}

export function finestraConto(ctx, conto, nome, anno, fine, scrittaFine) {
  const P = passaggi(ctx.db, conto, `${anno - 1}-12-31`, fine), colore = v => v > 0 ? 'e' : v < 0 ? 'u' : '';
  const riga = x => `<details class="ca-voce"><summary><span>${x.nome}</span><b class="num ${colore(x.tot)}">${conSegno(x.tot)}</b></summary><ul class="ca-lista">${x.mov.map(({ m, v, arrivo }) => `<li><div class="ca-r"><span class="num ca-g">${dataIt(m.data).slice(0, 5)}</span><span class="ca-c">${arrivo && !P.cassa ? 'Riga della banca' : esc(titoloMov(m).replace(/ · passaggio in banca$/, ''))}</span><b class="num ${colore(v)}">${conSegno(v)}</b></div></li>`).join('')}</ul></details>`;
  const fissa = (t, v, classe = '', col = '') => `<div class="ca-voce ${classe}"><span>${t}</span><b class="num ${col}">${v}</b></div>`;
  ctx.apriFinestra(`<div class="modulo">
    <h2>${esc(nome)} ${anno}</h2>
    <div class="ca-perche">
      <p class="muto">${P.voci.length ? 'Tocca una voce per vedere i movimenti.' : `Nessun movimento nel ${anno}.`}</p>
      ${fissa('A inizio anno', euro(P.inizio))}
      ${P.voci.map(riga).join('')}
      ${zero(P.resto) ? '' : fissa(P.resto > 0 ? 'Da registrare' : 'Mancano', conSegno(P.resto), '', colore(P.resto))}
      ${fissa(scrittaFine, `= ${euro(P.finale)}`, 'ca-voce-tot', 'pd-a')}
    </div>
    <div class="riga-bottoni"><button type="button" class="b" id="pcMov">Apri Movimenti</button><button type="button" class="b" id="pcChiudi">Chiudi</button></div>
  </div>`, fin => {
    fin.querySelector('#pcChiudi').onclick = ctx.chiudiFinestra;
    fin.querySelector('#pcMov').onclick = () => { ctx.chiudiFinestra(); ctx.vai('prima-nota', { conto: conto.id }); };
  });
}

const annoCassa = ctx => Math.min(Number(ctx.anno), Number(giorno().slice(0, 4)));

function annoDi(db, id, anno) {
  const oggiIso = giorno(), prima = `${Number(anno) - 1}-12-31`, fineAnno = `${anno}-12-31`, fine = fineAnno < oggiIso ? fineAnno : oggiIso;
  const inizio = r2(saldiVeri(db, prima)[id] || 0), finale = r2(saldiVeri(db, fine)[id] || 0);
  const g = gruppiDi(db, id, m => m.data > prima && m.data <= fine && !daSpiegare(m));
  const incassati = r2(finale - inizio - g.spesi.tot - g.banca.tot - g.presi.tot - g.spostati.tot);
  const conta = conteDi(db, id).find(c => c.data <= fine) || null, contaPrima = conteDi(db, id).find(c => c.data <= prima) || null;
  return { inizio, finale, g, incassati, mai: r2(incassati - g.entrati.tot), conta: conta && conta.data > prima ? conta : null, contaPrima, fine, prima, chiuso: fineAnno <= oggiIso };
}

function allineaConte(ctx, cassa, da, importo) {
  const { db } = ctx, chi = ctx.utente.nome, prima = conteDi(db, cassa.id).filter(x => x.data >= da).pop();
  if (prima) salva('conte', { ...prima, atteso: r2(Number(prima.atteso) + importo) }, chi, `Conta ${cassa.nome} del ${dataIt(prima.data)}: registrati dopo ${euro(importo)}`);
  riallinea(ctx, cassa, da);
}

function riallinea(ctx, cassa, da, soloScritte) {
  const { db } = ctx, chi = ctx.utente.nome;
  for (const c of conteDi(db, cassa.id).filter(x => x.data >= da).reverse()) {
    const vivo = movimentoVivo(db, c);
    if (soloScritte && !vivo) continue;
    const d = r2(Number(c.contato) - (saldiScritti(db, c.data)[cassa.id] || 0) + contantiDopo(db, c) + (vivo ? effetto(vivo, cassa.id) : 0));
    if (vivo && zero(d - effetto(vivo, cassa.id))) continue;
    if (zero(d)) { if (vivo) elimina('movimenti', vivo.id, chi, `Differenza di cassa ${cassa.nome} del ${dataIt(c.data)}: ora torna`); continue; }
    if (vivo) salva('movimenti', { ...vivo, importo: Math.abs(d), tipo: d > 0 ? 'E' : 'U', categoria: (d > 0 ? 'E' : 'U') === vivo.tipo ? vivo.categoria : '', modificatoDa: chi, modificatoIl: new Date().toISOString() }, chi, `Differenza di cassa ${cassa.nome} del ${dataIt(c.data)}: ora ${conSegno(d)}`);
    else salva('conte', { ...c, movimento: differenza(db, c, cassa, d, chi) }, chi, `Conta ${cassa.nome} del ${dataIt(c.data)}: differenza ${conSegno(d)}`);
  }
}

export function aggiornaDifferenze(ctx, ...mov) {
  const { db } = ctx, tocca = mov.filter(Boolean);
  for (const cassa of casseVere(db)) {
    const date = tocca.filter(m => m.conto === cassa.id || m.contoDest === cassa.id).map(m => m.data).sort();
    if (date.length) riallinea(ctx, cassa, date[0], true);
  }
}

function rispettoA(db, id, data, c) {
  const altre = conteDi(db, id), prima = (c ? altre.slice(altre.findIndex(x => x.id === c.id) + 1) : altre).find(x => x.data <= data) || null;
  const mia = c ? `cnt-${c.id}` : '';
  const gruppi = gruppiDi(db, id, m => m.data <= data && !(c && m.data === data && dopoConta(m, { ...c, data })) && !(prima && !dopoConta(m, prima)) && !(mia && m.id === mia));
  const inizio = prima ? Number(prima.contato) : Number((db.conti.find(x => x.id === id) || {}).saldoIniziale) || 0;
  const righe = VOCI_CONTO.filter(([k]) => gruppi[k].mov.length).map(([k, nome]) => ({ nome, ...gruppi[k] }));
  return { prima, inizio, righe, ora: r2(inizio + righe.reduce((t, x) => t + x.tot, 0)) };
}

const attesoOra = (db, c) => rispettoA(db, c.conto, c.data, c).ora;

const SCELTE_DOPO = [['no', 'Prima'], ['si', 'Dopo']];
const contaDelGiorno = (db, id, data) => casseVere(db).some(c => c.id === id) ? conteDi(db, id).find(c => c.data === data) : null;
const meglioDopo = (db, c, v) => { const d = r2(Number(c.contato) - attesoOra(db, c)); return !(Math.abs(r2(d - (v || 0))) < Math.abs(d) - 0.004); };

function segnaDopo(ctx, id, ids, si) {
  const { db } = ctx, c = db.conte.find(x => x.id === id), ora = new Set(dopoDi(c)), prima = ora.size;
  const nuovi = ids.map(String).filter(x => ora.has(x) !== si);
  if (!nuovi.length) return false;
  nuovi.forEach(x => si ? ora.add(x) : ora.delete(x));
  salva('conte', { ...c, dopo: [...ora].join(' ') }, ctx.utente.nome, `Conta ${nomeDi(db, c.conto)} del ${dataIt(c.data)}: ${Math.abs(ora.size - prima)} ${Math.abs(ora.size - prima) === 1 ? 'movimento' : 'movimenti'} ${si ? 'dopo' : 'prima'} della conta`);
  return true;
}

export function primaODopo(ctx, box, m, leggi, cambia) {
  const { db } = ctx, scelte = new Map(), mai = !!m && differenzaConta(m), base = m ? { ...db, movimenti: db.movimenti.filter(x => x.id !== m.id) } : db;
  const conte = v => v && v.data ? [...new Set([v.conto, v.tipo === 'G' ? v.contoDest : ''])].map(id => id && contaDelGiorno(db, id, v.data)).filter(Boolean) : [];
  const era = c => m && !m.eliminato && m.data === c.data && [m.conto, m.contoDest].includes(c.conto);
  const eDopo = (c, v) => mai ? false : scelte.has(c.id) ? scelte.get(c.id) : era(c) ? dopoDi(c).includes(String(m.id)) : meglioDopo(base, c, r2(effetto(v, c.conto)));
  let scritto = null;
  const api = {
    dopo: () => { const v = leggi(); return conte(v).filter(c => eDopo(c, v)).map(c => c.id); },
    disegna() {
      const v = leggi(), qui = mai ? [] : conte(v);
      const html = qui.map(c => `<div class="campo">Prima o dopo la conta del ${corto(c.data)}${qui.length > 1 ? ` · ${esc(nomeDi(db, c.conto))}` : ''}?<div class="seg" role="group" aria-label="Prima o dopo la conta, ${esc(nomeDi(db, c.conto))}">${SCELTE_DOPO.map(([k, t]) => `<button type="button" data-dopo="${k}" data-cnt="${esc(c.id)}" aria-pressed="${eDopo(c, v) === (k === 'si')}">${t}</button>`).join('')}</div></div>`).join('');
      box.hidden = !qui.length;
      if (html === scritto) return;
      scritto = html; box.innerHTML = html;
      box.querySelectorAll('[data-dopo]').forEach(b => b.onclick = () => {
        scelte.set(b.dataset.cnt, b.dataset.dopo === 'si');
        if (cambia) cambia(); else api.disegna();
        [...box.querySelectorAll('[data-dopo]')].find(x => x.dataset.cnt === b.dataset.cnt && x.dataset.dopo === b.dataset.dopo)?.focus();
      });
    },
    salva(...ids) { const v = leggi(); for (const [c, si] of conte(v).map(c => [c, eDopo(c, v)])) segnaDopo(ctx, c.id, ids, si); }
  };
  api.disegna();
  return api;
}

const contantiSerata = (db, data) => db.movimenti.filter(m => !m.eliminato && String(m.id).startsWith(`sed-${data}-`) && contaDelGiorno(db, m.conto, data));

export function contaSerata(db, data) {
  const mov = contantiSerata(db, data), c = mov.length ? contaDelGiorno(db, mov[0].conto, data) : null;
  return c && { c, ids: mov.map(m => m.id), dopo: mov.every(m => dopoConta(m, c)) };
}

export function segnaSerata(ctx, data, si) {
  const s = contaSerata(ctx.db, data);
  if (s && segnaDopo(ctx, s.c.id, s.ids, si)) riallinea(ctx, ctx.db.conti.find(c => c.id === s.c.conto), data, true);
}

export function contaNuoviSerata(ctx, data, nuovi) {
  const { db } = ctx, altri = contaSerata(db, data);
  for (const v of nuovi) {
    const c = contaDelGiorno(db, v.conto, data);
    if (c) segnaDopo(ctx, c.id, [v.id], altri ? altri.dopo : meglioDopo(db, c, r2(nuovi.filter(x => x.conto === v.conto).reduce((t, x) => t + Number(x.importo), 0))));
  }
}

function perche(db, id, data, contato, atteso, c) {
  const R = rispettoA(db, id, data, c), d = r2(contato - atteso);
  const voce = x => `<details class="ca-voce"><summary><span>${x.nome}</span><b class="num ${x.tot > 0 ? 'e' : x.tot < 0 ? 'u' : ''}">${conSegno(x.tot)}</b></summary><ul class="ca-lista">${x.mov.map(y => `<li><div class="ca-r"><span class="num ca-g">${corto(y.m.data)}</span><span class="ca-c">${esc(titoloMov(y.m))}${y.arrivo ? '<small>da confermare in Banca</small>' : ''}</span><b class="num ${y.v > 0 ? 'e' : 'u'}">${conSegno(y.v)}</b></div></li>`).join('')}</ul></details>`;
  const fissa = (nome, v, classe = '') => `<div class="ca-voce ${classe}"><span>${nome}</span><b class="num">${v}</b></div>`;
  return `<div class="ca-perche">
    <h3>Rispetto a cosa</h3>
    ${R.prima ? fissa(`Contati il ${corto(R.prima.data)}`, euro(R.inizio)) : `<p class="muto">Prima conta: si parte da tutti i contanti registrati fino al ${corto(data)}.</p>${R.inizio ? fissa('All\'inizio', euro(R.inizio)) : ''}`}
    ${R.righe.map(voce).join('')}
    ${fissa('Dovevano esserci', euro(atteso), 'ca-voce-tot')}
    ${fissa('Contati', euro(contato))}
    ${zero(d) ? '' : `<h3>Cosa può essere successo</h3><ul class="ca-forse">${POSSIBILI[d < 0 ? 'meno' : 'piu'].map(t => `<li>${t}</li>`).join('')}</ul>`}
  </div>`;
}

const titoloMov = m => titoloMovimento(m).replace(/ · contanti$/i, '').replace(/^(Serata in sede) \d\d\/\d\d\/\d{4}/, '$1').replace(/^Palestra · /, '');

export default {
  id: 'cassa',
  titolo: 'Cassa',
  disegna(el, ctx, azioni) {
    const { db } = ctx;
    let daAprire = null;
    if (ctx.filtro) {
      daAprire = ctx.filtro.sposta ? db.movimenti.find(m => m.id === ctx.filtro.sposta && !m.eliminato && spostamento(m)) || null : null;
      ctx.filtro = null;
    }
    const casse = casseVere(db);
    if (!casse.length) {
      azioni.innerHTML = '';
      el.innerHTML = '<div class="carta vuoto">Tra i conti non c\'è nessuna cassa contanti. Aggiungila in <b>Amministrazione</b>, poi torna qui per contarla.</div>';
      return;
    }
    azioni.innerHTML = casse.length > 1 ? '<button class="b" id="caSposta" type="button">Sposta contanti</button>' : '';
    if (casse.length > 1) azioni.querySelector('#caSposta').onclick = () => sposta(ctx, null, casse[0].id);

    const anno = annoCassa(ctx);

    const riga = ({ m, v, arrivo }) => {
      const dentro = `<span class="num ca-g">${corto(m.data)}</span><span class="ca-c">${esc(titoloMov(m))}${arrivo ? '<small>da confermare in Banca</small>' : m.nota && spostamento(m) ? `<small>${esc(String(m.nota).slice(0, 80))}</small>` : ''}</span><b class="num ${v > 0 ? 'e' : 'u'}">${conSegno(v)}</b>`;
      return spostamento(m) ? `<li><button type="button" class="ca-r" data-sposta="${esc(m.id)}">${dentro}</button></li>` : `<li><div class="ca-r">${dentro}</div></li>`;
    };

    const lista = mov => `<ul class="ca-lista">${mov.map(riga).join('')}</ul>`;
    const carta = c => {
      const A = annoDi(db, c.id, anno), conte = conteDi(db, c.id);
      const dopo = A.conta ? r2(A.finale - Number(A.conta.contato)) : 0;
      const mai = A.mai > 0.004, troppi = A.mai < -0.004;
      const blocchi = [['entrati', A.incassati < 0 ? 'Mancano' : 'Incassati', A.incassati, A.incassati < 0 ? 'spesi' : 'entrati'], ['spesi', 'Spesi'], ['banca', 'Portati in banca'], ['presi', 'Presi dalla banca'], ['spostati', 'Spostati']]
        .filter(([k], n) => n < 3 || A.g[k].mov.length)
        .map(([k, nome, v = A.g[k].tot, tinta = k]) => ({ k, nome, v, tinta, mov: A.g[k].mov }));
      const blocco = ({ k, nome, v, tinta, mov }) => {
        const dentro = `<span>${nome}</span><b class="num">${conSegno(v)}</b>`;
        return mov.length ? `<button type="button" class="ca-blocco b-${tinta}" data-elenco="${k}" aria-expanded="false">${dentro}</button>` : `<div class="ca-blocco b-${tinta}">${dentro}</div>`;
      };
      const tondo = (nome, v, classe) => `<div class="ca-tondo ${classe}"><span>${nome}</span><b class="num">${euro(v)}</b></div>`;
      return `<section class="carta ca-cassa">
        <div class="ca-capo"><h2>${esc(c.nome)} <span class="muto">${anno}</span></h2>${A.chiuso ? '' : `<button type="button" class="b" data-nuova="${esc(c.id)}">Nuova conta</button>`}</div>
        <div class="ca-figura">
          ${tondo('1° gennaio', A.inizio, 'ca-prima')}
          <div class="ca-mezzo">${blocchi.map(blocco).join('')}</div>
          ${tondo(A.chiuso ? '31 dicembre' : 'Oggi', A.finale, 'ca-adesso')}
        </div>
        ${blocchi.filter(b => b.mov.length).map(b => `<div class="ca-elenco-di" data-di="${b.k}" hidden>${lista(b.mov)}</div>`).join('')}
        <p class="ca-contati">${A.conta ? `Contati ${euro(Number(A.conta.contato))} il ${dataIt(A.conta.data).slice(0, 5)}${zero(dopo) ? '' : `, poi ${conSegno(dopo)}`}` : 'Mai contati quest\'anno'}</p>
        ${mai && A.conta ? `<div class="ca-avviso"><span><b>${euro(A.mai)}</b> da registrare</span><button type="button" class="b" data-scrivi="${esc(c.id)}">Registra</button></div>`
          : troppi && A.conta ? `<div class="ca-avviso"><span>Mancano <b>${euro(-A.mai)}</b></span><button type="button" class="b" data-conta="${esc(A.conta.id)}">Perché?</button></div>` : ''}
        ${conte.length ? `<details class="ca-altri"><summary>Conte fatte (${conte.length})</summary><ul class="ca-lista">${conte.map(x => { const e = esito(r2(Number(x.contato) - attesoOra(db, x))); return `<li><button type="button" class="ca-r" data-conta="${esc(x.id)}"><span class="num ca-g">${corto(x.data)}</span><span class="ca-c">${euro(Number(x.contato))}</span><span class="pillola ${PILLOLA[e.classe]}">${e.testo}</span><span class="ca-i" aria-hidden="true">i</span></button></li>`; }).join('')}</ul></details>` : ''}
      </section>`;
    };

    el.innerHTML = `<div class="ca-casse">${casse.map(carta).join('')}</div>`;
    el.querySelectorAll('[data-elenco]').forEach(b => b.onclick = () => {
      const carta = b.closest('.ca-cassa'), apri = b.getAttribute('aria-expanded') !== 'true';
      carta.querySelectorAll('[data-elenco]').forEach(x => x.setAttribute('aria-expanded', String(apri && x === b)));
      carta.querySelectorAll('[data-di]').forEach(x => { x.hidden = !(apri && x.dataset.di === b.dataset.elenco); });
    });
    el.querySelectorAll('[data-nuova]').forEach(b => b.onclick = () => nuova(ctx, casse.find(c => c.id === b.dataset.nuova)));
    el.querySelectorAll('[data-scrivi]').forEach(b => b.onclick = () => scrivi(ctx, casse.find(c => c.id === b.dataset.scrivi)));
    el.querySelectorAll('[data-conta]').forEach(b => b.onclick = () => dettaglio(ctx, db.conte.find(c => c.id === b.dataset.conta)));
    el.querySelectorAll('[data-sposta]').forEach(b => b.onclick = () => { const m = db.movimenti.find(x => x.id === b.dataset.sposta); if (m) sposta(ctx, m); });
    if (daAprire) sposta(ctx, daAprire);
  }
};

const differenza = (db, c, cassa, d, chi) => {
  const id = `cnt-${c.id}`;
  salva('movimenti', { id, data: c.data, descrizione: `Differenza di cassa del ${dataIt(c.data)}`, importo: Math.abs(d), tipo: d > 0 ? 'E' : 'U', categoria: '',
    conto: c.conto, contoDest: '', documento: 'Conta di cassa', nota: `${cassa.nome}: contati ${euro(Number(c.contato))}.`,
    inseritoDa: chi, inseritoIl: new Date().toISOString(), eliminato: false }, chi, `Differenza di cassa ${cassa.nome} del ${dataIt(c.data)}: ${conSegno(d)}`);
  return id;
};

function scrivi(ctx, cassa) {
  const { db } = ctx, anno = annoCassa(ctx), A = annoDi(db, cassa.id, anno);
  if (!A.conta || A.mai <= 0.004) return;
  const pal = cassa.id === 'cassa_pal' || /palestra/i.test(cassa.nome || '');
  const cats = db.categorie.filter(c => c.tipo === 'E' && c.attiva !== false).sort((a, b) => a.nome.localeCompare(b.nome));
  const usata = A.g.entrati.mov.filter(x => !differenzaConta(x.m)).map(x => x.m.categoria).find(x => cats.some(c => c.id === x)) || (pal && cats.some(c => c.id === 'pal_soci') ? 'pal_soci' : '');
  ctx.apriFinestra(`
    <form class="modulo" id="caScMod" novalidate>
      <h2>Incassi da registrare · ${esc(cassa.nome)}</h2>
      <div class="ca-confronto ca-due"><div><small>Da registrare</small><b class="num">${euro(A.mai)}</b></div><div><small>Restano</small><b class="num" id="caScResta">${euro(0)}</b></div></div>
      ${pal ? '<div class="campo">Che cosa<div class="seg" role="group" aria-label="Che cosa"><button type="button" data-cosa="Ingressi">Ingressi</button><button type="button" data-cosa="Abbonamenti">Abbonamenti</button><button type="button" data-cosa="Ingressi e abbonamenti">Tutti e due</button></div></div>' : '<label class="campo">Che cosa<input type="text" id="caScCosa" maxlength="120" placeholder="Es. quote pagate in contanti"></label>'}
      <div class="due">
        <label class="campo">Importo in euro<input type="text" inputmode="decimal" id="caScImp" value="${A.mai.toFixed(2).replace('.', ',')}"></label>
        <label class="campo">Data<input type="date" id="caScData" value="${esc(A.conta.data)}" min="${anno}-01-01" max="${esc(A.conta.data)}"></label>
      </div>
      <label class="campo">Categoria<select id="caScCat"><option value="">– scegli –</option>${cats.map(c => `<option value="${esc(c.id)}"${c.id === usata ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
      <label class="campo">Nota<textarea id="caScNota" rows="2" maxlength="500" placeholder="Facoltativa"></textarea></label>
      <div class="err" id="caScErr" role="alert"></div>
      <div class="riga-bottoni"><span></span><span class="riga-bottoni"><button type="button" class="b" id="caScAnnulla">Annulla</button><button type="submit" class="b b-pri">Salva</button></span></div>
    </form>`, fin => {
    const $ = s => fin.querySelector(s);
    let cosa = pal ? 'Ingressi e abbonamenti' : '';
    const segna = () => {
      fin.querySelectorAll('[data-cosa]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cosa === cosa)));
      const imp = leggiImporto($('#caScImp').value);
      $('#caScResta').textContent = Number.isFinite(imp) ? euro(Math.max(0, r2(A.mai - imp))) : '–';
      $('#caScErr').textContent = '';
    };
    fin.querySelectorAll('[data-cosa]').forEach(b => b.onclick = () => { cosa = b.dataset.cosa; segna(); });
    $('#caScImp').oninput = segna;
    $('#caScAnnulla').onclick = ctx.chiudiFinestra;
    segna();
    $('#caScMod').onsubmit = e => {
      e.preventDefault();
      const imp = r2(leggiImporto($('#caScImp').value)), data = $('#caScData').value, categoria = $('#caScCat').value, testo = pal ? cosa : $('#caScCosa').value.trim();
      const err = !testo ? 'Scrivi che cosa sono.' : !(imp > 0) ? 'Scrivi l\'importo (es. 50,00).' : imp > A.mai + 0.004 ? `Al massimo ${euro(A.mai)}.`
        : !data || data < `${anno}-01-01` || data > A.conta.data ? `La data va dal 01/01/${anno} al ${dataIt(A.conta.data)}, il giorno della conta.` : !categoria ? 'Scegli la categoria: serve per il bilancio.' : '';
      if (err) { $('#caScErr').textContent = err; return; }
      const chi = ctx.utente.nome;
      salva('movimenti', { data, descrizione: `${pal ? 'Palestra · ' : ''}${testo} in contanti, registrati dopo la conta`, importo: imp, tipo: 'E', categoria, conto: cassa.id, contoDest: '', documento: '', nota: $('#caScNota').value.trim(),
        inseritoDa: chi, inseritoIl: new Date().toISOString(), eliminato: false }, chi, `${testo} in contanti registrati dopo, ${cassa.nome}: ${euro(imp)}`);
      allineaConte(ctx, cassa, data, imp);
      ctx.chiudiFinestra();
      ctx.avviso(`Registrati ${euro(imp)}: ora sono nel bilancio ${data.slice(0, 4)}.`);
      ctx.disegnaAnni?.();
      ctx.ridisegna();
    };
  });
}

function gruppo(titolo, valori) {
  return `<div class="ca-gruppo"><span class="ca-gruppo-tit">${titolo}</span>${valori.map(c => `<label class="ca-taglio">
    <span>${nomeTaglio(c)}</span>
    <input type="number" min="0" step="1" inputmode="numeric" data-taglio="${c}" placeholder="0" aria-label="Quanti pezzi da ${nomeTaglio(c)}">
    <span class="num" data-sub="${c}"></span>
  </label>`).join('')}</div>`;
}

function leggiSalvati(c) {
  try { return (c.tagli && JSON.parse(c.tagli)) || {}; } catch (er) { return {}; }
}

function nuova(ctx, cassa, c) {
  const { db } = ctx;
  const base = c ? { ...db, conte: db.conte.filter(x => x.id !== c.id), movimenti: db.movimenti.filter(m => m.id !== `cnt-${c.id}`) } : db;
  const salvati = c ? leggiSalvati(c) : {};
  let modo = c && !Object.keys(salvati).length ? 'totale' : 'tagli';
  const attesi = new Map(), attesoQui = data => r2(attesoAl(base, data, cassa.id) - (c ? contantiDopo(db, { ...c, data }) : 0));
  const oggiIso = giorno();
  ctx.apriFinestra(`
    <form class="modulo ca-mod" id="caMod" novalidate>
      <h2>${c ? 'Modifica' : 'Nuova'} conta · ${esc(cassa.nome)}</h2>
      <div class="due">
        <label class="campo">Giorno della conta<input type="date" id="caData" value="${esc(c ? c.data : oggiIso)}" max="${oggiIso}" required></label>
        <div class="campo">Come vuoi contare<div class="seg" role="group" aria-label="Come vuoi contare"><button type="button" data-modo="tagli">Per tagli</button><button type="button" data-modo="totale">Totale</button></div></div>
      </div>
      <div class="ca-tagli" id="caTagli">${gruppo('Banconote', BANCONOTE)}${gruppo('Monete', MONETE)}</div>
      <label class="campo" id="caTotL">Totale contato in euro<input type="text" inputmode="decimal" id="caTot" placeholder="0,00" value="${c ? Number(c.contato).toFixed(2).replace('.', ',') : ''}"></label>
      <div class="ca-confronto">
        <div><small>Dovevano esserci</small><b class="num" id="caAtt">–</b></div>
        <div><small>Contati</small><b class="num" id="caCont">–</b></div>
        <div><small>Differenza</small><b class="num" id="caDiff">–</b></div>
      </div>
      <div class="ca-esito" id="caEsito" aria-live="polite"></div>
      <details class="ca-altri" id="caPerche" hidden><summary>Perché?</summary><div></div></details>
      <label class="campo">Nota<textarea id="caNota" rows="2" maxlength="500" placeholder="Es. contata con Mario prima della serata">${c ? esc(c.nota || '') : ''}</textarea></label>
      <div class="err" id="caErr" role="alert"></div>
      <div class="riga-bottoni"><span></span><span class="riga-bottoni"><button type="button" class="b" id="caAnnulla">Annulla</button><button type="submit" class="b b-pri">${c ? 'Salva' : 'Salva la conta'}</button></span></div>
    </form>`, fin => {
    const $ = s => fin.querySelector(s);
    const leggiTagli = () => {
      const q = {};
      let cent = 0, errato = false;
      fin.querySelectorAll('[data-taglio]').forEach(i => {
        const t = i.value.trim();
        if (!t) return;
        const n = Number(t);
        if (!Number.isInteger(n) || n < 0) { errato = true; return; }
        if (n) { q[chiave(Number(i.dataset.taglio))] = n; cent += n * Number(i.dataset.taglio); }
      });
      return { q, totale: cent / 100, errato, vuoto: !Object.keys(q).length };
    };
    const contato = () => {
      if (modo === 'tagli') { const lt = leggiTagli(); return lt.errato || lt.vuoto ? NaN : lt.totale; }
      const t = $('#caTot').value.trim();
      return t ? leggiImporto(t) : NaN;
    };
    const spiegaOra = () => { const data = $('#caData').value, cont = contato(); if (data && Number.isFinite(cont)) $('#caPerche div').innerHTML = perche(base, cassa.id, data, r2(cont), attesi.get(data), c || null); };
    $('#caPerche').ontoggle = () => { if ($('#caPerche').open) spiegaOra(); };
    const aggiorna = () => {
      fin.querySelectorAll('[data-modo]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.modo === modo)));
      $('#caTagli').hidden = modo !== 'tagli';
      $('#caTotL').hidden = modo !== 'totale';
      fin.querySelectorAll('[data-taglio]').forEach(i => {
        const n = Number(i.value);
        fin.querySelector(`[data-sub="${i.dataset.taglio}"]`).textContent = i.value && Number.isInteger(n) && n > 0 ? euro(n * Number(i.dataset.taglio) / 100) : '';
      });
      const data = $('#caData').value;
      const att = data ? attesi.get(data) ?? attesi.set(data, attesoQui(data)).get(data) : NaN;
      const cont = contato();
      $('#caAtt').textContent = Number.isFinite(att) ? euro(att) : '–';
      $('#caCont').textContent = Number.isFinite(cont) ? euro(cont) : '–';
      if (!Number.isFinite(att) || !Number.isFinite(cont) || cont < 0) {
        $('#caDiff').textContent = '–';
        $('#caPerche').hidden = true;
        $('#caDiff').className = 'num';
        $('#caEsito').className = 'ca-esito';
        $('#caEsito').textContent = modo === 'tagli' ? 'Scrivi quanti pezzi hai di ogni banconota e moneta: il totale si calcola da solo.' : 'Scrivi il totale che hai contato.';
      } else {
        const d = r2(cont - att), e = esito(d);
        $('#caDiff').textContent = conSegno(d);
        $('#caDiff').className = `num ${e.col}`;
        $('#caEsito').className = `ca-esito ${e.classe}`;
        $('#caEsito').textContent = e.frase;
        $('#caPerche').hidden = zero(d);
        if ($('#caPerche').open) spiegaOra();
      }
    };
    fin.querySelectorAll('[data-modo]').forEach(b => b.onclick = () => { modo = b.dataset.modo; aggiorna(); (modo === 'tagli' ? $('[data-taglio]') : $('#caTot')).focus(); });
    fin.querySelectorAll('input').forEach(i => i.oninput = aggiorna);
    $('#caAnnulla').onclick = ctx.chiudiFinestra;
    fin.querySelectorAll('[data-taglio]').forEach(i => { i.value = salvati[chiave(Number(i.dataset.taglio))] || ''; });
    aggiorna();
    if (!c) setTimeout(() => $('[data-taglio]').focus(), 30);
    fin.scrollTop = 0;

    $('#caMod').onsubmit = e => {
      e.preventDefault();
      const data = $('#caData').value, lt = leggiTagli(), t = $('#caTot').value.trim();
      const cont = modo === 'tagli' ? lt.totale : leggiImporto(t);
      const err = !data ? 'Inserisci il giorno della conta.' : data > giorno() ? 'Il giorno della conta non può essere nel futuro.'
        : modo === 'tagli' && lt.errato ? 'Le quantità devono essere numeri interi, senza virgola (es. 3).'
        : modo === 'tagli' && lt.vuoto ? 'Scrivi quante banconote e monete hai contato, oppure scegli Totale.'
        : modo === 'totale' && (!t || !Number.isFinite(cont) || cont < 0) ? 'Scrivi il totale contato (es. 245,50). Se la cassa è vuota scrivi 0.' : '';
      if (err) { $('#caErr').textContent = err; return; }
      const chi = ctx.utente.nome, atteso = attesoQui(data), tot = r2(cont);
      if (c) { correggi(ctx, cassa, c, { data, contato: tot, atteso, tagli: modo === 'tagli' ? JSON.stringify(lt.q) : '', nota: $('#caNota').value.trim() }); return; }
      const rec = { id: nuovoId('ct'), data, conto: cassa.id, contato: tot, atteso, tagli: modo === 'tagli' ? JSON.stringify(lt.q) : '', nota: $('#caNota').value.trim(),
        movimento: '', inseritoDa: chi, inseritoIl: new Date().toISOString(), eliminato: false };
      const libri = r2(tot - (saldiScritti(db, data)[cassa.id] || 0));
      const dopo = ultimaConta(db, cassa.id);
      if (!zero(libri) && !(dopo && dopo.data > data)) rec.movimento = differenza(db, rec, cassa, libri, chi);
      salva('conte', rec, chi, `Conta ${cassa.nome} del ${dataIt(data)}: contati ${euro(tot)}, dovevano esserci ${euro(atteso)}`);
      ctx.chiudiFinestra();
      ctx.ridisegna();
      ctx.disegnaAnni?.();
      ctx.avviso(`Conta salvata. ${esito(r2(tot - atteso)).frase}`);
    };
  });
}

function correggi(ctx, cassa, c, nuovi) {
  const { db } = ctx, chi = ctx.utente.nome, ora = new Date().toISOString();
  const cambiata = nuovi.data !== c.data || !zero(nuovi.contato - Number(c.contato));
  salva('conte', { ...c, ...nuovi, modificatoDa: chi, modificatoIl: ora }, chi, `Conta ${cassa.nome} del ${dataIt(c.data)} corretta: ${euro(Number(c.contato))} → ${euro(nuovi.contato)}${nuovi.data !== c.data ? `, data ${dataIt(nuovi.data)}` : ''}`);
  if (cambiata) {
    const vivo = movimentoVivo(db, c);
    if (vivo) salva('movimenti', { ...vivo, data: nuovi.data, descrizione: `Differenza di cassa del ${dataIt(nuovi.data)}`, nota: `${cassa.nome}: contati ${euro(nuovi.contato)}.`, modificatoDa: chi, modificatoIl: ora }, chi, `Differenza di cassa ${cassa.nome}: conta corretta`);
    riallinea(ctx, cassa, nuovi.data < c.data ? nuovi.data : c.data);
  }
  ctx.chiudiFinestra();
  ctx.ridisegna();
  ctx.disegnaAnni?.();
  ctx.avviso(`Conta corretta. ${esito(r2(nuovi.contato - nuovi.atteso)).frase}`);
}

function dettaglio(ctx, c) {
  if (!c) return;
  const { db } = ctx;
  const cassa = db.conti.find(x => x.id === c.conto) || { id: c.conto, nome: c.conto };
  const contato = Number(c.contato), atteso = attesoOra(db, c);
  const d = r2(contato - atteso);
  const vivo = movimentoVivo(db, c);
  const q = leggiSalvati(c);
  const righe = TAGLI.filter(t => Number(q[chiave(t)]) > 0);
  const e = esito(d);
  const quelGiorno = contabili(db).filter(m => m.data === c.data && !differenzaConta(m)).map(m => ({ m, v: r2(effetto(m, c.conto)) })).filter(x => x.v);

  ctx.apriFinestra(`
    <div class="modulo ca-mod">
      <h2>Conta del ${dataIt(c.data)} · ${esc(cassa.nome)}</h2>
      <div class="ca-confronto">
        <div><small>Dovevano esserci</small><b class="num">${euro(atteso)}</b></div>
        <div><small>Contati</small><b class="num">${euro(contato)}</b></div>
        <div><small>Differenza</small><b class="num ${e.col}">${conSegno(d)}</b></div>
      </div>
      <div class="ca-esito ${e.classe}">${e.frase}</div>
      ${perche(db, c.conto, c.data, contato, atteso, c)}
      ${quelGiorno.length ? `<div class="campo">Prima o dopo la conta?<ul class="ca-lista ca-pd">${quelGiorno.map(({ m, v }) => `<li><span class="ca-c">${esc(titoloMov(m))}</span><b class="num ${v > 0 ? 'e' : 'u'}">${conSegno(v)}</b><div class="seg" role="group" aria-label="Prima o dopo la conta, ${esc(titoloMov(m))}">${SCELTE_DOPO.map(([k, t]) => `<button type="button" data-dopo="${k}" data-m="${esc(m.id)}" aria-pressed="${dopoConta(m, c) === (k === 'si')}">${t}</button>`).join('')}</div></li>`).join('')}</ul></div>` : ''}
      <div class="campo">Banconote e monete contate
        ${righe.length ? `<ul class="elenco ca-elenco">${righe.map(t => `<li><span>${Number(q[chiave(t)])} × ${nomeTaglio(t)}</span><b class="num">${euro(Number(q[chiave(t)]) * t / 100)}</b></li>`).join('')}</ul>`
          : '<div class="voce-info">Totale scritto a mano, senza il dettaglio dei tagli.</div>'}
      </div>
      ${c.nota ? `<div class="campo">Nota<div class="voce-info ca-nota">${esc(c.nota)}</div></div>` : ''}
      <div class="meta">Inserita da ${esc(c.inseritoDa || '?')}${c.inseritoIl ? ` il ${dataIt(String(c.inseritoIl).slice(0, 10))}` : ''}${c.modificatoDa ? ` · ultima modifica di ${esc(c.modificatoDa)}` : ''}</div>
      <div class="riga-bottoni">
        <span><button type="button" class="b b-peri" id="caElimina">Elimina</button></span>
        <span class="riga-bottoni"><button type="button" class="b" id="caModifica">Modifica</button><button type="button" class="b b-pri" id="caChiudi">Chiudi</button></span>
      </div>
    </div>`, fin => {
    const $ = s => fin.querySelector(s);
    $('#caChiudi').onclick = ctx.chiudiFinestra;
    $('#caModifica').onclick = () => nuova(ctx, cassa, c);
    fin.querySelectorAll('[data-dopo]').forEach(b => b.onclick = () => {
      if (!segnaDopo(ctx, c.id, [b.dataset.m], b.dataset.dopo === 'si')) return;
      riallinea(ctx, cassa, c.data, true);
      ctx.ridisegna();
      dettaglio(ctx, db.conte.find(x => x.id === c.id));
    });
    const del = $('#caElimina');
    del.onclick = () => {
      if (del.dataset.conferma !== '1') { del.dataset.conferma = '1'; del.textContent = 'Conferma eliminazione'; return; }
      elimina('conte', c.id, ctx.utente.nome, `Conta ${cassa.nome} del ${dataIt(c.data)}: contati ${euro(contato)}`);
      if (vivo) elimina('movimenti', vivo.id, ctx.utente.nome, `Differenza di cassa ${cassa.nome} del ${dataIt(c.data)}: tolta con la conta`);
      ctx.chiudiFinestra();
      ctx.avviso(vivo ? 'Conta eliminata, insieme al movimento della differenza.' : 'Conta eliminata (resta nel registro modifiche).');
      ctx.ridisegna();
    };
  });
}

function sposta(ctx, m, daId) {
  const { db } = ctx;
  const nuovo = !m;
  const casse = casseVere(db);
  const nome = id => nomeDi(db, id);
  const oggiIso = giorno();
  const base = nuovo ? db : { ...db, movimenti: db.movimenti.filter(x => x.id !== m.id) };
  let prima = { da: nuovo ? daId : m.conto, a: nuovo ? (casse.find(c => c.id !== daId) || {}).id : m.contoDest };
  const opz = sel => casse.map(c => `<option value="${esc(c.id)}"${c.id === sel ? ' selected' : ''}>${esc(c.nome)}</option>`).join('');

  ctx.apriFinestra(`
    <form class="modulo" id="caSpMod" novalidate>
      <h2>${nuovo ? 'Sposta contanti' : 'Spostamento di contanti'}</h2>
      <div class="due">
        <label class="campo">Da<select id="caSpDa">${opz(prima.da)}</select></label>
        <label class="campo">A<select id="caSpA">${opz(prima.a)}</select></label>
      </div>
      <div class="due">
        <label class="campo">Data<input type="date" id="caSpData" value="${esc(nuovo ? oggiIso : m.data)}" max="${oggiIso}" required></label>
        <label class="campo">Importo in euro<input type="text" inputmode="decimal" id="caSpImp" placeholder="0,00" value="${nuovo ? '' : Number(m.importo).toFixed(2).replace('.', ',')}"></label>
      </div>
      <div class="ca-conte" id="caSpConte"></div>
      <div class="voce-info" id="caSpDisp"></div>
      <div class="spiega warn" id="caSpAvv" hidden></div>
      <label class="campo">Nota<textarea id="caSpNota" rows="2" maxlength="500" placeholder="Facoltativa">${nuovo ? '' : esc(m.nota || '')}</textarea></label>
      ${nuovo ? '' : `<div class="meta">Inserito da ${esc(m.inseritoDa || '?')}${m.modificatoDa ? ` · ultima modifica di ${esc(m.modificatoDa)}` : ''}</div>`}
      <div class="err" id="caSpErr" role="alert"></div>
      <div class="riga-bottoni"><span>${nuovo ? '' : '<button type="button" class="b b-peri" id="caSpElimina">Elimina</button>'}</span><span class="riga-bottoni"><button type="button" class="b" id="caSpAnnulla">Annulla</button><button type="submit" class="b b-pri">${nuovo ? 'Sposta' : 'Salva'}</button></span></div>
    </form>`, fin => {
    const $ = s => fin.querySelector(s);
    const leggi = () => {
      const t = $('#caSpImp').value.trim();
      return { da: $('#caSpDa').value, a: $('#caSpA').value, data: $('#caSpData').value, imp: t ? leggiImporto(t) : NaN, nota: $('#caSpNota').value.trim() };
    };
    const pd = primaODopo(ctx, $('#caSpConte'), m, () => { const v = leggi(); return { data: v.data, tipo: 'G', conto: v.da, contoDest: v.a, importo: v.imp }; }, () => aggiorna());
    const mostraAvvisi = righe => { $('#caSpAvv').innerHTML = righe.join('<br>'); $('#caSpAvv').hidden = !righe.length; };
    const aggiorna = () => {
      const v = leggi(), righe = [];
      pd.disegna();
      const disp = v.data ? attesoAl(base, v.data, v.da) : NaN;
      $('#caSpDisp').innerHTML = Number.isFinite(disp) ? `In ${esc(nome(v.da))} al ${dataIt(v.data)}: <b class="num">${euro(disp)}</b>` : '';
      $('#caSpDisp').hidden = !Number.isFinite(disp);
      if (Number.isFinite(disp) && v.imp > 0 && v.imp > disp + 0.005) righe.push(`L'importo supera i contanti di ${esc(nome(v.da))}.`);
      if (v.data && v.da !== v.a) righe.push(...primaDellaConta(db, v.data, [v.da, v.a], pd.dopo()));
      mostraAvvisi(righe);
    };
    const scambia = chi => {
      const d = $('#caSpDa'), a = $('#caSpA');
      if (d.value === a.value) { if (chi === 'da') a.value = prima.da; else d.value = prima.a; }
      prima = { da: d.value, a: a.value };
      aggiorna();
    };
    $('#caSpDa').onchange = () => scambia('da');
    $('#caSpA').onchange = () => scambia('a');
    fin.querySelectorAll('input,textarea').forEach(i => i.oninput = aggiorna);
    $('#caSpAnnulla').onclick = ctx.chiudiFinestra;
    aggiorna();
    if (nuovo) setTimeout(() => $('#caSpImp').focus(), 30);

    const del = $('#caSpElimina');
    if (del) del.onclick = () => {
      if (del.dataset.conferma !== '1') { del.dataset.conferma = '1'; del.textContent = 'Conferma eliminazione'; return; }
      elimina('movimenti', m.id, ctx.utente.nome, `Spostamento di contanti del ${dataIt(m.data)}: ${euro(Number(m.importo))} da ${nome(m.conto)} a ${nome(m.contoDest)}`);
      ctx.chiudiFinestra();
      ctx.avviso('Spostamento eliminato (resta nel registro modifiche).');
      ctx.ridisegna();
    };

    $('#caSpMod').onsubmit = e => {
      e.preventDefault();
      const v = leggi();
      const err = !v.da || !v.a || v.da === v.a ? 'Scegli due casse diverse.' : !v.data ? 'Inserisci la data.' : v.data > giorno() ? 'La data non può essere nel futuro.'
        : !(v.imp > 0) ? 'Scrivi l\'importo (es. 50,00).' : '';
      if (err) { $('#caSpErr').textContent = err; return; }
      const chi = ctx.utente.nome, ora = new Date().toISOString();
      const rec = { ...(m || {}), id: nuovo ? SPOSTA + nuovoId('') : m.id, tipo: 'G', data: v.data, importo: v.imp, conto: v.da, contoDest: v.a,
        descrizione: `Contanti spostati da ${nome(v.da)} a ${nome(v.a)}`, categoria: '', documento: '', nota: v.nota, eliminato: false,
        ...(nuovo ? { inseritoDa: chi, inseritoIl: ora } : { modificatoDa: chi, modificatoIl: ora }) };
      pd.salva(rec.id);
      salva('movimenti', rec, chi, `${nuovo ? 'Contanti spostati' : 'Spostamento corretto'}: ${euro(v.imp)} da ${nome(v.da)} a ${nome(v.a)} il ${dataIt(v.data)}`);
      ctx.chiudiFinestra();
      ctx.avviso(nuovo ? `Spostati ${euro(v.imp)} in ${nome(v.a)}.` : 'Spostamento corretto.');
      ctx.disegnaAnni?.();
      ctx.ridisegna();
    };
  });
}
