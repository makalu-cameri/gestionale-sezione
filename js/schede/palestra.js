import { euro, esc, MESI, oggi, dataIt, versamentiPalestra, collegatiDi, SERATE, GIOVANI, attivitaPalestra, movimentoTransazione, POS_TRANSITO } from '../modello.js';
import { chiediPalestra, creaPonte, condividiPonte, leggiPonteTutto, accessiFoglio, salvaImpostazioni, salvaMolti, ponteSimulazione, caricaPonteSimulazione, dimenticaPassi } from '../dati.js';
import { saldiVeri, metodoMov, metodoRiga } from './banca.js';

const ATTIVITA = [SERATE, GIOVANI];
const METODI = ['Contanti', 'POS', 'Bonifico', 'Non indicato'];
const MESI_LUNGHI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const TOLTO = 'Ponte palestra (tolto)';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VUOTO = { nuovi: [], aggiornati: [], obsoleti: [], registrati: 0, senza: 0, bloccato: false, mancano: false, inBanca: 0, daFare: 0 };
const codice = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const codiceAtt = a => a === GIOVANI ? 'corsigiovani' : codice(a);
const metodoDi = r => METODI.includes(r.metodo) ? r.metodo : 'Non indicato';
const CON_CONTO = ['Contanti', 'POS', 'Bonifico'];
const senzaMetodo = r => !CON_CONTO.includes(metodoDi(r));
const due = n => String(n).padStart(2, '0');
const stimato = m => /^pal-\d{4}-\d{2}-.+-s$/.test(String(m.id));

function regole(ctx) {
  let r = {};
  try { r = JSON.parse(ctx.db.impostazioni.palRegole || '{}') || {}; } catch (e) { r = {}; }
  const conti = ctx.db.conti;
  const cassaPal = (conti.find(c => c.tipo === 'cassa' && /palestra/i.test(c.nome)) || {}).id || '';
  const banca = (conti.find(c => c.tipo === 'banca') || {}).id || '';
  const cat = Object.fromEntries(ATTIVITA.map(a => [a, '']));
  for (const [k, v] of Object.entries(r.cat || {})) if (v && (k === attivitaPalestra(k) || !cat[attivitaPalestra(k)])) cat[attivitaPalestra(k)] = v;
  const conto = Object.assign({ Contanti: cassaPal, POS: banca, Bonifico: banca }, r.conto);
  delete conto['Non indicato'];
  return { cat, conto };
}

function dataMov(mese) {
  const [a, m] = mese.split('-').map(Number);
  const fine = `${mese}-${due(new Date(a, m, 0).getDate())}`;
  return fine > oggi() ? oggi() : fine;
}

function movimentoDi(r, R) {
  const metodo = metodoDi(r);
  const cosa = r.attivita === GIOVANI ? (r.quantita === 1 ? 'abbonamento' : 'abbonamenti') : 'presenze paganti';
  return {
    id: `pal-${r.mese}-${codiceAtt(r.attivita)}-${codice(metodo)}`,
    data: dataMov(r.mese),
    descrizione: `Palestra · ${r.attivita} · ${MESI_LUNGHI[Number(r.mese.slice(5, 7)) - 1]} ${r.mese.slice(0, 4)}`,
    importo: r.importo, tipo: 'E',
    categoria: R.cat[r.attivita] || '', conto: R.conto[metodo] || '', contoDest: '',
    documento: 'Ponte palestra',
    nota: `Dal gestionale della palestra: totale del mese, ${r.quantita} ${cosa}, pagamento ${metodo.toLowerCase()}.`
  };
}

const soloNome = (m, v) => !m.eliminato && Math.abs(Number(m.importo) - v.importo) <= 0.004 && m.data === v.data;

const diverso = (m, v) => Math.abs(Number(m.importo) - v.importo) > 0.004
  || /Corsi giovani/i.test(m.descrizione || '')
  || (v.id.startsWith('pal-t-') && (m.data !== v.data || m.descrizione !== v.descrizione));

const primoMese = tx => tx.reduce((p, t) => !p || t.mese < p ? t.mese : p, '');

