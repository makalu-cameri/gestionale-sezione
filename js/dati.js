import { statoSimulazione, configurazioneIniziale, nuovoId, attivitaPalestra, leggiImporto, POS_TRANSITO, NOME_TRANSITO } from './modello.js';
import { CONFIG } from './config.js';
import { api, foglioId, scaricaFile, sessioneValida, gettone } from './google.js';
import { leggiFoglio } from './foglio.js';
import * as condivise from './condivise.js';

const TABELLE = ['movimenti', 'categorie', 'conti', 'registro', 'sede', 'banca', 'piattaforma', 'anticipi', 'contributi', 'conte', 'promemoria', 'social'];
export const db = { movimenti: [], categorie: [], conti: [], registro: [], sede: [], banca: [], piattaforma: [], anticipi: [], contributi: [], conte: [], promemoria: [], social: [], gite: [], impostazioni: {} };

let magazzino = null;
export let modalita = 'prova';

const coda = [];
let lavorando = false, ultimoErrore = '', pausa = false;
const ascoltatori = new Set();
export function suStato(fn) { ascoltatori.add(fn); }
export const salvataggiInSospeso = () => coda.length + condivise.inSospeso();
function avvisa() { ascoltatori.forEach(fn => fn({ inCorso: salvataggiInSospeso(), ultimoErrore: ultimoErrore || condivise.guasto(), pausa })); }

const aspetta = ms => new Promise(r => setTimeout(r, ms));
const PAUSE = [15000, 30000, 60000, 60000, 60000];
const A_GRUPPI = new Set(['salva', 'molti', 'impostazioni']);
const GRUPPO_MASSIMO = 500;
let giri = [];

function prossimoGruppo() {
  if (!A_GRUPPI.has(coda[0].tipo)) return [coda[0]];
  const gruppo = [];
  let righeTotali = 0;
  for (const op of coda) {
    if (!A_GRUPPI.has(op.tipo)) break;
    righeTotali += op.tipo === 'molti' ? op.record.length : 1;
    if (gruppo.length && righeTotali > GRUPPO_MASSIMO) break;
    gruppo.push(op);
  }
  return gruppo;
}

async function ritmo() {
  const ora = Date.now();
  giri = giri.filter(t => ora - t < 60000);
  await aspetta(giri.length >= 20 ? 3000 : 150);
  giri.push(Date.now());
}

function accoda(op) {
  if (op.tabella === 'gite') dopoGite();
  if (condivisa(op.tabella)) { condivise.manda(op.tipo === 'molti' ? op.record : [op.record], op.tabella); return; }
  coda.push(op); avvisa(); svuota(); }
async function svuota() {
  if (lavorando) return;
  lavorando = true;
  let tentativi = 0;
  try {
    while (coda.length) {
      if (modalita === 'google') await ritmo();
      const gruppo = prossimoGruppo();
      try {
        await magazzino.esegui(gruppo);
      } catch (e) {
        if (![429, 500, 502, 503].includes(e.status) || tentativi >= PAUSE.length) throw e;
        pausa = true;
        avvisa();
        await aspetta(PAUSE[tentativi++]);
        continue;
      }
      coda.splice(0, gruppo.length);
      tentativi = 0;
      pausa = false;
      ultimoErrore = '';
      avvisa();
    }
  } catch (e) {
    pausa = false;
    ultimoErrore = e.scaduta ? 'SCADUTA' : e.status === 429 ? 'Google chiede una pausa, riprova tra qualche minuto' : (e.message || String(e));
    avvisa();
  } finally {
    lavorando = false;
  }
}
export function attendiSalvataggi() {
  return new Promise((ok, ko) => {
    const guarda = st => {
      if (st.ultimoErrore) { ascoltatori.delete(guarda); ko(new Error(st.ultimoErrore === 'SCADUTA' ? 'sessione scaduta' : st.ultimoErrore)); }
      else if (!st.inCorso) { ascoltatori.delete(guarda); ok(); }
    };
    ascoltatori.add(guarda);
    guarda({ inCorso: salvataggiInSospeso(), ultimoErrore: ultimoErrore || condivise.guasto() });
  });
}
export function riprova() { ultimoErrore = ''; avvisa(); svuota(); condivise.svuota(); }

