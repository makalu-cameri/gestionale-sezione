import { salva, elimina } from '../dati.js';
import { attivi, saldi, euro, esc, dataIt, leggiImporto, nuovoId } from '../modello.js';
import { inArrivo } from './banca.js';

const BANCONOTE = [10000, 5000, 2000, 1000, 500];
const MONETE = [200, 100, 50, 20, 10, 5, 2, 1];
const TAGLI = [...BANCONOTE, ...MONETE];
let scelta = '';
let attesa = [];

const r2 = n => Math.round(n * 100) / 100;
const zero = d => Math.abs(d) < 0.005;
const giorno = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const nomeTaglio = c => c >= 100 ? `${c / 100} €` : `${(c / 100).toFixed(2).replace('.', ',')} €`;
const chiave = c => String(c / 100);
const conSegno = v => zero(v) ? euro(0) : (v > 0 ? '+' : '−') + euro(Math.abs(v));
const palestra = c => c.id === 'cassa_pal' || /palestra/i.test(c.nome || '');
const attesoAl = (db, data, id) => r2((saldi(db, data)[id] || 0) + attesa.filter(x => x.conto === id && x.data <= data).reduce((t, x) => t + x.c, 0) / 100);
const diffOra = (db, c) => r2(Number(c.contato) - attesoAl(db, c.data, c.conto));
const movimentoVivo = (db, c) => c.movimento ? db.movimenti.find(m => m.id === c.movimento && !m.eliminato) : null;
const PILLOLA = { ok: 'ok', no: 'no', piu: 'warn' };
const SPOSTA = 'cnt-sposta-';
const spostamento = m => m.tipo === 'G' && String(m.id).startsWith(SPOSTA);
const nomeDi = (db, id) => (db.conti.find(c => c.id === id) || {}).nome || id || '?';
const ultimaConta = (db, id) => (db.conte || []).filter(c => !c.eliminato && c.conto === id)
  .sort((a, b) => String(b.data).localeCompare(String(a.data)) || String(b.inseritoIl).localeCompare(String(a.inseritoIl)))[0];

function conteToccate(db, dopo, ids) {
  return [...new Set(ids)].filter(Boolean).map(id => {
    const c = ultimaConta(db, id);
    if (!c) return '';
    const prima = r2(Number(c.contato) - attesoAl(db, c.data, id)), poi = r2(Number(c.contato) - attesoAl(dopo, c.data, id));
    if (zero(poi - prima)) return '';
    const n = `Conta del ${dataIt(c.data)} (${esc(nomeDi(db, id))})`;
    return zero(prima) ? `${n}: non tornerà più.` : zero(poi) ? `${n}: tornerà.` : `${n}: ${esito(poi).testo.toLowerCase()}.`;
  }).filter(Boolean);
}

function effetto(m, id) {
  const imp = Number(m.importo) || 0;
  if (m.tipo === 'E' && m.conto === id) return imp;
  if (m.tipo === 'U' && m.conto === id) return -imp;
  if (m.tipo === 'G') return (m.contoDest === id ? imp : 0) - (m.conto === id ? imp : 0);
  return 0;
}

function esito(d) {
  if (zero(d)) return { testo: 'Torna', frase: 'La cassa torna: i contanti sono proprio quelli del gestionale.', classe: 'ok', col: 'e' };
  if (d < 0) return { testo: `Mancano ${euro(-d)}`, frase: `Mancano ${euro(-d)}: in cassa ci sono meno contanti di quelli che risultano nel gestionale.`, classe: 'no', col: 'u' };
  return { testo: `Ci sono ${euro(d)} in più`, frase: `Ci sono ${euro(d)} in più: in cassa ci sono più contanti di quelli che risultano nel gestionale.`, classe: 'piu', col: 'warn-testo' };
}