function piano(ctx, totali, tx, R) {
  const conTx = new Set(tx.map(t => `${t.mese}|${t.attivita}`));
  const meseTx = new Set(tx.map(t => t.mese)), primo = primoMese(tx);
  const voluti = [
    ...tx.filter(t => !senzaMetodo(t)).map(t => movimentoTransazione(t, R)),
    ...totali.filter(r => !conTx.has(`${r.mese}|${r.attivita}`) && !r.stima && !senzaMetodo(r)).map(r => movimentoDi(r, R))
  ];
  const per = new Map(ctx.db.movimenti.filter(m => String(m.id).startsWith('pal-')).map(m => [m.id, m]));
  const usati = new Set(ctx.db.banca.filter(x => !x.eliminato).flatMap(collegatiDi));
  const mesi = {}, ids = new Set();
  const di = mese => mesi[mese] || (mesi[mese] = { nuovi: [], aggiornati: [], obsoleti: [], registrati: 0, senza: 0, bloccato: false });
  tx.filter(senzaMetodo).forEach(t => { di(t.mese).senza++; });
  totali.filter(r => !conTx.has(`${r.mese}|${r.attivita}`) && !r.stima && senzaMetodo(r)).forEach(r => { di(r.mese).senza += r.quantita || 1; });
  for (const v of voluti) {
    if (ids.has(v.id)) continue;
    ids.add(v.id);
    const s = di(v.data.slice(0, 7)), m = per.get(v.id);
    if (!m) s.nuovi.push(v);
    else if (m.eliminato) { if (m.documento === TOLTO) s.aggiornati.push({ m, v }); }
    else if (diverso(m, v)) s.aggiornati.push({ m, v });
  }
  for (const m of per.values()) {
    if (m.eliminato || stimato(m)) continue;
    const t = String(m.id).startsWith('pal-t-');
    const mese = t ? String(m.data).slice(0, 7) : (/^pal-(\d{4}-\d{2})-/.exec(m.id) || [, String(m.data).slice(0, 7)])[1];
    const s = di(mese);
    s.registrati++;
    if (ids.has(m.id)) continue;
    if (t && !meseTx.has(mese) && !(primo && mese > primo)) s.bloccato = true;
    else s.obsoleti.push(m);
  }
  for (const s of Object.values(mesi)) {
    s.mancano = s.nuovi.some(v => !v.categoria || !v.conto);
    s.inBanca = [...s.obsoleti.map(m => m.id), ...s.aggiornati.filter(x => !soloNome(x.m, x.v)).map(x => x.m.id)].filter(id => usati.has(id)).length;
    s.daFare = s.nuovi.length + s.aggiornati.length + s.obsoleti.length;
  }
  return mesi;
}

const DIVIDERE = 'Da dividere';
function attivitaMov(m) {
  const id = String(m.id), nota = /gestionale della palestra: ([^,]+),/i.exec(m.nota || '');
  if (id.startsWith('pal-t-')) return nota ? attivitaPalestra(nota[1]) : DIVIDERE;
  const t = String(m.descrizione || '');
  return /giovan|bambin/i.test(t) ? GIOVANI : /apertur|adulti|carnet/i.test(t) ? SERATE : DIVIDERE;
}
function metodoIncasso(db, m, righe) {
  const conto = db.conti.find(c => c.id === m.conto), id = String(m.id);
  if (conto && conto.tipo === 'cassa' && conto.id !== POS_TRANSITO) return 'Contanti';
  const mese = /-(pos|bonifico|contanti)$/.exec(id), dalNome = metodoMov(db, { ...m, nota: id.startsWith('pal-') ? m.nota : '', documento: '' }), riga = righe.get(id);
  return [mese && { pos: 'POS', bonifico: 'Bonifico', contanti: 'Contanti' }[mese[1]], dalNome, riga && metodoRiga(riga)].find(x => CON_CONTO.includes(x)) || 'Non indicato';
}

function incassiRegistrati(ctx, R, anno) {
  const nomi = Object.fromEntries(ctx.db.categorie.map(c => [c.id, c.nome]));
  const cats = new Set([...Object.values(R.cat).filter(Boolean), ...['pal_soci', 'pal_terzi'].filter(c => c in nomi)]);
  const scelti = ctx.db.movimenti.filter(m => !m.eliminato && m.tipo === 'E' && String(m.data || '').startsWith(anno) && cats.has(m.categoria));
  const validi = scelti.filter(m => !stimato(m));
  const nomeConto = id => (ctx.db.conti.find(c => c.id === id) || {}).nome || (id ? id : 'Senza conto');
  const gruppi = chiave => {
    const per = new Map();
    for (const m of validi) {
      const k = m[chiave] || '';
      const g = per.get(k) || { id: k, nome: chiave === 'categoria' ? nomi[k] || k : nomeConto(k), tot: 0, n: 0 };
      g.tot += Number(m.importo) || 0; g.n++;
      per.set(k, g);
    }
    return [...per.values()].sort((a, b) => b.tot - a.tot);
  };
  const cat = gruppi('categoria'), conti = gruppi('conto');
  const mesi = Array.from({ length: 12 }, () => ({ tot: 0, n: 0, cat: {}, conto: {} }));
  for (const m of validi) {
    const x = mesi[Number(String(m.data).slice(5, 7)) - 1];
    if (!x) continue;
    const v = Number(m.importo) || 0;
    x.tot += v; x.n++;
    x.cat[m.categoria] = (x.cat[m.categoria] || 0) + v;
    x.conto[m.conto || ''] = (x.conto[m.conto || ''] || 0) + v;
  }
  const righe = new Map(ctx.db.banca.filter(r => !r.eliminato).flatMap(r => collegatiDi(r).map(id => [String(id), r])));
  const att = {}, met = {};
  for (const m of validi) {
    const a = attivitaMov(m), k = metodoIncasso(ctx.db, m, righe), v = Number(m.importo) || 0;
    att[a] = (att[a] || 0) + v; met[k] = (met[k] || 0) + v;
  }
  return { cat, conti, mesi, att, met, n: validi.length, tot: validi.reduce((t, m) => t + (Number(m.importo) || 0), 0), stimati: scelti.length - validi.length };
}