const CHIAVE_PROVA = 'gestionaleSezione.simulazione.v1';
const CHIAVE_PONTE = 'gestionaleSezione.simulazione.ponte.v1';
const prova = {
  async leggi() {
    const salvato = localStorage.getItem(CHIAVE_PROVA);
    if (salvato) {
      try {
        const d = JSON.parse(salvato);
        for (const t of TABELLE) if (!Array.isArray(d[t])) d[t] = [];
        return d;
      } catch (e) {  }
    }
    const d = statoSimulazione();
    localStorage.setItem(CHIAVE_PROVA, JSON.stringify(d));
    return d;
  },
  async esegui() {
    if (coda.length <= 1) await new Promise(r => setTimeout(r, 250 + Math.random() * 400));
    localStorage.setItem(CHIAVE_PROVA, JSON.stringify(db));
  }
};

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const SCHEDE = { movimenti: 'Movimenti', categorie: 'Categorie', conti: 'Conti', registro: 'Registro', sede: 'Sede', banca: 'Banca', piattaforma: 'Piattaforma', anticipi: 'Anticipi', contributi: 'Contributi', conte: 'Conte cassa', promemoria: 'Promemoria', social: 'Social', impostazioni: 'Impostazioni' };
const COLONNE = {
  movimenti: ['id', 'data', 'descrizione', 'importo', 'tipo', 'categoria', 'conto', 'contoDest', 'documento', 'nota', 'inseritoDa', 'inseritoIl', 'modificatoDa', 'modificatoIl', 'eliminato', 'tipoDoc', 'allegato', 'ritenuta', 'f24'],
  categorie: ['id', 'nome', 'tipo', 'voce', 'attiva'],
  conti: ['id', 'nome', 'tipo', 'saldoIniziale'],
  registro: ['id', 'quando', 'chi', 'azione', 'tabella', 'rif', 'dettaglio'],
  sede: ['id', 'visita', 'data', 'nome', 'voce', 'descrizione', 'categoria', 'importo', 'metodo', 'nota', 'inseritoDa', 'inseritoIl', 'modificatoDa', 'modificatoIl', 'eliminato', 'consegnato', 'cognome'],
  banca: ['id', 'data', 'valuta', 'importo', 'causale', 'descrizione', 'impronta', 'collegati', 'nota', 'inseritoDa', 'inseritoIl', 'modificatoDa', 'modificatoIl', 'eliminato', 'incassi'],
  piattaforma: ['id', 'anno', 'idCai', 'uuid', 'cognome', 'nome', 'categoria', 'capoNucleo', 'annoPrima', 'dataPagamento', 'dataRegistrazione', 'caricatoIl'],
  anticipi: ['id', 'data', 'socio', 'descrizione', 'categoria', 'importo', 'tipoDoc', 'documento', 'allegato', 'nota', 'movimento', 'inseritoDa', 'inseritoIl', 'modificatoDa', 'modificatoIl', 'eliminato'],
  contributi: ['id', 'movimento', 'da', 'progetto', 'scadenza', 'spese', 'ricevuta', 'ricevutaIl', 'rendicontatoIl', 'inseritoDa', 'inseritoIl', 'modificatoDa', 'modificatoIl', 'eliminato', 'voci', 'relazione', 'annoFin'],
  conte: ['id', 'data', 'conto', 'contato', 'atteso', 'tagli', 'nota', 'movimento', 'inseritoDa', 'inseritoIl', 'eliminato', 'modificatoDa', 'modificatoIl', 'dopo'],
  promemoria: ['id', 'data', 'testo', 'ripete', 'dal', 'fatto', 'inseritoDa', 'inseritoIl', 'modificatoDa', 'modificatoIl', 'eliminato'],
  social: ['id', 'data', 'ora', 'tipo', 'titolo', 'argomento', 'note', 'fb', 'ig', 'testo', 'foto', 'controlli', 'stato', 'gruppo', 'inseritoDa', 'inseritoIl', 'modificatoDa', 'modificatoIl', 'eliminato'],
  impostazioni: ['chiave', 'valore']
};
const NUMERI = new Set(['importo', 'saldoIniziale', 'contato', 'atteso']);
const DATE = new Set(['data', 'valuta', 'scadenza', 'ricevutaIl', 'rendicontatoIl', 'dataPagamento', 'dataRegistrazione', 'dal', 'fatto']);
const giornoFoglio = v => new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5).toISOString().slice(0, 10);
const SI_NO = new Set(['eliminato', 'attiva', 'fb', 'ig']);
const lettera = n => { let s = ''; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
const ultimaColonna = t => lettera(COLONNE[t].length - 1);
const cella = v => v === undefined || v === null ? '' : v;
const rigaDi = (t, r) => COLONNE[t].map(c => cella(r[c]));

const righe = { movimenti: new Map(), categorie: new Map(), conti: new Map(), registro: new Map(), sede: new Map(), banca: new Map(), piattaforma: new Map(), anticipi: new Map(), contributi: new Map(), conte: new Map(), promemoria: new Map(), social: new Map() };

async function assicuraSchede(id) {
  const r = await api('GET', `${SHEETS}/${encodeURIComponent(id)}?fields=sheets.properties.title`);
  const ci = new Set((r.sheets || []).map(s => s.properties.title));
  const mancano = Object.keys(SCHEDE).filter(t => !ci.has(SCHEDE[t]));
  if (!mancano.length) return;
  await api('POST', `${SHEETS}/${encodeURIComponent(id)}:batchUpdate`, { requests: mancano.map(t => ({ addSheet: { properties: { title: SCHEDE[t], gridProperties: { frozenRowCount: 1 } } } })) });
  await api('POST', `${SHEETS}/${encodeURIComponent(id)}/values:batchUpdate`, { valueInputOption: 'RAW', data: mancano.map(t => ({ range: `${SCHEDE[t]}!A1`, values: [COLONNE[t]] })) });
}

const capienza = {};

async function postiPerNuovi(id, nuovi) {
  const tabelle = Object.keys(nuovi);
  const qs = tabelle.map(t => 'ranges=' + encodeURIComponent(`${SCHEDE[t]}!A:A`)).join('&');
  const r = await api('GET', `${SHEETS}/${id}/values:batchGet?${qs}&majorDimension=COLUMNS`);
  const posti = {};
  tabelle.forEach((t, i) => {
    const colonna = ((r?.valueRanges?.[i]?.values || [])[0] || []).map(String);
    const gia = new Map();
    colonna.forEach((x, k) => { if (k && x) gia.set(x, k + 1); });
    const presenti = nuovi[t].filter(x => gia.has(String(x.id)));
    presenti.forEach(x => righe[t].set(x.id, gia.get(String(x.id))));
    posti[t] = { prima: Math.max(colonna.length, 1) + 1, presenti, inFondo: nuovi[t].filter(x => !gia.has(String(x.id))) };
  });
  const fine = t => posti[t].prima + posti[t].inFondo.length - 1;
  if (tabelle.some(t => posti[t].inFondo.length && fine(t) > (capienza[t]?.righe || 0))) {
    const g = await api('GET', `${SHEETS}/${id}?fields=${encodeURIComponent('sheets.properties(sheetId,title,gridProperties.rowCount)')}`);
    for (const { properties: p } of g?.sheets || []) {
      const t = Object.keys(SCHEDE).find(k => SCHEDE[k] === p.title);
      if (t) capienza[t] = { foglio: p.sheetId, righe: p.gridProperties?.rowCount || 0 };
    }
    const corte = tabelle.filter(t => capienza[t] && posti[t].inFondo.length && fine(t) > capienza[t].righe);
    if (corte.length) {
      const aggiunte = corte.map(t => ({ t, length: fine(t) - capienza[t].righe + 50 }));
      await api('POST', `${SHEETS}/${id}:batchUpdate`, { requests: aggiunte.map(a => ({ appendDimension: { sheetId: capienza[a.t].foglio, dimension: 'ROWS', length: a.length } })) });
      aggiunte.forEach(a => { capienza[a.t].righe += a.length; });
    }
  }
  return posti;
}

async function scriviInsieme(id, operazioni) {
  const per = {};
  let impostazioni = null;
  for (const op of operazioni) {
    if (op.tipo === 'impostazioni') { impostazioni = op.valori; continue; }
    const m = per[op.tabella] || (per[op.tabella] = new Map());
    for (const r of op.tipo === 'molti' ? op.record : [op.record]) m.set(r.id, r);
  }
  const blocchi = [];
  const suRiga = (t, r) => { const n = righe[t].get(r.id); blocchi.push({ range: `${SCHEDE[t]}!A${n}:${ultimaColonna(t)}${n}`, values: [rigaDi(t, r)] }); };
  const nuovi = {};
  for (const [t, m] of Object.entries(per)) {
    for (const r of m.values()) {
      if (righe[t].has(r.id)) suRiga(t, r); else (nuovi[t] || (nuovi[t] = [])).push(r);
    }
  }
  if (Object.keys(nuovi).length) {
    const posti = await postiPerNuovi(id, nuovi);
    for (const [t, { prima, presenti, inFondo }] of Object.entries(posti)) {
      presenti.forEach(r => suRiga(t, r));
      if (inFondo.length) blocchi.push({
        range: `${SCHEDE[t]}!A${prima}:${ultimaColonna(t)}${prima + inFondo.length - 1}`, values: inFondo.map(r => rigaDi(t, r)),
        fatto: () => inFondo.forEach((r, i) => righe[t].set(r.id, prima + i))
      });
    }
  }
  if (impostazioni) {
    const valori = [COLONNE.impostazioni, ...Object.entries(impostazioni).map(([k, v]) => [k, String(v)])];
    blocchi.push({ range: `Impostazioni!A1:B${valori.length}`, values: valori });
  }
  for (let i = 0; i < blocchi.length; i += 500) {
    const pezzo = blocchi.slice(i, i + 500);
    try {
      await api('POST', `${SHEETS}/${id}/values:batchUpdate`, { valueInputOption: 'RAW', data: pezzo.map(({ range, values }) => ({ range, values })) });
    } catch (e) {
      Object.keys(capienza).forEach(t => delete capienza[t]);
      throw e;
    }
    pezzo.forEach(b => b.fatto?.());
  }
}

const google = {
  async leggi() {
    const id = foglioId();
    if (!id) throw new Error('Nessun foglio dei dati collegato.');
    await assicuraSchede(id);
    const nomi = Object.keys(SCHEDE);
    const qs = nomi.map(t => 'ranges=' + encodeURIComponent(`${SCHEDE[t]}!A:${ultimaColonna(t)}`)).join('&');
    const r = await api('GET', `${SHEETS}/${encodeURIComponent(id)}/values:batchGet?${qs}&valueRenderOption=UNFORMATTED_VALUE`);
    const out = {}, intestazioni = [];
    r.valueRanges.forEach((vr, i) => {
      const t = nomi[i], valori = vr.values || [];
      const intest = (valori[0] || []).map(String);
      if (intest.length && intest.length < COLONNE[t].length && intest.every((c, j) => c === COLONNE[t][j])) intestazioni.push({ range: `${SCHEDE[t]}!A1`, values: [COLONNE[t]] });
      const elenco = [];
      if (righe[t]) righe[t].clear();
      for (let k = 1; k < valori.length; k++) {
        const riga = valori[k];
        const o = {};
        intest.forEach((c, j) => {
          let v = riga[j] ?? '';
          if (NUMERI.has(c)) v = Number(v) || 0;
          else if (DATE.has(c) && typeof v === 'number' && v > 20000 && v < 80000) v = giornoFoglio(v);
          else if (SI_NO.has(c)) v = v === true || String(v).toUpperCase() === 'TRUE';
          else v = String(v);
          o[c] = v;
        });
        if (t === 'impostazioni') { if (o.chiave) elenco.push(o); continue; }
        if (!o.id) continue;
        righe[t].set(o.id, k + 1);
        elenco.push(o);
      }
      out[t] = elenco;
    });
    if (intestazioni.length) await api('POST', `${SHEETS}/${encodeURIComponent(id)}/values:batchUpdate`, { valueInputOption: 'RAW', data: intestazioni });
    out.impostazioni = Object.fromEntries((out.impostazioni || []).map(x => [x.chiave, /^\d+$/.test(x.valore) ? Number(x.valore) : x.valore]));
    out.registro.sort((a, b) => b.quando.localeCompare(a.quando));
    return out;
  },

  async esegui(gruppo) {
    const id = encodeURIComponent(foglioId()), op = gruppo[0];
    if (A_GRUPPI.has(op.tipo)) { await scriviInsieme(id, gruppo); return; }
    if (op.tipo === 'sostituisci') {
      const t = op.tabella, scheda = SCHEDE[t];
      await api('POST', `${SHEETS}/${id}/values/${encodeURIComponent(`${scheda}!A2:${ultimaColonna(t)}`)}:clear`, {});
      righe[t].clear();
      if (op.record.length) await api('PUT', `${SHEETS}/${id}/values/${encodeURIComponent(`${scheda}!A2:${ultimaColonna(t)}${op.record.length + 1}`)}?valueInputOption=RAW`, { values: op.record.map(r => rigaDi(t, r)) });
      op.record.forEach((r, i) => righe[t].set(r.id, i + 2));
      return;
    }
    if (op.tipo === 'svuotaRegistro') {
      await api('POST', `${SHEETS}/${id}/values/${encodeURIComponent(`Registro!A2:${ultimaColonna('registro')}`)}:clear`, {});
      righe.registro.clear();
      return;
    }
    const t = op.tabella, n = righe[t].get(op.id);
    if (!n) return;
    await api('POST', `${SHEETS}/${id}/values/${encodeURIComponent(`${SCHEDE[t]}!A${n}:${ultimaColonna(t)}${n}`)}:clear`, {});
    righe[t].delete(op.id);
  }
};

const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const NOME_FOGLIO = 'Gestionale Sezione – dati';
const ETICHETTA = { gestionale: 'dati' };
const etichetta = id => api('PATCH', `${DRIVE}/${encodeURIComponent(id)}?fields=id`, { appProperties: ETICHETTA });

export async function trovaFoglio() {
  const q = "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false and "
    + "(appProperties has { key='gestionale' and value='dati' } or name='" + NOME_FOGLIO + "')";
  const r = await api('GET', `${DRIVE}?q=${encodeURIComponent(q)}&fields=files(id,name,createdTime,appProperties)&pageSize=10`);
  const f = r.files || [];
  if (!f.length) return '';
  const etichettati = f.filter(x => x.appProperties?.gestionale === 'dati');
  const scelti = etichettati.length ? etichettati : f;
  if (scelti.length > 1) {
    const e = new Error(`Nel Drive ci sono ${scelti.length} fogli del gestionale: incolla qui sotto il link di quello giusto.`);
    e.troppi = true;
    throw e;
  }
  if (!etichettati.length) await etichetta(scelti[0].id).catch(() => {});
  return scelti[0].id;
}

export async function creaFoglio() {
  const nomi = Object.keys(SCHEDE);
  const r = await api('POST', SHEETS, {
    properties: { title: NOME_FOGLIO },
    sheets: nomi.map(t => ({ properties: { title: SCHEDE[t], gridProperties: { frozenRowCount: 1 } } }))
  });
  const c = configurazioneIniziale();
  const data = [
    { range: 'Movimenti!A1', values: [COLONNE.movimenti] },
    { range: 'Registro!A1', values: [COLONNE.registro] },
    { range: 'Sede!A1', values: [COLONNE.sede] },
    { range: 'Banca!A1', values: [COLONNE.banca] },
    { range: 'Categorie!A1', values: [COLONNE.categorie, ...c.categorie.map(x => rigaDi('categorie', x))] },
    { range: 'Conti!A1', values: [COLONNE.conti, ...c.conti.map(x => rigaDi('conti', x))] },
    { range: 'Impostazioni!A1', values: [COLONNE.impostazioni, ...Object.entries(c.impostazioni).map(([k, v]) => [k, String(v)])] }
  ];
  await api('POST', `${SHEETS}/${encodeURIComponent(r.spreadsheetId)}/values:batchUpdate`, { valueInputOption: 'RAW', data });
  await etichetta(r.spreadsheetId).catch(() => {});
  return r.spreadsheetId;
}

export async function accessiFoglio(id = foglioId()) {
  const r = await api('GET', `${DRIVE}/${encodeURIComponent(id)}/permissions?fields=permissions(type,role,emailAddress,displayName,domain)`);
  return r.permissions || [];
}

const PONTE_COLONNE = ['mese', 'attivita', 'metodo', 'importo', 'quantita', 'stima', 'aggiornato'];

export async function creaPonte() {
  const r = await api('POST', SHEETS, {
    properties: { title: 'Ponte palestra' },
    sheets: [{ properties: { title: 'Totali', gridProperties: { frozenRowCount: 1 } } }]
  });
  const id = r.spreadsheetId;
  await api('PUT', `${SHEETS}/${encodeURIComponent(id)}/values/${encodeURIComponent('Totali!A1:G1')}?valueInputOption=RAW`, { values: [PONTE_COLONNE] });
  await api('PATCH', `${DRIVE}/${encodeURIComponent(id)}?fields=id`, { appProperties: { gestionale: 'ponte' } }).catch(() => {});
  return id;
}

const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

const padri = {};
function cartellaPrincipale() {
  const id = foglioId();
  if (!padri[id]) padri[id] = api('GET', `${DRIVE}/${encodeURIComponent(id)}?fields=parents`)
    .then(r => (r.parents || [])[0] || '', e => { delete padri[id]; if (e.scaduta) throw e; return ''; });
  return padri[id];
}

async function nuovaCartella(nome, padre, segno) {
  const meta = { name: nome, mimeType: 'application/vnd.google-apps.folder', appProperties: { gestionale: segno } };
  try { return (await api('POST', `${DRIVE}?fields=id`, padre ? { ...meta, parents: [padre] } : meta)).id; }
  catch (e) { if (!padre || e.scaduta) throw e; return (await api('POST', `${DRIVE}?fields=id`, meta)).id; }
}

function cartelleAnni() { try { return JSON.parse(db.impostazioni.cartelleAnni || '{}') || {}; } catch (e) { return {}; } }

const inCorso = {};
async function cartellaDocumenti(anno, nuova) {
  if (!anno) return cartellaPrincipale();
  const note = cartelleAnni();
  if (note[anno] && !nuova) return note[anno];
  if (!inCorso[anno]) inCorso[anno] = (async () => {
    const cartellaAnno = await nuovaCartella(String(anno), await cartellaPrincipale(), 'anno');
    const documenti = await nuovaCartella('Documenti', cartellaAnno, 'documenti');
    salvaImpostazioni({ cartelleAnni: JSON.stringify({ ...cartelleAnni(), [anno]: documenti }) }, chiAttuale);
    return documenti;
  })().finally(() => { delete inCorso[anno]; });
  return inCorso[anno];
}

async function riduci(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1.5e6) return file;
  try {
    const img = await createImageBitmap(file);
    const k = Math.min(1, 2000 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
    return b && b.size < file.size ? new File([b], 'foto.jpg', { type: 'image/jpeg' }) : file;
  } catch (e) { return file; }
}

const ARCHIVIO_PROVA = 'gestionaleSezione.simulazione.documenti';
function archivioProva(modo, azione) {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(ARCHIVIO_PROVA, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('file');
    r.onerror = () => ko(r.error);
    r.onsuccess = () => {
      const d = r.result, t = d.transaction('file', modo), q = azione(t.objectStore('file'));
      t.oncomplete = () => { d.close(); ok(q && q.result); };
      t.onerror = t.onabort = () => { d.close(); ko(t.error); };
    };
  });
}

