import { scaricaExcel } from '../brogliaccio.js';
import { saldiVeri, soldiPerGiorno } from './banca.js';
import { finestraConto } from './cassa.js';
import { salva, elimina } from '../dati.js';
import { saldi, attivi, contabili, euro, esc, dataIt, MESI, senzaDocumento, anticipiAperti, oggi, rendiconto, tondo, titoloMovimento, f24Aperti, rendicontiAperti, promemoriaAperti, prossimaVolta, nuovoId, gruppiPanoramica, COLORI_GRUPPI } from '../modello.js';

export default {
  id: 'panoramica',
  titolo: 'Panoramica',
  disegna(el, ctx, azioni) {
    const { db, anno } = ctx;
    azioni.innerHTML = '<button class="b" id="paExcel" type="button">Scarica Excel</button>';
    azioni.querySelector('#paExcel').onclick = () => { scaricaExcel(db, anno); ctx.avviso(`Scaricato: CAI Cameri ${anno}.xlsx`); };
    const annoInCorso = anno === new Date().getFullYear();
    const finoA = annoInCorso ? oggi() : `${anno}-12-31`;
    const s = saldiVeri(db, finoA), scritti = saldi(db, finoA);
    const diversi = db.conti.filter(c => c.tipo !== 'cassa' && Math.round((s[c.id] || 0) * 100) !== Math.round((scritti[c.id] || 0) * 100));
    const futuri = annoInCorso ? attivi(db).filter(m => m.data > finoA).length : 0;
    const totaleLiquidita = db.conti.reduce((t, c) => t + (s[c.id] || 0), 0);
    const delAnno = contabili(db).filter(m => m.data.startsWith(String(anno)));
    let ent = 0, usc = 0;
    const mesi = Array.from({ length: 12 }, () => ({ e: 0, u: 0 }));
    const cat = Object.fromEntries(db.categorie.map(c => [c.id, c]));
    for (const m of delAnno) {
      const c = cat[m.categoria];
      if (m.tipo === 'G' || !c || !c.voce) continue;
      const i = Number(m.data.slice(5, 7)) - 1;
      const lato = c.tipo || m.tipo, v = c.tipo && c.tipo !== m.tipo ? -m.importo : m.importo;
      if (lato === 'E') { ent += v; mesi[i].e += v; }
      if (lato === 'U') { usc += v; mesi[i].u += v; }
    }
    ent = Math.round(ent * 100) / 100; usc = Math.round(usc * 100) / 100;
    const senzaDoc = delAnno.filter(m => senzaDocumento(m, cat)).length;
    const aperti = anticipiAperti(db), daRimb = aperti.reduce((t, a) => t + Number(a.importo || 0), 0);
    const fuori = rendiconto(db, anno).senzaVoce.length;

    const giorni = anno > new Date().getFullYear() ? [] : soldiPerGiorno(db, giorniDi(anno, finoA));
    const linea = lineaSoldi(giorni, anno);

    el.innerHTML = `
    <div class="griglia" style="gap:16px">
      ${avvisi(db)}
      ${tondo({
        sx: ['Dove sono i soldi', db.conti.map(c => [c.nome, euro(s[c.id] || 0), `data-conto="${esc(c.id)}"`])],
        tot: [annoInCorso ? 'Soldi oggi' : 'Soldi', euro(totaleLiquidita), annoInCorso ? '' : `al 31/12/${anno}`],
        dx: ["Com'è andato l'anno", [['Entrate', euro(ent), 'data-conto-di="E"', 'pf-e'], ['Uscite', euro(usc), 'data-conto-di="U"', 'pf-u'], [ent - usc >= 0 ? 'Avanzo' : 'Disavanzo', euro(ent - usc), 'data-conto-di="A"', 'pf-a']]],
        coda: linea,
        sotto: [diversi.length ? `Senza le righe da sistemare in Banca: ${diversi.map(c => `${esc(c.nome)} ${euro(scritti[c.id] || 0)}`).join(' · ')}` : '', futuri ? `${futuri === 1 ? 'Escluso 1 movimento' : `Esclusi ${futuri} movimenti`} con data futura` : '']
      })}

      <div class="griglia g2">
        ${torta(db, 'Entrate', vociAnno(delAnno, cat, 'E'))}
        ${torta(db, 'Uscite', vociAnno(delAnno, cat, 'U'))}
      </div>

      <div class="griglia g2">
        ${graficoMesi(mesi, ent, usc)}

        <div class="carta">
          <h2>Da sistemare</h2>
          <ul class="elenco">
            <li><button class="link" data-vai="senzaDoc">Uscite senza scontrino o fattura</button><span class="pillola ${senzaDoc ? 'warn' : ''}">${senzaDoc}</span></li>
            <li><button class="link" data-vai="senzaCat">Movimenti fuori dal bilancio</button><span class="pillola ${fuori ? 'warn' : ''}">${fuori}</span></li>
            <li><button class="link" data-vai="rimborsi">Spese da rimborsare ai soci (tutti gli anni)</button><span class="pillola ${aperti.length ? 'warn' : ''}">${aperti.length ? euro(daRimb) : 0}</span></li>
          </ul>
        </div>
      </div>
    </div>`;

    accendiTorte(el, id => {
      const { gruppi, di } = gruppiPanoramica(db), solo = lato => { const righe = vociAnno(delAnno, cat, lato).righe.filter(x => (di[x.id] || '') === id); return { righe, tot: tondi(righe.reduce((t, x) => t + x.tot, 0)) }; };
      apriVoci(ctx, `${(gruppi.find(g => g.id === id) || { nome: 'Senza gruppo' }).nome} ${anno}`, solo('E'), solo('U'));
    });
    accendiLinea(el, giorni, anno, db.conti.map(c => [c.id, c.nome]));
    accendiMesi(el, mesi, i => {
      const delMese = delAnno.filter(m => Number(m.data.slice(5, 7)) === i + 1);
      apriVoci(ctx, `${NOMI_MESI[i]} ${anno}`, vociAnno(delMese, cat, 'E'), vociAnno(delMese, cat, 'U'));
    });
    el.onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.avTutti) {
        const altri = el.querySelector('#avAltri'), apro = altri.hidden, niente = el.querySelector('.av-niente');
        altri.hidden = !apro; b.setAttribute('aria-expanded', String(apro));
        if (niente) niente.hidden = apro;
        b.textContent = apro ? 'Chiudi' : `Vedi tutti (${b.dataset.avTutti})`;
        return;
      }
      if (b.dataset.prNuovo) { finestraPromemoria(ctx); return; }
      if (b.dataset.prApri) { finestraPromemoria(ctx, db.promemoria.find(p => p.id === b.dataset.prApri)); return; }
      if (b.dataset.prFatto) {
        if (b.dataset.conferma !== '1') { b.dataset.conferma = '1'; b.textContent = 'Conferma'; return; }
        const p = promemoriaAperti(db).find(x => x.id === b.dataset.prFatto), chi = ctx.utente.nome;
        if (!p) { ctx.ridisegna(); return; }
        const poi = prossimaVolta(p, oggi());
        salva('promemoria', { ...p, ...(poi ? { data: poi } : { fatto: oggi() }), modificatoDa: chi, modificatoIl: new Date().toISOString() }, chi, `Promemoria fatto: ${p.testo}`);
        ctx.avviso(poi ? `Fatto. Il prossimo è il ${dataIt(poi)}.` : 'Promemoria fatto.'); ctx.ridisegna(); return;
      }
      if (b.dataset.f24Apri) { ctx.vai('spese', { apri: b.dataset.f24Apri }); return; }
      if (b.dataset.rend) { ctx.vai('contributi', { rendiconto: b.dataset.rend }); return; }
      if (b.dataset.f24Banca) { ctx.vai('banca'); return; }
      if (b.dataset.f24) {
        if (b.dataset.conferma !== '1') { b.dataset.conferma = '1'; b.textContent = 'Conferma'; return; }
        const m = db.movimenti.find(x => x.id === b.dataset.f24 && !x.eliminato), chi = ctx.utente.nome;
        if (m) salva('movimenti', { ...m, f24: oggi(), modificatoDa: chi, modificatoIl: new Date().toISOString() }, chi, `F24 pagato: ${m.descrizione}`);
        ctx.avviso('F24 segnato come pagato.'); ctx.ridisegna(); return;
      }
      if (b.dataset.contoDi) { daDove(ctx, delAnno, cat, b.dataset.contoDi); return; }
      if (b.dataset.vai === 'rimborsi') ctx.vai('spese');
      else if (b.dataset.vai === 'senzaDoc') ctx.vai('spese', { senzaDoc: true });
      else if (b.dataset.vai) ctx.vai('prima-nota', { [b.dataset.vai]: true });
      const c = db.conti.find(x => x.id === b.dataset.conto);
      if (c) finestraConto(ctx, c, c.nome, anno, finoA, annoInCorso ? 'Oggi' : `Al 31/12/${anno}`);
    };
  }
};