const incassi = n => `${n} ${n === 1 ? 'incasso' : 'incassi'}`;
const pagamenti = n => `${n} ${n === 1 ? 'pagamento' : 'pagamenti'}`;
const BREVE = { [SERATE]: 'serate', [GIOVANI]: 'giovani', Contanti: 'contanti', Bonifico: 'bonifico', 'Non indicato': 'senza metodo' };
const voci = o => Object.entries(o).filter(([, v]) => v).map(([k, v], i, t) => `<span style="white-space:nowrap">${esc(BREVE[k] || k)} ${euro(v)}${i < t.length - 1 ? ' ·' : ''}</span>`).join(' ');

function carteIncassi(I, anno, sotto, tasto = '') {
  const colonna = (nome, v) => `<div class="pf-col"><h3>${nome}</h3><div class="pf-quadri">${v.map(([t, x], i) => `<div class="pf-voce pf-${i + 1}"><span>${t}</span><b class="num">${euro(x)}</b></div>`).join('')}</div></div>`;
  const da = [['Attività giovani', I.att[GIOVANI] || 0], ['Serate', I.att[SERATE] || 0]], come = [['POS', I.met.POS || 0], ['Bonifici', I.met.Bonifico || 0], ['Contanti', I.met.Contanti || 0]];
  const altre = Object.entries(I.att).filter(([a]) => ![GIOVANI, SERATE].includes(a)).reduce((t, [, x]) => t + x, 0);
  if (altre > 0.004) da.push([DIVIDERE, altre]);
  if (I.met['Non indicato'] > 0.004) come.push(['Senza metodo', I.met['Non indicato']]);
  return `<div class="carta"><div class="pf-testa"><h2>Palestra <span class="muto">${anno}</span></h2>${tasto}</div>
      <div class="pf">${colonna('Da cosa', da)}<div class="pf-tot"><span>Incassati</span><b class="num">${euro(I.tot)}</b></div>${colonna('Come', come)}</div>
      ${sotto ? `<p class="pf-sotto">${sotto}</p>` : ''}
    </div>`;
}

function mesePerMese(I, anno, nomeMese, elenco, P) {
  const max = Math.max(...I.mesi.map(m => m.tot), 1);
  const riga = t => `<small class="muto" style="display:block">${t}</small>`;
  const ponte = (m, stato, forte) => m.tot ? `<span style="white-space:nowrap">${forte ? `<b>${m.tx ? pagamenti(m.tx) : 'dal ponte'}</b>` : m.tx ? pagamenti(m.tx) : 'totale del mese'} ${stato}</span>${riga(voci(m.met))}${riga(voci(m.att))}` : stato || '<span class="muto">–</span>';
  const nota = P ? P.nota : `${I.stimati ? `<p class="muto" style="margin-bottom:0">${I.stimati === 1 ? 'Escluso 1 movimento stimato' : `Esclusi ${I.stimati} movimenti stimati`}.</p>` : ''}`;
  return `<div class="carta"><h2>Mese per mese · ${anno}</h2>
      ${I.n ? `<div class="barre">${I.mesi.map((m, i) => `
        <div class="mese" title="${MESI[i]}: ${euro(m.tot)}, ${incassi(m.n)}">
          <div class="coppia"><div class="bar e" style="height:${m.tot / max * 100}%"></div></div>
          <small>${MESI[i]}</small></div>`).join('')}
      </div>` : ''}
      ${elenco.length ? `<div style="overflow-x:auto;margin-top:14px"><table class="tab-dati">
        <tr><th>Mese</th>${I.cat.map(c => `<th class="num">${esc(c.nome)}</th>`).join('')}<th class="num">Totale</th>${I.conti.map(c => `<th class="num muto">${esc(c.nome)}</th>`).join('')}<th class="num">Incassi</th>${P ? '<th>Dal ponte</th>' : ''}</tr>
        ${elenco.map(i => { const m = I.mesi[i]; return `<tr><td>${nomeMese(i)}</td>${I.cat.map(c => `<td class="num">${m.cat[c.id] ? euro(m.cat[c.id]) : '–'}</td>`).join('')}<td class="num"><b>${euro(m.tot)}</b></td>${I.conti.map(c => `<td class="num muto">${m.conto[c.id] ? euro(m.conto[c.id]) : '–'}</td>`).join('')}<td class="num">${m.n || '–'}</td>${P ? `<td>${ponte(P.mesi[i], P.stato(i))}</td>` : ''}</tr>`; }).join('')}
        <tr><td><b>Totale</b></td>${I.cat.map(c => `<td class="num"><b>${euro(c.tot)}</b></td>`).join('')}<td class="num"><b>${euro(I.tot)}</b></td>${I.conti.map(c => `<td class="num muto"><b>${euro(c.tot)}</b></td>`).join('')}<td class="num"><b>${I.n}</b></td>${P ? `<td>${P.anno.tot ? ponte(P.anno, '', true) : ''}</td>` : ''}</tr>
      </table></div>` : `<p class="muto">Nessun incasso della palestra nel ${anno}.</p>`}
      ${nota}
    </div>`;
}