export async function caricaDocumento(file, nome, anno) {
  const annoDoc = anno || (/^(\d{4})-\d{2}-\d{2}/.exec(nome) || [])[1] || '';
  const f = await riduci(file);
  if (f.size > 15e6) throw new Error('Il file è troppo grande (massimo 15 MB).');
  if (modalita !== 'google') {
    const id = 'prova:doc-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    try { await archivioProva('readwrite', s => s.put(f, id)); return id; } catch (e) { return 'prova:' + file.name; }
  }
  const est = (/\.(\w{2,5})$/.exec(f.name) || [, f.type === 'application/pdf' ? 'pdf' : 'jpg'])[1].toLowerCase();
  const invia = async cartella => {
    const confine = 'gs' + Math.random().toString(36).slice(2);
    const meta = { name: `${nome.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 120)}.${est}`, ...(cartella ? { parents: [cartella] } : {}) };
    const corpo = new Blob([`--${confine}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${confine}\r\nContent-Type: ${f.type || 'application/octet-stream'}\r\n\r\n`, f, `\r\n--${confine}--`]);
    return (await api('POST', `${UPLOAD}?uploadType=multipart&fields=id`, corpo, `multipart/related; boundary=${confine}`)).id;
  };
  try { return await invia(await cartellaDocumenti(annoDoc)); }
  catch (e) { if (e.status === 404 && annoDoc) return invia(await cartellaDocumenti(annoDoc, true)); throw e; }
}

