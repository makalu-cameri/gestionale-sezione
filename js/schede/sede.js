import { salva, elimina, passiFatti } from '../dati.js';
import { aggiornaDifferenze, contaSerata, segnaSerata, contaNuoviSerata } from './cassa.js';
import { apriInGite } from './gite.js';
import { euro, esc, dataIt, oggi, nuovoId, leggiImporto, listinoSede, gratis, vociDavanti, GRUPPI_SEDE, gruppoSede, vociSedeTutte, daContributi, annoTessera, movimentiSede, sedeAttive, METODI_SEDE, CONSEGNA, consegnaDi, consegneCoerenti, nomeCompleto, inizioConti, primaDeiConti, incassiDi, fila } from '../modello.js';

const TOLTO = 'Serata in sede (tolto)';
const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const MESI_L = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const nuova = () => ({ visita: '', nome: '', cognome: '', voci: {}, metodo: 'POS', nota: '', consegna: {}, gruppo: '' });
const cifra = n => n ? String(n).replace('.', ',') : '';
const tonda = n => Math.round(n * 100) / 100;
const sceltaGratis = v => bozza.voci[v.id]?.gratis ?? gratis(v);
const daGite = (db, visita) => String(visita).startsWith('gt-') && sedeAttive(db).every(r => r.visita !== visita || r.id === visita);

let giorno = oggi();
let visto = giorno;
let bozza = nuova();
let trovata = '';
let daModificare = '';
let tornaIn = null;
let annoVisto = 0;

const piatto = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function cercaVisite(db, testo) {
  const parole = piatto(testo).split(/\s+/).filter(Boolean);
  if (parole.join('').length < 2) return [];
  const per = new Map();
  for (const r of sedeAttive(db)) {
    let v = per.get(r.visita);
    if (!v) { v = { visita: r.visita, data: r.data, nome: nomeCompleto(r), tot: 0, ora: String(r.inseritoIl || '') }; per.set(r.visita, v); }
    v.tot += Number(r.importo) || 0;
  }
  return [...per.values()].filter(v => { const n = piatto(v.nome); return parole.every(p => n.includes(p)); })
    .sort((a, b) => b.data.localeCompare(a.data) || b.ora.localeCompare(a.ora)).slice(0, 10);
}

function seguiOggi() {
  const ora = oggi();
  if (ora === visto || new Date().getHours() < 6) return;
  if (giorno === visto && !bozza.visita) giorno = ora;
  visto = ora;
}

function seguiEsercizio({ db, anno }) {
  if (anno === annoVisto) return;
  annoVisto = anno;
  if (!sessionStorage.getItem('anno')) return;
  const ora = oggi();
  giorno = ora.startsWith(`${anno}-`) ? ora : sedeAttive(db).reduce((u, r) => r.data.startsWith(`${anno}-`) && r.data > u ? r.data : u, '') || `${anno}-01-01`;
}

export function apriRegistrazione(ctx, visita, data, metodo, riga) {
  const r = visita ? sedeAttive(ctx.db).find(x => x.visita === visita) : null;
  if (!r && !data) return false;
  seguiOggi();
  annoVisto = ctx.anno;
  giorno = r ? r.data : data;
  trovata = r ? r.visita : '';
  daModificare = r && !daGite(ctx.db, r.visita) && (bozza.visita || (!bozza.nome && !bozza.cognome && !Object.keys(bozza.voci).length)) ? r.visita : '';
  tornaIn = daModificare && riga ? { riga, visita: daModificare, quando: Date.now() } : null;
  if (!r && METODI_SEDE.includes(metodo) && !bozza.visita && !bozza.nome && !bozza.cognome && !Object.keys(bozza.voci).length) bozza.metodo = metodo;
  if (trovata) window.addEventListener('hashchange', () => setTimeout(() => { trovata = ''; }), { once: true });
  ctx.vai('sede');
  return true;
}

export function mostraVisita(ctx, visita) {
  const r = sedeAttive(ctx.db).find(x => x.visita === visita);
  if (!r) { ctx.avviso('Questa registrazione non c\'è più.'); return; }
  seguiOggi();
  annoVisto = ctx.anno;
  giorno = r.data; trovata = visita;
  window.addEventListener('hashchange', () => setTimeout(() => { trovata = ''; }), { once: true });
  ctx.vai('sede');
}

function lungo(d) {
  const x = new Date(d + 'T12:00');
  return `${GIORNI[x.getDay()]} ${x.getDate()} ${MESI_L[x.getMonth()]} ${x.getFullYear()}`;
}
function sposta(d, n) {
  const x = new Date(d + 'T12:00');
  x.setDate(x.getDate() + n);
  return x.toISOString().slice(0, 10);
}
function plausibile(d) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return false;
  const [a, m, g] = d.split('-').map(Number);
  if (a < 2000 || a > 2100) return false;
  const x = new Date(Date.UTC(a, m - 1, g));
  return x.getUTCMonth() === m - 1 && x.getUTCDate() === g;
}

export function confronto(db, data) {
  const voluti = movimentiSede(db, data);
  const esistenti = db.movimenti.filter(m => String(m.id).startsWith(`sed-${data}-`));
  const per = Object.fromEntries(esistenti.map(m => [m.id, m]));
  const nuovi = [], aggiornati = [];
  for (const v of voluti) {
    const m = per[v.id];
    if (!m) nuovi.push(v);
    else if (m.eliminato) aggiornati.push({ m, v });
    else if (Math.abs(Number(m.importo) - v.importo) > 0.004 || m.conto !== v.conto || m.nota !== v.nota) aggiornati.push({ m, v });
  }
  const ids = new Set(voluti.map(v => v.id));
  const obsoleti = esistenti.filter(m => !m.eliminato && !ids.has(m.id));
  return { voluti, nuovi, aggiornati, obsoleti, daFare: nuovi.length + aggiornati.length + obsoleti.length, per };
}