const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
function avvisi(db) {
  const vicino = { f24: 14, rend: 30, mio: 14 };
  const elenco = [
    ...f24Aperti(db).map(({ m, importo, pagata, entro }) => ({ tipo: 'f24', entro, id: m.id,
      titolo: entro ? `F24 di ${euro(importo)} da pagare entro` : `F24 di ${euro(importo)}: associa la spesa in Banca per sapere la scadenza`,
      sotto: `${pagata ? `Pagata il ${dataIt(pagata)} · ` : ''}<button type="button" class="link" data-f24-apri="${esc(m.id)}">${esc(titoloMovimento(m))}</button>`,
      bottone: entro ? `<button type="button" class="b" data-f24="${esc(m.id)}">Pagato</button>` : '<button type="button" class="b" data-f24-banca="1">Apri Banca</button>' })),
    ...rendicontiAperti(db).map(({ m, t, c, entro }) => ({ tipo: 'rend', entro, id: m.id,
      titolo: `Rendiconto ${t.id === 'cinque' ? 'del 5 per mille' : 'del contributo'} da fare entro`,
      sotto: `${euro(m.importo)} ricevuti il ${dataIt(m.data)}${c && c.da ? ` da ${esc(c.da)}` : ''}`,
      bottone: `<button type="button" class="b" data-rend="${esc(m.id)}">Prepara</button>` })),
    ...promemoriaAperti(db).map(p => ({ tipo: 'mio', entro: p.data, id: p.id, titolo: esc(p.testo),
      sotto: `Entro ${GIORNI[new Date(p.data + 'T12:00').getDay()]} ${dataIt(p.data)}${p.ripete ? ` · ${RIPETE[p.ripete].toLowerCase()}` : ''} · <button type="button" class="link" data-pr-apri="${esc(p.id)}">Modifica</button>`,
      bottone: `<button type="button" class="b" data-pr-fatto="${esc(p.id)}">Fatto</button>` }))
  ].sort((a, b) => (a.entro || '9').localeCompare(b.entro || '9'));
  const manca = d => Math.round((Date.parse(d) - Date.parse(oggi())) / 864e5);
  const riga = x => {
    const g = x.entro ? manca(x.entro) : null;
    return `<div class="av-r ${g === null ? '' : g < 0 ? 'av-tardi' : g <= vicino[x.tipo] ? 'av-presto' : ''}">
      <span class="av-g">${x.entro ? `<b class="num">${Number(x.entro.slice(8))}</b><small>${MESI[Number(x.entro.slice(5, 7)) - 1]}</small>` : '<b>?</b>'}</span>
      <span class="av-t"><b>${x.titolo}${x.entro && x.tipo !== 'mio' ? ` ${GIORNI[new Date(x.entro + 'T12:00').getDay()]} ${dataIt(x.entro)}` : ''}</b><small>${x.sotto}</small></span>
      ${x.entro ? `<span class="av-q">${g < 0 ? `scaduto da ${-g} ${g === -1 ? 'giorno' : 'giorni'}` : g === 0 ? 'oggi' : g === 1 ? 'domani' : `tra ${g} giorni`}</span>` : ''}${x.bottone}
    </div>`;
  };
  const presto = elenco.filter(x => !x.entro || manca(x.entro) <= 30), dopo = elenco.filter(x => !presto.includes(x));
  return `<section class="av" aria-label="Avvisi">${presto.map(riga).join('')}${dopo.length ? `<div class="av-altri" id="avAltri" hidden>${dopo.map(riga).join('')}</div>` : ''}<div class="av-fondo">
    ${presto.length ? '' : `<span class="av-niente">${dopo.length ? 'Niente da fare nei prossimi 30 giorni' : 'Non ci sono avvisi'}</span>`}
    ${dopo.length ? `<button type="button" class="link" data-av-tutti="${elenco.length}" aria-expanded="false" aria-controls="avAltri">Vedi tutti (${elenco.length})</button>` : ''}
    <button type="button" class="link av-nuovo" data-pr-nuovo="1">+ Promemoria</button></div></section>`;
}