function vistaMovimenti(I, anno, nomeMese, correnteI) {
  const elenco = I.mesi.map((m, i) => i).filter(i => I.mesi[i].n || i === correnteI);
  return `<div class="spiega"><b>Dati dai movimenti registrati, non dal gestionale della palestra.</b> Per il ${anno} il ponte non ha pagamenti: qui sotto ci sono gli incassi della palestra già registrati nei movimenti, solo da consultare. Per correggerli usa la pagina Movimenti.</div>
    ${carteIncassi(I, anno)}
    ${mesePerMese(I, anno, nomeMese, elenco)}`;
}

function registra(ctx, st, nome) {
  const chi = ctx.utente.nome, ora = new Date().toISOString();
  const record = [
    ...st.nuovi.map(v => ({ ...v, inseritoDa: chi, inseritoIl: ora, eliminato: false })),
    ...st.aggiornati.map(({ m, v }) => soloNome(m, v) && v.id.startsWith('pal-t-') ? { ...m, descrizione: v.descrizione, modificatoDa: chi, modificatoIl: ora } : ({ ...m, importo: v.importo, data: v.data, descrizione: v.descrizione, nota: v.nota, documento: v.documento, conto: String(m.id).startsWith('pal-t-') ? v.conto || m.conto : m.conto, categoria: m.categoria || v.categoria, eliminato: false, modificatoDa: chi, modificatoIl: ora })),
    ...st.obsoleti.map(m => ({ ...m, eliminato: true, documento: TOLTO, modificatoDa: chi, modificatoIl: ora }))
  ];
  const parti = [st.nuovi.length && `${st.nuovi.length} ${st.nuovi.length === 1 ? 'nuovo' : 'nuovi'}`, st.aggiornati.length && `${st.aggiornati.length} ${st.aggiornati.length === 1 ? 'aggiornato' : 'aggiornati'}`, st.obsoleti.length && `${st.obsoleti.length} ${st.obsoleti.length === 1 ? 'tolto' : 'tolti'}`].filter(Boolean);
  salvaMolti('movimenti', record, chi, `Palestra ${nome}: ${parti.join(', ')}`);
  dimenticaPassi();
  return st.daFare;
}

const NIENTE = { fatti: 0, nuovi: 0, corretti: 0, tolti: 0, inBanca: 0, mesi: 0 };

function allinea(ctx, totali, transazioni) {
  const tx = transazioni || [];
  const esito = { ...NIENTE }, primo = primoMese(tx);
  const anni = new Set([...tx, ...totali.filter(r => !r.stima)].map(r => r.mese.slice(0, 4)));
  if (!anni.size) return esito;
  const stati = piano(ctx, totali, tx, regole(ctx));
  for (const mese of Object.keys(stati).sort()) {
    const s = stati[mese];
    if (!s.daFare || s.mancano || s.bloccato || !(anni.has(mese.slice(0, 4)) || (primo && mese > primo))) continue;
    const tornati = s.aggiornati.filter(x => x.m.eliminato).length;
    esito.nuovi += s.nuovi.length + tornati; esito.corretti += s.aggiornati.length - tornati; esito.tolti += s.obsoleti.length;
    esito.fatti += registra(ctx, s, `${MESI_LUNGHI[Number(mese.slice(5, 7)) - 1]} ${mese.slice(0, 4)}`);
    esito.inBanca += s.inBanca;
    esito.mesi++;
  }
  return esito;
}