function allinea(ctx, data) {
  const st = confronto(ctx.db, data);
  const chi = ctx.utente.nome, ora = new Date().toISOString();
  contaNuoviSerata(ctx, data, [...st.nuovi, ...st.aggiornati.filter(x => x.m.eliminato).map(x => x.v)]);
  for (const v of st.nuovi) salva('movimenti', { ...v, inseritoDa: chi, inseritoIl: ora, eliminato: false }, chi, `${v.descrizione} ${euro(v.importo)}`);
  for (const { m, v } of st.aggiornati) salva('movimenti', { ...m, ...v, eliminato: false, modificatoDa: chi, modificatoIl: ora }, chi, `${v.descrizione}: ${euro(m.importo)} → ${euro(v.importo)}`);
  for (const m of st.obsoleti) salva('movimenti', { ...m, eliminato: true, documento: TOLTO, modificatoDa: chi, modificatoIl: ora }, chi, `${m.descrizione}: tolto`);
  aggiornaDifferenze(ctx, ...st.nuovi, ...st.aggiornati.flatMap(x => [x.m, x.v]), ...st.obsoleti);
  return st.daFare;
}

export function registraVisita(ctx, b, listino, data) {
  const { db } = ctx, senzaPrezzo = v => b.voci[v.id]?.gratis ?? gratis(v);
  const nome = b.nome.trim().replace(/\s+/g, ' '), cognome = b.cognome.trim().replace(/\s+/g, ' ');
  if (!nome) return { err: 'Scrivi il nome di chi è passato.', campo: 'nome' };
  if (!cognome) return { err: 'Scrivi il cognome di chi è passato.', campo: 'cognome' };
  const intero = `${nome} ${cognome}`;
  const scelte = listino.filter(v => b.voci[v.id]);
  if (!scelte.length) return { err: 'Scegli almeno una cosa tra quelle in "Cosa fa".' };
  const daPagare = scelte.some(v => !senzaPrezzo(v));
  if (daPagare && !METODI_SEDE.includes(b.metodo)) return { err: 'Scegli come paga.' };
  let righe = [];
  for (const v of scelte) {
    const x = b.voci[v.id], imp = senzaPrezzo(v) ? 0 : leggiImporto(x.importo);
    if (!senzaPrezzo(v) && (!Number.isFinite(imp) || imp <= 0)) return { err: `Manca l'importo di "${v.nome}".`, campo: v.id };
    const dett = String(x.dett || '').trim();
    const k = consegnaDi(v);
    if (k && !b.consegna[k]) return { err: `Indica se ${k === 'bollino' ? 'il bollino è stato consegnato' : 'la tessera è stata consegnata'}.` };
    righe.push({ voce: v.id, descrizione: v.nome + (dett ? ' – ' + dett : ''), categoria: v.categoria || '', importo: imp, metodo: senzaPrezzo(v) ? '' : b.metodo, consegnato: k ? b.consegna[k] : '' });
  }
  righe = consegneCoerenti(righe, listino);
  const chi = ctx.utente.nome, ora = new Date().toISOString();
  const visita = b.visita || nuovoId('v');
  const vecchie = b.visita ? db.sede.filter(r => r.visita === b.visita && !r.eliminato) : [];
  const inizio = vecchie.length ? vecchie[0] : null;
  for (const r of vecchie) elimina('sede', r.id, chi, `${nomeCompleto(r)}: ${r.descrizione} (modificata)`);
  for (const r of righe) {
    salva('sede', {
      id: nuovoId('s'), visita, data, nome, cognome, ...r, nota: b.nota.trim(),
      inseritoDa: inizio ? inizio.inseritoDa : chi, inseritoIl: inizio ? inizio.inseritoIl : ora,
      modificatoDa: inizio ? chi : '', modificatoIl: inizio ? ora : '', eliminato: false
    }, chi, `${intero}: ${r.descrizione} ${r.metodo ? `${euro(r.importo)} ${r.metodo}` : 'gratis'}`);
  }
  const date = new Set([data, ...vecchie.map(r => r.data)]);
  date.forEach(d => allinea(ctx, d));
  return { visita, intero, daPagare, tot: tonda(righe.reduce((t, r) => t + r.importo, 0)), altre: [...date].filter(d => d !== data) };
}

const GITA = { id: 'gita', nome: 'Gita o rifugio', categoria: 'gite' };
const vero = x => x === true || String(x).toUpperCase() === 'TRUE';
const pulito = t => String(t ?? '').trim().replace(/\s+/g, ' ');