const RIPETE = { '': 'Mai', mese: 'Ogni mese', anno: 'Ogni anno' };
function finestraPromemoria(ctx, p) {
  let ripete = p ? p.ripete : '';
  ctx.apriFinestra(`
    <form class="modulo" id="prMod" novalidate>
      <h2>${p ? 'Modifica promemoria' : 'Nuovo promemoria'}</h2>
      <label class="campo">Cosa devi ricordare<input type="text" id="prTesto" maxlength="120" value="${esc(p ? p.testo : '')}"></label>
      <label class="campo">Entro quando<input type="date" id="prData" value="${esc(p ? p.data : '')}"></label>
      <div class="campo">Si ripete<div class="seg" role="group" aria-label="Si ripete">${Object.entries(RIPETE).map(([k, n]) => `<button type="button" data-rip="${k}" aria-pressed="${k === ripete}">${n}</button>`).join('')}</div></div>
      <div class="err" id="prErr" role="alert"></div>
      <div class="riga-bottoni"><span>${p ? '<button type="button" class="b b-peri" id="prElimina">Elimina</button>' : ''}</span><button type="submit" class="b b-pri">Salva</button></div>
    </form>`, fin => {
    const $ = s => fin.querySelector(s), chi = ctx.utente.nome;
    if (!p) $('#prTesto').focus();
    fin.querySelectorAll('[data-rip]').forEach(b => b.onclick = () => { ripete = b.dataset.rip; fin.querySelectorAll('[data-rip]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
    $('#prMod').onsubmit = e => {
      e.preventDefault();
      const testo = $('#prTesto').value.trim(), data = $('#prData').value, ora = new Date().toISOString();
      if (!testo || !data) { $('#prErr').textContent = !testo ? 'Scrivi cosa devi ricordare.' : 'Scegli il giorno.'; $(testo ? '#prData' : '#prTesto').focus(); return; }
      const dal = p && p.data === data ? p.dal || data : data;
      salva('promemoria', p ? { ...p, testo, data, ripete, dal, modificatoDa: chi, modificatoIl: ora } : { id: nuovoId('prm-'), data, testo, ripete, dal, fatto: '', inseritoDa: chi, inseritoIl: ora, modificatoDa: '', modificatoIl: '', eliminato: false }, chi, `Promemoria: ${testo}`);
      ctx.chiudiFinestra(); ctx.avviso(p ? 'Promemoria modificato.' : 'Promemoria salvato.'); ctx.ridisegna();
    };
    const del = $('#prElimina');
    if (del) del.onclick = () => {
      if (del.dataset.conferma !== '1') { del.dataset.conferma = '1'; del.textContent = 'Conferma eliminazione'; return; }
      elimina('promemoria', p.id, chi, `Promemoria: ${p.testo}`);
      ctx.chiudiFinestra(); ctx.avviso('Promemoria eliminato.'); ctx.ridisegna();
    };
  });
}

const tondi = v => Math.round(v * 100) / 100;

function vociAnno(delAnno, cat, lato) {
  const voci = new Map();
  for (const m of delAnno) {
    const c = cat[m.categoria];
    if (m.tipo === 'G' || !c || !c.voce || (c.tipo || m.tipo) !== lato) continue;
    if (!voci.has(c.id)) voci.set(c.id, { id: c.id, nome: c.nome, tot: 0, mov: [] });
    const x = voci.get(c.id), v = c.tipo && c.tipo !== m.tipo ? -m.importo : m.importo;
    x.tot = tondi(x.tot + v); x.mov.push({ m, v });
  }
  const righe = [...voci.values()].sort((a, b) => b.tot - a.tot);
  return { righe, tot: tondi(righe.reduce((t, x) => t + x.tot, 0)) };
}

function torta(db, titolo, { righe, tot }) {
  const { gruppi, di } = gruppiPanoramica(db), somma = new Map();
  for (const r of righe) { const k = di[r.id] || ''; somma.set(k, tondi((somma.get(k) || 0) + r.tot)); }
  const parti = [...gruppi.map(g => ({ id: g.id, nome: g.nome, colore: COLORI_GRUPPI[g.colore], tot: somma.get(g.id) || 0 })), { id: '', nome: 'Senza gruppo', colore: 'var(--line-strong)', tot: somma.get('') || 0 }].filter(p => p.tot);
  const pieno = parti.reduce((t, p) => t + Math.max(0, p.tot), 0), quota = p => pieno ? Math.max(0, p.tot) / pieno * 100 : 0;
  const scritta = p => { const q = quota(p); return q > 0 && q < 1 ? '<1%' : `${Math.round(q)}%`; };
  const R = 88, punto = a => `${(110 + R * Math.sin(a)).toFixed(2)} ${(110 - R * Math.cos(a)).toFixed(2)}`, tinte = parti.map((p, i) => `<linearGradient id="to${titolo}${i}" x1="0" y1="0" x2="1" y2="1"><stop style="stop-color:color-mix(in srgb,${p.colore} 84%,#fff)"/><stop offset="1" style="stop-color:${p.colore}"/></linearGradient>`).join('');
  let da = 0;
  const fette = parti.map((p, i) => {
    if (p.tot <= 0) return '';
    const d = quota(p) / 100 * 2 * Math.PI, vuoto = Math.min(.2, d * .72), a = da + vuoto / 2, z = Math.min(da + d - vuoto / 2, a + 6.27), l = (R * (z - a)).toFixed(1);
    da += d;
    return `<path data-fetta="${esc(p.id)}" pathLength="${l}" d="M${punto(a)}A${R} ${R} 0 ${z - a > Math.PI ? 1 : 0} 1 ${punto(z)}" stroke="url(#to${titolo}${i})" style="--l:${l};--c:${p.colore};stroke-dasharray:${l} 9999;animation-delay:${(i * .12).toFixed(2)}s"><title>${esc(p.nome)}: ${euro(p.tot)} (${scritta(p)})</title></path>`;
  }).join('');
  return `<div class="carta to-carta">
    <h2>${titolo} per gruppo</h2>
    <div class="to">
      <div class="to-g"><svg viewBox="0 0 220 220" aria-hidden="true"><defs>${tinte}</defs><circle cx="110" cy="110" r="${R}"/>${fette}</svg><span class="to-c"><small>${titolo}</small><b class="num ${titolo === 'Entrate' ? 'e' : 'u'}">${euro(tot)}</b></span></div>
      <ul class="to-l">${parti.map(p => `<li data-fetta="${esc(p.id)}" role="button" tabindex="0" style="--c:${p.colore}"><i style="background:${p.colore}"></i><span>${esc(p.nome)}</span><b class="num">${euro(p.tot)}</b><small class="num">${scritta(p)}</small></li>`).join('') || '<li class="muto">Ancora niente quest\'anno.</li>'}</ul>
    </div>
  </div>`;
}

const tocca = (x, fai) => { x.onclick = fai; x.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fai(); } }; };

function accendiTorte(el, apri) {
  const carte = [...el.querySelectorAll('.to-carta')].map(carta => {
    const nome = carta.querySelector('.to-c small'), cifra = carta.querySelector('.to-c b');
    return { carta, nome, cifra, prima: [nome.textContent, cifra.textContent], pezzi: [...carta.querySelectorAll('[data-fetta]')] };
  });
  const spegni = () => carte.forEach(x => {
    x.carta.classList.remove('to-su'); x.pezzi.forEach(y => y.classList.remove('to-qui'));
    [x.nome.textContent, x.cifra.textContent] = x.prima;
  });
  const accendi = id => {
    spegni();
    carte.forEach(x => {
      const miei = x.pezzi.filter(y => y.dataset.fetta === id), riga = miei.find(y => y.tagName === 'LI');
      if (!riga) return;
      x.carta.classList.add('to-su'); miei.forEach(y => y.classList.add('to-qui'));
      x.nome.textContent = riga.querySelector('span').textContent; x.cifra.textContent = riga.querySelector('b').textContent;
    });
  };
  carte.forEach(x => x.pezzi.forEach(y => { y.onmouseenter = () => accendi(y.dataset.fetta); y.onmouseleave = spegni; tocca(y, () => { spegni(); apri(y.dataset.fetta); }); }));
}

const NOMI_MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];

