import { euro, esc, MESI, oggi } from '../modello.js';
import { creaPonte, condividiPonte, leggiPonte, accessiFoglio, salvaImpostazioni, salva } from '../dati.js';

const ATTIVITA = ['Corsi giovani', 'Aperture serali adulti'];
const METODI = ['Contanti', 'POS', 'Bonifico', 'Non indicato'];
const MESI_LUNGHI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const TOLTO = 'Ponte palestra (tolto)';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const codice = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const metodoDi = r => METODI.includes(r.metodo) ? r.metodo : 'Non indicato';

function righeDiProva(anno) {
  const out = [];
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
      out.push({ mese, attivita: 'Aperture serali adulti', metodo: 'Non indicato', importo: p * 4, quantita: p, stima: true });
    }
  }
  return out;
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

function statoMese(ctx, mese, righeMese, R) {
  const voluti = righeMese.filter(r => R.stime || !r.stima).map(r => movimentoDi(r, R));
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
  return { voluti, nuovi, aggiornati, obsoleti, mancano, daFare: nuovi.length + aggiornati.length + obsoleti.length, registrati: esistenti.filter(m => !m.eliminato).length };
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
    if (!google) { mostra(el, ctx, righeDiProva(ctx.anno), null, true); return; }
    if (!id) { collega(el, ctx); return; }
    el.innerHTML = '<div class="scheletro"><div></div><div></div><div></div></div>';
    leggiPonte(id)
      .then(righe => mostra(el, ctx, righe, id, false))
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

function mostra(el, ctx, righe, id, prova) {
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
  const stati = mesi.map((m, i) => statoMese(ctx, `${anno}-${String(i + 1).padStart(2, '0')}`, m.righe, R));
  const pronti = stati.filter(s => s.daFare && !s.mancano);
  const servono = new Set();
  stati.forEach(s => s.nuovi.forEach(v => {
    const r = delAnno.find(x => movimentoDi(x, R).id === v.id);
    if (!v.categoria) servono.add('cat:' + r.attivita);
    if (!v.conto) servono.add('conto:' + metodoDi(r));
  }));
  const ultimo = righe.reduce((u, r) => r.aggiornato > u ? r.aggiornato : u, '');
  const vecchio = ultimo && (Date.now() - new Date(ultimo).getTime()) > 2 * 864e5;
  const quando = ultimo ? new Date(ultimo).toLocaleString('it-IT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
  const metodiUsati = METODI.filter(m => perMet[m]);
  const catE = ctx.db.categorie.filter(c => c.tipo === 'E' && c.attiva !== false);
  const sel = (chiave, valore, opzioni, manca) => `<select data-regola="${esc(chiave)}"${manca ? ' style="border-color:var(--warn)"' : ''}><option value="">Scegli…</option>${opzioni.map(o => `<option value="${esc(o.id)}"${o.id === valore ? ' selected' : ''}>${esc(o.nome)}</option>`).join('')}</select>`;
  const cellaStato = (s, i) => {
    if (!s.voluti.length && !s.registrati) return '<span class="muto">–</span>';
    if (!s.daFare) return '<span class="pillola">registrato</span>';
    if (s.mancano) return '<span class="pillola warn">manca categoria o conto</span>';
    return `<button class="b" type="button" data-registra="${i}">${s.registrati ? 'Aggiorna' : 'Registra'}</button>`;
  };

  el.innerHTML = `<div class="griglia" style="gap:16px">
    ${prova ? '<div class="spiega">Dati di prova: con i dati veri qui compaiono i totali scritti dal gestionale della palestra.</div>' : ''}
    ${!prova && !righe.length ? '<div class="spiega">Il foglio ponte è pronto. I totali compaiono quando il gestionale della palestra li scrive (ogni ora).</div>' : ''}
    ${vecchio ? `<div class="spiega warn">L'ultimo aggiornamento dalla palestra è del ${esc(quando)}: controlla che il gestionale della palestra funzioni.</div>` : ''}
    <div class="griglia g4">
      <div class="carta cifra"><span class="et">Incassi palestra ${anno}</span><span class="val num e">${euro(tot.tutto)}</span><span class="nota">${tot.stima ? `di cui ${euro(tot.stima)} stimati` : 'tutti registrati'}</span></div>
      ${ATTIVITA.map(a => `<div class="carta cifra"><span class="et">${esc(a)}</span><span class="val num">${euro(perAtt[a] || 0)}</span><span class="nota">${a === 'Aperture serali adulti' ? 'stima: presenze paganti × prezzo a serata' : 'abbonamenti pagati'}</span></div>`).join('')}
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
    <div class="carta"><h2>Come finiscono nei movimenti</h2>
      <p class="muto" style="margin-top:0">Ogni mese diventa un'entrata per attività e metodo di pagamento, datata all'ultimo giorno del mese.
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
    mostra(el, ctx, righe, id, prova);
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
    mostra(el, ctx, righe, id, prova);
  });
  const tutto = el.querySelector('#registraTutto');
  if (tutto) tutto.onclick = () => {
    if (tutto.dataset.conferma !== '1') { tutto.dataset.conferma = '1'; tutto.textContent = `Conferma: registra ${pronti.length} mesi`; return; }
    const n = pronti.reduce((t, s) => t + registra(ctx, s), 0);
    ctx.avviso(`${n} movimenti della palestra registrati.`);
    mostra(el, ctx, righe, id, prova);
  };
  if (!prova) accessi(el.querySelector('#accessiPonte'), ctx, id);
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