export function allineaGite(ctx) {
  const { db } = ctx, esito = { nuovi: 0, cambiati: 0, tolti: 0, saltati: 0, aMano: 0, fatti: 0 };
  const tutte = Array.isArray(db.gite) ? db.gite.filter(Boolean) : [];
  const iscritti = new Map(tutte.filter(r => r.tipo === 'iscritto' && r.id).map(r => [String(r.id), r]));
  if (!iscritti.size) return esito;
  const gite = new Map(tutte.filter(r => r.tipo === 'gita').map(g => [String(g.id), g]));
  const scritte = new Map(db.sede.map(s => [s.id, s]));
  const ritoccate = new Set(db.sede.filter(s => !s.eliminato && s.id !== s.visita && String(s.visita).startsWith('gt-')).map(s => s.visita));
  const chi = ctx.utente.nome, ora = new Date().toISOString(), date = new Set();
  for (const r of iscritti.values()) {
    const sid = 'gt-' + r.id, g = gite.get(String(r.gita)), x = scritte.get(sid), viva = !!x && !x.eliminato;
    const metodo = pulito(r.metodo), importo = tonda(Number(r.quota));
    if (!vero(r.eliminato) && g && !vero(g.eliminato) && METODI_SEDE.includes(metodo) && plausibile(r.pagatoIl) && Number.isFinite(importo) && importo > 0) {
      if (primaDeiConti(db, r.pagatoIl)) { esito.saltati++; continue; }
      if (ritoccate.has(sid)) { esito.aMano++; continue; }
      const voce = listinoSede(db, annoTessera(r.pagatoIl)).find(v => v.id === 'gita') || vociSedeTutte(db).find(v => v.id === 'gita') || GITA;
      const nome = pulito(r.nome), cognome = pulito(r.cognome), quale = pulito(g.nome);
      const v = { data: r.pagatoIl, nome, cognome, descrizione: voce.nome + (quale ? ' – ' + quale : ''), categoria: voce.categoria || '', metodo };
      if (viva && Math.abs(Number(x.importo) - importo) < 0.005 && Object.keys(v).every(k => String(x[k] ?? '') === v[k])) continue;
      salva('sede', {
        id: sid, visita: sid, ...v, voce: 'gita', importo, nota: 'Dalla pagina Gite', consegnato: '',
        inseritoDa: x ? x.inseritoDa : chi, inseritoIl: x ? x.inseritoIl : ora,
        modificatoDa: x ? chi : '', modificatoIl: x ? ora : '', eliminato: false
      }, chi, `${nomeCompleto(v)}: ${v.descrizione} ${euro(importo)} ${metodo} (dalla pagina Gite)`);
      date.add(v.data);
      if (x) date.add(x.data);
      if (viva) esito.cambiati++; else esito.nuovi++;
    } else if (viva && (vero(r.eliminato) || !metodo || (g && vero(g.eliminato)))) {
      elimina('sede', sid, chi, `${nomeCompleto(x)}: ${x.descrizione} ${euro(x.importo)} (tolta dalla pagina Gite)`);
      date.add(x.data);
      esito.tolti++;
    } else if (ritoccate.has(sid) && (vero(r.eliminato) || !metodo || (g && vero(g.eliminato)))) esito.aMano++;
  }
  date.forEach(d => allinea(ctx, d));
  esito.fatti = esito.nuovi + esito.cambiati + esito.tolti;
  if (esito.fatti) passiFatti();
  return esito;
}

export default {
  id: 'sede',
  titolo: 'Serata in sede',
  disegna(el, ctx) { disegna(el, ctx); }
};