const testaMesi = (nome, e, u) => `<b class="mm-n">${nome}</b><span class="mm-e"><small>Entrate</small><b class="num">${euro(e)}</b></span><span class="mm-u"><small>Uscite</small><b class="num">${euro(u)}</b></span><span class="mm-a"><small>${tondi(e - u) >= 0 ? 'Avanzo' : 'Disavanzo'}</small><b class="num">${euro(tondi(e - u))}</b></span>`;

function giorniDi(anno, finoA) {
  const out = [], d = new Date(Date.UTC(anno - 1, 11, 31));
  for (; ; d.setUTCDate(d.getUTCDate() + 1)) { const g = d.toISOString().slice(0, 10); if (g > finoA) return out; out.push(g); }
}

const quota = (giorni, anno) => {
  const v = giorni.map(g => g.tot), min = Math.min(...v), max = Math.max(...v), alto = Math.max(1, max - min), lungo = (Date.UTC(anno, 11, 31) - Date.UTC(anno - 1, 11, 31)) / 864e5;
  return { v, min, max, x: i => i / lungo * 100, y: c => 8 + (max - c) / alto * 84 };
};

function lineaSoldi(giorni, anno) {
  if (giorni.length < 2) return '';
  const { v, min, max, x, y } = quota(giorni, anno);
  if (min === max) return '';
  const punti = v.map((c, i) => `${x(i).toFixed(2)},${y(c).toFixed(2)}`).join(' '), fine = v.length - 1;
  const segna = (c, dove) => { const i = v.indexOf(c), p = x(i); return `<small class="li-${dove} num" style="left:${p.toFixed(2)}%;transform:translateX(${p < 12 ? '0' : p > 88 ? '-100%' : '-50%'})">${euro(c / 100)}</small>`; };
  return `<div class="li" role="img" aria-label="Soldi durante il ${anno}: da ${euro(v[0] / 100)} a ${euro(v[fine] / 100)}">
        <div class="li-area">${segna(max, 'su')}
          <div class="li-g"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="liSfuma" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--tondo)" stop-opacity=".22"/><stop offset="1" stop-color="var(--tondo)" stop-opacity="0"/></linearGradient></defs><polygon points="0,100 ${punti} ${x(fine).toFixed(2)},100" fill="url(#liSfuma)"/><polyline points="${punti}"/></svg>
          <i class="li-qui" style="left:${x(fine).toFixed(2)}%;top:${y(v[fine]).toFixed(2)}%"></i><i class="li-filo" hidden></i><div class="li-nota" hidden></div></div>${segna(min, 'giu')}
        </div>
        <div class="li-mesi">${MESI.map(m => `<small>${m}</small>`).join('')}</div>
      </div>`;
}

