import { euro, esc, MESI, oggi, dataIt, serateDiProva, versamentiPalestra, collegatiDi, SERATE } from '../modello.js';
import { creaPonte, condividiPonte, leggiPonteSerate, accessiFoglio, salvaImpostazioni, salva } from '../dati.js';

const ATTIVITA = ['Corsi giovani', SERATE];
const METODI = ['Contanti', 'POS', 'Bonifico', 'Non indicato'];
const MESI_LUNGHI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const TOLTO = 'Ponte palestra (tolto)';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const codice = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const metodoDi = r => METODI.includes(r.metodo) ? r.metodo : 'Non indicato';
const cent = n => Math.round(n * 100);
let meseSerate = '';

function righeDiProva(anno, serate) {
  const out = [];
  const agg = {};
  for (const x of serate) {
    const k = `${x.mese}|${x.metodo}`;
    const g = agg[k] || (agg[k] = { mese: x.mese, attivita: SERATE, metodo: x.metodo, importo: 0, quantita: 0, stima: false });
    g.importo += x.importo; g.quantita += x.quantita;
  }
  for (const a of [anno - 1, anno]) {
    for (let m = 1; m <= 12; m++) {
      if (a === anno && m > new Date().getMonth() + 1) break;
      if (m === 7 || m === 8) continue;
      const mese = `${a}-${String(m).padStart(2, '0')}`;
      const n = (m * 7 + a) % 5;
      out.push({ mese, attivita: 'Corsi giovani', metodo: 'Contanti', importo: 65 * (1 + n % 3), quantita: 1 + n % 3, stima: false });
      if (n > 1) out.push({ mese, attivita: 'Corsi giovani', metodo: 'Bonifico', importo: 80 * (n - 1), quantita: n - 1, stima: false });
      if (n === 4) out.push({ mese, attivita: 'Corsi giovani', metodo: 'POS', importo: 65, quantita: 1, stima: false });
      const p = 18 + (m * 5) % 23;
      if (mese < '2025-09') out.push({ mese, attivita: SERATE, metodo: 'Non indicato', importo: p * 4, quantita: p, stima: true });
    }
  }
  return out.concat(Object.values(agg).filter(g => g.mese.slice(0, 4) >= String(anno - 1)));
}

function regole(ctx) {
  let r = {};
  try { r = JSON.parse(ctx.db.impostazioni.palRegole || '{}') || {}; } catch (e) { r = {}; }
  const conti = ctx.db.conti;
  const cassaPal = (conti.find(c => c.tipo === 'cassa' && /palestra/i.test(c.nome)) || {}).id || '';
  const banca = (conti.find(c => c.tipo === 'banca') || {}).id || '';
  return {
    cat: Object.assign(Object.fromEntries(ATTIVITA.map(a => [a, ''])), r.cat),
    conto: Object.assign({ Contanti: cassaPal, POS: banca, Bonifico: banca, 'Non indicato': '' }, r.conto),
    stime: !!r.stime
  };
}

function dataMov(mese) {
  const [a, m] = mese.split('-').map(Number);
  const fine = `${mese}-${String(new Date(a, m, 0).getDate()).padStart(2, '0')}`;
  return fine > oggi() ? oggi() : fine;
}

function movimentoDi(r, R) {
  const metodo = metodoDi(r);
  const cosa = r.attivita === 'Corsi giovani' ? (r.quantita === 1 ? 'abbonamento' : 'abbonamenti') : 'presenze paganti';
  return {
    id: `pal-${r.mese}-${codice(r.attivita)}-${codice(metodo)}${r.stima ? '-s' : ''}`,
    data: dataMov(r.mese),
    descrizione: `Palestra · ${r.attivita} · ${MESI_LUNGHI[Number(r.mese.slice(5, 7)) - 1]} ${r.mese.slice(0, 4)}${r.stima ? ' (stima)' : ''}`,
    importo: r.importo, tipo: 'E',
    categoria: R.cat[r.attivita] || '', conto: R.conto[metodo] || '', contoDest: '',
    documento: 'Ponte palestra',
    nota: `Dal gestionale della palestra: ${r.quantita} ${cosa}, pagamento ${metodo.toLowerCase()}${r.stima ? ', importo stimato' : ''}.`
  };
}