function disegna(el, ctx) {
  seguiOggi();
  seguiEsercizio(ctx);
  const { db } = ctx;
  const annoListino = annoTessera(giorno);
  const tutte = vociSedeTutte(db);
  const delAnno = listinoSede(db, annoListino);
  const listino = [...delAnno, ...tutte.filter(v => bozza.voci[v.id] && !delAnno.some(x => x.id === v.id))];
  const vociNote = [...listino, ...tutte.filter(v => !listino.some(x => x.id === v.id))];
  const attive = listino.filter(v => (v.attiva !== false && !daContributi(db, v)) || bozza.voci[v.id]);
  const inEvidenza = vociDavanti();
  const davanti = attive.filter(v => inEvidenza.has(v.id));
  const gruppi = GRUPPI_SEDE.map(g => ({ ...g, voci: attive.filter(v => !inEvidenza.has(v.id) && gruppoSede(v) === g.id) })).filter(g => g.voci.length);
  const aperto = gruppi.find(g => g.id === bozza.gruppo);
  const delGiorno = sedeAttive(db).filter(r => r.data === giorno);
  const visite = [];
  for (const r of delGiorno) {
    let v = visite.find(x => x.visita === r.visita);
    if (!v) { v = { visita: r.visita, nome: nomeCompleto(r), soloNome: r.nome, cognome: r.cognome || '', metodo: r.metodo, nota: r.nota, righe: [], tot: 0, ora: r.inseritoIl }; visite.push(v); }
    if (!v.metodo && r.metodo) v.metodo = r.metodo;
    v.righe.push(r); v.tot += Number(r.importo) || 0;
  }
  const perMet = Object.fromEntries(METODI_SEDE.map(m => [m, 0]));
  delGiorno.forEach(r => { perMet[r.metodo] = (perMet[r.metodo] || 0) + (Number(r.importo) || 0); });
  const altriMet = Object.keys(perMet).filter(m => !METODI_SEDE.includes(m) && Math.abs(perMet[m]) > 0.004);
  const spostata = bozza.visita && bozza.data && bozza.data !== giorno;
  const totale = delGiorno.reduce((t, r) => t + (Number(r.importo) || 0), 0);
  const st = confronto(db, giorno), conta = contaSerata(db, giorno);
  const fuori = primaDeiConti(db, giorno);
  const nomiConti = Object.fromEntries(db.conti.map(c => [c.id, c.nome]));
  const nomi = [...new Set(sedeAttive(db).filter(r => r.cognome).map(r => r.nome).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const cognomi = [...new Set(sedeAttive(db).map(r => r.cognome).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const daConsegnare = Object.keys(CONSEGNA).filter(k => listino.some(v => bozza.voci[v.id] && consegnaDi(v) === k));
  const senzaTessera = daConsegnare.includes('tessera') && daConsegnare.includes('bollino') && bozza.consegna.tessera === 'no';
  if (senzaTessera && bozza.consegna.bollino !== 'no') { bozza.consegna.bollino = 'no'; bozza.imposto = true; }
  const pillConsegna = v => Object.keys(CONSEGNA).map(k => {
    const r = consegneCoerenti(v.righe, vociNote).find(x => { const voce = vociNote.find(l => l.id === x.voce); return voce && consegnaDi(voce) === k; });
    if (!r) return '';
    return r.consegnato === 'si' ? `<span class="pillola ok">${CONSEGNA[k].breve} ${k === 'tessera' ? 'consegnata' : 'consegnato'}</span>` : r.consegnato === 'no' ? `<span class="pillola no">${CONSEGNA[k].breve} da consegnare</span>` : '';
  }).join('');
  const soloGratis = listino.some(v => bozza.voci[v.id]) && listino.filter(v => bozza.voci[v.id]).every(sceltaGratis);
  const testoBottone = t => (bozza.visita ? 'Salva le modifiche' : 'Registra') + (t ? ` · ${euro(t)}` : soloGratis ? ' · gratis' : '');
  const totBozza = tonda(Object.values(bozza.voci).reduce((t, x) => t + (leggiImporto(x.importo) || 0), 0));

  const serate = {};
  for (const r of sedeAttive(db)) {
    if (!r.data.startsWith(String(ctx.anno))) continue;
    const s = serate[r.data] || (serate[r.data] = { tot: 0, visite: new Set() });
    s.tot += Number(r.importo) || 0; s.visite.add(r.visita);
  }
  const elencoSerate = Object.entries(serate).sort((a, b) => b[0].localeCompare(a[0]));
  const totAnno = tonda(elencoSerate.reduce((t, [, s]) => t + s.tot, 0));
  const metAnno = {};
  sedeAttive(db).forEach(r => { if (r.data.startsWith(String(ctx.anno))) metAnno[r.metodo] = (metAnno[r.metodo] || 0) + (Number(r.importo) || 0); });
  const tuttePrima = elencoSerate.every(([d]) => primaDeiConti(db, d));
  const elencoMet = [...METODI_SEDE, ...Object.keys(metAnno).filter(m => !METODI_SEDE.includes(m))].filter(m => Math.abs(metAnno[m] || 0) > 0.004);

  const riga = v => {
    const b = bozza.voci[v.id], libera = !v.prezzo && !gratis(v) && !sceltaGratis(v);
    return `<div class="sede-riga${libera ? ' libera' : ''}" data-riga="${esc(v.id)}">
      <span>${esc(v.nome)}</span>
      ${libera ? `<input type="text" data-dett="${esc(v.id)}" value="${esc(b.dett || '')}" placeholder="${v.id === 'gita' ? 'Quale gita o rifugio' : 'Descrizione'}" maxlength="80" aria-label="Descrizione ${esc(v.nome)}">` : ''}
      ${sceltaGratis(v) ? '<span class="muto" style="text-align:right">gratis</span>' : `<input type="text" inputmode="decimal" data-imp="${esc(v.id)}" value="${esc(b.importo)}" placeholder="€" aria-label="Importo ${esc(v.nome)}">`}
      <button type="button" class="sede-togli" data-togli="${esc(v.id)}" aria-label="Togli ${esc(v.nome)}">×</button>
    </div>`;
  };
  const bottoneVoce = (v, classe) => {
    const prezzo = gratis(v) ? 'gratis' : v.prezzo ? euro(v.prezzo) : '';
    return `<button type="button" class="${classe}" data-voce="${esc(v.id)}" aria-pressed="${!!bozza.voci[v.id]}">${classe === 'chip' ? esc(v.nome) : `<span>${esc(v.nome)}</span>`}${prezzo ? ` <small>${prezzo}</small>` : ''}</button>`;
  };
  const bottoneGruppo = g => {
    const n = g.voci.filter(v => bozza.voci[v.id]).length;
    return `<button type="button" class="sede-gruppo" data-gruppo="${g.id}" aria-expanded="${g === aperto}" aria-label="${esc(g.nome)}${n ? `, ${n} ${n === 1 ? 'scelta' : 'scelte'}` : ''}">${esc(g.nome)} ${g === aperto ? '▴' : '▾'}${n ? ` <b>${n}</b>` : ''}</button>`;
  };

  const listaPrima = el.querySelector('.sede-elenco');
  const scorsa = listaPrima && listaPrima.dataset.giorno === giorno && listaPrima.children.length >= visite.length ? listaPrima.scrollTop : 0;
  el.innerHTML = `<div class="griglia" style="gap:16px">
    <div class="sede-giorno">
      <div class="sede-data">
        <button type="button" class="b" data-sposta="-1" aria-label="Giorno prima">‹</button>
        <input type="date" id="giorno" value="${giorno}" aria-label="Data della serata">
        <button type="button" class="b" data-sposta="1" aria-label="Giorno dopo">›</button>
        ${giorno !== oggi() ? '<button type="button" class="link" id="oggi">Torna a oggi</button>' : ''}
      </div>
      <b class="sede-lungo">${lungo(giorno)}</b>
      <div style="position:relative;flex:1 1 220px;max-width:max(300px, (600px - 100%) * 999)">
        <input type="search" id="sCerca" placeholder="Cerca un socio" aria-label="Cerca un socio nelle serate" role="combobox" aria-autocomplete="list" aria-controls="sTrovati" aria-expanded="false" autocomplete="off" style="width:100%">
        <ul id="sTrovati" role="listbox" aria-label="Serate trovate" hidden style="position:absolute;z-index:20;top:calc(100% + 4px);right:0;width:max(100%,280px);margin:0;padding:4px;list-style:none;background:var(--surface);border:1px solid var(--line-strong);border-radius:10px;box-shadow:0 10px 30px rgba(24,33,47,.15);max-height:60vh;overflow:auto"></ul>
      </div>
    </div>
    ${fuori ? `<div class="spiega">Prima dell'inizio dei conti (dal ${dataIt(inizioConti(db))}): vale solo per i soci, non entra in cassa né nel bilancio.</div>` : ''}
    ${fila([['Incassati', euro(totale)], ...METODI_SEDE.map(m => [m, euro(perMet[m])]), ...altriMet.map(m => [`${m || 'Metodo non indicato'}: da correggere`, euro(perMet[m]), '', 'pf-guaio'])])}
    ${conta ? `<div class="carta sede-conta"><span>Contanti: prima o dopo la conta del ${dataIt(giorno).slice(0, 5)}?</span><div class="seg" role="group" aria-label="Contanti, prima o dopo la conta">${[[false, 'Prima'], [true, 'Dopo']].map(([k, t]) => `<button type="button" data-conta-dopo="${k ? 'si' : 'no'}" aria-pressed="${conta.dopo === k}">${t}</button>`).join('')}</div></div>` : ''}
    <div class="sede-corpo">
      <form class="carta modulo" id="fSede" autocomplete="off">
        <h2>${bozza.visita ? 'Modifica registrazione' : 'Chi è passato'}</h2>
        <div class="due">
          <label class="campo">Nome<input type="text" id="sNome" list="sNomi" value="${esc(bozza.nome)}" maxlength="60" autocomplete="off"></label>
          <label class="campo">Cognome<input type="text" id="sCognome" list="sCognomi" value="${esc(bozza.cognome)}" maxlength="60" autocomplete="off"></label>
        </div>
        <datalist id="sNomi">${nomi.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
        <datalist id="sCognomi">${cognomi.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
        ${spostata ? `<div class="spiega warn" style="margin-bottom:10px">Questa registrazione è del ${dataIt(bozza.data)}: salvando passa a ${esc(lungo(giorno))}. Se non vuoi spostarla, torna al ${dataIt(bozza.data)} o premi Annulla.</div>` : ''}
        ${bozza.visita && !bozza.cognome ?'<div class="spiega warn" style="margin-bottom:10px">Registrazione fatta con nome e cognome insieme: separali nei due campi.</div>' : ''}
        <div class="campo"><span>Cosa fa</span>
          ${davanti.length ? `<div class="sede-davanti">${davanti.map(v => bottoneVoce(v, 'sede-grande')).join('')}</div>` : ''}
          ${gruppi.length ? `<div class="sede-gruppi">${gruppi.map(bottoneGruppo).join('')}</div>` : ''}
          ${aperto ? `<div class="sede-aperto sede-voci" role="group" aria-label="${esc(aperto.nome)}">${aperto.voci.map(v => bottoneVoce(v, 'chip')).join('')}</div>` : ''}
          <small class="muto">Listino del tesseramento ${annoListino}</small>
        </div>
        ${Object.keys(bozza.voci).length ? `<div class="sede-righe">${listino.filter(v => bozza.voci[v.id]).map(riga).join('')}</div>` : ''}
        ${daConsegnare.map(k => `<div class="campo"><span>${CONSEGNA[k].titolo}</span>
          <div class="seg sino" role="group" aria-label="${CONSEGNA[k].titolo}">${[['si', 'Sì'], ['no', 'No']].map(([val, t]) => `<button type="button" data-cons="${k}" data-val="${val}" aria-pressed="${bozza.consegna[k] === val}"${senzaTessera && k === 'bollino' && val === 'si' ? ' disabled' : ''}>${t}</button>`).join('')}</div>
          ${senzaTessera && k === 'bollino' ? '<small class="muto">Senza tessera non si consegna il bollino.</small>' : ''}
        </div>`).join('')}
        ${soloGratis ? '' : `<div class="campo"><span>Come paga</span>
          <div class="seg">${METODI_SEDE.map(m => `<button type="button" data-metodo="${m}" aria-pressed="${bozza.metodo === m}">${m}</button>`).join('')}</div>
        </div>`}
        <label class="campo">Nota (facoltativa)<input type="text" id="sNota" value="${esc(bozza.nota)}" maxlength="200"></label>
        <div class="err" id="sErr" role="alert"></div>
        <div class="riga-bottoni">
          ${bozza.visita || bozza.nome || bozza.cognome || Object.keys(bozza.voci).length ? '<button type="button" class="link" id="annulla">Annulla</button>' : '<span></span>'}
          <button class="b b-pri" id="registra">${testoBottone(totBozza)}</button>
        </div>
      </form>
      <div class="sede-lato"><div class="carta">
        <h2>Registrati ${giorno === oggi() ? 'stasera' : `il ${dataIt(giorno)}`}</h2>
        ${visite.length ? `<ul class="sede-elenco" data-giorno="${giorno}">${visite.slice().reverse().map(v => `<li data-visita="${esc(v.visita)}"${v.visita === bozza.visita ? ' class="in-modifica"' : v.visita === trovata ? ' style="background:var(--warn-soft);box-shadow:inset 3px 0 0 var(--warn);margin:0 -10px;padding:10px;border-radius:8px"' : ''}>
            <div class="sede-chi"><b>${esc(v.nome)}</b><span class="muto">${v.righe.map(r => esc(r.descrizione)).join(' · ')}${v.nota ? ` · <i>${esc(v.nota)}</i>` : ''}</span></div>
            <div class="sede-quanto"><b class="num">${euro(v.tot)}</b>${v.metodo ? `<span class="pillola">${esc(v.metodo)}</span>` : v.tot > 0.004 ? '<span class="pillola warn">metodo non indicato</span>' : '<span class="pillola">gratis</span>'}${pillConsegna(v)}</div>
            <div class="sede-azioni">${daGite(db, v.visita) ? `<button type="button" class="link" data-gite="${esc(v.visita.slice(3))}">Modifica o elimina in Gite</button>` : `<button type="button" class="link" data-modifica="${esc(v.visita)}">Modifica</button><button type="button" class="link rosso" data-elimina="${esc(v.visita)}">Elimina</button>`}</div>
          </li>`).join('')}</ul>` : `<div class="vuoto">Nessuna registrazione${giorno === oggi() ? ' stasera' : ''}.</div>`}
      </div></div>
    </div>
    <div class="griglia g2">
      <div class="carta"><h2>Nei movimenti</h2>
        ${st.daFare ? `<div class="spiega warn" style="margin-bottom:10px">${fuori ? 'Ci sono movimenti di questa serata da togliere.' : 'I movimenti non corrispondono alle registrazioni di questa serata.'}</div><button type="button" class="b b-pri" id="allinea">Allinea i movimenti</button>` : ''}
        ${st.voluti.length ? `<ul class="elenco">${st.voluti.map(v => `<li><span>${esc(v.descrizione.split(' · ').slice(1).join(' · '))}<br><small class="muto">${esc(nomiConti[v.conto] || 'conto da scegliere')}</small></span><b class="num">${euro(v.importo)}</b></li>`).join('')}</ul>
          <p class="muto" style="margin-bottom:0"><button type="button" class="link" id="apriPN">Apri nei movimenti</button></p>`
        : fuori && st.daFare ? '' : `<p class="muto" style="margin:0">${fuori ? 'Nessun movimento: serata prima dell\'inizio dei conti.' : 'Quando registri qualcuno, gli incassi della serata finiscono da soli nei movimenti.'}</p>`}
      </div>
      <div class="carta"><h2>Serate del ${ctx.anno}</h2>
        ${elencoSerate.length ? `<div class="totali"><span>Totale <b class="num">${euro(totAnno)}</b> in ${elencoSerate.length} ${elencoSerate.length === 1 ? 'serata' : 'serate'}</span>${elencoMet.map(m => `<span>${esc(m || 'Metodo non indicato')} <b class="num">${euro(metAnno[m])}</b></span>`).join('')}</div>
          <ul class="elenco">${elencoSerate.slice(0, 12).map(([d, s]) => `<li><button type="button" class="link" data-vai="${d}"${d === giorno ? ' aria-current="date"' : ''}>${dataIt(d)}${d === giorno ? ' <span class="pillola ok">aperta</span>' : ''}</button><span class="muto">${s.visite.size} reg. · <b class="num">${euro(s.tot)}</b>${confronto(db, d).daFare ? ' <span class="pillola warn">da allineare</span>' : primaDeiConti(db, d) ? ' <span class="pillola">solo soci</span>' : ''}</span></li>`).join('')}</ul>
          <p class="muto" style="margin-bottom:0">${elencoSerate.length > 12 ? `Qui le ultime 12 serate. ` : ''}${tuttePrima ? 'Serate prima dell\'inizio dei conti: nessun movimento.' : `<button type="button" class="link" id="apriPNAnno">Tutti i movimenti delle serate del ${ctx.anno}</button>`}</p>`
        : `<p class="muto" style="margin:0">Nessuna serata registrata nel ${ctx.anno}.</p>`}
      </div>
    </div>
  </div>`;

  const $ = s => el.querySelector(s);
  if (scorsa) $('.sede-elenco').scrollTop = scorsa;
  const ridisegna = () => disegna(el, ctx);
  const leggiModulo = () => {
    bozza.nome = $('#sNome').value; bozza.cognome = $('#sCognome').value; bozza.nota = $('#sNota').value;
    el.querySelectorAll('[data-imp]').forEach(i => { bozza.voci[i.dataset.imp].importo = i.value; });
    el.querySelectorAll('[data-dett]').forEach(i => { bozza.voci[i.dataset.dett].dett = i.value; });
  };
  $('#fSede').oninput = leggiModulo;
  el.querySelectorAll('[data-conta-dopo]').forEach(b => b.onclick = () => { leggiModulo(); segnaSerata(ctx, giorno, b.dataset.contaDopo === 'si'); ridisegna(); });
  const aggiornaBottone = () => {
    leggiModulo();
    const t = tonda(Object.values(bozza.voci).reduce((s, x) => s + (leggiImporto(x.importo) || 0), 0));
    $('#registra').textContent = testoBottone(t);
  };

  const campoGiorno = $('#giorno');
  let digitando = false;
  const applicaGiorno = () => {
    const v = campoGiorno.value;
    if (v === giorno || !plausibile(v)) return false;
    leggiModulo(); giorno = v; ridisegna();
    return true;
  };
  campoGiorno.onpointerdown = () => { digitando = false; };
  campoGiorno.onkeydown = e => {
    if (e.key === 'Enter') { e.preventDefault(); digitando = false; applicaGiorno(); return; }
    if (!e.altKey && !e.ctrlKey && !e.metaKey && (/^\d$/.test(e.key) || ['ArrowUp', 'ArrowDown', 'Backspace', 'Delete', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key))) digitando = true;
  };
  campoGiorno.onchange = () => { if (!digitando) applicaGiorno(); };
  campoGiorno.onblur = () => {
    digitando = false;
    if (!campoGiorno.isConnected) return;
    if (!applicaGiorno()) campoGiorno.value = giorno;
  };
  el.querySelectorAll('[data-sposta]').forEach(b => b.onclick = () => { leggiModulo(); giorno = sposta(giorno, Number(b.dataset.sposta)); ridisegna(); });
  const o = $('#oggi'); if (o) o.onclick = () => { leggiModulo(); giorno = oggi(); ridisegna(); };
  const cerca = $('#sCerca'), trovati = $('#sTrovati');
  let risultati = [], scelto = 0;
  const chiudiCerca = () => { trovati.hidden = true; trovati.innerHTML = ''; cerca.setAttribute('aria-expanded', 'false'); cerca.removeAttribute('aria-activedescendant'); };
  const segna = i => {
    scelto = i;
    trovati.querySelectorAll('[role=option]').forEach((o, k) => {
      o.setAttribute('aria-selected', String(k === i));
      o.firstElementChild.style.background = k === i ? 'var(--brand-soft)' : 'none';
      if (k === i) { cerca.setAttribute('aria-activedescendant', o.id); o.scrollIntoView({ block: 'nearest' }); }
    });
  };
  const vaiA = v => {
    leggiModulo(); seguiOggi();
    giorno = v.data; trovata = v.visita;
    ridisegna();
    const li = [...el.querySelectorAll('[data-visita]')].find(x => x.dataset.visita === v.visita);
    trovata = '';
    if (!li) return;
    const lista = li.parentElement;
    lista.scrollTop += li.getBoundingClientRect().top - lista.getBoundingClientRect().top - (lista.clientHeight - li.offsetHeight) / 2;
    const r = el.getBoundingClientRect(), c = li.closest('.carta').getBoundingClientRect(), l = li.getBoundingClientRect();
    if (c.top >= r.top && l.bottom <= r.bottom) return;
    const cima = l.bottom - c.top + 24 <= el.clientHeight ? c.top : l.top;
    el.scrollTo({ top: el.scrollTop + cima - r.top - 12, behavior: 'smooth' });
  };
  cerca.oninput = () => {
    risultati = cercaVisite(db, cerca.value);
    const corto = piatto(cerca.value).replace(/\s/g, '').length < 2;
    if (corto) { chiudiCerca(); return; }
    trovati.innerHTML = risultati.length ? risultati.map((v, i) => `<li role="option" id="sTrovato${i}" aria-selected="false"><button type="button" data-trovato="${i}" tabindex="-1" style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 10px;width:100%;text-align:left;background:none;border:0;border-radius:8px;padding:7px 9px;font:inherit;color:inherit;cursor:pointer">
        <b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(v.nome)}</b><b class="num">${euro(v.tot)}</b>
        <small class="muto">${dataIt(v.data)}</small>
      </button></li>`).join('') : '<li class="muto" style="padding:8px 10px">Nessuno trovato</li>';
    trovati.hidden = false;
    cerca.setAttribute('aria-expanded', 'true');
    trovati.querySelectorAll('[data-trovato]').forEach(b => {
      b.onmousedown = e => e.preventDefault();
      b.onclick = () => vaiA(risultati[Number(b.dataset.trovato)]);
    });
    if (risultati.length) segna(0); else cerca.removeAttribute('aria-activedescendant');
  };
  cerca.onkeydown = e => {
    if (e.key === 'Escape') { if (!trovati.hidden) { e.preventDefault(); chiudiCerca(); } else if (cerca.value) { e.preventDefault(); cerca.value = ''; } }
    else if (e.key === 'Enter') { e.preventDefault(); if (risultati.length && !trovati.hidden) vaiA(risultati[scelto] || risultati[0]); }
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && risultati.length && !trovati.hidden) { e.preventDefault(); segna((scelto + (e.key === 'ArrowDown' ? 1 : risultati.length - 1)) % risultati.length); }
  };
  cerca.onfocus = () => { if (trovati.hidden && cerca.value) cerca.oninput(); };
  cerca.onblur = () => setTimeout(() => { if (cerca.isConnected && document.activeElement !== cerca) chiudiCerca(); }, 150);
  el.querySelectorAll('[data-vai]').forEach(b => b.onclick = () => { leggiModulo(); giorno = b.dataset.vai; ridisegna(); el.scrollTop = 0; window.scrollTo(0, 0); });

  const bottoneDi = v => el.querySelector(`[data-voce="${v.id}"]`) || el.querySelector(`[data-gruppo="${gruppoSede(v)}"]`) || el.querySelector('[data-voce], [data-gruppo]');
  const cambiaVoce = id => {
    leggiModulo();
    const v = listino.find(x => x.id === id);
    if (bozza.voci[v.id]) delete bozza.voci[v.id];
    else bozza.voci[v.id] = { importo: cifra(v.prezzo), dett: '' };
    ridisegna();
    return v;
  };
  el.querySelectorAll('[data-voce]').forEach(b => b.onclick = () => {
    const v = cambiaVoce(b.dataset.voce);
    const campo = el.querySelector(`[data-dett="${v.id}"]`) || (!v.prezzo && el.querySelector(`[data-imp="${v.id}"]`));
    (campo || bottoneDi(v))?.focus();
  });
  el.querySelectorAll('[data-togli]').forEach((b, i) => b.onclick = () => {
    const v = cambiaVoce(b.dataset.togli);
    const restano = el.querySelectorAll('[data-togli]');
    (restano[Math.min(i, restano.length - 1)] || bottoneDi(v))?.focus({ preventScroll: true });
  });
  el.querySelectorAll('[data-gruppo]').forEach(b => b.onclick = () => {
    leggiModulo();
    bozza.gruppo = bozza.gruppo === b.dataset.gruppo ? '' : b.dataset.gruppo;
    ridisegna();
    el.querySelector(`[data-gruppo="${b.dataset.gruppo}"]`)?.focus();
  });
  el.querySelectorAll('[data-metodo]').forEach(b => b.onclick = () => {
    bozza.metodo = b.dataset.metodo;
    el.querySelectorAll('[data-metodo]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  });
  el.querySelectorAll('[data-cons]').forEach(b => b.onclick = () => {
    bozza.consegna[b.dataset.cons] = b.dataset.val;
    if (b.dataset.cons === 'bollino') bozza.imposto = false;
    if (b.dataset.cons === 'tessera' && daConsegnare.includes('bollino')) {
      leggiModulo();
      if (b.dataset.val === 'si' && (!bozza.consegna.bollino || bozza.imposto)) { bozza.consegna.bollino = 'si'; bozza.imposto = false; }
      ridisegna(); el.querySelector(`[data-cons="tessera"][data-val="${b.dataset.val}"]`)?.focus(); return;
    }
    el.querySelectorAll(`[data-cons="${b.dataset.cons}"]`).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  });
  el.querySelectorAll('[data-imp]').forEach(i => i.oninput = aggiornaBottone);
  const a = $('#annulla'); if (a) a.onclick = () => { bozza = nuova(); tornaIn = null; ridisegna(); };

  $('#fSede').onsubmit = e => {
    e.preventDefault();
    leggiModulo();
    const err = $('#sErr');
    const fatto = registraVisita(ctx, bozza, listino, giorno);
    if (fatto.err) { err.textContent = fatto.err; if (fatto.campo) el.querySelector({ nome: '#sNome', cognome: '#sCognome' }[fatto.campo] || `[data-imp="${fatto.campo}"]`)?.focus(); return; }
    const { intero, tot, daPagare, altre } = fatto;
    ctx.avviso(`${bozza.visita ? 'Modificato' : 'Registrato'}: ${intero} · ${daPagare ? `${euro(tot)} ${bozza.metodo}` : 'gratis'}${altre.length ? ` (spostato dal ${altre.map(dataIt).join(', ')})` : ''}`);
    const torna = tornaIn && bozza.visita === tornaIn.visita && Date.now() - tornaIn.quando < 18e5 ? tornaIn.riga : '';
    tornaIn = null;
    bozza = nuova();
    if (torna) { ctx.vai('banca', { riga: torna }); return; }
    ridisegna();
    $('#sNome').focus();
  };

  el.querySelectorAll('[data-gite]').forEach(b => b.onclick = () => apriInGite(ctx, b.dataset.gite));
  el.querySelectorAll('[data-modifica]').forEach(b => b.onclick = () => {
    const v = visite.find(x => x.visita === b.dataset.modifica);
    bozza = { visita: v.visita, data: giorno, nome: v.soloNome, cognome: v.cognome, metodo: METODI_SEDE.includes(v.metodo) ? v.metodo : '', nota: v.nota || '', voci: {}, consegna: {}, gruppo: '' };
    for (const r of v.righe) {
      const voce = vociNote.find(x => x.id === r.voce);
      const k = voce ? consegnaDi(voce) : '';
      if (k && r.consegnato) bozza.consegna[k] = r.consegnato;
      if (bozza.consegna.tessera === 'no' && bozza.consegna.bollino === 'no') bozza.imposto = true;
      const base = voce ? voce.nome : r.descrizione;
      const dett = r.descrizione.startsWith(base + ' – ') ? r.descrizione.slice(base.length + 3) : '';
      const prima = bozza.voci[r.voce];
      const importo = tonda((leggiImporto(prima?.importo) || 0) + Number(r.importo));
      bozza.voci[r.voce] = { importo: cifra(importo), dett: prima?.dett || dett, gratis: importo === 0 };
    }
    ridisegna();
    $('#fSede').scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
  el.querySelectorAll('[data-elimina]').forEach(b => b.onclick = () => {
    if (b.dataset.conferma !== '1') {
      b.dataset.conferma = '1'; b.textContent = 'Conferma eliminazione';
      const inBanca = (db.banca || []).filter(r => !r.eliminato && incassiDi(r).some(k => k[0] !== '?' && k.replace(/=.*$/, '') === 'v:' + b.dataset.elimina));
      if (inBanca.length) { const n = document.createElement('small'); n.className = 'muto'; n.style.gridColumn = '1/-1'; n.textContent = `Associata ${inBanca.length === 1 ? `alla riga di banca del ${dataIt(inBanca[0].data)}` : `a ${inBanca.length} righe di banca`}: se la elimini, ${inBanca.length === 1 ? 'quella riga torna' : 'quelle righe tornano'} da sistemare.`; b.closest('li').append(n); }
      return;
    }
    const chi = ctx.utente.nome;
    const rr = db.sede.filter(r => r.visita === b.dataset.elimina && !r.eliminato);
    for (const r of rr) elimina('sede', r.id, chi, `${nomeCompleto(r)}: ${r.descrizione} ${euro(r.importo)}`);
    if (bozza.visita === b.dataset.elimina) bozza = nuova();
    new Set([giorno, ...rr.map(r => r.data)]).forEach(d => allinea(ctx, d));
    ctx.avviso(`Eliminata la registrazione di ${rr[0] ? nomeCompleto(rr[0]) : ''}.`);
    ridisegna();
  });
  const al = $('#allinea');
  if (al) al.onclick = () => { const n = allinea(ctx, giorno); ctx.avviso(`Movimenti allineati (${n} ${n === 1 ? 'movimento' : 'movimenti'}).`); ridisegna(); };
  const pn = $('#apriPN');
  if (pn) pn.onclick = () => {
    const a = giorno.slice(0, 4);
    if (Number(a) !== ctx.anno) { ctx.disegnaAnni?.(); ctx.avviso(`Questa serata è del ${a}: scegli Esercizio ${a} in alto.`); return; }
    ctx.vai('prima-nota', { origine: 'sed', q: dataIt(giorno) });
  };
  const pa = $('#apriPNAnno');
  if (pa) pa.onclick = () => { ctx.vai('prima-nota', { origine: 'sed' }); };
  if (daModificare) {
    const x = daModificare; daModificare = '';
    const b = [...el.querySelectorAll('[data-modifica]')].find(y => y.dataset.modifica === x);
    if (b && bozza.visita !== x) b.click();
  }
}