function accendiLinea(el, giorni, anno, conti) {
  const g = el.querySelector('.li-g');
  if (!g) return;
  const { v, x, y } = quota(giorni, anno), area = g.closest('.li-area'), punto = g.querySelector('.li-qui'), filo = g.querySelector('.li-filo'), nota = g.querySelector('.li-nota');
  const metti = i => { punto.style.left = x(i) + '%'; punto.style.top = y(v[i]) + '%'; };
  const spegni = () => { filo.hidden = nota.hidden = true; area.classList.remove('li-acceso'); metti(v.length - 1); };
  area.onpointermove = area.onpointerdown = e => {
    const r = g.getBoundingClientRect(), i = Math.max(0, Math.min(v.length - 1, Math.round((e.clientX - r.left) / r.width * 100 / x(1))));
    metti(i); filo.hidden = nota.hidden = false; area.classList.add('li-acceso'); filo.style.left = x(i) + '%';
    nota.innerHTML = `<span>${dataIt(giorni[i].data)}</span><b class="num">${euro(v[i] / 100)}</b>${conti.map(([id, nome]) => `<em><span>${esc(nome)}</span><span class="num">${euro((giorni[i].conti[id] || 0) / 100)}</span></em>`).join('')}`;
    const lato = x(i) / 100 * r.width, w = nota.offsetWidth;
    nota.style.left = Math.max(0, Math.min(r.width - w, lato > r.width / 2 ? lato - w - 12 : lato + 12)) + 'px';
  };
  area.onpointerleave = area.onpointercancel = spegni;
}