async function leggi(ctx) {
  if (ctx.modalita !== 'google') {
    const p = ponteSimulazione();
    return { totali: [], transazioni: p ? p.righe : null, id: null, prova: true, sim: p };
  }
  const id = String(ctx.db.impostazioni.ponteId || '');
  if (!id) return null;
  const p = await leggiPonteTutto(id);
  return { totali: p.totali || [], transazioni: p.transazioni, id, prova: false, sim: null };
}

let inCorso = null;

function corsa(ctx) {
  if (!inCorso) inCorso = leggi(ctx)
    .then(d => ({ d, esito: d ? allinea(ctx, d.totali, d.transazioni) : { ...NIENTE } }))
    .finally(() => { inCorso = null; });
  return inCorso;
}

export async function allineaPalestra(ctx) {
  return (await corsa(ctx)).esito;
}

let caricato = '';
export function avvisaEsito(ctx, e) {
  const prima = caricato;
  caricato = '';
  if (!e.fatti) return;
  const parti = [['registrat', e.nuovi], ['corrett', e.corretti], ['tolt', e.tolti]].filter(([, n]) => n).map(([p, n], i) => `${p}${n === 1 ? 'o' : 'i'} ${i ? n : pagamenti(n)}`);
  ctx.avviso(`${prima ? prima + ' ' : ''}Palestra: ${parti.join(', ')}.${e.inBanca ? ` ${e.inBanca} ${e.inBanca === 1 ? 'riga della banca' : 'righe della banca'} da ricontrollare.` : ''}`);
}

function aggiorna(el, ctx, d) {
  avvisaEsito(ctx, allinea(ctx, d.totali, d.transazioni));
  mostra(el, ctx, d);
}

export default {
  id: 'palestra',
  titolo: 'Palestra',
  disegna(el, ctx) {
    if (ctx.modalita === 'google' && !ctx.db.impostazioni.ponteId) { collega(el, ctx); return; }
    if (ctx.modalita === 'google') el.innerHTML = '<div class="scheletro"><div></div><div></div><div></div></div>';
    corsa(ctx)
      .then(({ d, esito }) => {
        if (!d) { collega(el, ctx); return; }
        avvisaEsito(ctx, esito);
        mostra(el, ctx, d);
      })
      .catch(e => {
        el.innerHTML = `<div class="spiega warn">Non riesco a leggere il foglio ponte: ${esc(e.message)}</div>`;
      });
  }
};

