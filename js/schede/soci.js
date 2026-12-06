import { salva } from '../dati.js';
import { euro, esc, dataIt, oggi, listinoSede, sedeAttive, CONSEGNA, consegnaDi, CATEGORIE_SOCIO, categoriaDi, nomeCompleto, chiaveSocio, annoTessera, quoteCentrale } from '../modello.js';

let anno = 0;
let q = '';
let filtro = '';
let aperto = '';

export default {
  id: 'soci',
  titolo: 'Soci e quote',
  disegna(el, ctx) { disegna(el, ctx); }
};

function elencoSoci(db, listino, a) {
  const voce = Object.fromEntries(listino.map(v => [v.id, v]));
  const per = new Map();
  for (const r of sedeAttive(db)) {
    if (annoTessera(r.data) !== a) continue;
    const k = chiaveSocio(r);
    const s = per.get(k) || { chiave: k, nome: r.nome || '', cognome: r.cognome || '', righe: [] };
    s.righe.push(r);
    per.set(k, s);
  }
  const out = [];
  for (const s of per.values()) {
    const quote = s.righe.filter(r => voce[r.voce] && (categoriaDi(voce[r.voce]) || consegnaDi(voce[r.voce])));
    if (!quote.length) continue;
    s.righe.sort((a, b) => a.data.localeCompare(b.data));
    const c = quote.map(r => categoriaDi(voce[r.voce])).find(Boolean) || '';
    s.categoria = c;
    s.nuovo = quote.some(r => consegnaDi(voce[r.voce]) === 'tessera');
    s.data = quote[0].data;
    s.totale = Math.round(s.righe.reduce((t, r) => t + (Number(r.importo) || 0), 0) * 100) / 100;
    s.consegna = {};
    for (const k of Object.keys(CONSEGNA)) {
      const rr = s.righe.filter(r => voce[r.voce] && consegnaDi(voce[r.voce]) === k);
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
  const listino = listinoSede(db);
  const voce = Object.fromEntries(listino.map(v => [v.id, v]));
  const Q = quoteCentrale(db);
  const anni = new Set([annoTessera(oggi())]);
  sedeAttive(db).forEach(r => { if (voce[r.voce] && (categoriaDi(voce[r.voce]) || consegnaDi(voce[r.voce]))) anni.add(annoTessera(r.data)); });
  const elencoAnni = [...anni].sort((a, b) => b - a);
  if (!anni.has(anno)) anno = annoTessera(oggi());
  const soci = elencoSoci(db, listino, anno);
  const perCat = Object.fromEntries(CATEGORIE_SOCIO.map(c => [c.id, 0]));
  soci.forEach(s => { if (s.categoria) perCat[s.categoria]++; });
  const daDare = k => soci.filter(s => s.consegna[k] === 'no').length;
  let dovuto = 0, senzaQuota = 0;
  soci.forEach(s => s.righe.forEach(r => {
    if (!voce[r.voce] || voce[r.voce].categoria !== 'quote') return;
    if (Q[r.voce] === undefined) senzaQuota++; else dovuto += Number(Q[r.voce]) || 0;
  }));
  dovuto = Math.round(dovuto * 100) / 100;
  const testo = q.trim().toLowerCase();
  const visibili = soci.filter(s => (!testo || nomeCompleto(s).toLowerCase().includes(testo) || `${s.cognome} ${s.nome}`.toLowerCase().includes(testo))
    && (!filtro || Object.values(s.consegna).includes('no')));
  const nomeCat = id => (CATEGORIE_SOCIO.find(c => c.id === id) || {}).nome || 'Categoria da indicare';
  const pill = (s, k) => s.consegna[k] === 'si' ? `<span class="pillola ok">${CONSEGNA[k].breve} consegnat${k === 'tessera' ? 'a' : 'o'}</span>`
    : s.consegna[k] === 'no' ? `<span class="pillola no">${CONSEGNA[k].breve} da consegnare</span>`
    : s.consegna[k] === '' ? `<span class="pillola">${CONSEGNA[k].breve}: non indicato</span>` : '';
  const assicurazioni = s => s.righe.filter(r => /assicuraz|massimal/i.test(r.descrizione));
  const dettaglio = s => `<div class="so-dett">
      <table class="tab-dati">
        <tr><th>Data</th><th>Cosa</th><th class="num">Importo</th><th>Pagamento</th></tr>
        ${s.righe.map(r => `<tr><td>${dataIt(r.data)}</td><td>${esc(r.descrizione)}${r.nota ? `<br><small class="muto">${esc(r.nota)}</small>` : ''}</td><td class="num">${euro(Number(r.importo) || 0)}</td><td>${esc(r.metodo)}</td></tr>`).join('')}
        <tr><td colspan="2"><b>Totale pagato</b></td><td class="num"><b>${euro(s.totale)}</b></td><td></td></tr>
      </table>
      <p class="muto" style="margin:10px 0">Assicurazioni attivate: ${assicurazioni(s).length ? assicurazioni(s).map(r => esc(r.descrizione)).join(', ') : 'nessuna oltre a quella base'}.
        ${s.cognome ? '' : '<br><span class="warn-testo">Nome e cognome sono scritti insieme: separali in Serata in sede (Modifica) per il controllo con la piattaforma.</span>'}</p>
      <div class="so-cons">${Object.keys(s.consegna).map(k => `<div class="campo"><span>${CONSEGNA[k].titolo}</span>
        <div class="seg sino" role="group" aria-label="${CONSEGNA[k].titolo}">${[['si', 'Sì'], ['no', 'No']].map(([val, t]) => `<button type="button" data-cons="${k}" data-val="${val}" data-socio="${esc(s.chiave)}" aria-pressed="${s.consegna[k] === val}">${t}</button>`).join('')}</div>
      </div>`).join('')}</div>
    </div>`;

  el.innerHTML = `<div class="griglia" style="gap:16px">
    <div class="filtri" style="margin:0">
      <label class="muto" for="soAnno">Tesseramento</label>
      <select id="soAnno">${elencoAnni.map(a => `<option value="${a}"${a === anno ? ' selected' : ''}>${a}</option>`).join('')}</select>
      <input type="search" id="soQ" placeholder="Cerca nome o cognome…" value="${esc(q)}" aria-label="Cerca socio">
      <div class="seg" role="group" aria-label="Filtro"><button type="button" data-filtro="" aria-pressed="${!filtro}">Tutti</button><button type="button" data-filtro="cons" aria-pressed="${filtro === 'cons'}">Da consegnare</button></div>
    </div>
    <div class="griglia g4">
      <div class="carta cifra"><span class="et">Soci ${anno}</span><span class="val num">${soci.length}</span><span class="nota">${soci.filter(s => s.nuovo).length} nuove iscrizioni</span></div>
      <div class="carta cifra"><span class="et">Per categoria</span><span class="so-cat-tot">${CATEGORIE_SOCIO.filter(c => c.id !== 'juniores' || perCat.juniores).map(c => `<span class="cat-${c.id}">${perCat[c.id]} ${perCat[c.id] === 1 ? c.nome.toLowerCase() : c.plurale}</span>`).join('')}</span></div>
      <div class="carta cifra"><span class="et">Da consegnare</span><span class="val num ${daDare('bollino') + daDare('tessera') ? 'u' : 'e'}">${daDare('bollino') + daDare('tessera')}</span><span class="nota">${daDare('bollino')} bollini · ${daDare('tessera')} tessere</span></div>
      <div class="carta cifra"><span class="et">Alla Sede centrale</span><span class="val num">${euro(dovuto)}</span><span class="nota">${senzaQuota ? `${senzaQuota} voci senza quota: compila Amministrazione › Quote Sede centrale` : 'calcolato dalle Quote Sede centrale'}</span></div>
    </div>
    <div class="carta" style="padding:4px 0">
      ${visibili.length ? `<div class="so-elenco">${visibili.map(s => `<div class="so-blocco${s.chiave === aperto ? ' aperto' : ''}">
        <button type="button" class="so-riga" data-apri="${esc(s.chiave)}" aria-expanded="${s.chiave === aperto}">
          <span class="so-chi"><b>${esc(s.cognome ? `${s.cognome} ${s.nome}` : s.nome)}</b><small><span class="cat-${s.categoria || 'nessuna'}">${nomeCat(s.categoria)}</span> · ${s.nuovo ? 'nuova iscrizione' : 'rinnovo'} del ${dataIt(s.data)}</small></span>
          <span class="so-stato">${Object.keys(s.consegna).map(k => pill(s, k)).join('')}</span>
        </button>
        ${s.chiave === aperto ? dettaglio(s) : ''}
      </div>`).join('')}</div>`
      : `<div class="vuoto">${soci.length ? 'Nessun socio con questi filtri.' : `Nessun rinnovo o nuova iscrizione registrato per il ${anno}. I soci compaiono qui quando li registri in Serata in sede.`}</div>`}
    </div>
    <p class="muto" style="margin:0">Il tesseramento di un anno comprende i rinnovi fatti da novembre dell'anno prima. Le quote pagate con bonifico in banca e il controllo con la piattaforma CAI arriveranno nei prossimi passi.</p>
  </div>`;

  el.querySelector('#soAnno').onchange = e => { anno = Number(e.target.value); aperto = ''; disegna(el, ctx); };
  const cerca = el.querySelector('#soQ');
  cerca.oninput = () => { q = cerca.value; const pos = cerca.selectionStart; disegna(el, ctx); const c = el.querySelector('#soQ'); c.focus(); c.setSelectionRange(pos, pos); };
  el.querySelectorAll('[data-filtro]').forEach(b => b.onclick = () => { filtro = b.dataset.filtro; disegna(el, ctx); });
  el.querySelectorAll('[data-apri]').forEach(b => b.onclick = () => { aperto = aperto === b.dataset.apri ? '' : b.dataset.apri; disegna(el, ctx); });
  el.querySelectorAll('[data-cons]').forEach(b => b.onclick = () => {
    const s = soci.find(x => x.chiave === b.dataset.socio), k = b.dataset.cons, val = b.dataset.val;
    const chi = ctx.utente.nome, ora = new Date().toISOString();
    for (const r of s.righe) {
      if (!voce[r.voce] || consegnaDi(voce[r.voce]) !== k || r.consegnato === val) continue;
      salva('sede', { ...r, consegnato: val, modificatoDa: chi, modificatoIl: ora }, chi, `${nomeCompleto(r)}: ${CONSEGNA[k].breve} ${val === 'si' ? 'consegnato' : 'da consegnare'}`);
    }
    ctx.avviso(`${nomeCompleto(s)}: ${CONSEGNA[k].breve} ${val === 'si' ? (k === 'tessera' ? 'consegnata' : 'consegnato') : 'da consegnare'}.`);
    disegna(el, ctx);
  });
}