function graficoMesi(mesi, ent, usc) {
  const maxE = Math.max(0, ...mesi.map(x => x.e)), maxU = Math.max(0, ...mesi.map(x => x.u)), max = Math.max(1, maxE, maxU);
  const su = Math.max(maxE, max * .25), giu = Math.max(maxU, max * .25);
  const alto = (v, tot) => v > 0 ? `height:max(5px,${(v / tot * 100).toFixed(1)}%)` : 'height:0';
  const dice = (x, i) => `data-mese="${i}" aria-label="${NOMI_MESI[i]}: entrate ${euro(x.e)}, uscite ${euro(x.u)}"`;
  const colonne = `<div class="mm-g" style="grid-template-rows:${su / max}fr 24px ${giu / max}fr">${mesi.map((x, i) => `<div class="mm-m" ${tondi(x.e) || tondi(x.u) ? 'role="button" tabindex="0"' : 'role="img"'} ${dice(x, i)} style="--i:${i}"><span class="mm-su"><i style="${alto(x.e, su)}"></i></span><small>${MESI[i]}</small><span class="mm-giu"><i style="${alto(x.u, giu)}"></i></span></div>`).join('')}</div>`;
  return `<div class="carta mm">
          <h2>Entrate e uscite per mese</h2>
          <div class="mm-t">${testaMesi("Tutto l'anno", ent, usc)}</div>
          ${colonne}
        </div>`;
}