function movimentoSerata(data, righe, R) {
  const importo = Math.round(righe.reduce((t, x) => t + x.importo, 0) * 100) / 100;
  const voci = {};
  righe.forEach(x => { voci[x.voce] = (voci[x.voce] || 0) + x.quantita; });
  return {
    id: `pal-${data.slice(0, 7)}-serata-${data.slice(8, 10)}-pos`,
    data,
    descrizione: `Palestra · Apertura serale ${dataIt(data)} · POS`,
    importo, tipo: 'E',
    categoria: R.cat[SERATE] || '', conto: R.conto.POS || '', contoDest: '',
    documento: 'Ponte palestra',
    nota: `Dal gestionale della palestra, pagamento pos: ${Object.entries(voci).map(([v, q]) => q ? `${q} × ${v}` : v.toLowerCase()).join(', ')}.`
  };
}

function volutiMese(totali, serate, R) {
  const info = new Map();
  const dai = (v, att, met) => { info.set(v.id, { att, met }); return v; };
  const conSerate = serate !== null;
  const base = totali.filter(r => (!conSerate || r.attivita !== SERATE || r.stima) && (R.stime || !r.stima)).map(r => dai(movimentoDi(r, R), r.attivita, metodoDi(r)));
  if (!conSerate) return { voluti: base, info, bloccato: false };
  const att = {}, ser = {};
  totali.filter(r => r.attivita === SERATE && !r.stima).forEach(r => { const k = metodoDi(r); att[k] = (att[k] || 0) + cent(r.importo); });
  serate.forEach(x => { const k = metodoDi(x); ser[k] = (ser[k] || 0) + cent(x.importo); });
  const bloccato = [...new Set([...Object.keys(att), ...Object.keys(ser)])].some(k => (att[k] || 0) !== (ser[k] || 0));
  const perData = {}, altri = {};
  for (const x of serate) {
    const k = metodoDi(x);
    if (k === 'POS') (perData[x.data] = perData[x.data] || []).push(x);
    else { const g = altri[k] || (altri[k] = { mese: x.mese, attivita: SERATE, metodo: k, importo: 0, quantita: 0, stima: false }); g.importo += x.importo; g.quantita += x.quantita; }
  }
  const dalleSerate = [
    ...Object.keys(perData).sort().map(d => dai(movimentoSerata(d, perData[d], R), SERATE, 'POS')),
    ...Object.values(altri).map(g => dai(movimentoDi({ ...g, importo: Math.round(g.importo * 100) / 100 }, R), SERATE, g.metodo))
  ];
  return { voluti: base.concat(dalleSerate), info, bloccato };
}

function statoMese(ctx, mese, voluti, bloccato, usati) {
  const esistenti = ctx.db.movimenti.filter(m => String(m.id).startsWith(`pal-${mese}-`));
  const per = Object.fromEntries(esistenti.map(m => [m.id, m]));
  const nuovi = [], aggiornati = [];
  for (const v of voluti) {
    const m = per[v.id];
    if (!m) nuovi.push(v);
    else if (m.eliminato) { if (m.documento === TOLTO) aggiornati.push({ m, v }); }
    else if (Math.abs(Number(m.importo) - v.importo) > 0.004) aggiornati.push({ m, v });
  }
  const ids = new Set(voluti.map(v => v.id));
  const obsoleti = esistenti.filter(m => !m.eliminato && !ids.has(m.id));
  const mancano = nuovi.some(v => !v.categoria || !v.conto);
  const inBanca = [...obsoleti.map(m => m.id), ...aggiornati.map(x => x.m.id)].filter(id => usati.has(id)).length;
  return { voluti, nuovi, aggiornati, obsoleti, mancano, bloccato, inBanca, daFare: nuovi.length + aggiornati.length + obsoleti.length, registrati: esistenti.filter(m => !m.eliminato).length };
}