export async function cestinaDocumento(id) {
  if (!id || /^prova:/.test(id) || modalita !== 'google') return;
  await api('PATCH', `${DRIVE}/${encodeURIComponent(id)}?fields=id`, { trashed: true });
}

export async function leggiDocumento(id) {
  if (!/^prova:/.test(id)) return scaricaFile(`${DRIVE}/${encodeURIComponent(id)}?alt=media`);
  let f = null;
  try { f = await archivioProva('readonly', s => s.get(id)); } catch (e) {  }
  if (!f) throw new Error('nella simulazione questo file non è stato conservato, perché era stato allegato prima di questo aggiornamento oppure in un altro browser. Togli l\'allegato e allegalo di nuovo per vederlo.');
  return f;
}

export const linkDocumento = id => !id ? '' : /^prova:/.test(id) ? '#' : `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;

export function condividiPonte(id, account) {
  return api('POST', `${DRIVE}/${encodeURIComponent(id)}/permissions?sendNotificationEmail=false&fields=id`, { type: 'user', role: 'writer', emailAddress: account });
}

const intestazione = c => String(c ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const oggetti = v => { const intest = (v[0] || []).map(intestazione); return v.slice(1).map(riga => Object.fromEntries(intest.map((c, j) => [c, riga[j] ?? '']))); };

function giornoPonte(x) {
  if (typeof x === 'number' && x > 30000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(x) * 864e5).toISOString().slice(0, 10);
  const t = String(x).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
}

const METODI_PONTE = { pos: 'POS', contanti: 'Contanti', bonifico: 'Bonifico' };
const metodoPonte = x => METODI_PONTE[String(x || '').trim().toLowerCase()] || 'Non indicato';
const istantePonte = x => typeof x === 'number' && x > 30000 ? new Date(Date.UTC(1899, 11, 30) + x * 864e5).toISOString() : String(x || '');

const totaliPonte = v => oggetti(v)
  .filter(x => /^\d{4}-\d{2}$/.test(String(x.mese)))
  .map(x => ({ mese: String(x.mese), attivita: attivitaPalestra(x.attivita) || 'Palestra', metodo: String(x.metodo) || 'Non indicato', importo: Number(x.importo) || 0, quantita: Number(x.quantita) || 0, stima: String(x.stima).toUpperCase() === 'SI', aggiornato: istantePonte(x.aggiornato) }));

const seratePonte = v => oggetti(v)
  .map(x => ({ data: giornoPonte(x.data), attivita: attivitaPalestra(x.attivita), voce: String(x.voce || '').trim() || 'Incasso senza dettaglio', metodo: String(x.metodo || '').trim() || 'Non indicato', importo: Math.round((Number(x.importo) || 0) * 100) / 100, quantita: Number(x.quantita) || 0, aggiornato: String(x.aggiornato || '') }))
  .filter(x => x.data && x.importo)
  .map(x => ({ ...x, mese: x.data.slice(0, 7) }));

function transazioniPonte(v) {
  const visti = new Set();
  return oggetti(v)
    .map(x => ({ id: String(x.id ?? '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80), data: giornoPonte(x.data), attivita: attivitaPalestra(x.attivita) || 'Palestra', voce: String(x.voce || '').trim() || 'Incasso', metodo: metodoPonte(x.metodo), nome: String(x.nome || '').replace(/[·\s]+/g, ' ').trim().slice(0, 80), importo: Math.round((typeof x.importo === 'number' ? x.importo : leggiImporto(x.importo) || 0) * 100) / 100, aggiornato: istantePonte(x.aggiornato) }))
    .filter(x => x.id && x.data && x.importo > 0 && !visti.has(x.id) && visti.add(x.id))
    .map(x => ({ ...x, mese: x.data.slice(0, 7) }));
}

async function intervalloPonte(id, range) {
  try {
    const r = await api('GET', `${SHEETS}/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE`);
    return r.values || [];
  } catch (e) {
    if (e.status === 400 && /parse range/i.test(e.message)) return null;
    throw e;
  }
}

const conIntestazione = (v, c) => v && (v[0] || []).map(intestazione).includes(c);

export async function leggiPonte(id) {
  return totaliPonte((await intervalloPonte(id, 'A:G')) || []);
}

export async function leggiPonteTutto(id) {
  const [t, s, x] = await Promise.all(['Totali!A:G', "'Vendite serate'!A:H", 'Transazioni'].map(r => intervalloPonte(id, r)));
  return {
    totali: t ? totaliPonte(t) : await leggiPonte(id),
    serate: conIntestazione(s, 'data') ? seratePonte(s) : null,
    transazioni: conIntestazione(x, 'id') ? transazioniPonte(x) : null
  };
}

export async function chiediPalestra() {
  let r;
  try { r = await (await fetch(`${CONFIG.palestra}?p=ponte`, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(90000) })).json(); }
  catch { throw new Error('Il gestionale della palestra non risponde: riprova tra poco.'); }
  if (!r || !r.ok) throw new Error('Il gestionale della palestra non è riuscito a mandare i dati: riprova tra poco.');
}

export async function leggiListinoPonte(id) {
  const r = await api('GET', `${SHEETS}/${encodeURIComponent(id)}/values/${encodeURIComponent('Listino!A:D')}?valueRenderOption=UNFORMATTED_VALUE`);
  return oggetti(r.values || [])
    .map(x => ({ nome: String(x.voce || '').trim(), prezzo: Number(x.prezzo) || 0, attivita: attivitaPalestra(x.attivita), aggiornato: String(x.aggiornato || '') }))
    .filter(x => x.nome && x.prezzo > 0);
}

export async function carica(m) {
  volta++;
  modalita = m;
  magazzino = m === 'google' ? google : prova;
  const d = await magazzino.leggi();
  for (const t of TABELLE) db[t] = Array.isArray(d[t]) ? d[t] : [];
  db.impostazioni = d.impostazioni || {};
  if (condivisa('social')) { socialPrima = db.social.filter(r => !r.eliminato); db.social = []; }
  db.gite = m !== 'google' && Array.isArray(d.gite) ? d.gite : [];
  for (const t of CONDIVISE) { lette[t] = 0; inArrivo[t] = null; }
  const arrivo = db.conti.find(c => c.id === POS_TRANSITO);
  if (arrivo && arrivo.nome === 'POS e bonifici in transito') arrivo.nome = NOME_TRANSITO;
  return db;
}

const CONDIVISE = ['social', 'gite'];
const condivisa = t => CONDIVISE.includes(t) && modalita === 'google' && condivise.attive();
let socialPrima = [], volta = 0, gancioGite = null, giteInCoda = false;
const lette = {}, inArrivo = {};
condivise.collega({
  credenziali() {
    if (!sessioneValida()) throw Object.assign(new Error('Sessione Google scaduta'), { scaduta: true });
    return { accesso: gettone() };
  },
  stato: avvisa,
  metti(r, t = 'social') { const i = db[t].findIndex(x => x.id === r.id); if (i < 0) db[t].push(r); else db[t][i] = r; }
});
export const suCambioCondivise = fn => condivise.collega({ cambiato: fn });
export const daLeggere = t => condivisa(t) && !lette[t];
export const vecchia = t => condivisa(t) && Date.now() - lette[t] > 60000 && !condivise.inSospeso();
export function leggiCondivisa(t) {
  if (inArrivo[t]) return inArrivo[t];
  const mia = volta;
  const p = condivise.leggi(t).then(righe => { if (righe && mia === volta) { db[t] = righe; lette[t] = Date.now(); } }).finally(() => { if (inArrivo[t] === p) inArrivo[t] = null; });
  return inArrivo[t] = p;
}
export const giteCiSono = () => modalita !== 'google' || condivise.attive();
export const suGite = fn => { gancioGite = fn; };
function dopoGite() {
  if (giteInCoda || !gancioGite) return;
  giteInCoda = true;
  queueMicrotask(() => { giteInCoda = false; gancioGite(); });
}
export const socialDaSpostare = () => condivisa('social') && !db.impostazioni.socialSpostato ? socialPrima.length : 0;
const giaSpostate = new Map();
export async function spostaSocial(chi, avanza) {
  const ci = new Set(db.social.map(r => r.id)), mancano = socialPrima.filter(r => !ci.has(r.id));
  for (const [i, r] of mancano.entries()) {
    avanza(i, mancano.length);
    const nuove = [];
    for (const id of String(r.foto || '').split(/\s+/).filter(Boolean)) {
      if (!giaSpostate.has(id)) giaSpostate.set(id, await condivise.caricaFoto(await leggiDocumento(id), `Social ${r.data || 'senza data'} ${r.titolo || ''}`.trim()));
      nuove.push(giaSpostate.get(id));
    }
    const { righe } = await condivise.chiedi({ azione: 'salva', pagina: 'social', righe: [{ ...r, gruppo: r.gruppo || '', foto: nuove.join(' '), visto: '' }] });
    if (!righe) throw new Error('Il piano è cambiato mentre lo spostavo.');
    db.social.push(righe[0]);
  }
  await leggiCondivisa('social');
  const dopo = new Set(db.social.map(r => r.id));
  if (socialPrima.some(r => !dopo.has(r.id))) throw new Error('Manca ancora qualcosa.');
  await salvaImpostazioni({ socialSpostato: new Date().toISOString() }, chi);
}
export const caricaFoto = (file, nome, anno) => condivisa('social') ? condivise.caricaFoto(file, nome) : caricaDocumento(file, nome, anno);
export const leggiFoto = id => condivisa('social') ? condivise.leggiFoto(id) : leggiDocumento(id);

let chiAttuale = '?';
export function impostaChi(nome) { chiAttuale = nome || '?'; }

const ANNULLABILI = new Set(['movimenti', 'sede', 'banca', 'anticipi', 'contributi', 'conte', 'promemoria', 'social', 'gite']);
const senzaFirma = r => { if (!r || r.eliminato) return ''; const { modificatoDa, modificatoIl, ...x } = r; return JSON.stringify(x); };
let passi = [], giro = 0, giroAperto = false;
function ricorda(tabella, id, prima, dopo) {
  if (!ANNULLABILI.has(tabella)) return;
  if (!giroAperto) { giroAperto = true; giro++; setTimeout(() => { giroAperto = false; }); }
  passi.push({ giro, tabella, id, prima: prima ? { ...prima } : null, rotto: !!prima && prima === dopo });
  if (passi.length > 3000) passi = passi.filter(p => p.giro > giro - 40);
}
export const puntoAnnulla = () => giro;
export const dimenticaPassi = () => { passi = []; };
export function passiFatti(da) {
  const miei = da === undefined ? (giroAperto ? passi.filter(p => p.giro === giro) : []) : passi.filter(p => p.giro > da);
  const uno = new Map();
  for (const p of miei) if (!uno.has(p.tabella + ' ' + p.id)) uno.set(p.tabella + ' ' + p.id, p);
  passi = passi.filter(p => !miei.includes(p));
  if (miei.some(p => p.rotto)) return [];
  return [...uno.values()].map(p => ({ ...p, dopo: db[p.tabella].find(r => r.id === p.id) })).filter(p => senzaFirma(p.prima) !== senzaFirma(p.dopo)).map(p => ({ ...p, dopo: JSON.stringify(p.dopo) }));
}
export function annullaPassi(lista, chi, testo) {
  if (lista.some(p => JSON.stringify(db[p.tabella].find(r => r.id === p.id)) !== p.dopo)) return false;
  for (const t of new Set(lista.map(p => p.tabella))) salvaMolti(t, lista.filter(p => p.tabella === t).map(p => p.prima || { ...JSON.parse(p.dopo), eliminato: true }), chi, `Annullato: ${testo}`, 'annullamento');
  dimenticaPassi();
  return true;
}

export function salva(tabella, record, chi, descrizione) {
  const elenco = db[tabella];
  if (!record.id) record.id = nuovoId(tabella[0]);
  const i = elenco.findIndex(r => r.id === record.id);
  ricorda(tabella, record.id, elenco[i], record);
  if (i >= 0) elenco[i] = record; else elenco.push(record);
  accoda({ tipo: 'salva', tabella, record: { ...record } });
  annota(chi, i >= 0 ? 'modifica' : 'inserimento', tabella, record.id, descrizione || '');
  return Promise.resolve();
}

export function salvaMolti(tabella, record, chi, descrizione, azione = 'importazione') {
  if (!record.length) return Promise.resolve();
  const elenco = db[tabella];
  const pos = new Map(elenco.map((r, i) => [r.id, i]));
  for (const r of record) {
    if (!r.id) r.id = nuovoId(tabella[0]);
    const i = pos.get(r.id);
    ricorda(tabella, r.id, elenco[i], r);
    if (i === undefined) { pos.set(r.id, elenco.length); elenco.push(r); } else elenco[i] = r;
  }
  accoda({ tipo: 'molti', tabella, record: record.map(r => ({ ...r })) });
  annota(chi, azione, tabella, '', descrizione || '');
  return Promise.resolve();
}

export function salvaImpostazioni(valori, chi) {
  Object.assign(db.impostazioni, valori);
  accoda({ tipo: 'impostazioni', valori: { ...db.impostazioni } });
  annota(chi, 'modifica', 'impostazioni', '', Object.keys(valori).join(', '));
  return Promise.resolve();
}

export function elimina(tabella, id, chi, descrizione) {
  const r = db[tabella].find(x => x.id === id);
  if (!r) return Promise.resolve();
  ricorda(tabella, id, r);
  r.eliminato = true;
  accoda({ tipo: 'salva', tabella, record: { ...r } });
  annota(chi, 'eliminazione', tabella, id, descrizione || '');
  return Promise.resolve();
}

export function rimuovi(tabella, id, chi, descrizione) {
  const i = db[tabella].findIndex(x => x.id === id);
  if (i < 0) return Promise.resolve();
  db[tabella].splice(i, 1);
  accoda({ tipo: 'rimuovi', tabella, id });
  annota(chi, 'eliminazione', tabella, id, descrizione || '');
  return Promise.resolve();
}

function annota(chi, azione, tabella, rif, dettaglio) {
  const voce = { id: nuovoId('r'), quando: new Date().toISOString(), chi: chi || chiAttuale, azione, tabella, rif, dettaglio };
  db.registro.unshift(voce);
  accoda({ tipo: 'salva', tabella: 'registro', record: voce });
}

export const annotaVolontari = testo => annota('', 'modifica', 'volontari', '', testo);

export function sostituisci(tabella, record, chi, descrizione) {
  db[tabella] = record;
  accoda({ tipo: 'sostituisci', tabella, record: record.map(r => ({ ...r })) });
  annota(chi, 'importazione', tabella, '', descrizione || '');
  return Promise.resolve();
}

export function svuotaRegistro() {
  db.registro.length = 0;
  accoda({ tipo: 'svuotaRegistro' });
  return Promise.resolve();
}

const DA_AZZERARE = ['movimenti', 'sede', 'banca', 'anticipi', 'contributi', 'conte'];
export const TABELLE_ATTIVITA = [...DA_AZZERARE, 'piattaforma'];
export const contaAttivita = () => Object.fromEntries(TABELLE_ATTIVITA.map(t => [t, (db[t] || []).filter(r => !r.eliminato).length]));

export function inizializza(chi, segna = {}) {
  const ora = new Date().toISOString(), conte = {};
  let totale = 0;
  for (const t of DA_AZZERARE) {
    const vivi = (db[t] || []).filter(r => !r.eliminato);
    conte[t] = vivi.length; totale += vivi.length;
    if (!vivi.length) continue;
    vivi.forEach(r => Object.assign(r, segna[t] ? segna[t](r) : {}, { eliminato: true, modificatoDa: chi, modificatoIl: ora }));
    accoda({ tipo: 'molti', tabella: t, record: vivi.map(r => ({ ...r })) });
  }
  conte.piattaforma = (db.piattaforma || []).length; totale += conte.piattaforma;
  if (conte.piattaforma) { db.piattaforma = []; accoda({ tipo: 'sostituisci', tabella: 'piattaforma', record: [] }); }
  const voci = db.registro.length;
  db.registro.length = 0;
  accoda({ tipo: 'svuotaRegistro' });
  Object.assign(db.impostazioni, { registroSvuotato: JSON.stringify({ quando: ora, chi, voci }), inizializzatoIl: ora, inizializzatoDa: chi });
  accoda({ tipo: 'impostazioni', valori: { ...db.impostazioni } });
  annota(chi, 'inizializzazione', 'tutte', '', `Gestionale inizializzato da ${chi}: ${totale} ${totale === 1 ? 'riga tolta' : 'righe tolte'}`);
  return { ...conte, totale, registro: voci };
}

export async function esporta() {
  let manca = false;
  if (daLeggere('social')) await leggiCondivisa('social').catch(() => { manca = true; });
  const blob = new Blob([JSON.stringify({ ...db, gite: undefined }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `gestionale-sezione-${modalita}-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return manca;
}

