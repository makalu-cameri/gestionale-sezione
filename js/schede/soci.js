import { salva, sostituisci } from '../dati.js';
import { euro, esc, dataIt, oggi, listinoSede, vociSedeTutte, sedeAttive, CONSEGNA, consegnaDi, consegneCoerenti, CATEGORIE_SOCIO, categoriaDi, nomeCompleto, chiaveSocio, annoTessera, tesseramentiEsercizio, quoteCentrale, righePiattaforma, categoriaTesto, pulitoNome } from '../modello.js';
import { leggiFoglio } from '../foglio.js';

let scelta = { esercizio: 0, anno: 0 };
let q = '';
let filtro = '';
let aperto = '';
let inProva = null;

export default {
  id: 'soci',
  titolo: 'Soci e quote',
  disegna(el, ctx) { disegna(el, ctx); }
};

const MESI_LUNGHI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const MESI_BREVI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const pl = (n, uno, piu) => `${n} ${n === 1 ? uno : piu}`;
const INIZIALI = ['G', 'F', 'M', 'A', 'M', 'G', 'L', 'A', 'S', 'O', 'N', 'D'];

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

function elencoSoci(db, listino, a, fino) {
  const voce = Object.fromEntries(listino.map(v => [v.id, v]));
  const diQuota = r => (voce[r.voce] ? voce[r.voce].categoria : r.categoria) === 'quote';
  const per = new Map();
  for (const r of sedeAttive(db)) {
    if (annoTessera(r.data) !== a || (fino && String(r.data).slice(0, 10) > fino)) continue;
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
  const N = Number(ctx.anno), T = tesseramentiEsercizio(N), inCorso = annoTessera(oggi());
  if (scelta.esercizio !== N || !T.some(t => t.anno === scelta.anno)) scelta = { esercizio: N, anno: N };
  const anno = scelta.anno, parziale = anno !== N;
  const fine = `${N}-12-31`;
  const listino = listinoSede(db, anno);
  const voce = { ...tutte, ...Object.fromEntries(listino.map(v => [v.id, v])) };
  const Q = quoteCentrale(db, anno);
  const soci = elencoSoci(db, Object.values(voce), anno, parziale ? fine : '');
  const P = (db.piattaforma || []).filter(r => Number(r.anno) === anno);
  const conPt = P.length > 0;
  const entroFine = r => [r.dataRegistrazione, r.dataPagamento].some(d => d && String(d).slice(0, 10) <= fine);
  const Pvisti = parziale ? P.filter(entroFine) : P;
  const prima = parziale ? 0 : soci.filter(s => s.data < `${N}-01-01`).length;
  const sigla = parziale ? `tess. ${anno} · nov – dic` : `tess. ${anno}`;
  const perChiave = new Map();
  P.forEach(r => { const k = chiaveSocio(r); perChiave.set(k, [...(perChiave.get(k) || []), r]); });
  const usate = new Set();
  for (const s of soci) {
    let trovati = perChiave.get(s.chiave) || [];
    if (!trovati.length && !s.cognome) { const n = pulitoNome(s.nome); trovati = P.filter(r => pulitoNome(r.nome + r.cognome) === n || pulitoNome(r.cognome + r.nome) === n); }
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
  const soloPt = Pvisti.filter(r => !usate.has(r.id)).sort((a, b) => `${a.cognome} ${a.nome}`.localeCompare(`${b.cognome} ${b.nome}`));
  const mancanti = conPt ? soci.filter(s => !s.pt).length : 0;
  const discordi = soci.filter(s => s.problemi && s.problemi.length).length;
  const caricato = P.reduce((u, r) => r.caricatoIl > u ? r.caricatoIl : u, '');
  const perUuid = Object.fromEntries(P.filter(r => r.uuid).map(r => [r.uuid, r]));
  const bello = t => String(t || '').toLowerCase().replace(/(^|[\s'-])\p{L}/gu, x => x.toUpperCase());
  const chiPt = r => esc(bello(`${r.cognome} ${r.nome}`));
  const perCat = Object.fromEntries(CATEGORIE_SOCIO.map(c => [c.id, 0]));
  soci.forEach(s => { if (s.categoria) perCat[s.categoria]++; });
  const daDare = k => soci.filter(s => s.consegna[k] === 'no').length;
  let dovuto = 0, senzaQuota = 0;
  soci.forEach(s => s.righe.forEach(r => {
    if (!voce[r.voce] || voce[r.voce].categoria !== 'quote' || consegnaDi(voce[r.voce]) === 'tessera') return;
    if (Q[r.voce] === undefined) senzaQuota++; else dovuto += Number(Q[r.voce]) || 0;
  }));
  dovuto = Math.round(dovuto * 100) / 100;
  if (filtro === 'pt' && !conPt) filtro = '';
  const famiglia = r => {
    if (!r) return '';
    const capo = r.capoNucleo && r.capoNucleo !== r.uuid ? perUuid[r.capoNucleo] : null;
    const membri = r.uuid ? P.filter(x => x.uuid && x.capoNucleo === r.uuid && x.uuid !== r.uuid) : [];
    return [capo ? `Familiare di ${chiPt(capo)}` : '', membri.length ? `Familiari: ${membri.map(chiPt).join(', ')}` : ''].filter(Boolean).join(' · ');
  };
  const infoPt = r => `In piattaforma: ${esc(r.categoria.toLowerCase() || 'categoria non indicata')}${r.dataRegistrazione ? `, inserito il ${dataIt(r.dataRegistrazione)}` : ''}${r.dataPagamento ? `, pagamento del ${dataIt(r.dataPagamento)}` : ''}${r.idCai ? ` · ID ${esc(r.idCai)}` : ''}.`;
  const segno = s => !conPt ? '' : s.pt ? `<span class="so-pt si" title="In piattaforma">✓</span>` : `<span class="so-pt no" title="Non ancora in piattaforma">✗</span>`;
  const nomeCat = id => (CATEGORIE_SOCIO.find(c => c.id === id) || {}).nome || 'Categoria da indicare';
  const pill = (s, k) => s.consegna[k] === 'si' ? `<span class="pillola ok">${CONSEGNA[k].breve} consegnat${k === 'tessera' ? 'a' : 'o'}</span>`
    : s.consegna[k] === 'no' ? `<span class="pillola no">${CONSEGNA[k].breve} da consegnare</span>`
    : s.consegna[k] === '' ? `<span class="pillola">${CONSEGNA[k].breve}: non indicato</span>` : '';
  const assicurazioni = s => s.righe.filter(r => /assicuraz|massimal/i.test(r.descrizione));
  const dettaglio = s => `<div class="so-dett">
      <table class="tab-dati">
        <tr><th>Data</th><th>Cosa</th><th class="num">Importo</th><th>Pagamento</th></tr>
        ${s.righe.map(r => `<tr><td>${dataIt(r.data)}</td><td>${esc(r.descrizione)}${r.nota ? `<br><small class="muto">${esc(r.nota)}</small>` : ''}</td><td class="num">${euro(Number(r.importo) || 0)}</td><td>${esc(r.metodo)}</td></tr>`).join('')}
        ${s.quota !== s.totale ? `<tr><td colspan="2">Quote associative</td><td class="num">${euro(s.quota)}</td><td></td></tr>` : ''}
        <tr><td colspan="2"><b>${s.quota !== s.totale ? 'Totale pagato in sede' : 'Totale pagato (tutto quote)'}</b></td><td class="num"><b>${euro(s.totale)}</b></td><td></td></tr>
      </table>
      ${s.omonimi ? '<p class="warn-testo" style="margin:10px 0 0">Possibili omonimi: con questo nome ci sono più rinnovi o categorie diverse nello stesso anno. Controlla se sono persone diverse e, se sì, distinguile in Serata in sede (Modifica).</p>' : ''}
      ${conPt ? `<p class="${s.pt ? 'muto' : 'warn-testo'}" style="margin:10px 0 0">${s.pt ? infoPt(s.pt) : 'Non ancora inserito nella piattaforma CAI.'}${s.problemi.length ? `<br><span class="warn-testo">Da controllare: ${s.problemi.map(esc).join('; ')}.</span>` : ''}${famiglia(s.pt) ? `<br>${famiglia(s.pt)}` : ''}</p>` : ''}
      <p class="muto" style="margin:10px 0">Assicurazioni attivate: ${assicurazioni(s).length ? assicurazioni(s).map(r => esc(r.descrizione)).join(', ') : 'nessuna oltre a quella base'}.
        ${s.cognome ? '' : '<br><span class="warn-testo">Nome e cognome sono scritti insieme: separali in Serata in sede (Modifica) per il controllo con la piattaforma.</span>'}</p>
      <div class="so-cons">${Object.keys(s.consegna).map(k => `<div class="campo"><span>${CONSEGNA[k].titolo}</span>
        <div class="seg sino" role="group" aria-label="${CONSEGNA[k].titolo}">${[['si', 'Sì'], ['no', 'No']].map(([val, t]) => `<button type="button" data-cons="${k}" data-val="${val}" data-socio="${esc(s.chiave)}" aria-pressed="${s.consegna[k] === val}"${k === 'bollino' && val === 'si' && s.consegna.tessera === 'no' ? ' disabled' : ''}>${t}</button>`).join('')}</div>
        ${k === 'bollino' && s.consegna.tessera === 'no' ? '<small class="muto">Senza tessera non si consegna il bollino.</small>' : ''}
      </div>`).join('')}</div>
    </div>`;

  const lista = () => {
    const testo = q.trim().toLowerCase();
    const cerca = s => !testo || nomeCompleto(s).toLowerCase().includes(testo) || `${s.cognome} ${s.nome}`.toLowerCase().includes(testo);
    const visibili = soci.filter(s => cerca(s) && (!filtro || (filtro === 'cons' ? Object.values(s.consegna).includes('no') : !s.pt || s.problemi.length)));
    const arancioni = !filtro || filtro === 'pt' ? soloPt.filter(cerca) : [];
    return visibili.length || arancioni.length ? `<div class="so-elenco">${visibili.map(s => `<div class="so-blocco${s.chiave === aperto ? ' aperto' : ''}">
        <button type="button" class="so-riga${conPt ? ' con-pt' : ''}" data-apri="${esc(s.chiave)}" aria-expanded="${s.chiave === aperto}">
          ${segno(s)}<span class="so-chi"><b>${esc(s.cognome ? `${s.cognome} ${s.nome}` : s.nome)}</b><small><span class="cat-${s.categoria || 'nessuna'}">${nomeCat(s.categoria)}</span> · ${s.nuovo ? 'nuova iscrizione' : 'rinnovo'} del ${dataIt(s.data)}</small></span>
          <span class="so-stato">${s.problemi && s.problemi.length ? '<span class="pillola warn">da controllare</span>' : ''}${s.omonimi ? '<span class="pillola warn">possibili omonimi</span>' : ''}${Object.keys(s.consegna).map(k => pill(s, k)).join('')}</span>
        </button>
        ${s.chiave === aperto ? dettaglio(s) : ''}
      </div>`).join('')}${arancioni.map(r => `<div class="so-blocco arancio${'pt:' + r.id === aperto ? ' aperto' : ''}">
        <button type="button" class="so-riga con-pt" data-apri="${esc('pt:' + r.id)}" aria-expanded="${'pt:' + r.id === aperto}">
          <span class="so-pt pt" title="Solo in piattaforma">!</span><span class="so-chi"><b>${chiPt(r)}</b><small><span class="cat-${categoriaTesto(r.categoria) || 'nessuna'}">${esc(bello(r.categoria) || 'Categoria non indicata')}</span> · in piattaforma dal ${r.dataRegistrazione ? dataIt(r.dataRegistrazione) : '–'}</small></span>
          <span class="so-stato"><span class="pillola warn">non registrato qui</span></span>
        </button>
        ${'pt:' + r.id === aperto ? `<div class="so-dett"><p class="muto" style="margin:4px 0">${infoPt(r)}${famiglia(r) ? `<br>${famiglia(r)}` : ''}</p>
          <p class="warn-testo" style="margin:4px 0 0">È nella piattaforma CAI ma non risulta nessun pagamento registrato nel gestionale. Se ha pagato in sede, registralo in Serata in sede alla data giusta (con nome e cognome uguali alla piattaforma); se ha pagato con bonifico lo collegheremo dalla Banca.</p></div>` : ''}
      </div>`).join('')}</div>`
      : `<div class="vuoto">${soci.length || soloPt.length ? 'Nessun socio con questi filtri.' : `${parziale ? `Nessun rinnovo o nuova iscrizione per il tesseramento ${anno} registrato a novembre o dicembre ${N}.` : `Nessun rinnovo o nuova iscrizione registrato per il tesseramento ${anno}.`} I soci compaiono qui quando li registri in Serata in sede.`}</div>`;
  };

  const segmento = (t, i) => `<button type="button" class="qc-seg qc-s${i + 1}" data-tess="${t.anno}" aria-pressed="${t.anno === anno}" style="grid-column:${t.da} / ${t.a + 1}" aria-label="${i ? `Tesseramento ${t.anno}, solo novembre e dicembre ${N}` : `Tesseramento ${t.anno}, tutto l'anno`}${t.anno === inCorso ? ', in corso' : ''}">
      <span>${i ? `<b>${t.anno}</b> · ${MESI_BREVI[t.da - 1]} – ${MESI_BREVI[t.a - 1]}` : `<b>Tesseramento ${t.anno}</b> · ${MESI_LUNGHI[t.da - 1]} – ${MESI_LUNGHI[t.a - 1]}`}</span>${t.anno === inCorso ? '<span class="qc-corso">in corso</span>' : ''}</button>`;
  const spiegaTess = parziale
    ? `<b>Solo una parte del tesseramento ${anno}</b>: le iscrizioni e i rinnovi fatti a novembre e dicembre ${N}, che stanno nel bilancio dell'esercizio ${N}. Questi numeri sono separati da quelli del tesseramento ${N} e non si sommano. Per vedere tutti i tesserati ${anno} scegli in alto l'esercizio ${anno}.`
    : `<b>Tutto il tesseramento ${anno}</b>: iscrizioni e rinnovi dal 1° novembre ${anno - 1} al 31 ottobre ${anno}. ${prima ? `<b>${prima} ${prima === 1 ? 'socio ha' : 'soci hanno'} pagato a novembre o dicembre ${anno - 1}</b>: ai fini pratici ${prima === 1 ? 'è tesserato' : 'sono tesserati'} ${anno}, ma nel bilancio ${prima === 1 ? 'sta' : 'stanno'} nell'esercizio ${anno - 1}.` : `Chi paga a novembre o dicembre ${anno - 1} sta nel bilancio dell'esercizio ${anno - 1}: per ora non ce n'è nessuno.`}`;

  el.innerHTML = `<div class="qc griglia" style="gap:16px">
    <div>
      <p class="qc-frase">Esercizio ${N}: chi rinnova a novembre e dicembre è già nel tesseramento ${N + 1}.</p>
      <div class="qc-barra" role="group" aria-label="Scegli il tesseramento da vedere" style="margin-bottom:0">
        ${T.map(segmento).join('')}
        ${INIZIALI.map(m => `<span class="qc-mese" aria-hidden="true">${m}</span>`).join('')}
      </div>
    </div>
    <div class="spiega">${spiegaTess}</div>
    <div class="filtri" style="margin:0">
      <input type="search" id="soQ" placeholder="Cerca nome o cognome…" value="${esc(q)}" aria-label="Cerca socio">
      <div class="seg" role="group" aria-label="Filtro"><button type="button" data-filtro="" aria-pressed="${!filtro}">Tutti</button><button type="button" data-filtro="cons" aria-pressed="${filtro === 'cons'}">Da consegnare</button>${conPt ? `<button type="button" data-filtro="pt" aria-pressed="${filtro === 'pt'}">Da controllare</button>` : ''}</div>
      <label class="b b-pri so-carica">Carica file della piattaforma<input type="file" id="soFile" accept=".xls,.xlsx,.csv,.txt,.htm,.html" hidden></label>
    </div>
    ${inProva ? `<div class="spiega warn"><b>Sei in simulazione: carica solo il file di simulazione, non quello vero (i nomi resterebbero in questo browser).</b>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button type="button" class="b b-pri" id="soProvaSi">Carica comunque «${esc(inProva.name)}»</button><button type="button" class="b" id="soProvaNo">Annulla</button></div></div>` : ''}
    ${conPt ? `<div class="spiega${mancanti || soloPt.length || discordi ? ' warn' : ''}">Piattaforma CAI: file caricato il ${dataIt(caricato.slice(0, 10))} con ${pl(P.length, 'socio', 'soci')} ${anno}${parziale ? ` (tutto l'anno). Qui confronto solo ${Pvisti.length === 1 ? 'quello inserito o pagato' : `i ${Pvisti.length} inseriti o pagati`} in piattaforma entro il 31 dicembre ${N}: chi è senza data o le ha dal 1° gennaio ${anno} non compare tra i «solo in piattaforma».` : '.'}
      ${soci.length - mancanti} su ${pl(soci.length, 'registrato', 'registrati')} ${soci.length - mancanti === 1 ? 'è' : 'sono'} in piattaforma${mancanti ? `, <b>${mancanti} non ancora</b>` : ''}.${soloPt.length ? ` <b>${soloPt.length} ${soloPt.length === 1 ? 'è' : 'sono'} in piattaforma ma non ${soloPt.length === 1 ? 'è registrato' : 'sono registrati'} qui</b> (righe arancioni).` : ''}${discordi ? ` <b>${discordi} con dati diversi</b> tra sede e piattaforma.` : ''}${!mancanti && !soloPt.length && !discordi ? ' Tutto corrisponde.' : ''}</div>` : `<div class="spiega">Carica il file scaricato dalla piattaforma CAI per controllare chi è già stato inserito. ${ctx.modalita === 'google' ? 'Nomi, ID CAI, categoria e date del file vengono salvati nel foglio della Sezione, che vede solo l\'account della Sezione. Codice fiscale, data di nascita e genere non vengono salvati.' : 'Nella simulazione i dati del file restano salvati in questo browser.'}</div>`}
    <div class="griglia g4">
      <div class="carta cifra"><span class="et">Soci · ${sigla}</span><span class="val num">${soci.length}</span><span class="nota">${pl(soci.filter(s => s.nuovo).length, 'nuova iscrizione', 'nuove iscrizioni')}${prima ? ` · ${prima} di nov – dic ${anno - 1}` : ''}</span></div>
      <div class="carta cifra"><span class="et">Per categoria · ${sigla}</span><span class="so-cat-tot">${CATEGORIE_SOCIO.filter(c => c.id !== 'juniores' || perCat.juniores).map(c => `<span class="cat-${c.id}">${perCat[c.id]} ${perCat[c.id] === 1 ? c.nome.toLowerCase() : c.plurale}</span>`).join('')}</span></div>
      <div class="carta cifra"><span class="et">Da consegnare · ${sigla}</span><span class="val num ${daDare('bollino') + daDare('tessera') ? 'u' : 'e'}">${daDare('bollino') + daDare('tessera')}</span><span class="nota">${pl(daDare('bollino'), 'bollino', 'bollini')} · ${pl(daDare('tessera'), 'tessera', 'tessere')}</span></div>
      <div class="carta cifra"><span class="et">Alla Sede centrale · ${sigla}</span><span class="val num">${euro(dovuto)}</span><span class="nota">${senzaQuota ? `${pl(senzaQuota, 'voce', 'voci')} senza quota: compila Amministrazione › Quote e listino` : 'calcolato da Amministrazione › Quote e listino'}</span></div>
    </div>
    <div class="carta" style="padding:4px 0" id="soLista">${lista()}</div>
    <p class="muto" style="margin:0">Il tesseramento di un anno comprende le iscrizioni e i rinnovi fatti dal 1° novembre dell'anno prima: per i soci contano nel tesseramento, nel bilancio restano nell'esercizio in cui sono stati pagati. Le quote pagate con bonifico in banca arriveranno in un prossimo passo.</p>
  </div>`;

  const scatola = el.querySelector('#soLista');
  const collega = () => {
    scatola.querySelectorAll('[data-apri]').forEach(b => b.onclick = () => { aperto = aperto === b.dataset.apri ? '' : b.dataset.apri; disegna(el, ctx); });
    scatola.querySelectorAll('[data-cons]').forEach(b => b.onclick = () => {
      const s = soci.find(x => x.chiave === b.dataset.socio), k = b.dataset.cons, val = b.dataset.val;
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
      const righe = righePiattaforma(anniGiusti(await leggiFoglio(f)), anno);
      if (!righe) { ctx.avviso('Nel file non trovo le colonne COGNOME e NOME: è il file scaricato dalla piattaforma?'); return; }
      if (!righe.length) { ctx.avviso('Il file non contiene soci.'); return; }
      const ora = new Date().toISOString();
      const anniFile = [...new Set(righe.map(r => r.anno))];
      const tenute = (db.piattaforma || []).filter(r => !anniFile.includes(String(r.anno)));
      sostituisci('piattaforma', [...tenute, ...righe.map(r => ({ ...r, caricatoIl: ora }))], ctx.utente.nome, `File piattaforma "${f.name}": ${pl(righe.length, 'socio', 'soci')} ${anniFile.join(', ')}`);
      const nf = anniFile.map(Number).filter(Boolean).sort((a, b) => a - b);
      const qui = nf.filter(a => T.some(t => t.anno === a)), fuori = nf.filter(a => !qui.includes(a));
      if (qui.length && !qui.includes(anno)) scelta = { esercizio: N, anno: qui[qui.length - 1] };
      filtro = ''; aperto = '';
      const dove = [
        fuori.length ? `Per vedere ${fuori.length === 1 ? 'il tesseramento' : 'i tesseramenti'} ${fuori.join(' e ')} scegli in alto l'esercizio ${fuori.join(' o ')}.` : '',
        qui.includes(N + 1) && scelta.anno === N + 1 ? `Qui vedi solo novembre e dicembre ${N}: per il tesseramento ${N + 1} completo scegli in alto l'esercizio ${N + 1}.` : ''
      ].filter(Boolean).join(' ');
      ctx.avviso(`${righe.length === 1 ? 'Caricato' : 'Caricati'} ${pl(righe.length, 'socio', 'soci')} ${anniFile.join(', ')} dalla piattaforma.${dove ? ' ' + dove : ''}`);
      disegna(el, ctx);
    } catch (err) {
      ctx.avviso('Non riesco a leggere il file: ' + err.message);
    }
  };

  el.querySelectorAll('[data-tess]').forEach(b => b.onclick = () => { const a = Number(b.dataset.tess); if (a === anno) return; scelta = { esercizio: N, anno: a }; aperto = ''; disegna(el, ctx); });
  el.querySelector('#soQ').oninput = e => { q = e.target.value; scatola.innerHTML = lista(); collega(); };
  el.querySelectorAll('[data-filtro]').forEach(b => b.onclick = () => { filtro = b.dataset.filtro; disegna(el, ctx); });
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
