import { contabili, dataIt, euro, sedeAttive, nomeCompleto, collegatiDi, titoloMovimento, latoDi, oggi, POS_TRANSITO, TIPI_DOC, senzaDocumento } from './modello.js';
import { righeConNomi, saldiVeri, casseVere, conteDi, inArrivo, dopoConta } from './schede/banca.js';
import { effetto } from './schede/cassa.js';
import { excel } from './excel.js';

const t2 = n => Math.round(n * 100) / 100;
const soldi = v => ({ v: t2(v), s: v < 0 ? 'esce' : 'entra' });
const avviso = d => d === 'manca' ? { v: d, s: 'avviso' } : d || '';
const AUTO = ['Estratto conto', 'Serata in sede', 'Ponte palestra'];

function documento(m, cat) {
  if (!m || m.tipo !== 'U') return '';
  if (AUTO.includes(m.documento)) return '';
  const tipo = (TIPI_DOC.find(d => d[0] === m.tipoDoc) || [, ''])[1], n = m.documento || '';
  if (!n && !m.allegato) return m.tipoDoc === 'nessuno' ? 'senza ricevuta' : senzaDocumento(m, cat) && !/\[reso di [^\]]+\]/.test(m.nota || '') ? 'manca' : '';
  return tipo && tipo !== 'Altro' && !n.toLowerCase().startsWith(tipo.toLowerCase()) ? `${tipo} ${n}`.trim() : n || tipo;
}