function collega(el, ctx) {
  el.innerHTML = `<div class="griglia g2">
    <div class="carta"><h2>Collega il gestionale della palestra</h2>
      <p class="muto" style="margin-top:0">Si crea un foglio "Ponte palestra" in questo account e lo si condivide con l'account Google della palestra.
      La palestra ci scrive ogni ora i pagamenti ricevuti, con il nome di chi ha pagato, e i totali mensili.</p>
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

function mostra(el, ctx, d) {
  const { totali, transazioni, id, prova, sim } = d;
  const anno = String(ctx.anno);
  const R = regole(ctx);
  const tx = transazioni || [];
  const conTx = new Set(tx.map(t => `${t.mese}|${t.attivita}`));
  const righe = [
    ...tx.map(t => ({ mese: t.mese, attivita: t.attivita, metodo: t.metodo, importo: t.importo, stima: false, aggiornato: t.aggiornato })),
    ...totali.filter(r => !r.stima && !conTx.has(`${r.mese}|${r.attivita}`))
  ];
  const att = [...new Set([...ATTIVITA, ...righe.map(r => r.attivita)])];
  att.forEach(a => { if (!(a in R.cat)) R.cat[a] = ''; });
  const delAnno = righe.filter(r => r.mese.startsWith(anno));
  const tot = { tutto: 0 };
  const usati = new Set(ctx.db.banca.filter(x => !x.eliminato).flatMap(collegatiDi));
  const stimati = ctx.db.movimenti.filter(m => !m.eliminato && stimato(m));
  const stimatiBanca = stimati.filter(m => usati.has(m.id)).length;
  const perAtt = Object.fromEntries(att.map(a => [a, 0]));
  const perMet = Object.fromEntries(METODI.map(m => [m, 0]));
  const mesi = Array.from({ length: 12 }, () => ({ att: Object.fromEntries(att.map(a => [a, 0])), met: Object.fromEntries(METODI.map(m => [m, 0])), tot: 0, tx: 0 }));
  for (const r of delAnno) {
    const m = mesi[Number(r.mese.slice(5, 7)) - 1];
    const met = metodoDi(r);
    m.att[r.attivita] += r.importo;
    m.met[met] += r.importo; m.tot += r.importo;
    perAtt[r.attivita] += r.importo;
    perMet[met] += r.importo; tot.tutto += r.importo;
  }
  tx.filter(t => t.mese.startsWith(anno)).forEach(t => { mesi[Number(t.mese.slice(5, 7)) - 1].tx++; });
  const stati = piano(ctx, totali, tx, R);
  const statoDi = i => stati[`${anno}-${due(i + 1)}`] || VUOTO;
  const adesso = oggi();
  const ultimoMese = anno < adesso.slice(0, 4) ? 12 : anno === adesso.slice(0, 4) ? Number(adesso.slice(5, 7)) : 0;
  const correnteI = anno === adesso.slice(0, 4) ? ultimoMese - 1 : -1;
  const I = incassiRegistrati(ctx, R, anno);
  const soloMovimenti = !delAnno.length && I.n;
  const elencoMesi = Array.from({ length: 12 }, (_, i) => i).filter(i => I.mesi[i].n || (i < ultimoMese && (mesi[i].tot || statoDi(i).registrati || statoDi(i).daFare)) || i === correnteI);
  const mancaRegola = elencoMesi.some(i => statoDi(i).mancano && !statoDi(i).bloccato);
  const ultimo = [...tx, ...totali.filter(r => !r.stima)].reduce((u, r) => r.aggiornato > u ? r.aggiornato : u, '');
  const vecchio = !prova && ultimo && (Date.now() - new Date(ultimo).getTime()) > 2 * 864e5;
  const quando = ultimo ? new Date(ultimo).toLocaleString('it-IT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
  const txAnno = tx.filter(t => t.data.startsWith(anno)).length;
  const V = versamentiPalestra(ctx.db, tx);
  const inCassa = ctx.db.conti.find(c => c.tipo === 'cassa' && /palestra/i.test(c.nome));
  const soldi = inCassa ? saldiVeri(ctx.db, adesso)[inCassa.id] || 0 : 0;
  const versAnno = V.elenco.filter(v => v.a.startsWith(anno));
  const differenza = d => Math.abs(d) < 0.005 ? '<span class="muto">pari</span>' : d > 0 ? `<span class="u">${euro(d)}</span> <small class="muto">restano in palestra</small>` : `<span class="e">${euro(-d)}</span> <small class="muto">versati in più</small>`;
  const cellaStato = s => statoMese(s) + (s.senza ? ` <span class="pillola warn">${s.senza} senza metodo</span>` : '');
  const statoMese = s => {
    if (s.bloccato) return '<span class="pillola warn" title="Nel ponte mancano pagamenti di questo mese già registrati: la palestra sta aggiornando il ponte. Si sistema da solo.">in aggiornamento</span>';
    if (s.mancano) return '<span class="pillola warn">manca categoria o conto</span>';
    if (!s.daFare && !s.registrati) return s.senza ? '' : '<span class="muto">–</span>';
    return '<span class="pillola">registrato</span>';
  };
  const senzaAnno = elencoMesi.reduce((t, i) => t + statoDi(i).senza, 0);
  const catE = ctx.db.categorie.filter(c => c.tipo === 'E' && c.attiva !== false);
  const sel = (chiave, valore, opzioni) => `<select data-regola="${esc(chiave)}"${valore ? '' : ' style="border-color:var(--warn)"'}><option value="">Scegli…</option>${opzioni.map(o => `<option value="${esc(o.id)}"${o.id === valore ? ' selected' : ''}>${esc(o.nome)}</option>`).join('')}</select>`;
  const nomeMese = i => `${MESI[i]}${i === correnteI ? ' <small class="muto">fino a oggi</small>' : ''}`;
  const giorno = ultimo ? new Date(ultimo).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(', ', ' alle ') : '';
  const dalla = inCassa ? `<button type="button" class="link" id="palCassa">In cassa palestra oggi</button> ${euro(soldi)}` : '';
  const tasto = `<button type="button" class="pf-agg" id="palAgg"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4.5V11h-6.5"/></svg><span><b>Aggiorna ora da gestionale palestra</b>${giorno ? `<small>ultima volta il ${esc(giorno)}</small>` : ''}</span></button>`;
  const nota = `${I.stimati ? `<p class="muto" style="margin-bottom:0">${I.stimati === 1 ? 'Escluso 1 movimento stimato' : `Esclusi ${I.stimati} movimenti stimati`}.</p>` : ''}
      ${mancaRegola ? '<p class="u" style="margin-bottom:0">I mesi senza categoria o conto si registrano appena li scegli in «Categorie e conti», qui sotto.</p>' : ''}
      ${senzaAnno ? `<p class="u" style="margin-bottom:0">${senzaAnno} ${senzaAnno === 1 ? 'pagamento è' : 'pagamenti sono'} senza metodo (POS, contanti o bonifico) e non ${senzaAnno === 1 ? 'viene registrato' : 'vengono registrati'}: ${senzaAnno === 1 ? 'correggilo' : 'correggili'} nel gestionale della palestra.</p>` : ''}`;
  const P = { mesi, anno: { tot: tot.tutto, tx: txAnno, att: perAtt, met: perMet }, stato: i => mesi[i].tot || statoDi(i).bloccato ? cellaStato(statoDi(i)) : '', nota };

  el.innerHTML = `<div class="griglia" style="gap:16px;grid-template-columns:minmax(0,1fr)">
    ${!tx.length ? `<div class="spiega">${prova ? 'Nella simulazione i pagamenti della palestra arrivano da un file: caricalo qui sotto, in «Ponte di simulazione».' : 'I singoli pagamenti della palestra (ingressi, carnet, abbonamenti) compariranno qui e nei movimenti appena il gestionale della palestra comincerà a mandarli.'}</div>` : ''}
    ${stimati.length ? `<div class="spiega warn">Nei movimenti ci sono ${stimati.length} ${stimati.length === 1 ? 'entrata registrata' : 'entrate registrate'} in passato da importi stimati della palestra (${euro(stimati.reduce((t, m) => t + Number(m.importo), 0))}). Le stime non sono soldi incassati: vanno tolte.${stimatiBanca ? ` ${stimatiBanca} ${stimatiBanca === 1 ? 'è abbinata' : 'sono abbinate'} in Banca e ${stimatiBanca === 1 ? 'resterà' : 'resteranno'}: togli prima l'abbinamento in Banca.` : ''}
      <div style="margin-top:8px"><button class="b" type="button" id="togliStime">Togli i movimenti stimati</button></div></div>` : ''}
    ${prova ? `<div class="carta"><h2>Ponte di simulazione</h2>
      <p class="muto" style="margin-top:0">Al posto del foglio ponte vero carichi un file .xlsx o .csv con le colonne id, data, attivita, voce, metodo, importo, aggiornato. In un file Excel le transazioni devono stare nel primo foglio. Se lo ricarichi, i pagamenti con lo stesso id restano, i nuovi si aggiungono e quelli spariti si tolgono, come l'aggiornamento orario.</p>
      <ul class="elenco"><li><span>Ultimo caricamento</span><span class="muto">${sim ? `${esc(new Date(sim.quando).toLocaleString('it-IT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }))} · ${sim.righe.length} ${sim.righe.length === 1 ? 'pagamento' : 'pagamenti'}${sim.file ? ` · ${esc(sim.file)}` : ''}` : 'nessun file caricato'}</span></li></ul>
      <div class="riga-bottoni" style="justify-content:flex-start;margin-top:10px"><label class="b b-pri">Carica il file del ponte<input type="file" id="ponteFile" accept=".xlsx,.xls,.csv,.txt" hidden></label></div>
      <div class="err" id="ponteErr" role="alert"></div>
    </div>` : ''}
    ${vecchio ? `<div class="spiega warn">L'ultimo aggiornamento dalla palestra è del ${esc(quando)}: controlla che il gestionale della palestra funzioni.</div>` : ''}
    ${soloMovimenti ? vistaMovimenti(I, anno, nomeMese, correnteI) : `${carteIncassi(I, anno, dalla, tasto)}
    ${mesePerMese(I, anno, nomeMese, elencoMesi, P)}`}
    ${tx.length && !soloMovimenti ? `<div class="carta"><h2>Versamenti della cassa palestra · ${anno}</h2>
      ${versAnno.length ? `<div style="overflow-x:auto"><table class="tab-dati">
        <tr><th>Versamento</th><th>Incassi in contanti</th><th class="num">Contanti incassati</th><th class="num">Versato</th><th class="num">Differenza</th></tr>
        ${versAnno.map(v => `<tr><td>${dataIt(v.a)}</td><td class="muto">${v.giorni} ${v.giorni === 1 ? 'giorno' : 'giorni'}${v.da ? ` dal ${dataIt(v.da)}` : ''}</td><td class="num">${euro(v.contanti)}</td><td class="num">${euro(v.versato)}</td><td class="num">${differenza(v.diff)}</td></tr>`).join('')}
      </table></div>` : '<p class="muto" style="margin:0">Nessun versamento dalla cassa palestra registrato quest\'anno. I contanti portati in banca si segnano in Banca: «Contanti portati in banca».</p>'}
    </div>` : ''}
    <div class="carta"><h2>Categorie e conti</h2>
      <h3 style="margin:0 0 8px;font-size:14px">Categoria per attività</h3>
      <table class="tab-dati" style="max-width:640px;margin-bottom:16px">${att.map(a => `<tr><td>${esc(a)}</td><td>${sel('cat:' + a, R.cat[a], catE)}</td></tr>`).join('')}</table>
      <h3 style="margin:0 0 8px;font-size:14px">Conto per metodo di pagamento</h3>
      <table class="tab-dati" style="max-width:640px">${CON_CONTO.map(m => `<tr><td>${esc(m)}</td><td>${sel('conto:' + m, R.conto[m], ctx.db.conti)}</td></tr>`).join('')}</table>
    </div>
    ${prova ? '' : `<div class="griglia g2">
      <div class="carta"><h2>Foglio ponte</h2>
        <ul class="elenco">
          <li><span>Foglio</span><a href="https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit" target="_blank" rel="noopener">apri il ponte</a></li>
          <li><span>Account della palestra</span><span class="muto">${esc(ctx.db.impostazioni.ponteAccount || '–')}</span></li>
          <li><span>Pagamenti singoli</span><span class="muto">${transazioni === null ? 'foglio "Transazioni" non ancora creato' : `${tx.length} nel ponte`}</span></li>
        </ul></div>
      <div class="carta"><h2>Chi può aprire il ponte</h2><div id="accessiPonte"><span class="muto">Controllo in corso…</span></div></div>
    </div>`}
  </div>`;

  const ridisegna = () => aggiorna(el, ctx, d);
  const pf = el.querySelector('#ponteFile');
  if (pf) pf.onchange = async () => {
    const f = pf.files[0]; if (!f) return;
    const err = el.querySelector('#ponteErr');
    err.textContent = 'Leggo il file…';
    try {
      const r = await caricaPonteSimulazione(f);
      ctx.avviso(caricato = `Ponte caricato: ${r.righe} ${r.righe === 1 ? 'pagamento' : 'pagamenti'} (${r.nuove} ${r.nuove === 1 ? 'nuovo' : 'nuovi'}${r.tolte ? `, ${r.tolte} ${r.tolte === 1 ? 'tolto' : 'tolti'}` : ''}${r.scartate ? `, ${r.scartate} ${r.scartate === 1 ? 'riga scartata' : 'righe scartate'}` : ''}).`);
      ctx.ridisegna();
    } catch (e) { err.textContent = e.message; pf.value = ''; }
  };
  el.querySelectorAll('[data-regola]').forEach(x => x.onchange = () => {
    const k = x.dataset.regola.indexOf(':');
    R[x.dataset.regola.slice(0, k)][x.dataset.regola.slice(k + 1)] = x.value;
    salvaImpostazioni({ palRegole: JSON.stringify({ cat: R.cat, conto: R.conto }) }, ctx.utente.nome);
    ridisegna();
  });
  const pa = el.querySelector('#palAgg');
  if (pa) pa.onclick = async () => {
    const t = pa.querySelector('b'), prima = t.textContent;
    pa.disabled = true; t.textContent = 'Aggiorno…';
    try {
      if (!prova) await chiediPalestra();
      const { d: nuovo, esito } = await corsa(ctx);
      if (!esito.fatti) ctx.avviso('Palestra aggiornata: nessuna novità.');
      avvisaEsito(ctx, esito);
      if (pa.isConnected) mostra(el, ctx, nuovo);
    } catch (e) { ctx.avviso(e.message); pa.disabled = false; t.textContent = prima; }
  };
  const pc = el.querySelector('#palCassa');
  if (pc) pc.onclick = () => ctx.vai('cassa');
  const ts = el.querySelector('#togliStime');
  if (ts) ts.onclick = () => {
    const via = stimati.filter(m => !usati.has(m.id));
    if (!via.length) { ctx.avviso('Nessun movimento da togliere: quelli stimati sono tutti abbinati in Banca.'); return; }
    if (ts.dataset.conferma !== '1') { ts.dataset.conferma = '1'; ts.textContent = `Conferma: togli ${via.length} ${via.length === 1 ? 'movimento' : 'movimenti'}`; return; }
    const chi = ctx.utente.nome, ora = new Date().toISOString();
    salvaMolti('movimenti', via.map(m => ({ ...m, eliminato: true, documento: TOLTO, modificatoDa: chi, modificatoIl: ora })), chi, `Palestra: ${via.length === 1 ? 'tolto 1 movimento stimato' : `tolti ${via.length} movimenti stimati`}`);
    ctx.avviso(`${via.length} ${via.length === 1 ? 'movimento stimato tolto' : 'movimenti stimati tolti'}${stimatiBanca ? `, ${stimatiBanca} lasciati perché abbinati in Banca` : ''}.`);
    ridisegna();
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