function accendiMesi(el, mesi, apri) {
  const carta = el.querySelector('.mm'), testa = carta.querySelector('.mm-t'), prima = testa.innerHTML;
  const spegni = () => { carta.classList.remove('mm-acceso'); carta.querySelectorAll('.mm-qui').forEach(x => x.classList.remove('mm-qui')); testa.innerHTML = prima; };
  carta.querySelectorAll('[data-mese]').forEach(x => {
    const i = Number(x.dataset.mese);
    x.onmouseenter = () => {
      spegni(); carta.classList.add('mm-acceso'); x.classList.add('mm-qui');
      testa.innerHTML = testaMesi(NOMI_MESI[i], tondi(mesi[i].e), tondi(mesi[i].u));
    };
    x.onmouseleave = spegni;
    if (x.tabIndex === 0) tocca(x, () => { spegni(); apri(i); });
  });
}

const segno = (v, primo) => v < 0 ? '− ' : primo ? '' : '+ ';
const rigaVoce = (x, i) => `<details class="ca-voce"><summary><span>${esc(x.nome)}</span><b class="num">${segno(x.tot, !i)}${euro(Math.abs(x.tot))}</b></summary><ul class="ca-lista">${[...x.mov].sort((a, b) => b.m.data.localeCompare(a.m.data)).map(({ m, v }) => `<li><div class="ca-r"><span class="num ca-g">${dataIt(m.data).slice(0, 5)}</span><span class="ca-c">${esc(titoloMovimento(m))}</span><b class="num">${v < 0 ? '− ' : ''}${euro(Math.abs(v))}</b></div></li>`).join('')}</ul></details>`;