function registra(ctx, st) {
  const chi = ctx.utente.nome, ora = new Date().toISOString();
  for (const v of st.nuovi) salva('movimenti', { ...v, inseritoDa: chi, inseritoIl: ora, eliminato: false }, chi, `${v.descrizione} ${euro(v.importo)}`);
  for (const { m, v } of st.aggiornati) salva('movimenti', { ...m, importo: v.importo, data: v.data, nota: v.nota, documento: v.documento, eliminato: false, modificatoDa: chi, modificatoIl: ora }, chi, m.eliminato ? `${v.descrizione}: rimesso ${euro(v.importo)}` : `${v.descrizione}: ${euro(m.importo)} → ${euro(v.importo)}`);
  for (const m of st.obsoleti) salva('movimenti', { ...m, eliminato: true, documento: TOLTO, modificatoDa: chi, modificatoIl: ora }, chi, `${m.descrizione}: tolto, non più nel ponte`);
  return st.daFare;
}

export default {
  id: 'palestra',
  titolo: 'Palestra',
  disegna(el, ctx) {
    const google = ctx.modalita === 'google';
    const id = String(ctx.db.impostazioni.ponteId || '');
    if (!google) { const serate = serateDiProva(); mostra(el, ctx, righeDiProva(ctx.anno, serate), serate, null, true); return; }
    if (!id) { collega(el, ctx); return; }
    el.innerHTML = '<div class="scheletro"><div></div><div></div><div></div></div>';
    leggiPonteSerate(id)
      .then(p => mostra(el, ctx, p.totali, p.serate, id, false))
      .catch(e => {
        el.innerHTML = `<div class="spiega warn">Non riesco a leggere il foglio ponte: ${esc(e.message)}</div>`;
      });
  }
};

function collega(el, ctx) {
  el.innerHTML = `<div class="griglia g2">
    <div class="carta"><h2>Collega il gestionale della palestra</h2>
      <p class="muto" style="margin-top:0">Si crea un foglio "Ponte palestra" in questo account e lo si condivide con l'account Google della palestra.
      La palestra ci scrive ogni ora solo i totali mensili degli incassi, senza nomi.</p>
      <label class="campo">Account Google della palestra
        <input type="email" id="ponteAccount" autocomplete="off" spellcheck="false" value="${esc(ctx.db.impostazioni.ponteAccount || '')}"></label>
      <button class="b b-pri" id="creaPonte" type="button">Crea il foglio ponte</button>
      <div class="err" id="ponteErr" role="alert"></div>
    </div></div>`;
  const btn = el.querySelector('#creaPonte'), err = el.querySelector('#ponteErr');
  btn.onclick = async () => {
    const account = el.querySelector('#ponteAccount').value.trim().toLowerCase();
    if (!EMAIL.test(account)) { err.textContent = 'Scrivi un indirizzo email valido.'; return; }
    btn.disabled = true; err.textContent = 'Creo il foglio ponte…';
    try {
      const id = await creaPonte();
      salvaImpostazioni({ ponteId: id, ponteAccount: account }, ctx.utente.nome);
      try { await condividiPonte(id, account); ctx.avviso('Foglio ponte creato e condiviso con la palestra.'); }
      catch (e) { ctx.avviso('Foglio ponte creato, ma la condivisione non è riuscita: ' + e.message); }
      ctx.ridisegna();
    } catch (e) { err.textContent = 'Creazione non riuscita: ' + e.message; btn.disabled = false; }
  };
}

