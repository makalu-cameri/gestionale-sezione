import { salva, sostituisci } from '../dati.js';
import { euro, esc, dataIt, oggi, listinoSede, vociSedeTutte, sedeAttive, CONSEGNA, consegnaDi, consegneCoerenti, CATEGORIE_SOCIO, categoriaDi, nomeCompleto, chiaveSocio, annoTessera, quoteCentrale, righePiattaforma, categoriaTesto, pulitoNome, inizioConti, primaDeiConti } from '../modello.js';
import { leggiFoglio } from '../foglio.js';

let vista = { esercizio: 0, tipo: 'es' };
let q = '';
let filtro = '';
let sotto = '';
let scelta = '';
let aperto = '';
let inProva = null;

export default {
  id: 'soci',
  titolo: 'Soci e quote',
  disegna(el, ctx) { disegna(el, ctx); }
};

const pl = (n, uno, piu) => `${n} ${n === 1 ? uno : piu}`;
const pagatoIl = r => r.dataPagamento || r.dataRegistrazione || '';

function annoDa(x) {
  if (x instanceof Date) return isNaN(x) ? '' : String(x.getFullYear());
  const t = String(x ?? '').trim();
  if (typeof x === 'number' || /^\d+(\.\d+)?$/.test(t)) {
    const n = Number(t);
    if (n > 3000) return String(new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 864e5).getUTCFullYear());
    return n > 1900 ? String(Math.round(n)) : t;
  }
  const iso = /^(\d{4})[-\/.]\d{1,2}/.exec(t);
  if (iso) return iso[1];
  const it = /^\d{1,2}[\/.-]\d{1,2}[\/.-](\d{4})/.exec(t);
  return it ? it[1] : t;
}

function anniGiusti(righe) {
  const norm = x => String(x ?? '').trim().toUpperCase().replace(/\s+/g, '_');
  const h = righe.findIndex(r => r.map(norm).includes('COGNOME') && r.map(norm).includes('NOME'));
  if (h < 0) return righe;
  const intest = righe[h].map(norm);
  const col = ['ANNO_ASSOCIAZIONE', 'ANNO_PRIMA_ASSOCIAZIONE'].map(k => intest.indexOf(k)).filter(j => j >= 0);
  return righe.map((r, i) => i <= h ? r : r.map((x, j) => col.includes(j) ? annoDa(x) : x));
}

function elencoSoci(db, listino, a, da, fino) {
  const voce = Object.fromEntries(listino.map(v => [v.id, v]));
  const diQuota = r => (voce[r.voce] ? voce[r.voce].categoria : r.categoria) === 'quote';
  const per = new Map();
  for (const r of sedeAttive(db)) {
    const g = String(r.data).slice(0, 10);
    if (annoTessera(r.data) !== a || (da && g < da) || (fino && g > fino)) continue;
    const k = chiaveSocio(r);
    const s = per.get(k) || { chiave: k, nome: r.nome || '', cognome: r.cognome || '', righe: [] };
    s.righe.push(r);
    per.set(k, s);
  }
  const out = [];
  for (const s of per.values()) {
    s.righe.sort((a, b) => a.data.localeCompare(b.data));
    const quote = s.righe.filter(r => voce[r.voce] && (categoriaDi(voce[r.voce]) || consegnaDi(voce[r.voce])));
    if (!quote.length) continue;
    const conCat = quote.filter(r => categoriaDi(voce[r.voce]));
    const c = conCat.map(r => categoriaDi(voce[r.voce]))[0] || '';
    s.categoria = c;
    s.omonimi = new Set(conCat.map(r => categoriaDi(voce[r.voce]))).size > 1 || new Set(conCat.map(r => r.visita || r.id)).size > 1;
    s.nuovo = quote.some(r => consegnaDi(voce[r.voce]) === 'tessera');
    s.data = quote[0].data;
    s.totale = Math.round(s.righe.reduce((t, r) => t + (Number(r.importo) || 0), 0) * 100) / 100;
    s.quota = Math.round(s.righe.filter(diQuota).reduce((t, r) => t + (Number(r.importo) || 0), 0) * 100) / 100;
    s.consegna = {};
    const eff = consegneCoerenti(s.righe, listino);
    for (const k of Object.keys(CONSEGNA)) {
      const rr = eff.filter(r => voce[r.voce] && consegnaDi(voce[r.voce]) === k);
      if (!rr.length) continue;
      s.consegna[k] = rr.some(r => r.consegnato === 'no') ? 'no' : rr.every(r => r.consegnato === 'si') ? 'si' : '';
    }
    out.push(s);
  }
  const ordine = s => `${s.cognome || s.nome} ${s.nome}`.toLowerCase();
  return out.sort((a, b) => ordine(a).localeCompare(ordine(b)));
}