export async function ricominciaSimulazione() {
  if (modalita !== 'prova') return;
  localStorage.removeItem(CHIAVE_PROVA);
  localStorage.removeItem(CHIAVE_PONTE);
  try { await archivioProva('readwrite', s => s.clear()); } catch (e) {  }
  await carica('prova');
}

export function ponteSimulazione() {
  if (modalita !== 'prova') return null;
  try { const p = JSON.parse(localStorage.getItem(CHIAVE_PONTE) || 'null'); return p && Array.isArray(p.righe) ? p : null; } catch (e) { return null; }
}

export async function caricaPonteSimulazione(file) {
  if (modalita !== 'prova') throw new Error('Il file del ponte si carica solo nella simulazione.');
  const v = await leggiFoglio(file);
  const testa = (v[0] || []).map(intestazione);
  const mancano = ['id', 'data', 'importo', 'metodo'].filter(c => !testa.includes(c));
  if (mancano.length) throw new Error(`Nella prima riga del file mancano le colonne: ${mancano.join(', ')}. In un file Excel le transazioni devono essere nel primo foglio.`);
  const quando = new Date().toISOString();
  const righe = transazioniPonte(v).map(x => ({ ...x, aggiornato: x.aggiornato || quando }));
  if (!righe.length) throw new Error('Nel file non trovo pagamenti validi (servono id, data e importo maggiore di zero).');
  const prima = new Set(((ponteSimulazione() || {}).righe || []).map(x => x.id));
  const ora = new Set(righe.map(x => x.id));
  localStorage.setItem(CHIAVE_PONTE, JSON.stringify({ quando, file: String(file.name || '').slice(0, 120), righe }));
  return { righe: righe.length, nuove: righe.filter(x => !prima.has(x.id)).length, tolte: [...prima].filter(id => !ora.has(id)).length, scartate: Math.max(0, v.slice(1).filter(r => r.some(c => String(c).trim())).length - righe.length) };
}