export default {
  id: 'cassa',
  titolo: 'Cassa',
  disegna(el, ctx, azioni) {
    const { db, anno } = ctx;
    attesa = inArrivo(db);
    let daAprire = null;
    if (ctx.filtro) {
      daAprire = ctx.filtro.sposta ? db.movimenti.find(m => m.id === ctx.filtro.sposta && !m.eliminato && spostamento(m)) || null : null;
      if (ctx.filtro.conto) scelta = ctx.filtro.conto; else if (daAprire) scelta = daAprire.conto;
      ctx.filtro = null;
    }
    const casse = db.conti.filter(c => c.tipo === 'cassa');
    if (!casse.length) {
      azioni.innerHTML = '';
      el.innerHTML = '<div class="carta vuoto">Tra i conti non c\'è nessuna cassa contanti. Aggiungila in <b>Amministrazione</b>, poi torna qui per contarla.</div>';
      return;
    }
    const cassa = casse.find(c => c.id === scelta) || casse[0];
    scelta = cassa.id;
    azioni.innerHTML = `${casse.length > 1 ? '<button class="b" id="caSposta" type="button">Sposta contanti</button>' : ''}<button class="b b-pri" id="caNuova" type="button">+ Nuova conta</button>`;
    azioni.querySelector('#caNuova').onclick = () => nuova(ctx, cassa);
    if (casse.length > 1) azioni.querySelector('#caSposta').onclick = () => sposta(ctx, null, cassa.id);

    const oggiIso = giorno();
    const nomi = Object.fromEntries(db.conti.map(c => [c.id, c.nome]));
    const cat = Object.fromEntries(db.categorie.map(c => [c.id, c.nome]));
    const saldoOggi = attesoAl(db, oggiIso, cassa.id);
    const conte = (db.conte || []).filter(c => !c.eliminato && c.conto === cassa.id)
      .sort((a, b) => String(b.data).localeCompare(String(a.data)) || String(b.inseritoIl).localeCompare(String(a.inseritoIl)));
    const ultima = conte[0];
    const movCassa = [...attivi(db).map(m => ({ m, v: r2(effetto(m, cassa.id)) })),
      ...attesa.filter(x => x.conto === cassa.id).map(x => ({ m: { id: '', tipo: 'G', data: x.data, descrizione: x.c < 0 ? 'Contanti portati in banca' : 'Contanti presi dalla banca' }, v: x.c / 100, attesa: true }))].filter(x => x.v !== 0);
    const dopoUltima = ultima ? movCassa.filter(x => x.m.data > ultima.data && x.m.data <= oggiIso).length : 0;
    const dUltima = ultima ? diffOra(db, ultima) : 0;
    const daCercare = ultima && !zero(dUltima);
    const base = daCercare ? conte.find(c => c !== ultima && zero(diffOra(db, c))) : ultima;
    const fineAnno = `${anno}-12-31`;
    const da = base ? base.data : `${Number(daCercare ? ultima.data.slice(0, 4) : anno) - 1}-12-31`;
    const a = daCercare ? ultima.data : ultima ? oggiIso : (oggiIso < fineAnno ? oggiIso : fineAnno);
    const elenco = movCassa.filter(x => x.m.data > da && x.m.data <= a)
      .sort((p, q) => q.m.data.localeCompare(p.m.data) || String(q.m.id).localeCompare(String(p.m.id)));
    const tot = r2(elenco.reduce((t, x) => t + x.v, 0));
    const partenza = attesoAl(db, da, cassa.id), arrivo = attesoAl(db, a, cassa.id);
    const eU = ultima ? esito(r2(Number(ultima.contato) - Number(ultima.atteso))) : null;

    const titoloAiuto = daCercare ? 'Dove cercare l\'errore' : ultima ? 'Movimenti dall\'ultima conta' : `Movimenti della cassa nel ${anno}`;
    const testoAiuto = daCercare
      ? `La conta del ${dataIt(ultima.data)} non torna (${esito(dUltima).testo.toLowerCase()}). Quasi sempre l'errore è in uno di questi movimenti, registrati ${base ? `dopo la conta del ${dataIt(base.data)}, l'ultima che tornava` : `dall'inizio del ${ultima.data.slice(0, 4)}`}: controlla importi e date, e se manca uno scontrino o un incasso.`
      : ultima ? `Entrate e uscite della cassa dopo la conta del ${dataIt(ultima.data)}, che tornava. Alla prossima conta il gestionale si aspetta ${euro(saldoOggi)}.`
      : 'Quando avrai fatto la prima conta, qui vedrai solo i movimenti successivi: così, se qualcosa non torna, sai subito dove guardare.';

    const spostati = movCassa.filter(x => spostamento(x.m) && String(x.m.data).startsWith(String(anno)))
      .sort((p, q) => q.m.data.localeCompare(p.m.data) || String(q.m.id).localeCompare(String(p.m.id)));
    const rigaSposta = ({ m, v }) => `<button type="button" class="sp-riga" data-sposta="${esc(m.id)}">
        <span class="dt num">${dataIt(m.data)}</span>
        <span class="sp-cosa"><b>${v > 0 ? `Da ${esc(nomi[m.conto] || '?')}` : `A ${esc(nomi[m.contoDest] || '?')}`}</b>${m.nota ? `<small>${esc(String(m.nota).slice(0, 80))}</small>` : ''}</span>
        <span class="sp-doc"></span>
        <span class="num ${v > 0 ? 'e' : 'u'}">${conSegno(v)}</span>
      </button>`;

    const rigaMov = ({ m, v, attesa: daConf }) => {
      const sotto = daConf ? 'Da confermare in Banca' : spostamento(m) ? `Spostamento${m.nota ? ' · ' + String(m.nota).slice(0, 80) : ''}`
        : m.tipo === 'G' ? (v > 0 ? `Giroconto da ${nomi[m.conto] || '?'}` : `Giroconto verso ${nomi[m.contoDest] || '?'}`)
        : `${m.tipo === 'E' ? 'Entrata' : 'Uscita'}${cat[m.categoria] ? ' · ' + cat[m.categoria] : ''}`;
      if (spostamento(m)) return `<button type="button" class="sp-riga" data-sposta="${esc(m.id)}">
        <span class="dt num">${dataIt(m.data)}</span>
        <span class="sp-cosa"><b>${esc(m.descrizione)}</b><small>${esc(sotto)}</small></span>
        <span class="sp-doc"></span>
        <span class="num ${v > 0 ? 'e' : 'u'}">${conSegno(v)}</span>
      </button>`;
      return `<div class="sp-riga ca-fermo">
        <span class="dt num">${dataIt(m.data)}</span>
        <span class="sp-cosa"><b>${esc(m.descrizione)}</b><small>${esc(sotto)}${m.documento ? ' · ' + esc(m.documento) : ''}</small></span>
        <span class="sp-doc">${m.tipo !== 'G' && !cat[m.categoria] ? '<span class="pillola warn">senza categoria</span>' : ''}</span>
        <span class="num ${v > 0 ? 'e' : 'u'}">${conSegno(v)}</span>
      </div>`;
    };

    el.innerHTML = `<div class="griglia" style="gap:16px">
      ${casse.length > 1 ? `<div class="seg" role="group" aria-label="Quale cassa">${casse.map(c => `<button type="button" data-cassa="${esc(c.id)}" aria-pressed="${c.id === cassa.id}">${esc(c.nome)}</button>`).join('')}</div>` : ''}
      ${palestra(cassa) ? '<div class="spiega warn">Cassa palestra: i pagamenti in contanti arrivano nel gestionale uno per uno dal sistema della palestra, appena sono registrati nella pagina Palestra. Così puoi confrontare la cassa pagamento per pagamento: se trovi contanti in più, controlla prima che tutti gli incassi siano stati registrati in Palestra.</div>' : ''}
      <div class="griglia g3">
        <div class="carta cifra"><span class="et">Nel gestionale oggi</span><span class="val num ${saldoOggi < 0 ? 'u' : ''}">${euro(saldoOggi)}</span><span class="nota">${saldoOggi < 0 ? 'sotto zero: manca qualche entrata registrata' : `${esc(cassa.nome)} al ${dataIt(oggiIso)}`}</span></div>
        ${ultima ? `<button type="button" class="carta cifra sp-carta" data-conta="${esc(ultima.id)}"><span class="et">Ultima conta</span><span class="val ${eU.col}">${eU.testo}</span><span class="nota">${dataIt(ultima.data)} · contati ${euro(Number(ultima.contato))}${movimentoVivo(db, ultima) ? ' · differenza registrata' : ''}</span></button>`
          : '<div class="carta cifra"><span class="et">Ultima conta</span><span class="val muto">Mai fatta</span><span class="nota">premi <b>Nuova conta</b> per iniziare</span></div>'}
        <div class="carta cifra"><span class="et">Movimenti dall'ultima conta</span><span class="val num">${ultima ? dopoUltima : '–'}</span><span class="nota">${ultima ? `registrati dopo il ${dataIt(ultima.data)}` : 'nessuna conta registrata'}</span></div>
      </div>
      <div class="carta" style="padding:4px 0">
        <div class="ca-testa"><h2>Conte fatte</h2></div>
        ${conte.length ? conte.map(c => {
          const contato = Number(c.contato), atteso = Number(c.atteso), d = r2(contato - atteso), e = esito(d);
          return `<button type="button" class="sp-riga" data-conta="${esc(c.id)}">
            <span class="dt num">${dataIt(c.data)}</span>
            <span class="sp-cosa"><b>Contati ${euro(contato)}</b><small>Nel gestionale ${euro(atteso)}${c.tagli ? ' · per tagli' : ''}${movimentoVivo(db, c) ? ' · differenza registrata' : ''}${c.nota ? ' · ' + esc(String(c.nota).slice(0, 80)) : ''}</small></span>
            <span class="sp-doc"><span class="pillola ${PILLOLA[e.classe]}">${e.testo}</span></span>
            <span class="num ${e.col}">${zero(d) ? '' : conSegno(d)}</span>
          </button>`;
        }).join('') : `<div class="vuoto">Nessuna conta della ${esc(cassa.nome)} per ora.</div>`}
      </div>
      <div class="carta" style="padding:4px 0">
        <div class="ca-testa"><h2>${titoloAiuto}</h2><p class="muto">${testoAiuto}</p></div>
        ${elenco.length ? elenco.map(rigaMov).join('') + `
          <div class="ca-tot"><span>Effetto totale sulla cassa</span><b class="num ${tot > 0 ? 'e' : tot < 0 ? 'u' : ''}">${conSegno(tot)}</b></div>
          <p class="muto ca-conti">${base ? `Alla conta del ${dataIt(da)}` : `Saldo al ${dataIt(da)}`}: ${euro(partenza)} · movimenti: ${conSegno(tot)} · nel gestionale al ${dataIt(a)}: <b>${euro(arrivo)}</b>${daCercare ? ` · contati: <b>${euro(Number(ultima.contato))}</b>` : ''}</p>`
        : `<div class="vuoto">${ultima && !daCercare ? 'Nessun movimento della cassa dopo l\'ultima conta.' : 'Nessun movimento della cassa in questo periodo.'}</div>`}
      </div>
      ${spostati.length ? `<div class="carta" style="padding:4px 0">
        <div class="ca-testa"><h2>Contanti spostati nel ${anno}</h2></div>
        ${spostati.map(rigaSposta).join('')}
      </div>` : ''}
    </div>`;

    el.querySelectorAll('[data-cassa]').forEach(b => b.onclick = () => { scelta = b.dataset.cassa; ctx.ridisegna(); });
    el.querySelectorAll('[data-conta]').forEach(b => b.onclick = () => dettaglio(ctx, conte.find(c => c.id === b.dataset.conta)));
    el.querySelectorAll('[data-sposta]').forEach(b => b.onclick = () => { const m = db.movimenti.find(x => x.id === b.dataset.sposta); if (m) sposta(ctx, m); });
    if (daAprire) sposta(ctx, daAprire);
  }
};