export function fogliAnno(db, anno) {
  const prima = `${anno - 1}-12-31`, fineAnno = `${anno}-12-31`, fine = fineAnno < oggi() ? fineAnno : oggi(), dentro = d => d > prima && d <= fine;
  const cat = Object.fromEntries(db.categorie.map(c => [c.id, c])), nomeCat = m => m.tipo === 'G' ? '' : cat[m.categoria]?.nome || 'Senza categoria';
  const inizio = saldiVeri(db, prima), oggiS = saldiVeri(db, fine), banca = (db.conti.find(c => c.tipo === 'banca') || {}).id, casse = casseVere(db), idCasse = new Set(casse.map(c => c.id));
  const tutti = contabili(db).filter(m => dentro(m.data)), persone = new Map();
  for (const r of sedeAttive(db)) {
    const k = `sed-${r.data}-${r.categoria || 'senza'}-${String(r.metodo).toLowerCase()}`, l = persone.get(k) || persone.set(k, new Map()).get(k), n = nomeCompleto(r) || 'Senza nome';
    l.set(n, t2((l.get(n) || 0) + Number(r.importo)));
  }
  const rimborsi = new Map((db.anticipi || []).filter(a => !a.eliminato && a.movimento).map(a => [a.movimento, `Rimborso a ${a.socio}`]));
  const cosa = m => String(m.id).startsWith('sed-') ? 'Serata in sede' : titoloMovimento(m);
  const nomi = m => rimborsi.get(m.id) || [...(persone.get(m.id) || [])].filter(([, v]) => v).map(([n, v]) => `${n} ${euro(v)}`).join(', ');
  const nomeConto = id => (db.conti.find(c => c.id === id) || {}).nome || '';

  const collegati = new Set((db.banca || []).filter(r => !r.eliminato).flatMap(collegatiDi));
  const righeB = [
    ...righeConNomi(db, prima, fine).map(x => ({ data: x.r.data, v: x.r.importo, cosa: x.r.descrizione, cat: x.categorie.join(', '), ass: x.testo, ok: x.ok, doc: [...new Set(x.movimenti.map(m => documento(m, cat)).filter(Boolean))].join(', ') })),
    ...tutti.filter(m => !collegati.has(m.id) && t2(effetto(m, banca))).map(m => ({ data: m.data, v: effetto(m, banca), cosa: cosa(m), cat: nomeCat(m), ass: m.tipo === 'G' ? nomeConto(m.conto === banca ? m.contoDest : m.conto) : nomi(m), ok: true, doc: documento(m, cat) }))
  ].sort((a, b) => a.data.localeCompare(b.data));
  const scarto = t2((oggiS[banca] || 0) - (inizio[banca] || 0) - righeB.reduce((t, x) => t + x.v, 0));
  if (scarto) righeB.push({ data: fine, v: scarto, cosa: 'Differenza da controllare', cat: '', ass: '', ok: false, doc: '' });
  let s = t2(inizio[banca] || 0);
  const conto = [
    ['Data', { v: 'Importo', s: 'testaDx' }, 'Descrizione della banca', 'Categoria', 'Associato a', 'Documento', { v: 'Saldo', s: 'testaDx' }].map(v => typeof v === 'string' ? { v, s: 'testa' } : v),
    [{ v: prima, s: 'data' }, '', { v: 'A inizio anno', s: 'forte' }, '', '', '', { v: s, s: 'euroForte' }]
  ];
  for (const x of righeB) { s = t2(s + x.v); const n = conto.length + 1; conto.push([{ v: x.data, s: 'data' }, soldi(x.v), x.cosa, x.cat, x.ok ? x.ass : { v: !x.ass ? 'Da sistemare' : x.ass.startsWith('Da confermare') ? x.ass : `Da sistemare: ${x.ass}`, s: 'avviso' }, avviso(x.doc), { v: s, s: 'euro', f: `G${n - 1}+B${n}` }]); }

  const eventi = [], conteAl = (id, g) => conteDi(db, id).filter(k => k.data === g).reverse();
  for (const m of tutti) for (const c of casse) { const v = t2(effetto(m, c.id)); if (v) eventi.push({ data: m.data, c, v, ord: conteAl(c.id, m.data).reduce((o, k, i) => dopoConta(m, k) ? 2 * i + 2 : o, 0), cosa: cosa(m), cat: m.tipo === 'G' ? 'Spostamento' : nomeCat(m), ass: m.tipo === 'G' ? nomeConto(v < 0 ? m.contoDest : m.conto) : nomi(m), doc: documento(m, cat) }); }
  for (const x of inArrivo(db)) { const c = casse.find(k => k.id === x.conto); if (c && dentro(x.data)) eventi.push({ data: x.data, c, v: x.c / 100, cosa: x.c < 0 ? 'Contanti portati in banca' : 'Contanti presi dalla banca', cat: 'Spostamento', ass: { v: 'Da confermare in Banca', s: 'avviso' } }); }
  for (const c of casse) for (const k of conteDi(db, c.id).filter(k => dentro(k.data))) eventi.push({ data: k.data, c, conta: Number(k.contato), ord: 2 * conteAl(c.id, k.data).indexOf(k) + 1 });
  eventi.sort((a, b) => a.data.localeCompare(b.data) || (a.ord || 0) - (b.ord || 0));
  const breve = c => c.nome.replace(/^Cassa\s+/i, '').replace(/^./, l => l.toUpperCase());
  const sal = Object.fromEntries(casse.map(c => [c.id, t2(inizio[c.id] || 0)])), primaCol = 7, L = i => String.fromCharCode(65 + primaCol + i);
  const cassa = [
    ['Data', 'Cassa', { v: 'Importo', s: 'testaDx' }, 'Cosa', 'Categoria', 'Associato a', 'Documento', ...casse.map(c => ({ v: `Saldo ${breve(c).toLowerCase()}`, s: 'testaDx' }))].map(v => typeof v === 'string' ? { v, s: 'testa' } : v),
    [{ v: prima, s: 'data' }, '', '', { v: 'A inizio anno', s: 'forte' }, '', '', '', ...casse.map(c => ({ v: sal[c.id], s: 'euroForte' }))]
  ];
  const riga = (e, v, cosa) => { sal[e.c.id] = t2(sal[e.c.id] + v); const n = cassa.length + 1; cassa.push([{ v: e.data, s: 'data' }, breve(e.c), v || e.conta === undefined ? soldi(v) : '', cosa, e.cat || '', e.ass || '', avviso(e.doc), ...casse.map((c, i) => ({ v: sal[c.id], s: 'euro', f: `${L(i)}${n - 1}+IF(B${n}="${breve(c)}",C${n},0)` }))]); };
  for (const e of eventi) {
    if (e.conta === undefined) { riga(e, e.v, e.cosa); continue; }
    const d = t2(e.conta - sal[e.c.id]);
    riga(e, d, { v: `Conta: ${euro(e.conta)}${d ? d > 0 ? ' · da registrare' : ' · mancano' : ''}`, s: 'forte' });
  }
  for (const c of casse) { const d = t2((oggiS[c.id] || 0) - sal[c.id]); if (d) riga({ data: fine, c }, d, { v: 'Differenza da controllare', s: 'avviso' }); }

  const voci = { E: new Map(), U: new Map() }, fuori = [0, 0];
  for (const m of tutti) {
    if (m.tipo === 'G') continue;
    const c = cat[m.categoria], dove = idCasse.has(m.conto) ? 1 : 0;
    if (!c || !c.voce) { fuori[dove] += m.tipo === 'E' ? m.importo : -m.importo; continue; }
    const lato = latoDi(m, cat), v = lato === m.tipo ? m.importo : -m.importo, x = voci[lato].get(c.id) || voci[lato].set(c.id, { nome: c.nome, v: [0, 0] }).get(c.id);
    x.v[dove] += v;
  }
  const R = [[{ v: `Sezione CAI Cameri · ${anno}`, s: 'titolo' }], [{ v: `Situazione al ${dataIt(fine)}`, s: 'nota' }], []];
  const testa = (...v) => R.push(v.map((k, i) => ({ v: k, s: i ? 'testaDx' : 'testa' })));
  testa('Dove sono i soldi', 'A inizio anno', 'Differenza', fine === fineAnno ? 'A fine anno' : 'Oggi');
  const q = R.length + 1, ordine = [...db.conti].sort((a, b) => (a.id === POS_TRANSITO) - (b.id === POS_TRANSITO));
  for (const c of ordine) { const n = R.length + 1, a = t2(inizio[c.id] || 0), b = t2(oggiS[c.id] || 0); R.push([c.nome, { v: a, s: 'euro' }, { v: t2(b - a), s: b < a ? 'esce' : 'entra', f: `D${n}-B${n}` }, { v: b, s: 'euro' }]); }
  const somma = (nome, da, tot) => { const a = R.length; R.push([{ v: nome, s: 'totale' }, ...tot.map((v, i) => ({ v: t2(v), s: 'euroTotale', f: a >= da ? `SUM(${col3(i)}${da}:${col3(i)}${a})` : undefined }))]); return R.length; };
  const col3 = i => 'BCD'[i], tA = ordine.reduce((t, c) => t + (inizio[c.id] || 0), 0), tB = ordine.reduce((t, c) => t + (oggiS[c.id] || 0), 0);
  somma('Totale', q, [tA, tB - tA, tB]);
  const fine2 = {};
  const tot = { E: [0, 0], U: [0, 0] };
  for (const [lato, nome] of [['E', 'Entrate'], ['U', 'Uscite']]) {
    R.push([]); testa(nome, 'Conto corrente', 'Cassa', 'Totale');
    const da = R.length + 1;
    for (const x of [...voci[lato].values()].sort((a, b) => b.v[0] + b.v[1] - a.v[0] - a.v[1])) { const n = R.length + 1; tot[lato][0] += x.v[0]; tot[lato][1] += x.v[1]; R.push([x.nome, ...x.v.map(v => t2(v) ? { v: t2(v), s: 'euro' } : ''), { v: t2(x.v[0] + x.v[1]), s: 'euro', f: `B${n}+C${n}` }]); }
    fine2[lato] = somma(`Totale ${nome.toLowerCase()}`, da, [...tot[lato], tot[lato][0] + tot[lato][1]]);
  }
  const av = [0, 1].map(i => t2(tot.E[i] - tot.U[i])), avT = t2(av[0] + av[1]);
  R.push([], [{ v: avT < 0 ? 'Disavanzo' : 'Avanzo', s: 'totale' }, ...[...av, avT].map((v, i) => ({ v, s: 'euroTotale', f: `${col3(i)}${fine2.E}-${col3(i)}${fine2.U}` }))]);
  if (t2(fuori[0]) || t2(fuori[1])) R.push([{ v: 'Fuori dal bilancio', s: 'avviso' }, ...fuori.map(v => t2(v) ? soldi(v) : ''), soldi(fuori[0] + fuori[1])]);
  const resta = t2(tB - tA - avT - fuori[0] - fuori[1]);
  if (resta) R.push([{ v: 'Ancora da sistemare', s: 'avviso' }, '', '', soldi(resta)]);
  R.push([], [{ v: 'Conto corrente comprende i pagamenti con POS e bonifico ancora in arrivo.', s: 'nota' }]);

  return [
    { nome: 'Riassunto', larghezze: [40, 18, 18, 18], righe: R },
    { nome: 'Conto corrente', larghezze: [12, 14, 52, 30, 80, 26, 14], righe: conto, ferma: 1, filtro: true, larga: true },
    { nome: 'Cassa', larghezze: [12, 11, 14, 48, 30, 80, 26, ...casse.map(() => 15)], righe: cassa, ferma: 1, filtro: true, larga: true }
  ];
}

export function scaricaExcel(db, anno) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(excel(fogliAnno(db, anno)));
  a.download = `CAI Cameri ${anno}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