function mostra(el, ctx, righe, serate, id, prova) {
  const anno = String(ctx.anno);
  const R = regole(ctx);
  const delAnno = righe.filter(r => r.mese.startsWith(anno));
  const tot = { tutto: 0, stima: 0 };
  const perAtt = Object.fromEntries(ATTIVITA.map(a => [a, 0]));
  const perMet = Object.fromEntries(METODI.map(m => [m, 0]));
  const mesi = Array.from({ length: 12 }, () => ({ att: Object.fromEntries(ATTIVITA.map(a => [a, 0])), met: Object.fromEntries(METODI.map(m => [m, 0])), tot: 0, stima: false, righe: [] }));
  for (const r of delAnno) {
    const m = mesi[Number(r.mese.slice(5, 7)) - 1];
    const met = metodoDi(r);
    m.righe.push(r);
    m.att[r.attivita] = (m.att[r.attivita] || 0) + r.importo;
    m.met[met] += r.importo; m.tot += r.importo; m.stima = m.stima || r.stima;
    perAtt[r.attivita] = (perAtt[r.attivita] || 0) + r.importo;
    perMet[met] += r.importo; tot.tutto += r.importo; if (r.stima) tot.stima += r.importo;
  }
  const conSerate = serate !== null;
  const serAnno = conSerate ? serate.filter(x => x.data.startsWith(anno)) : [];
  const usati = new Set(ctx.db.banca.filter(x => !x.eliminato).flatMap(collegatiDi));
  const servono = new Set();
  const stati = mesi.map((m, i) => {
    const mese = `${anno}-${String(i + 1).padStart(2, '0')}`;
    const vm = volutiMese(m.righe, conSerate ? serAnno.filter(x => x.mese === mese) : null, R);
    const st = statoMese(ctx, mese, vm.voluti, vm.bloccato, usati);
    st.nuovi.forEach(v => {
      const k = vm.info.get(v.id);
      if (!v.categoria) servono.add('cat:' + k.att);
      if (!v.conto) servono.add('conto:' + k.met);
    });
    return st;
  });
  const pronti = stati.filter(s => s.daFare && !s.mancano && !s.bloccato);
  const ultimo = righe.reduce((u, r) => r.aggiornato > u ? r.aggiornato : u, '');
  const vecchio = ultimo && (Date.now() - new Date(ultimo).getTime()) > 2 * 864e5;
  const quando = ultimo ? new Date(ultimo).toLocaleString('it-IT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
  const metodiUsati = METODI.filter(m => perMet[m]);
  const catE = ctx.db.categorie.filter(c => c.tipo === 'E' && c.attiva !== false);
  const sel = (chiave, valore, opzioni, manca) => `<select data-regola="${esc(chiave)}"${manca ? ' style="border-color:var(--warn)"' : ''}><option value="">Scegli…</option>${opzioni.map(o => `<option value="${esc(o.id)}"${o.id === valore ? ' selected' : ''}>${esc(o.nome)}</option>`).join('')}</select>`;
  const cellaStato = (s, i) => {
    if (s.bloccato) return '<span class="pillola warn" title="Vendite serate e Totali non coincidono: la palestra sta aggiornando il ponte. Riprova tra poco.">in aggiornamento</span>';
    if (!s.voluti.length && !s.registrati) return '<span class="muto">–</span>';
    if (!s.daFare) return '<span class="pillola">registrato</span>';
    if (s.mancano) return '<span class="pillola warn">manca categoria o conto</span>';
    return `<button class="b" type="button" data-registra="${i}">${s.registrati ? 'Aggiorna' : 'Registra'}</button>${s.inBanca ? ` <span class="pillola warn" title="Uno o più movimenti da cambiare sono già abbinati a righe della banca: quelle righe torneranno da sistemare.">${s.inBanca} in banca</span>` : ''}`;
  };

  el.innerHTML = `<div class="griglia" style="gap:16px">
    ${prova ? '<div class="spiega">Dati di prova: con i dati veri qui compaiono i totali scritti dal gestionale della palestra.</div>' : ''}
    ${!prova && !righe.length ? '<div class="spiega">Il foglio ponte è pronto. I totali compaiono quando il gestionale della palestra li scrive (ogni ora).</div>' : ''}
    ${vecchio ? `<div class="spiega warn">L'ultimo aggiornamento dalla palestra è del ${esc(quando)}: controlla che il gestionale della palestra funzioni.</div>` : ''}
    <div class="griglia g4">
      <div class="carta cifra"><span class="et">Incassi palestra ${anno}</span><span class="val num e">${euro(tot.tutto)}</span><span class="nota">${tot.stima ? `di cui ${euro(tot.stima)} stimati` : 'tutti registrati'}</span></div>
      ${ATTIVITA.map(a => `<div class="carta cifra"><span class="et">${esc(a)}</span><span class="val num">${euro(perAtt[a] || 0)}</span><span class="nota">${a === SERATE ? (conSerate ? 'ingressi e carnet venduti alle serate' : 'stima: presenze paganti × prezzo a serata') : 'abbonamenti pagati'}</span></div>`).join('')}
      <div class="carta cifra"><span class="et">Ultimo aggiornamento</span><span class="val" style="font-size:18px">${quando ? esc(quando) : '–'}</span><span class="nota">${prova ? 'dati di prova' : 'scritto dalla palestra'}</span></div>
    </div>
    <div class="carta"><h2>Mese per mese · ${anno}</h2>
      ${delAnno.length ? `<div style="overflow-x:auto"><table class="tab-dati">
        <tr><th>Mese</th>${ATTIVITA.map(a => `<th class="num">${esc(a)}</th>`).join('')}<th class="num">Totale</th>${metodiUsati.map(m => `<th class="num muto">${esc(m)}</th>`).join('')}<th>Movimenti</th></tr>
        ${mesi.map((m, i) => m.tot || stati[i].registrati ? `<tr><td>${MESI[i]}${m.stima ? ' <span class="pillola">stima</span>' : ''}</td>${ATTIVITA.map(a => `<td class="num">${m.att[a] ? euro(m.att[a]) : '–'}</td>`).join('')}<td class="num"><b>${euro(m.tot)}</b></td>${metodiUsati.map(k => `<td class="num muto">${m.met[k] ? euro(m.met[k]) : '–'}</td>`).join('')}<td>${cellaStato(stati[i], i)}</td></tr>` : '').join('')}
        <tr><td><b>Totale</b></td>${ATTIVITA.map(a => `<td class="num"><b>${euro(perAtt[a] || 0)}</b></td>`).join('')}<td class="num"><b>${euro(tot.tutto)}</b></td>${metodiUsati.map(k => `<td class="num muto"><b>${euro(perMet[k])}</b></td>`).join('')}<td>${pronti.length > 1 ? `<button class="b b-pri" type="button" id="registraTutto">Registra tutti (${pronti.length} mesi)</button>` : ''}</td></tr>
      </table></div>` : `<p class="muto">Nessun incasso della palestra nel ${anno}.</p>`}
      <p class="muto" style="margin-bottom:0">Solo totali: il ponte non contiene nomi né dati personali. "Non indicato" = metodo di pagamento non registrato nella palestra.</p>
    </div>
    ${conSerate ? serateCarta(ctx, serate, serAnno, anno, usati) : ''}
    <div class="carta"><h2>Come finiscono nei movimenti</h2>
      <p class="muto" style="margin-top:0">Ogni mese diventa un'entrata per attività e metodo di pagamento, datata all'ultimo giorno del mese.${conSerate ? ' Le aperture serali pagate col POS diventano invece un\'entrata per ogni serata, così si abbinano agli accrediti in banca.' : ''}
      Se la palestra corregge un importo, il mese torna "da aggiornare". Un movimento eliminato a mano dai movimenti non viene ricreato.</p>
      <div class="griglia g2">
        <div><h3 style="margin:0 0 8px;font-size:14px">Categoria</h3>
          <table class="tab-dati">${ATTIVITA.map(a => `<tr><td>${esc(a)}</td><td>${sel('cat:' + a, R.cat[a], catE, servono.has('cat:' + a))}</td></tr>`).join('')}</table></div>
        <div><h3 style="margin:0 0 8px;font-size:14px">Conto</h3>
          <table class="tab-dati">${METODI.map(m => `<tr><td>${esc(m)}</td><td>${sel('conto:' + m, R.conto[m], ctx.db.conti, servono.has('conto:' + m))}</td></tr>`).join('')}</table></div>
      </div>
      <label style="display:flex;gap:8px;align-items:center;margin-top:12px"><input type="checkbox" id="palStime"${R.stime ? ' checked' : ''}>
        Registra anche gli importi stimati (aperture serali adulti, abbonamenti ricostruiti dai vecchi calendari)</label>
    </div>
    ${prova ? '' : `<div class="griglia g2">
      <div class="carta"><h2>Foglio ponte</h2>
        <ul class="elenco">
          <li><span>Foglio</span><a href="https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit" target="_blank" rel="noopener">apri il ponte</a></li>
          <li><span>Account della palestra</span><span class="muto">${esc(ctx.db.impostazioni.ponteAccount || '–')}</span></li>
        </ul></div>
      <div class="carta"><h2>Chi può aprire il ponte</h2><div id="accessiPonte"><span class="muto">Controllo in corso…</span></div></div>
    </div>`}
  </div>`;

  const salvaRegole = () => {
    salvaImpostazioni({ palRegole: JSON.stringify({ cat: R.cat, conto: R.conto, stime: R.stime }) }, ctx.utente.nome);
    mostra(el, ctx, righe, serate, id, prova);
  };
  el.querySelectorAll('[data-regola]').forEach(s => s.onchange = () => {
    const [tipo, chiave] = [s.dataset.regola.slice(0, s.dataset.regola.indexOf(':')), s.dataset.regola.slice(s.dataset.regola.indexOf(':') + 1)];
    R[tipo][chiave] = s.value;
    salvaRegole();
  });
  el.querySelector('#palStime').onchange = e => { R.stime = e.target.checked; salvaRegole(); };
  el.querySelectorAll('[data-registra]').forEach(b => b.onclick = () => {
    const n = registra(ctx, stati[Number(b.dataset.registra)]);
    ctx.avviso(`${MESI_LUNGHI[Number(b.dataset.registra)]} ${anno}: ${n} ${n === 1 ? 'movimento registrato' : 'movimenti registrati'}.`);
    mostra(el, ctx, righe, serate, id, prova);
  });
  const tutto = el.querySelector('#registraTutto');
  if (tutto) tutto.onclick = () => {
    if (tutto.dataset.conferma !== '1') { tutto.dataset.conferma = '1'; tutto.textContent = `Conferma: registra ${pronti.length} mesi`; return; }
    const n = pronti.reduce((t, s) => t + registra(ctx, s), 0);
    ctx.avviso(`${n} movimenti della palestra registrati.`);
    mostra(el, ctx, righe, serate, id, prova);
  };
  const ms = el.querySelector('#meseSerate');
  if (ms) ms.onchange = () => { meseSerate = ms.value; mostra(el, ctx, righe, serate, id, prova); };
  if (!prova) accessi(el.querySelector('#accessiPonte'), ctx, id);
}

function serateCarta(ctx, serate, serAnno, anno, usati) {
  const { db } = ctx;
  const mesiSer = [...new Set(serAnno.map(x => x.mese))].sort();
  if (!mesiSer.length) return `<div class="carta"><h2>Aperture serali · serata per serata</h2><p class="muto" style="margin:0">Nessuna serata nel ${anno}.</p></div>`;
  const mese = mesiSer.includes(meseSerate) ? meseSerate : mesiSer[mesiSer.length - 1];
  const perId = Object.fromEntries(db.movimenti.map(m => [m.id, m]));
  const bancaDi = {};
  db.banca.filter(r => !r.eliminato).forEach(r => collegatiDi(r).forEach(id => { bancaDi[id] = r; }));
  const giorni = {};
  for (const x of serAnno) {
    const g = giorni[x.data] || (giorni[x.data] = { data: x.data, contanti: 0, pos: 0, altro: 0, voci: {} });
    const k = metodoDi(x);
    if (k === 'POS') g.pos += x.importo; else if (k === 'Contanti') g.contanti += x.importo; else g.altro += x.importo;
    g.voci[x.voce] = (g.voci[x.voce] || 0) + x.quantita;
  }
  const idPos = d => `pal-${d.slice(0, 7)}-serata-${d.slice(8, 10)}-pos`;
  const posAperti = Object.values(giorni).filter(g => g.pos > 0.004 && !usati.has(idPos(g.data)));
  const V = versamentiPalestra(db, serate);
  const versAnno = V.elenco.filter(v => v.a.startsWith(anno));
  const vendite = g => Object.entries(g.voci).map(([v, q]) => /singolo/i.test(v) ? `${q} ${q === 1 ? 'ingresso' : 'ingressi'}` : /carnet/i.test(v) ? `${q} carnet` : 'senza dettaglio').join(' · ');
  const statoPos = g => {
    if (g.pos < 0.005) return '<span class="muto">–</span>';
    const m = perId[idPos(g.data)], r = bancaDi[idPos(g.data)];
    if (r) return `<span class="pillola ok">accreditato il ${dataIt(r.data)}</span>`;
    if (m && !m.eliminato) return '<span class="pillola warn">da abbinare</span>';
    return '<span class="muto">da registrare</span>';
  };
  const differenza = d => Math.abs(d) < 0.005 ? '<span class="muto">pari</span>' : d > 0 ? `<span class="u">${euro(d)}</span> <small class="muto">restano in palestra</small>` : `<span class="e">${euro(-d)}</span> <small class="muto">versati in più</small>`;
  const righeMese = Object.values(giorni).filter(g => g.data.startsWith(mese)).sort((a, b) => a.data.localeCompare(b.data));
  const tot = righeMese.reduce((t, g) => ({ c: t.c + g.contanti, p: t.p + g.pos }), { c: 0, p: 0 });
  return `<div class="carta"><h2>Aperture serali · serata per serata</h2>
      <div class="griglia g4" style="margin-bottom:12px">
        <div class="carta cifra"><span class="et">POS da abbinare</span><span class="val num ${posAperti.length ? 'u' : 'e'}">${euro(posAperti.reduce((t, g) => t + g.pos, 0))}</span><span class="nota">${posAperti.length ? `${posAperti.length} ${posAperti.length === 1 ? 'serata' : 'serate'}: si abbinano in Banca agli accrediti POS` : 'tutte abbinate agli accrediti'}</span></div>
        <div class="carta cifra"><span class="et">Contanti non ancora versati</span><span class="val num">${euro(V.dopo.contanti)}</span><span class="nota">${V.dopo.da ? `serate dopo il versamento del ${dataIt(V.dopo.da)}` : 'nessun versamento dalla cassa palestra'}</span></div>
      </div>
      <div class="filtri" style="margin:0 0 8px"><select id="meseSerate" aria-label="Mese">${mesiSer.map(m => `<option value="${m}"${m === mese ? ' selected' : ''}>${MESI[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}</option>`).join('')}</select></div>
      <div style="overflow-x:auto"><table class="tab-dati">
        <tr><th>Serata</th><th>Vendite</th><th class="num">Contanti</th><th class="num">POS</th><th>POS in banca</th></tr>
        ${righeMese.map(g => `<tr><td>${dataIt(g.data)}</td><td class="muto">${esc(vendite(g))}</td><td class="num">${g.contanti ? euro(g.contanti) : '–'}</td><td class="num">${g.pos ? euro(g.pos) : '–'}</td><td>${statoPos(g)}</td></tr>`).join('')}
        <tr><td><b>Totale</b></td><td></td><td class="num"><b>${euro(tot.c)}</b></td><td class="num"><b>${euro(tot.p)}</b></td><td></td></tr>
      </table></div>
      <h3 style="margin:16px 0 8px;font-size:14px">Versamenti della cassa palestra · ${anno}</h3>
      ${versAnno.length ? `<div style="overflow-x:auto"><table class="tab-dati">
        <tr><th>Versamento</th><th>Serate</th><th class="num">Contanti delle serate</th><th class="num">Versato</th><th class="num">Differenza</th></tr>
        ${versAnno.map(v => `<tr><td>${dataIt(v.a)}</td><td class="muto">${v.serate} ${v.serate === 1 ? 'serata' : 'serate'}${v.da ? ` dal ${dataIt(v.da)}` : ''}</td><td class="num">${euro(v.contanti)}</td><td class="num">${euro(v.versato)}</td><td class="num">${differenza(v.diff)}</td></tr>`).join('')}
      </table></div>` : '<p class="muto" style="margin:0">Nessun versamento dalla cassa palestra registrato quest\'anno. I versamenti si registrano in Banca come spostamento dalla Cassa palestra.</p>'}
      <p class="muto" style="margin-bottom:0">Contano solo i contanti delle aperture serali: se in un versamento ci sono anche abbonamenti dei corsi giovani pagati in contanti, la differenza li comprende.</p>
    </div>`;
}

async function accessi(box, ctx, id) {
  const RUOLO = { owner: 'proprietario', writer: 'può modificare', commenter: 'può commentare', reader: 'può vedere' };
  const account = String(ctx.db.impostazioni.ponteAccount || '').toLowerCase();
  try {
    const elenco = await accessiFoglio(id);
    const aperto = elenco.filter(p => p.type === 'anyone' || p.type === 'domain');
    const altri = elenco.filter(p => p.type === 'user' && p.role !== 'owner' && String(p.emailAddress).toLowerCase() !== account);
    const condiviso = elenco.some(p => String(p.emailAddress).toLowerCase() === account);
    box.innerHTML = (aperto.length || altri.length
      ? '<div class="spiega warn" style="margin-bottom:10px"><b>Attenzione:</b> il ponte è aperto anche ad altri. Lascia solo l\'account della palestra.</div>'
      : condiviso ? '<div class="spiega" style="margin-bottom:10px">Con restrizioni: solo questo account e quello della palestra.</div>' : '') +
      `<ul class="elenco">${elenco.map(p => `<li><span>${esc(p.emailAddress || p.displayName || (p.type === 'anyone' ? 'Chiunque abbia il link' : p.domain || p.type))}</span><span class="muto">${RUOLO[p.role] || esc(p.role)}</span></li>`).join('')}</ul>` +
      (!condiviso && account ? `<div class="spiega warn" style="margin:10px 0">Il ponte non è ancora condiviso con ${esc(account)}.</div><button class="b b-pri" id="condividi" type="button">Condividi con la palestra</button><div class="err" id="condErr"></div>` : '');
    const b = box.querySelector('#condividi');
    if (b) b.onclick = async () => {
      b.disabled = true;
      try { await condividiPonte(id, account); ctx.avviso('Ponte condiviso con la palestra.'); accessi(box, ctx, id); }
      catch (e) { box.querySelector('#condErr').textContent = 'Condivisione non riuscita: ' + e.message; b.disabled = false; }
    };
  } catch (e) {
    box.innerHTML = `<span class="muto">Elenco non disponibile: ${esc(e.message)}</span>`;
  }
}