function gruppo(titolo, valori) {
  return `<div class="ca-gruppo"><span class="ca-gruppo-tit">${titolo}</span>${valori.map(c => `<label class="ca-taglio">
    <span>${nomeTaglio(c)}</span>
    <input type="number" min="0" step="1" inputmode="numeric" data-taglio="${c}" placeholder="0" aria-label="Quanti pezzi da ${nomeTaglio(c)}">
    <span class="num" data-sub="${c}"></span>
  </label>`).join('')}</div>`;
}

function nuova(ctx, cassa) {
  const { db } = ctx;
  let modo = 'tagli';
  const oggiIso = giorno();
  ctx.apriFinestra(`
    <form class="modulo ca-mod" id="caMod" novalidate>
      <h2>Nuova conta · ${esc(cassa.nome)}</h2>
      <div class="due">
        <label class="campo">Giorno della conta<input type="date" id="caData" value="${oggiIso}" max="${oggiIso}" required></label>
        <div class="campo">Come vuoi contare<div class="seg" role="group" aria-label="Come vuoi contare"><button type="button" data-modo="tagli">Per tagli</button><button type="button" data-modo="totale">Totale</button></div></div>
      </div>
      <div class="ca-tagli" id="caTagli">${gruppo('Banconote', BANCONOTE)}${gruppo('Monete', MONETE)}</div>
      <label class="campo" id="caTotL">Totale contato in euro<input type="text" inputmode="decimal" id="caTot" placeholder="0,00"></label>
      <div class="ca-confronto">
        <div><small>Nel gestionale</small><b class="num" id="caAtt">–</b></div>
        <div><small>Contato</small><b class="num" id="caCont">–</b></div>
        <div><small>Differenza</small><b class="num" id="caDiff">–</b></div>
      </div>
      <div class="ca-esito" id="caEsito" aria-live="polite"></div>
      ${palestra(cassa) ? '<div class="voce-info">Prima di contare, controlla in Palestra che i pagamenti siano registrati fino a oggi: altrimenti l\'atteso sarà più basso del contato.</div>' : ''}
      <label class="campo">Nota<textarea id="caNota" rows="2" maxlength="500" placeholder="Es. contata con Mario prima della serata"></textarea></label>
      <div class="err" id="caErr" role="alert"></div>
      <div class="riga-bottoni"><span></span><span class="riga-bottoni"><button type="button" class="b" id="caAnnulla">Annulla</button><button type="submit" class="b b-pri">Salva la conta</button></span></div>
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
    const aggiorna = () => {
      fin.querySelectorAll('[data-modo]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.modo === modo)));
      $('#caTagli').hidden = modo !== 'tagli';
      $('#caTotL').hidden = modo !== 'totale';
      fin.querySelectorAll('[data-taglio]').forEach(i => {
        const n = Number(i.value);
        fin.querySelector(`[data-sub="${i.dataset.taglio}"]`).textContent = i.value && Number.isInteger(n) && n > 0 ? euro(n * Number(i.dataset.taglio) / 100) : '';
      });
      const data = $('#caData').value;
      const att = data ? attesoAl(db, data, cassa.id) : NaN;
      const cont = contato();
      $('#caAtt').textContent = Number.isFinite(att) ? euro(att) : '–';
      $('#caCont').textContent = Number.isFinite(cont) ? euro(cont) : '–';
      if (!Number.isFinite(att) || !Number.isFinite(cont) || cont < 0) {
        $('#caDiff').textContent = '–';
        $('#caDiff').className = 'num';
        $('#caEsito').className = 'ca-esito';
        $('#caEsito').textContent = modo === 'tagli' ? 'Scrivi quanti pezzi hai di ogni banconota e moneta: il totale si calcola da solo.' : 'Scrivi il totale che hai contato.';
      } else {
        const d = r2(cont - att), e = esito(d);
        $('#caDiff').textContent = conSegno(d);
        $('#caDiff').className = `num ${e.col}`;
        $('#caEsito').className = `ca-esito ${e.classe}`;
        $('#caEsito').textContent = e.frase;
      }
    };
    fin.querySelectorAll('[data-modo]').forEach(b => b.onclick = () => { modo = b.dataset.modo; aggiorna(); (modo === 'tagli' ? $('[data-taglio]') : $('#caTot')).focus(); });
    fin.querySelectorAll('input').forEach(i => i.oninput = aggiorna);
    $('#caAnnulla').onclick = ctx.chiudiFinestra;
    aggiorna();
    setTimeout(() => $('[data-taglio]').focus(), 30);

    $('#caMod').onsubmit = e => {
      e.preventDefault();
      const data = $('#caData').value, lt = leggiTagli(), t = $('#caTot').value.trim();
      const cont = modo === 'tagli' ? lt.totale : leggiImporto(t);
      const err = !data ? 'Inserisci il giorno della conta.' : data > giorno() ? 'Il giorno della conta non può essere nel futuro.'
        : modo === 'tagli' && lt.errato ? 'Le quantità devono essere numeri interi, senza virgola (es. 3).'
        : modo === 'tagli' && lt.vuoto ? 'Scrivi quante banconote e monete hai contato, oppure scegli Totale.'
        : modo === 'totale' && (!t || !Number.isFinite(cont) || cont < 0) ? 'Scrivi il totale contato (es. 245,50). Se la cassa è vuota scrivi 0.' : '';
      if (err) { $('#caErr').textContent = err; return; }
      const chi = ctx.utente.nome, atteso = attesoAl(db, data, cassa.id), tot = r2(cont);
      const rec = { id: nuovoId('ct'), data, conto: cassa.id, contato: tot, atteso, tagli: modo === 'tagli' ? JSON.stringify(lt.q) : '', nota: $('#caNota').value.trim(),
        movimento: '', inseritoDa: chi, inseritoIl: new Date().toISOString(), eliminato: false };
      salva('conte', rec, chi, `Conta ${cassa.nome} del ${dataIt(data)}: contati ${euro(tot)}, nel gestionale ${euro(atteso)}`);
      ctx.chiudiFinestra();
      ctx.ridisegna();
      const d = r2(tot - atteso);
      if (zero(d)) { ctx.avviso('Conta salvata: la cassa torna!'); return; }
      ctx.avviso(`Conta salvata: ${esito(d).testo.toLowerCase()}.`);
      dettaglio(ctx, rec);
    };
  });
}

function dettaglio(ctx, c) {
  if (!c) return;
  const { db } = ctx;
  const cassa = db.conti.find(x => x.id === c.conto) || { id: c.conto, nome: c.conto };
  const contato = Number(c.contato), atteso = Number(c.atteso);
  const d = r2(contato - atteso), ora = attesoAl(db, c.data, c.conto), dOra = r2(contato - ora);
  const vivo = movimentoVivo(db, c);
  let q = {};
  try { q = c.tagli ? JSON.parse(c.tagli) || {} : {}; } catch (er) { q = {}; }
  const righe = TAGLI.filter(t => Number(q[chiave(t)]) > 0);
  const e = esito(d);
  const cambiato = !zero(ora - atteso) && !(vivo && zero(dOra));
  const puoRegistrare = !zero(dOra) && !vivo;
  const verso = dOra > 0 ? 'entrata' : 'uscita';

  ctx.apriFinestra(`
    <div class="modulo ca-mod">
      <h2>Conta del ${dataIt(c.data)} · ${esc(cassa.nome)}</h2>
      <div class="ca-confronto">
        <div><small>Nel gestionale</small><b class="num">${euro(atteso)}</b></div>
        <div><small>Contato</small><b class="num">${euro(contato)}</b></div>
        <div><small>Differenza</small><b class="num ${e.col}">${conSegno(d)}</b></div>
      </div>
      <div class="ca-esito ${e.classe}">${e.frase}</div>
      ${cambiato ? `<div class="voce-info">Dopo la conta sono cambiati dei movimenti fino al ${dataIt(c.data)}: oggi il gestionale per quel giorno dice <b>${euro(ora)}</b>, quindi ${zero(dOra) ? '<b>ora la cassa torna</b>.' : `la differenza ora è <b>${conSegno(dOra)}</b>.`}</div>` : ''}
      <div class="campo">Banconote e monete contate
        ${righe.length ? `<ul class="elenco ca-elenco">${righe.map(t => `<li><span>${Number(q[chiave(t)])} × ${nomeTaglio(t)}</span><b class="num">${euro(Number(q[chiave(t)]) * t / 100)}</b></li>`).join('')}</ul>`
          : '<div class="voce-info">Totale scritto a mano, senza il dettaglio dei tagli.</div>'}
      </div>
      ${c.nota ? `<div class="campo">Nota<div class="voce-info ca-nota">${esc(c.nota)}</div></div>` : ''}
      ${vivo ? `<div class="voce-info">La differenza è stata registrata come ${vivo.tipo === 'E' ? 'entrata' : 'uscita'} di <b>${euro(Number(vivo.importo))}</b> (${esc(vivo.descrizione)}). La trovi in ${vivo.tipo === 'E' ? 'Movimenti' : 'Spese'}${vivo.categoria ? '' : ', ancora senza categoria: sceglila tu'}.</div>` : ''}
      ${puoRegistrare ? `<div class="spiega warn">Prima cerca l'errore: uno scontrino non registrato, un incasso dimenticato, un importo o una data sbagliati. Se proprio non lo trovi, puoi registrare la differenza: il gestionale crea un'${verso} di <b>${euro(Math.abs(dOra))}</b> senza categoria, così i conti tornano con i contanti veri. Non corregge l'errore: lo rende solo visibile nel bilancio.</div>` : ''}
      <div class="meta">Inserita da ${esc(c.inseritoDa || '?')}${c.inseritoIl ? ` il ${dataIt(String(c.inseritoIl).slice(0, 10))}` : ''}</div>
      <div class="riga-bottoni">
        <span><button type="button" class="b b-peri" id="caElimina">Elimina</button></span>
        <span class="riga-bottoni">${puoRegistrare ? '<button type="button" class="b" id="caRegistra">Registra la differenza</button>' : ''}<button type="button" class="b b-pri" id="caChiudi">Chiudi</button></span>
      </div>
    </div>`, fin => {
    const $ = s => fin.querySelector(s);
    $('#caChiudi').onclick = ctx.chiudiFinestra;
    const del = $('#caElimina');
    del.onclick = () => {
      if (del.dataset.conferma !== '1') { del.dataset.conferma = '1'; del.textContent = 'Conferma eliminazione'; return; }
      elimina('conte', c.id, ctx.utente.nome, `Conta ${cassa.nome} del ${dataIt(c.data)}: contati ${euro(contato)}`);
      if (vivo) elimina('movimenti', vivo.id, ctx.utente.nome, `Differenza di cassa ${cassa.nome} del ${dataIt(c.data)}: tolta con la conta`);
      ctx.chiudiFinestra();
      ctx.avviso(vivo ? 'Conta eliminata, insieme al movimento della differenza.' : 'Conta eliminata (resta nel registro modifiche).');
      ctx.ridisegna();
    };
    const reg = $('#caRegistra');
    if (reg) reg.onclick = () => {
      if (reg.dataset.conferma !== '1') { reg.dataset.conferma = '1'; reg.classList.add('b-pri'); reg.textContent = `Conferma: registra ${verso} di ${euro(Math.abs(dOra))}`; return; }
      const chi = ctx.utente.nome, adesso = new Date().toISOString(), id = `cnt-${c.id}`;
      salva('movimenti', { id, data: c.data, descrizione: `Differenza di cassa del ${dataIt(c.data)}`, importo: Math.abs(dOra), tipo: dOra > 0 ? 'E' : 'U', categoria: '',
        conto: c.conto, contoDest: '', documento: 'Conta di cassa',
        nota: `${cassa.nome}: contati ${euro(contato)}, nel gestionale ${euro(ora)}. ${dOra > 0 ? 'Contanti in più' : 'Contanti mancanti'} registrati per far tornare la cassa con la realtà.`,
        inseritoDa: chi, inseritoIl: adesso, eliminato: false }, chi, `Differenza di cassa ${cassa.nome} del ${dataIt(c.data)}: ${conSegno(dOra)}`);
      salva('conte', { ...c, movimento: id }, chi, `Conta ${cassa.nome} del ${dataIt(c.data)}: differenza registrata`);
      ctx.chiudiFinestra();
      ctx.avviso(`Differenza registrata come ${verso}: la trovi in ${dOra > 0 ? 'Movimenti' : 'Spese'}, senza categoria.${String(c.data).startsWith(String(ctx.anno)) ? '' : ` È nell'esercizio ${String(c.data).slice(0, 4)}.`}`);
      ctx.disegnaAnni?.();
      ctx.ridisegna();
    };
  });
}

function sposta(ctx, m, daId) {
  const { db } = ctx;
  const nuovo = !m;
  const casse = db.conti.filter(c => c.tipo === 'cassa');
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
    const mostraAvvisi = righe => { $('#caSpAvv').innerHTML = righe.join('<br>'); $('#caSpAvv').hidden = !righe.length; };
    const aggiorna = () => {
      const v = leggi(), righe = [];
      const disp = v.data ? attesoAl(base, v.data, v.da) : NaN;
      $('#caSpDisp').innerHTML = Number.isFinite(disp) ? `In ${esc(nome(v.da))} al ${dataIt(v.data)}: <b class="num">${euro(disp)}</b>` : '';
      $('#caSpDisp').hidden = !Number.isFinite(disp);
      if (Number.isFinite(disp) && v.imp > 0 && v.imp > disp + 0.005) righe.push(`L'importo supera i contanti di ${esc(nome(v.da))}.`);
      if (v.data && v.imp > 0 && v.da !== v.a) {
        const dopo = { ...base, movimenti: [...base.movimenti, { tipo: 'G', data: v.data, importo: v.imp, conto: v.da, contoDest: v.a, eliminato: false }] };
        righe.push(...conteToccate(db, dopo, [v.da, v.a, ...(nuovo ? [] : [m.conto, m.contoDest])]));
      }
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
      if (del.dataset.conferma !== '1') { del.dataset.conferma = '1'; del.textContent = 'Conferma eliminazione'; mostraAvvisi(conteToccate(db, base, [m.conto, m.contoDest])); return; }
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
      salva('movimenti', rec, chi, `${nuovo ? 'Contanti spostati' : 'Spostamento corretto'}: ${euro(v.imp)} da ${nome(v.da)} a ${nome(v.a)} il ${dataIt(v.data)}`);
      ctx.chiudiFinestra();
      ctx.avviso(nuovo ? `Spostati ${euro(v.imp)} in ${nome(v.a)}.` : 'Spostamento corretto.');
      ctx.disegnaAnni?.();
      ctx.ridisegna();
    };
  });
}