function disegna(el, ctx) {
  const { db } = ctx;
  const tutte = Object.fromEntries(vociSedeTutte(db).map(v => [v.id, v]));
  const N = Number(ctx.anno), inCorso = annoTessera(oggi());
  if (vista.esercizio !== N) { vista = { esercizio: N, tipo: 'es' }; scelta = ''; }
  if (ctx.filtro) { vista = { esercizio: N, tipo: 'tess' }; q = ctx.filtro.q || ''; filtro = ''; sotto = ''; scelta = ''; aperto = ''; ctx.filtro = null; }
  const es = vista.tipo === 'es';
  const corso = a => a === inCorso ? ' <span class="qc-corso">in corso</span>' : '';
  const defs = es
    ? [{ anno: N, da: `${N}-01-01`, fino: '', ptDa: `${N}-01-01`, ptFino: '', parz: true, titolo: N, nota: 'pagati da gennaio a ottobre', vuoto: `Nessun socio ${N} registrato da gennaio a ottobre ${N}.` },
      { anno: N + 1, da: '', fino: `${N}-12-31`, ptDa: '', ptFino: `${N}-12-31`, parz: true, b2: true, titolo: N + 1, nota: 'pagati a novembre e dicembre', vuoto: `Nessun socio ${N + 1} registrato a novembre o dicembre ${N}.` }]
    : [{ anno: N, da: '', fino: '', parz: false, titolo: N, nota: `pagati da novembre ${N - 1} a ottobre ${N}`, vuoto: `Nessun socio registrato per il tesseramento ${N}.` }];
  const blocchi = defs.map(d => {
    const listino = listinoSede(db, d.anno);
    const voce = { ...tutte, ...Object.fromEntries(listino.map(v => [v.id, v])) };
    const Q = quoteCentrale(db, d.anno);
    const soci = elencoSoci(db, Object.values(voce), d.anno, d.da, d.fino);
    const P = (db.piattaforma || []).filter(r => Number(r.anno) === d.anno);
    const dentro = r => [r.dataRegistrazione, r.dataPagamento].some(x => x && (!d.ptDa || String(x).slice(0, 10) >= d.ptDa) && (!d.ptFino || String(x).slice(0, 10) <= d.ptFino));
    const b = { ...d, voce, soci, P, conPt: P.length > 0 };
    const perChiave = new Map();
    P.forEach(r => { const k = chiaveSocio(r); perChiave.set(k, [...(perChiave.get(k) || []), r]); });
    const abbina = s => {
      const t = perChiave.get(s.chiave) || [];
      if (t.length || s.cognome) return t;
      const n = pulitoNome(s.nome);
      return P.filter(r => pulitoNome(r.nome + r.cognome) === n || pulitoNome(r.cognome + r.nome) === n);
    };
    const usate = new Set();
    if (d.parz && P.length) elencoSoci(db, Object.values(voce), d.anno, '', '').forEach(s => abbina(s).forEach(r => usate.add(r.id)));
    for (const s of soci) {
      s.b = b;
      s.id = `${d.anno}|${s.chiave}`;
      const trovati = abbina(s);
      s.manca = [!s.categoria && 'la categoria', !s.cognome && 'il cognome', s.righe.some(r => !r.metodo && Number(r.importo)) && 'come ha pagato'].filter(Boolean);
      s.incompleto = s.manca.length > 0 || Object.values(s.consegna).includes('');
      s.pt = trovati[0] || null;
      s.problemi = [];
      if (trovati.length > 1) s.problemi.push(`${trovati.length} soci con lo stesso nome in piattaforma`);
      if (s.pt) {
        trovati.forEach(r => usate.add(r.id));
        const cp = categoriaTesto(s.pt.categoria);
        if (cp && s.categoria && cp !== s.categoria) s.problemi.push(`in piattaforma è ${s.pt.categoria.toLowerCase()}`);
        const nuovoPt = s.pt.annoPrima && s.pt.annoPrima === s.pt.anno;
        if (s.pt.annoPrima && nuovoPt !== s.nuovo) s.problemi.push(nuovoPt ? 'in piattaforma è una nuova iscrizione' : 'in piattaforma è un rinnovo');
      }
    }
    const liberi = P.filter(r => !usate.has(r.id) && (!d.parz || dentro(r))).map(r => ({ ...r, b }));
    const pc = r => !!pagatoIl(r) && primaDeiConti(db, pagatoIl(r));
    b.primaConti = liberi.filter(r => pc(r)).map(r => ({ ...r, pc: true }));
    b.soloPt = liberi.filter(r => !pc(r));
    b.n = soci.length + b.primaConti.length;
    b.nuovi = soci.filter(s => s.nuovo).length + b.primaConti.filter(r => r.annoPrima && r.annoPrima === String(d.anno)).length;
    b.mancanti = b.conPt ? soci.filter(s => !s.pt).length : 0;
    b.discordi = soci.filter(s => s.problemi.length).length;
    b.caricato = P.reduce((u, r) => r.caricatoIl > u ? r.caricatoIl : u, '');
    b.perUuid = Object.fromEntries(P.filter(r => r.uuid).map(r => [r.uuid, r]));
    b.perCat = Object.fromEntries(CATEGORIE_SOCIO.map(c => [c.id, 0]));
    soci.forEach(s => { if (s.categoria) b.perCat[s.categoria]++; });
    b.primaConti.forEach(r => { const c = categoriaTesto(r.categoria); if (c) b.perCat[c]++; });
    b.daDare = k => soci.filter(s => s.consegna[k] === 'no').length;
    let dovuto = 0, senzaQuota = 0;
    soci.forEach(s => s.righe.forEach(r => {
      if (!voce[r.voce] || voce[r.voce].categoria !== 'quote' || consegnaDi(voce[r.voce]) === 'tessera') return;
      if (Q[r.voce] === undefined) senzaQuota++; else dovuto += Number(Q[r.voce]) || 0;
    }));
    b.primaConti.forEach(r => {
      const c = categoriaTesto(r.categoria);
      const v = c && listino.find(x => x.categoria === 'quote' && categoriaDi(x) === c && consegnaDi(x) === 'bollino');
      if (!v || Q[v.id] === undefined) senzaQuota++; else dovuto += Number(Q[v.id]) || 0;
    });
    b.dovuto = Math.round(dovuto * 100) / 100;
    b.senzaQuota = senzaQuota;
    b.prima = d.parz ? 0 : soci.filter(s => s.data < `${N}-01-01`).length + b.primaConti.filter(r => pagatoIl(r) < `${N}-01-01`).length;
    return b;
  });
  const soci = blocchi.flatMap(b => b.soci);
  const soloPt = blocchi.flatMap(b => b.soloPt);
  const primaConti = blocchi.flatMap(b => b.primaConti);
  const conPt = blocchi.some(b => b.conPt);
  const ordine = x => `${x.cognome || x.nome} ${x.nome}`.toLowerCase();
  soci.sort((a, b) => ordine(a).localeCompare(ordine(b)) || a.b.anno - b.b.anno);
  soloPt.sort((a, b) => `${a.cognome} ${a.nome}`.localeCompare(`${b.cognome} ${b.nome}`) || a.b.anno - b.b.anno);
  const incasso = { [N]: 0, [N + 1]: 0 };
  if (es) sedeAttive(db).forEach(r => { if (r.categoria === 'quote' && String(r.data).slice(0, 4) === String(N)) incasso[annoTessera(r.data)] += Number(r.importo) || 0; });
  const incassato = Math.round((incasso[N] + incasso[N + 1]) * 100) / 100;
  const casi = [['', 'Tutti'], ['manca', 'Dati mancanti', s => s.incompleto], ...(conPt ? [['solopt', 'Solo in piattaforma', () => false], ['sologest', 'Solo nel gestionale', s => s.b.conPt && !s.pt], ['diversi', 'Dati diversi', s => s.problemi.length > 0]] : [])];
  const daControllare = s => casi.some(c => c[2] && c[2](s));
  if (!casi.some(c => c[0] === sotto)) sotto = '';
  const quanti = c => (c[2] ? soci.filter(c[2]).length : soci.filter(daControllare).length) + (c[0] === '' || c[0] === 'solopt' ? soloPt.length : 0);
  const bello = t => String(t || '').toLowerCase().replace(/(^|[\s'-])\p{L}/gu, x => x.toUpperCase());
  const chiPt = r => esc(bello(`${r.cognome} ${r.nome}`));
  const famiglia = r => {
    if (!r) return '';
    const capo = r.capoNucleo && r.capoNucleo !== r.uuid ? r.b.perUuid[r.capoNucleo] : null;
    const membri = r.uuid ? r.b.P.filter(x => x.uuid && x.capoNucleo === r.uuid && x.uuid !== r.uuid) : [];
    return [capo ? `Familiare di ${chiPt(capo)}` : '', membri.length ? `Familiari: ${membri.map(chiPt).join(', ')}` : ''].filter(Boolean).join(' · ');
  };
  const conB = (s, r) => r ? { ...r, b: s.b } : null;
  const infoPt = r => `In piattaforma: ${esc(r.categoria.toLowerCase() || 'categoria non indicata')}${r.dataRegistrazione ? `, inserito il ${dataIt(r.dataRegistrazione)}` : ''}${r.dataPagamento ? `, pagamento del ${dataIt(r.dataPagamento)}` : ''}${r.idCai ? ` · ID ${esc(r.idCai)}` : ''}.`;
  const segno = s => !conPt ? '' : !s.b.conPt ? '<span class="so-pt" aria-hidden="true"></span>' : s.pt ? `<span class="so-pt si" title="In piattaforma">✓</span>` : `<span class="so-pt no" title="Non ancora in piattaforma">✗</span>`;
  const tag = b => b.b2 ? ` <span class="pillola">tess. ${b.anno}</span>` : '';
  const nomeCat = id => (CATEGORIE_SOCIO.find(c => c.id === id) || {}).nome || 'Categoria da indicare';
  const pill = (s, k) => s.consegna[k] === 'si' ? `<span class="pillola ok">${CONSEGNA[k].breve} consegnat${k === 'tessera' ? 'a' : 'o'}</span>`
    : s.consegna[k] === 'no' ? `<span class="pillola no">${CONSEGNA[k].breve} da consegnare</span>`
    : s.consegna[k] === '' ? `<span class="pillola">${CONSEGNA[k].breve}: non indicato</span>` : '';
  const assicurazioni = s => s.righe.filter(r => /assicuraz|massimal/i.test(r.descrizione));
  const dettaglio = s => `<div class="so-dett">
      <table class="tab-dati">
        <tr><th>Data</th><th>Cosa</th><th class="num">Importo</th><th>Pagamento</th></tr>
        ${s.righe.map(r => `<tr><td>${dataIt(r.data)}</td><td>${esc(r.descrizione)}${r.nota ? `<br><small class="muto">${esc(r.nota)}</small>` : ''}</td><td class="num">${euro(Number(r.importo) || 0)}</td><td>${!r.metodo && !(Number(r.importo) || 0) ? '<span class="muto">gratis</span>' : esc(r.metodo)}</td></tr>`).join('')}
        ${s.quota !== s.totale ? `<tr><td colspan="2">Quote associative</td><td class="num">${euro(s.quota)}</td><td></td></tr>` : ''}
        <tr><td colspan="2"><b>${s.quota !== s.totale ? 'Totale pagato in sede' : 'Totale pagato (tutto quote)'}</b></td><td class="num"><b>${euro(s.totale)}</b></td><td></td></tr>
      </table>
      ${s.omonimi ? '<p class="warn-testo" style="margin:10px 0 0">Possibili omonimi: con questo nome ci sono più rinnovi o categorie diverse nello stesso anno. Controlla se sono persone diverse e, se sì, distinguile in Serata in sede (Modifica).</p>' : ''}
      ${s.b.conPt ? `<p class="${s.pt ? 'muto' : 'warn-testo'}" style="margin:10px 0 0">${s.pt ? infoPt(s.pt) : 'Non ancora inserito nella piattaforma CAI.'}${s.problemi.length ? `<br><span class="warn-testo">Da controllare: ${s.problemi.map(esc).join('; ')}.</span>` : ''}${famiglia(conB(s, s.pt)) ? `<br>${famiglia(conB(s, s.pt))}` : ''}</p>` : ''}
      <p class="muto" style="margin:10px 0">Assicurazioni attivate: ${assicurazioni(s).length ? assicurazioni(s).map(r => esc(r.descrizione)).join(', ') : 'nessuna oltre a quella base'}.
        ${s.cognome ? '' : '<br><span class="warn-testo">Nome e cognome sono scritti insieme: separali in Serata in sede (Modifica) per il controllo con la piattaforma.</span>'}</p>
      <div class="so-cons">${Object.keys(s.consegna).map(k => `<div class="campo"><span>${CONSEGNA[k].titolo}</span>
        <div class="seg sino" role="group" aria-label="${CONSEGNA[k].titolo}">${[['si', 'Sì'], ['no', 'No']].map(([val, t]) => `<button type="button" data-cons="${k}" data-val="${val}" data-socio="${esc(s.id)}" aria-pressed="${s.consegna[k] === val}"${k === 'bollino' && val === 'si' && s.consegna.tessera === 'no' ? ' disabled' : ''}>${t}</button>`).join('')}</div>
        ${k === 'bollino' && s.consegna.tessera === 'no' ? '<small class="muto">Senza tessera non si consegna il bollino.</small>' : ''}
      </div>`).join('')}</div>
    </div>`;

  const caselle = new Map(blocchi.flatMap(b => {
    const cat = x => x.pc ? categoriaTesto(x.categoria) : x.categoria, di = x => x.b.anno === b.anno;
    return [['tutti', 'Soci', di], ...CATEGORIE_SOCIO.map(c => [c.id, c.plurale[0].toUpperCase() + c.plurale.slice(1), x => di(x) && cat(x) === c.id]),
      ['bollino', 'Bollini da dare', x => di(x) && !x.pc && x.consegna.bollino === 'no'], ['tessera', 'Tessere da dare', x => di(x) && !x.pc && x.consegna.tessera === 'no']]
      .map(([k, nome, tiene]) => [`${b.anno}|${k}`, { nome: `${nome} ${b.anno}`, tiene, b, n: [...soci, ...primaConti].filter(tiene).length }]);
  }));
  if (scelta && !(caselle.get(scelta) || {}).n) scelta = '';
  const presa = caselle.get(scelta);

  const lista = () => {
    const testo = q.trim().toLowerCase();
    const cerca = s => !testo || nomeCompleto(s).toLowerCase().includes(testo) || `${s.cognome} ${s.nome}`.toLowerCase().includes(testo);
    const visibili = soci.filter(s => cerca(s) && (presa ? presa.tiene(s) : !filtro || (filtro === 'cons' ? Object.values(s.consegna).includes('no') : sotto ? casi.find(c => c[0] === sotto)[2](s) : daControllare(s))));
    const arancioni = presa ? [] : !filtro || (filtro === 'pt' && (!sotto || sotto === 'solopt')) ? soloPt.filter(cerca) : [];
    const tutti = [...visibili, ...(presa ? primaConti.filter(r => cerca(r) && presa.tiene(r)) : filtro ? [] : primaConti.filter(cerca))].sort((a, b) => ordine(a).localeCompare(ordine(b)) || a.b.anno - b.b.anno);
    const rigaPc = r => `<div class="so-blocco${'pc:' + r.id === aperto ? ' aperto' : ''}">
        <button type="button" class="so-riga con-pt" data-apri="${esc('pc:' + r.id)}" aria-expanded="${'pc:' + r.id === aperto}">
          <span class="so-pt si" title="In piattaforma">✓</span><span class="so-chi"><b>${chiPt(r)}${tag(r.b)}</b><small><span class="cat-${categoriaTesto(r.categoria) || 'nessuna'}">${esc(bello(r.categoria) || 'Categoria non indicata')}</span> · pagato il ${dataIt(pagatoIl(r))}</small></span>
          <span class="so-stato"><span class="pillola">prima dei conti</span></span>
        </button>
        ${'pc:' + r.id === aperto ? `<div class="so-dett"><p class="muto" style="margin:4px 0">${infoPt(r)}${famiglia(r) ? `<br>${famiglia(r)}` : ''}<br>Pagato prima dell'inizio dei conti (${dataIt(inizioConti(db))}): importo e consegne non sono nel gestionale.</p></div>` : ''}
      </div>`;
    return tutti.length || arancioni.length ? `<div class="so-elenco">${tutti.map(s => s.pc ? rigaPc(s) : `<div class="so-blocco${s.id === aperto ? ' aperto' : ''}">
        <button type="button" class="so-riga${conPt ? ' con-pt' : ''}" data-apri="${esc(s.id)}" aria-expanded="${s.id === aperto}">
          ${segno(s)}<span class="so-chi"><b>${esc(s.cognome ? `${s.cognome} ${s.nome}` : s.nome)}${tag(s.b)}</b><small><span class="cat-${s.categoria || 'nessuna'}">${nomeCat(s.categoria)}</span> · ${s.nuovo ? 'nuova iscrizione' : 'rinnovo'} del ${dataIt(s.data)}</small></span>
          <span class="so-stato">${s.manca.map(m => `<span class="pillola warn">manca ${m}</span>`).join('')}${s.problemi.length ? '<span class="pillola warn">da controllare</span>' : ''}${s.omonimi ? '<span class="pillola warn">possibili omonimi</span>' : ''}${Object.keys(s.consegna).map(k => pill(s, k)).join('')}</span>
        </button>
        ${s.id === aperto ? dettaglio(s) : ''}
      </div>`).join('')}${arancioni.map(r => `<div class="so-blocco arancio${'pt:' + r.id === aperto ? ' aperto' : ''}">
        <button type="button" class="so-riga con-pt" data-apri="${esc('pt:' + r.id)}" aria-expanded="${'pt:' + r.id === aperto}">
          <span class="so-pt pt" title="Solo in piattaforma">!</span><span class="so-chi"><b>${chiPt(r)}${tag(r.b)}</b><small><span class="cat-${categoriaTesto(r.categoria) || 'nessuna'}">${esc(bello(r.categoria) || 'Categoria non indicata')}</span> · in piattaforma dal ${r.dataRegistrazione ? dataIt(r.dataRegistrazione) : '–'}</small></span>
          <span class="so-stato"><span class="pillola warn">non registrato qui</span></span>
        </button>
        ${'pt:' + r.id === aperto ? `<div class="so-dett"><p class="muto" style="margin:4px 0">${infoPt(r)}${famiglia(r) ? `<br>${famiglia(r)}` : ''}</p>
          <p class="warn-testo" style="margin:4px 0 0">È nella piattaforma CAI ma non risulta nessun pagamento registrato nel gestionale. Se ha pagato in sede, registralo in Serata in sede alla data giusta (con nome e cognome uguali alla piattaforma); se ha pagato con bonifico lo collegheremo dalla Banca.</p></div>` : ''}
      </div>`).join('')}</div>`
      : `<div class="vuoto">${soci.length || soloPt.length || primaConti.length ? 'Nessun socio con questi filtri.' : es ? `Nessun socio registrato in Serata in sede nel ${N}.` : `Nessun socio registrato per il tesseramento ${N}.`}</div>`;
  };

  const tasto = (b, k) => (caselle.get(`${b.anno}|${k}`) || {}).n ? `type="button" data-chi="${b.anno}|${k}" aria-pressed="${scelta === `${b.anno}|${k}`}"` : '';
  const blocco = ([nome, val, attr], i) => { const t = attr ? 'button' : 'div'; return `<${t} ${attr || ''} class="pf-voce pf-${i + 1}"><span>${nome}</span><b class="num">${val}</b></${t}>`; };
  const colonna = (nome, v) => `<div class="pf-col"><h3>${nome}</h3><div class="pf-quadri">${v.map(blocco).join('')}</div></div>`;
  const rigaPt = b => {
    const sp = b.soloPt.length, guai = [b.mancanti ? `${b.mancanti} non ancora` : '', sp ? `${sp} solo in piattaforma` : '', b.discordi ? `${b.discordi} con dati diversi` : ''].filter(Boolean);
    return `<p class="pf-sotto">In piattaforma ${b.n - b.mancanti} su ${b.n}${guai.length ? ` · <b class="warn-testo">${guai.join(', ')}</b>` : ''} · file del ${dataIt(b.caricato.slice(0, 10))}</p>`;
  };
  const anno12 = ['G', 'F', 'M', 'A', 'M', 'G', 'L', 'A', 'S', 'O', 'N', 'D'], mesi = es ? anno12 : ['N', 'D', ...anno12.slice(0, 10)];
  const carta = b => {
    const senza = b.n - CATEGORIE_SOCIO.reduce((t, c) => t + b.perCat[c.id], 0);
    const chi = CATEGORIE_SOCIO.map(c => [c.plurale[0].toUpperCase() + c.plurale.slice(1), b.perCat[c.id], tasto(b, c.id)]);
    const soldi = [...(es ? [['Incassati', euro(Math.round(incasso[b.anno] * 100) / 100)]] : []), ['Alla Sede centrale', euro(b.dovuto)], ['Bollini da dare', b.daDare('bollino'), tasto(b, 'bollino')], ['Tessere da dare', b.daDare('tessera'), tasto(b, 'tessera')]];
    const acceso = i => !es || (b.b2 ? i > 9 : i < 10);
    return `<div class="carta so-p${b.b2 ? ' so-p2' : ''}"><h2><span class="so-anno">Soci ${b.titolo}</span> <span class="muto">${es ? 'pagati nei mesi colorati' : b.nota}</span>${corso(b.anno)}</h2>
      <div class="so-mesi" role="img" aria-label="${b.nota}">${mesi.map((m, i) => `<span${acceso(i) ? ' class="si"' : ''}>${m}</span>`).join('')}</div>
      ${b.n ? `<div class="pf pf-grande">${colonna('Chi sono', chi)}<button ${tasto(b, 'tutti')} class="pf-tot"><span>Soci</span><b class="num">${b.n}</b><small>${pl(b.nuovi, 'nuovo', 'nuovi')}</small></button>${colonna('Soldi e consegne', soldi)}</div>
      ${senza ? `<p class="pf-sotto"><b class="warn-testo">${pl(senza, 'socio', 'soci')} con la categoria da indicare</b></p>` : ''}
      ${b.prima ? `<p class="pf-sotto">${b.prima} ${b.prima === 1 ? 'pagato' : 'pagati'} nel ${N - 1}</p>` : ''}
      ${b.senzaQuota ? `<p class="pf-sotto warn-testo">Alla Sede centrale: ${pl(b.senzaQuota, 'voce', 'voci')} senza quota in Amministrazione › Quote e listino</p>` : ''}` : `<p class="muto" style="margin:0">${b.vuoto}</p>`}
      ${b.conPt ? rigaPt(b) : ''}
    </div>`;
  };
  const conFile = blocchi.filter(b => b.conPt);
  const finito = oggi() >= `${N}-11-01`;

  el.innerHTML = `<div class="qc griglia" style="gap:16px">
    <div>
      <div class="seg" role="group" aria-label="Periodo"><button type="button" data-vista="es" aria-pressed="${es}">Esercizio ${N}</button><button type="button" data-vista="tess" aria-pressed="${!es}">Tesseramento ${N}</button></div>
      <p class="muto" style="margin:10px 0 0">${es ? `gen – dic ${N} · come il Bilancio ETS` : `nov ${N - 1} – ott ${N}${finito ? '' : ' · in corso'}`}</p>
    </div>
    ${blocchi.map(carta).join('')}
    ${es ? `<p class="pf-sotto" style="margin:0">Incassati in tutto nel ${N} <b class="num">${euro(incassato)}</b></p>` : ''}
    <div class="filtri" style="margin:0">
      <input type="search" id="soQ" placeholder="Cerca nome o cognome…" value="${esc(q)}" aria-label="Cerca socio">
      <div class="seg" role="group" aria-label="Filtro"><button type="button" data-filtro="" aria-pressed="${!filtro && !presa}">Tutti</button><button type="button" data-filtro="cons" aria-pressed="${filtro === 'cons'}">Da consegnare</button><button type="button" data-filtro="pt" aria-pressed="${filtro === 'pt'}">Da controllare</button></div>
      ${presa ? `<button type="button" class="so-scelta${presa.b.b2 ? ' so-p2' : ''} so-p" id="soVia" aria-label="Togli il filtro ${esc(presa.nome)}">${esc(presa.nome)} <b class="num">${presa.n}</b><span aria-hidden="true">✕</span></button>` : ''}
      <label class="b b-pri so-carica">Carica file della piattaforma<input type="file" id="soFile" accept=".xls,.xlsx,.csv,.txt,.htm,.html" hidden></label>
      ${filtro === 'pt' && conPt ? `<div class="so-casi" role="group" aria-label="Cosa controllare">${casi.map(c => `<button type="button" data-caso="${c[0]}" aria-pressed="${sotto === c[0]}">${c[1]} <b class="num">${quanti(c)}</b></button>`).join('')}</div>` : ''}
    </div>
    ${inProva ? `<div class="spiega warn"><b>Sei in simulazione: carica solo il file di simulazione, non quello vero (i nomi resterebbero in questo browser).</b>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button type="button" class="b b-pri" id="soProvaSi">Carica comunque «${esc(inProva.name)}»</button><button type="button" class="b" id="soProvaNo">Annulla</button></div></div>` : ''}
    ${conFile.length ? '' : `<div class="spiega">Carica il file scaricato dalla piattaforma CAI per controllare chi è già stato inserito. ${ctx.modalita === 'google' ? 'Nomi, ID CAI, categoria e date del file vengono salvati nel foglio della Sezione, che vede solo l\'account della Sezione. Codice fiscale, data di nascita e genere non vengono salvati.' : 'Nella simulazione i dati del file restano salvati in questo browser.'}</div>`}
    <div class="carta" style="padding:4px 0" id="soLista">${lista()}</div>
  </div>`;

  const scatola = el.querySelector('#soLista');
  const collega = () => {
    scatola.querySelectorAll('[data-apri]').forEach(b => b.onclick = () => { aperto = aperto === b.dataset.apri ? '' : b.dataset.apri; disegna(el, ctx); });
    scatola.querySelectorAll('[data-cons]').forEach(b => b.onclick = () => {
      const s = soci.find(x => x.id === b.dataset.socio), k = b.dataset.cons, val = b.dataset.val, voce = s.b.voce;
      if (k === 'bollino' && val === 'si' && s.consegna.tessera === 'no') { ctx.avviso('Senza tessera non si consegna il bollino: prima segna la tessera come consegnata.'); return; }
      const insieme = k === 'tessera' && 'bollino' in s.consegna;
      const chi = ctx.utente.nome, ora = new Date().toISOString();
      for (const r of s.righe) {
        const kr = voce[r.voce] ? consegnaDi(voce[r.voce]) : '';
        if (!(kr === k || (insieme && kr === 'bollino')) || r.consegnato === val) continue;
        salva('sede', { ...r, consegnato: val, modificatoDa: chi, modificatoIl: ora }, chi, `${nomeCompleto(r)}: ${CONSEGNA[kr].breve} ${val === 'si' ? 'consegnato' : 'da consegnare'}`);
      }
      ctx.avviso(`${nomeCompleto(s)}: ${insieme ? 'tessera e bollino' : CONSEGNA[k].breve} ${val === 'si' ? (insieme ? 'consegnati' : k === 'tessera' ? 'consegnata' : 'consegnato') : 'da consegnare'}.`);
      disegna(el, ctx);
    });
  };
  collega();

  const carica = async f => {
    try {
      const righe = righePiattaforma(anniGiusti(await leggiFoglio(f)), N);
      if (!righe) { ctx.avviso('Nel file non trovo le colonne COGNOME e NOME: è il file scaricato dalla piattaforma?'); return; }
      if (!righe.length) { ctx.avviso('Il file non contiene soci.'); return; }
      const ora = new Date().toISOString();
      const anniFile = [...new Set(righe.map(r => r.anno))];
      const nuove = new Map(righe.map(r => [r.id, { ...r, caricatoIl: ora }]));
      const vecchie = db.piattaforma || [];
      const giaC = new Set(vecchie.map(r => r.id));
      const conta = Object.fromEntries(anniFile.map(a => [a, { nuovi: 0, agg: 0 }]));
      nuove.forEach(r => conta[r.anno][giaC.has(r.id) ? 'agg' : 'nuovi']++);
      const esito = anniFile.slice().sort().map(a => `Piattaforma ${a}: ${pl(conta[a].nuovi, 'nuovo', 'nuovi')}, ${pl(conta[a].agg, 'aggiornato', 'aggiornati')}.`).join(' ');
      sostituisci('piattaforma', [...vecchie.map(r => nuove.get(r.id) || r), ...[...nuove.values()].filter(r => !giaC.has(r.id))], ctx.utente.nome, `File piattaforma "${f.name}": ${esito}`);
      const nf = anniFile.map(Number).filter(Boolean).sort((a, b) => a - b);
      const visti = blocchi.map(b => b.anno);
      const fuori = nf.filter(a => !visti.includes(a));
      filtro = ''; aperto = ''; scelta = '';
      const dove = fuori.map(a => a === N + 1 ? `Per il ${a} passa a «Esercizio ${N}» o scegli l'esercizio ${a}.` : `Per il ${a} scegli in alto l'esercizio ${a}.`).join(' ');
      ctx.avviso(`${esito}${dove ? ' ' + dove : ''}`);
      disegna(el, ctx);
    } catch (err) {
      ctx.avviso('Non riesco a leggere il file: ' + err.message);
    }
  };

  el.querySelectorAll('[data-vista]').forEach(b => b.onclick = () => { if (b.dataset.vista === vista.tipo) return; vista = { esercizio: N, tipo: b.dataset.vista }; aperto = ''; scelta = ''; disegna(el, ctx); });
  el.querySelector('#soQ').oninput = e => { q = e.target.value; scatola.innerHTML = lista(); collega(); };
  el.querySelectorAll('[data-filtro]').forEach(b => b.onclick = () => { filtro = b.dataset.filtro; sotto = ''; scelta = ''; disegna(el, ctx); });
  el.querySelectorAll('[data-chi]').forEach(b => b.onclick = () => {
    scelta = scelta === b.dataset.chi ? '' : b.dataset.chi; filtro = ''; sotto = ''; aperto = '';
    disegna(el, ctx);
    if (scelta) el.querySelector('.filtri').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  const via = el.querySelector('#soVia');
  if (via) via.onclick = () => { scelta = ''; aperto = ''; disegna(el, ctx); };
  el.querySelectorAll('[data-caso]').forEach(b => b.onclick = () => { sotto = b.dataset.caso; disegna(el, ctx); });
  el.querySelector('#soFile').onchange = e => {
    const f = e.target.files[0];
    if (!f) return;
    if (ctx.modalita !== 'google') { inProva = f; disegna(el, ctx); return; }
    carica(f);
  };
  if (inProva) {
    el.querySelector('#soProvaSi').onclick = () => { const f = inProva; inProva = null; carica(f); };
    el.querySelector('#soProvaNo').onclick = () => { inProva = null; disegna(el, ctx); };
  }
}