function apriVoci(ctx, titolo, E, U) {
  const lato = (nome, V, col) => V.righe.length ? `<div class="pd-lato pd-${col}"><span>${nome}</span><b class="num">${euro(V.tot)}</b></div>${V.righe.map(x => rigaVoce(x, 0)).join('')}` : '';
  const avanzo = tondi(E.tot - U.tot);
  ctx.apriFinestra(`<div class="modulo">
    <h2>${esc(titolo)}</h2>
    <div class="ca-perche">
      <p class="muto">Tocca una voce per vedere i movimenti.</p>
      ${lato('Entrate', E, 'e')}${lato('Uscite', U, 'u')}
      ${E.righe.length && U.righe.length ? `<div class="ca-voce ca-voce-tot"><span>${avanzo >= 0 ? 'Avanzo' : 'Disavanzo'}</span><b class="num pd-a">= ${euro(avanzo)}</b></div>` : ''}
    </div>
    <div class="riga-bottoni"><span></span><button type="button" class="b" id="pdChiudi">Chiudi</button></div>
  </div>`, fin => { fin.querySelector('#pdChiudi').onclick = ctx.chiudiFinestra; });
}

function daDove(ctx, delAnno, cat, quale) {
  const { anno } = ctx, E = vociAnno(delAnno, cat, 'E'), U = vociAnno(delAnno, cat, 'U'), avanzo = tondi(E.tot - U.tot);
  const nome = quale === 'E' ? 'Entrate' : quale === 'U' ? 'Uscite' : avanzo >= 0 ? 'Avanzo' : 'Disavanzo', col = quale === 'E' ? 'e' : quale === 'U' ? 'u' : 'pd-a';
  const fuori = delAnno.filter(m => m.tipo !== 'G' && !cat[m.categoria]?.voce).length;
  const corpo = quale === 'A'
    ? `<button type="button" class="ca-voce pd-vai" data-di="E"><span>Entrate</span><b class="num e">${euro(E.tot)}</b></button>
       <button type="button" class="ca-voce pd-vai" data-di="U"><span>Uscite</span><b class="num u">− ${euro(U.tot)}</b></button>`
    : (quale === 'E' ? E : U).righe.map(rigaVoce).join('') || '<p class="muto">Ancora niente quest\'anno.</p>';
  ctx.apriFinestra(`<div class="modulo">
    <h2>${nome} ${anno}</h2>
    <div class="ca-perche">
      <p class="muto">${quale === 'A' ? 'Entrate meno uscite.' : `Somma di tutte le ${nome.toLowerCase()} dell'anno. Tocca una voce per vedere i movimenti.`}</p>
      ${corpo}
      <div class="ca-voce ca-voce-tot"><span>${nome}</span><b class="num ${col}">= ${euro(quale === 'E' ? E.tot : quale === 'U' ? U.tot : avanzo)}</b></div>
      ${fuori ? `<p class="muto" style="margin-top:8px">${fuori === 1 ? 'Non contato 1 movimento' : `Non contati ${fuori} movimenti`} fuori dal bilancio.</p>` : ''}
    </div>
    <div class="riga-bottoni"><span></span><button type="button" class="b" id="pdChiudi">Chiudi</button></div>
  </div>`, fin => {
    fin.querySelector('#pdChiudi').onclick = ctx.chiudiFinestra;
    fin.querySelectorAll('[data-di]').forEach(b => b.onclick = () => daDove(ctx, delAnno, cat, b.dataset.di));
  });
}
