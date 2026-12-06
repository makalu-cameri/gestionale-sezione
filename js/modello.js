export const AREE = {
  A: 'Attività di interesse generale',
  B: 'Attività diverse',
  C: 'Attività di raccolta fondi',
  D: 'Attività finanziarie e patrimoniali',
  E: 'Supporto generale'
};

const U_STD = ['Materie prime, sussidiarie, di consumo e di merci', 'Servizi', 'Godimento beni di terzi', 'Personale', 'Uscite diverse di gestione'];

export const VOCI = {
  A: {
    U: U_STD,
    E: ['Entrate da quote associative e apporti dei fondatori', 'Entrate dagli associati per attività mutuali',
        'Entrate per prestazioni e cessioni ad associati e fondatori', 'Erogazioni liberali', 'Entrate del 5 per mille',
        'Contributi da soggetti privati', 'Entrate per prestazioni e cessioni a terzi', 'Contributi da enti pubblici',
        'Entrate da contratti con enti pubblici', 'Altre entrate']
  },
  B: {
    U: U_STD,
    E: ['Entrate per prestazioni e cessioni ad associati e fondatori', 'Contributi da soggetti privati',
        'Entrate per prestazioni e cessioni a terzi', 'Contributi da enti pubblici',
        'Entrate da contratti con enti pubblici', 'Altre entrate']
  },
  C: {
    U: ['Uscite per raccolte fondi abituali', 'Uscite per raccolte fondi occasionali', 'Altre uscite'],
    E: ['Entrate da raccolte fondi abituali', 'Entrate da raccolte fondi occasionali', 'Altre entrate']
  },
  D: {
    U: ['Su rapporti bancari', 'Su investimenti finanziari', 'Su patrimonio edilizio', 'Su altri beni patrimoniali', 'Altre uscite'],
    E: ['Da rapporti bancari', 'Da altri investimenti finanziari', 'Da patrimonio edilizio', 'Da altri beni patrimoniali', 'Altre entrate']
  },
  E: {
    U: ['Materie prime, sussidiarie, di consumo e di merci', 'Servizi', 'Godimento beni di terzi', 'Personale', 'Altre uscite'],
    E: ['Entrate da distacco del personale', 'Altre entrate di supporto generale']
  }
};

export function nomeVoce(codice) {
  if (!codice) return '';
  const [a, t, n] = codice.split('.');
  const elenco = VOCI[a] && VOCI[a][t];
  return elenco ? elenco[Number(n) - 1] || '' : '';
}

export function elencoVoci(tipo) {
  const out = [];
  for (const a of Object.keys(AREE)) {
    VOCI[a][tipo].forEach((nome, i) => out.push({ codice: `${a}.${tipo}.${i + 1}`, area: a, nome }));
  }
  return out;
}

const EUR = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
export const euro = n => EUR.format(n || 0);
export const dataIt = d => d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '';
export const oggi = () => new Date().toISOString().slice(0, 10);
export const MESI = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export function nuovoId(prefisso) {
  return prefisso + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
export function leggiImporto(testo) {
  const t = String(testo).trim().replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

export function valore(m) { return m.tipo === 'E' ? m.importo : m.tipo === 'U' ? -m.importo : 0; }

export function attivi(db) { return db.movimenti.filter(m => !m.eliminato); }
export const TIPI_DOC = [['scontrino', 'Scontrino'], ['fattura', 'Fattura'], ['ricevuta', 'Ricevuta'], ['altro', 'Altro']];
export const senzaDocumento = m => m.tipo === 'U' && !m.documento && !m.allegato;
export function anticipiAperti(db) {
  const vivi = new Set(db.movimenti.filter(m => !m.eliminato).map(m => m.id));
  return (db.anticipi || []).filter(a => !a.eliminato && !(a.movimento && vivi.has(a.movimento)));
}

export function saldi(db, finoA) {
  const s = {};
  db.conti.forEach(c => { s[c.id] = Number(c.saldoIniziale) || 0; });
  for (const m of attivi(db)) {
    if (finoA && m.data > finoA) continue;
    if (m.tipo === 'E') s[m.conto] = (s[m.conto] || 0) + m.importo;
    else if (m.tipo === 'U') s[m.conto] = (s[m.conto] || 0) - m.importo;
    else if (m.tipo === 'G') {
      s[m.conto] = (s[m.conto] || 0) - m.importo;
      s[m.contoDest] = (s[m.contoDest] || 0) + m.importo;
    }
  }
  return s;
}

export function rendiconto(db, anno) {
  const cat = Object.fromEntries(db.categorie.map(c => [c.id, c]));
  const perVoce = {}, senzaVoce = [];
  for (const m of attivi(db)) {
    if (!m.data.startsWith(String(anno)) || m.tipo === 'G') continue;
    const c = cat[m.categoria];
    if (!c || !c.voce) { senzaVoce.push(m); continue; }
    perVoce[c.voce] = (perVoce[c.voce] || 0) + m.importo;
  }
  return { perVoce, senzaVoce };
}

export const METODI_SEDE = ['POS', 'Contanti', 'Bonifico'];
const LISTINO_INIZIALE = [
  { id: 'ord', nome: 'Rinnovo socio ordinario', prezzo: 45, categoria: 'quote' },
  { id: 'fam', nome: 'Rinnovo socio familiare', prezzo: 25, categoria: 'quote' },
  { id: 'jun', nome: 'Rinnovo socio juniores', prezzo: 31, categoria: 'quote' },
  { id: 'gio', nome: 'Rinnovo socio giovane', prezzo: 16, categoria: 'quote' },
  { id: 'nuova', nome: 'Nuova iscrizione', prezzo: 0, categoria: 'quote' },
  { id: 'ass1', nome: 'Assicurazione integrativa', prezzo: 12.5, categoria: 'quote' },
  { id: 'ass2', nome: 'Raddoppio massimali', prezzo: 5.15, categoria: 'quote' },
  { id: 'gita', nome: 'Gita o rifugio', prezzo: 0, categoria: 'gite' },
  { id: 'dono', nome: 'Donazione', prezzo: 0, categoria: 'liberali' },
  { id: 'altro', nome: 'Altro', prezzo: 0, categoria: '' }
];

export const CONSEGNA = {
  bollino: { voce: v => ['ord', 'fam', 'jun', 'gio'].includes(v.id) || /rinnov/i.test(v.nome), titolo: 'Bollino consegnato', breve: 'bollino' },
  tessera: { voce: v => v.id === 'nuova' || /nuova iscri/i.test(v.nome), titolo: 'Tessera consegnata', breve: 'tessera' }
};
export const consegnaDi = v => Object.keys(CONSEGNA).find(k => CONSEGNA[k].voce(v)) || '';

export function listinoSede(db) {
  try { const l = JSON.parse(db.impostazioni.sedeListino || ''); if (Array.isArray(l)) return l; } catch (e) {  }
  return LISTINO_INIZIALE.map(v => ({ ...v, attiva: v.id !== 'jun' }));
}

export const CATEGORIE_SOCIO = [
  { id: 'ordinario', nome: 'Ordinario', plurale: 'ordinari', voce: v => v.id === 'ord' || /ordinar/i.test(v.nome) },
  { id: 'familiare', nome: 'Familiare', plurale: 'familiari', voce: v => v.id === 'fam' || /familiar/i.test(v.nome) },
  { id: 'giovane', nome: 'Giovane', plurale: 'giovani', voce: v => v.id === 'gio' || /giovan/i.test(v.nome) },
  { id: 'juniores', nome: 'Juniores', plurale: 'juniores', voce: v => v.id === 'jun' || /junior/i.test(v.nome) }
];
export const categoriaDi = v => (CATEGORIE_SOCIO.find(c => c.voce(v)) || {}).id || '';
export const nomeCompleto = r => [r.nome, r.cognome].map(x => String(x || '').trim()).filter(Boolean).join(' ');
const pulito = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
export const chiaveSocio = r => r.cognome ? `${pulito(r.cognome)}|${pulito(r.nome)}` : `?|${pulito(r.nome)}`;
export const annoTessera = data => Number(data.slice(0, 4)) + (Number(data.slice(5, 7)) >= 11 ? 1 : 0);

export const categoriaTesto = t => /junior/i.test(t) ? 'juniores' : /familiar/i.test(t) ? 'familiare' : /giovan/i.test(t) ? 'giovane' : /ordinar/i.test(t) ? 'ordinario' : '';
export const pulitoNome = pulito;

function giornoIso(x) {
  if (typeof x === 'number' && x > 1000) return new Date(Date.UTC(1899, 11, 30) + Math.round(x) * 864e5).toISOString().slice(0, 10);
  const t = String(x || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return m[0];
  m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/.exec(t);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
}

export function righePiattaforma(righe, annoScelto) {
  const norm = x => String(x ?? '').trim().toUpperCase().replace(/\s+/g, '_');
  const h = righe.findIndex(r => r.map(norm).includes('COGNOME') && r.map(norm).includes('NOME'));
  if (h < 0) return null;
  const intest = righe[h].map(norm);
  const val = (r, k) => { const j = intest.indexOf(k); return j < 0 ? '' : r[j] ?? ''; };
  const testo = (r, k) => String(val(r, k)).trim();
  const out = [];
  for (const r of righe.slice(h + 1)) {
    const cognome = testo(r, 'COGNOME'), nome = testo(r, 'NOME');
    if (!cognome && !nome) continue;
    const anno = Number(String(val(r, 'ANNO_ASSOCIAZIONE')).slice(0, 4)) || annoScelto;
    const idCai = testo(r, 'ID').replace(/\.0$/, '');
    out.push({
      id: `${anno}-${idCai || pulito(cognome) + '-' + pulito(nome)}`, anno: String(anno), idCai, uuid: testo(r, 'UUID'), cognome, nome,
      categoria: testo(r, 'CATEGORIA'), capoNucleo: testo(r, 'CAPO_NUCLEO_UUID'), annoPrima: String(val(r, 'ANNO_PRIMA_ASSOCIAZIONE')).slice(0, 4),
      dataPagamento: giornoIso(val(r, 'DATA_PAGAMENTO')), dataRegistrazione: giornoIso(val(r, 'DATA_REGISTRAZIONE'))
    });
  }
  return out;
}

export function quoteCentrale(db) {
  try { return JSON.parse(db.impostazioni.quoteCentrale || '{}') || {}; } catch (e) { return {}; }
}

export function contiSede(db) {
  let r = {};
  try { r = JSON.parse(db.impostazioni.sedeConti || '{}') || {}; } catch (e) { r = {}; }
  const trova = f => (db.conti.find(f) || {}).id || '';
  const cassa = trova(c => c.tipo === 'cassa' && /sede/i.test(c.nome)) || trova(c => c.tipo === 'cassa');
  const banca = trova(c => c.tipo === 'banca');
  return Object.assign({ POS: banca, Contanti: cassa, Bonifico: banca }, r);
}

export const LISTINO_PALESTRA_BASE = [
  { nome: 'Abbonamento giovani 1 ora', prezzo: 65, attivita: 'Corsi giovani' },
  { nome: 'Abbonamento giovani 1 ora e mezza', prezzo: 80, attivita: 'Corsi giovani' },
  { nome: 'Carnet adulti 10 ingressi', prezzo: 40, attivita: 'Aperture serali adulti' },
  { nome: 'Ingresso singolo adulti', prezzo: 5, attivita: 'Aperture serali adulti' }
];

export function serateDiProva() {
  let seme = 11;
  const caso = () => { seme = (seme * 16807) % 2147483647; return (seme - 1) / 2147483646; };
  const out = [];
  const d = new Date('2025-09-02T12:00'), fine = new Date('2026-12-04T12:00');
  for (; d <= fine; d.setDate(d.getDate() + 1)) {
    const g = d.getDay(), m = d.getMonth() + 1, gg = d.getDate();
    if ((g !== 2 && g !== 4) || m === 7 || m === 8 || (m === 12 && gg > 21) || (m === 1 && gg < 7)) continue;
    const data = d.toISOString().slice(0, 10), mese = data.slice(0, 7);
    const riga = (voce, metodo, importo, quantita) => { if (importo) out.push({ data, mese, attivita: 'Aperture serali adulti', voce, metodo, importo, quantita }); };
    if (caso() < 0.06) { riga('Incasso senza dettaglio', 'Contanti', 5 * (4 + Math.floor(caso() * 8)), 0); continue; }
    const ingressi = 3 + Math.floor(caso() * 10), pos = Math.floor(ingressi * caso() * 0.6);
    riga('Ingresso singolo adulti', 'Contanti', 5 * (ingressi - pos), ingressi - pos);
    riga('Ingresso singolo adulti', 'POS', 5 * pos, pos);
    const carnet = caso() < 0.35 ? 1 + Math.floor(caso() * 2) : 0;
    if (carnet) riga('Carnet adulti 10 ingressi', caso() < 0.5 ? 'POS' : 'Contanti', 40 * carnet, carnet);
  }
  return out;
}

export const SERATE = 'Aperture serali adulti';

export function versamentiPalestra(db, serate, cassa = 'cassa_pal') {
  const banca = contoBanca(db);
  const contanti = (serate || []).filter(x => x.metodo === 'Contanti');
  const vers = db.movimenti.filter(m => !m.eliminato && m.tipo === 'G' && m.conto === cassa && m.contoDest === banca).sort((a, b) => a.data.localeCompare(b.data) || String(a.id).localeCompare(String(b.id)));
  let da = '';
  const out = vers.map(m => {
    const tra = contanti.filter(x => x.data > da && x.data <= m.data);
    const somma = Math.round(tra.reduce((t, x) => t + x.importo, 0) * 100) / 100;
    const v = { m, da, a: m.data, serate: new Set(tra.map(x => x.data)).size, contanti: somma, versato: m.importo, diff: Math.round((somma - m.importo) * 100) / 100 };
    da = m.data;
    return v;
  });
  const dopo = contanti.filter(x => x.data > da);
  return { elenco: out, dopo: { da, serate: new Set(dopo.map(x => x.data)).size, contanti: Math.round(dopo.reduce((t, x) => t + x.importo, 0) * 100) / 100 } };
}

export function contantiPrimaDi(db, serate, data, cassa = 'cassa_pal', esclusi = []) {
  const banca = contoBanca(db);
  const prima = db.movimenti.filter(m => !m.eliminato && !esclusi.includes(m.id) && m.tipo === 'G' && m.conto === cassa && m.contoDest === banca && m.data < data).reduce((u, m) => m.data > u ? m.data : u, '');
  const tra = (serate || []).filter(x => x.metodo === 'Contanti' && x.data > prima && x.data <= data);
  return { da: prima, serate: new Set(tra.map(x => x.data)).size, contanti: Math.round(tra.reduce((t, x) => t + x.importo, 0) * 100) / 100 };
}

export function categoriePalestra(db) {
  try { return (JSON.parse(db.impostazioni.palRegole || '{}') || {}).cat || {}; } catch (e) { return {}; }
}

export const sedeAttive = db => (db.sede || []).filter(r => !r.eliminato);

export function movimentiSede(db, data) {
  const conti = contiSede(db);
  const nomi = Object.fromEntries(db.categorie.map(c => [c.id, c.nome]));
  const gruppi = {};
  for (const r of sedeAttive(db)) {
    if (r.data !== data) continue;
    const k = `${r.categoria || 'senza'}-${String(r.metodo).toLowerCase()}`;
    const g = gruppi[k] || (gruppi[k] = { categoria: r.categoria || '', metodo: r.metodo, importo: 0, voci: {} });
    g.importo += Number(r.importo) || 0;
    g.voci[r.descrizione] = (g.voci[r.descrizione] || 0) + 1;
  }
  return Object.entries(gruppi).filter(([, g]) => g.importo > 0.004).map(([k, g]) => ({
    id: `sed-${data}-${k}`, data, tipo: 'E', importo: Math.round(g.importo * 100) / 100,
    descrizione: `Serata in sede ${dataIt(data)} · ${nomi[g.categoria] || 'senza categoria'} · ${g.metodo}`,
    categoria: g.categoria, conto: conti[g.metodo] || '', contoDest: '', documento: 'Serata in sede',
    nota: Object.entries(g.voci).map(([d, n]) => `${n} × ${d}`).join(', ')
  }));
}

function sedeDiProva(caso) {
  const persone = ['Mario Rossi', 'Giulia Bianchi', 'Luca Ferrari', 'Anna Colombo', 'Paolo Ricci', 'Sara Galli', 'Marco Conti', 'Elena Fontana',
    'Davide Moretti', 'Chiara Barbieri', 'Andrea Lombardi', 'Francesca Gatti', 'Stefano Marino', 'Laura Testa', 'Giorgio Villa', 'Marta Pellegrini'].map(x => x.split(' '));
  const L = Object.fromEntries(LISTINO_INIZIALE.map(v => [v.id, v]));
  const serate = ['2026-10-02', '2026-10-16', '2026-10-30', '2026-11-13', '2026-11-27', '2026-12-04'];
  const out = [];
  let n = 0;
  for (const data of serate) {
    const quanti = 3 + Math.floor(caso() * 5);
    for (let i = 0; i < quanti; i++) {
      const visita = 'v' + (++n);
      const [nome, cognome] = persone[Math.floor(caso() * persone.length)];
      const metodo = caso() < 0.55 ? 'POS' : caso() < 0.85 ? 'Contanti' : 'Bonifico';
      const p = caso();
      const voci = p < 0.45 ? [['ord']] : p < 0.6 ? [['ord'], ['ass1']] : p < 0.72 ? [['fam']] : p < 0.8 ? [['gio'], ['ass2']]
        : p < 0.9 ? [['gita', 30 + 5 * Math.floor(caso() * 8), 'Rifugio Zamboni']] : p < 0.95 ? [['ord'], ['nuova', 10]] : [['dono', 20, '']];
      for (const [id, imp, extra] of voci) {
        const v = L[id];
        out.push({ id: 's' + out.length, visita, data, nome, cognome, voce: id, descrizione: v.nome + (extra ? ' – ' + extra : ''), categoria: v.categoria,
          importo: imp || v.prezzo, metodo, nota: '', inseritoDa: 'Sezione (prova)', inseritoIl: data + 'T21:30', eliminato: false,
          consegnato: ['ord', 'fam', 'gio', 'nuova'].includes(id) ? (caso() < 0.8 ? 'si' : 'no') : '' });
      }
    }
  }
  return out;
}

export const POS_TRANSITO = 'pos_transito';

function dataIso(t) {
  const m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2}|\d{4})$/.exec(String(t).trim());
  if (!m) return '';
  const a = m[3].length === 2 ? '20' + m[3] : m[3];
  const g = m[1].padStart(2, '0'), mm = m[2].padStart(2, '0');
  if (Number(mm) < 1 || Number(mm) > 12 || Number(g) < 1 || Number(g) > 31) return '';
  return `${a}-${mm}-${g}`;
}

export function leggiEstratto(testo) {
  const righe = [], scartate = [];
  for (const linea of String(testo).split(/\r?\n/)) {
    if (!linea.trim()) continue;
    const c = linea.split('\t').map(x => x.replace(/ /g, ' ').trim());
    let i = c.findIndex((x, k) => dataIso(x) && dataIso(c[k + 1] || '') && Number.isFinite(leggiImporto(c[k + 2] || 'x')));
    if (i < 0) { if (!/data|importo|causale/i.test(linea)) scartate.push(linea.slice(0, 80)); continue; }
    const conDivisa = /^[A-Z]{3}$/.test(c[i + 3] || '');
    const causale = c[i + (conDivisa ? 4 : 3)] || '';
    const descrizione = (c[i + (conDivisa ? 5 : 4)] || '').replace(/\s+/g, ' ');
    righe.push({ data: dataIso(c[i]), valuta: dataIso(c[i + 1]), importo: leggiImporto(c[i + 2]), causale, descrizione });
  }
  return { righe, scartate };
}

export function improntaBanca(r) {
  return [r.data, Number(r.importo).toFixed(2), String(r.causale).toLowerCase(), String(r.descrizione).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60)].join('|');
}

export const contoBanca = db => (db.conti.find(c => c.tipo === 'banca') || {}).id || '';
export const collegatiDi = r => String(r.collegati || '').split(/\s+/).filter(Boolean);

export function effettoSuBanca(m, banca) {
  if (m.eliminato) return 0;
  if (m.tipo === 'E' && m.conto === banca) return m.importo;
  if (m.tipo === 'U' && m.conto === banca) return -m.importo;
  if (m.tipo === 'G' && m.contoDest === banca) return m.importo;
  if (m.tipo === 'G' && m.conto === banca) return -m.importo;
  return 0;
}

export function statoBanca(db, r, perId) {
  const banca = contoBanca(db);
  const mov = collegatiDi(r).map(id => perId[id]).filter(m => m && !m.eliminato);
  const coperto = Math.round(mov.reduce((t, m) => t + effettoSuBanca(m, banca), 0) * 100) / 100;
  const residuo = Math.round((r.importo - coperto) * 100) / 100;
  return { mov, coperto, residuo, fatto: Math.abs(residuo) < 0.005 };
}

const REGOLE_INIZIALI = [
  { causale: '662', testo: '', categoria: 'banca_spese', conto: '' },
  { causale: '660', testo: '', categoria: 'banca_spese', conto: '' },
  { causale: '16G', testo: '', categoria: 'banca_spese', conto: '' },
  { causale: '167', testo: '', categoria: 'banca_spese', conto: '' },
  { causale: '16X', testo: '', categoria: 'interessi', conto: '' },
  { causale: '16X', testo: '', categoria: 'banca_spese', conto: '' },
  { causale: '780', testo: '', categoria: '', conto: 'cassa' },
  { causale: '110', testo: '', categoria: 'utenze', conto: '' }
];

export function regoleBanca(db) {
  try { const l = JSON.parse(db.impostazioni.bancaRegole || ''); if (Array.isArray(l)) return l; } catch (e) {  }
  return REGOLE_INIZIALI.map((r, i) => ({ id: 'rb' + (i + 1), ...r }));
}

export function regolaPer(db, r) {
  const cat = Object.fromEntries(db.categorie.map(c => [c.id, c]));
  const conti = new Set(db.conti.map(c => c.id));
  const banca = contoBanca(db);
  for (const g of regoleBanca(db)) {
    if (g.causale && String(g.causale).toUpperCase() !== String(r.causale).toUpperCase()) continue;
    if (g.testo && !String(r.descrizione).toLowerCase().includes(String(g.testo).toLowerCase())) continue;
    if (!g.causale && !g.testo) continue;
    if (g.conto) { if (conti.has(g.conto) && g.conto !== banca) return g; continue; }
    const c = cat[g.categoria];
    if (c && c.tipo === (r.importo > 0 ? 'E' : 'U')) return g;
  }
  return null;
}

export function movimentoBanca(db, r, n, { categoria = '', conto = '', importo, descrizione } = {}) {
  const banca = contoBanca(db), imp = Math.abs(importo ?? r.importo), entra = (importo ?? r.importo) > 0;
  const base = { id: `bnk-${r.id}-${n}`, data: r.data, descrizione: descrizione || r.descrizione, importo: Math.round(imp * 100) / 100, documento: 'Estratto conto', nota: `Dall'estratto conto: causale ${r.causale}`, eliminato: false };
  if (conto) return { ...base, tipo: 'G', categoria: '', conto: entra ? conto : banca, contoDest: entra ? banca : conto };
  return { ...base, tipo: entra ? 'E' : 'U', categoria, conto: banca, contoDest: '' };
}

export const dataPos = r => { const m = /del (\d{1,2}\/\d{1,2}\/\d{2,4})/i.exec(r.descrizione || ''); return m ? dataIso(m[1]) : ''; };

function bancaDiProva(movimenti, sede, serate, caso) {
  const out = [];
  let n = 0;
  const riga = (data, importo, causale, descrizione, collegati = '') => {
    const valuta = data;
    out.push({ id: 'b' + (++n), data, valuta, importo: Math.round(importo * 100) / 100, causale, descrizione, impronta: '', collegati, nota: '', inseritoDa: 'Sezione (prova)', inseritoIl: data + 'T09:00', eliminato: false });
  };
  for (const m of movimenti) {
    if (m.eliminato || String(m.id).startsWith('sed-')) continue;
    if (m.tipo === 'G' && m.contoDest === 'banca') { riga(m.data, m.importo, '780', 'vers. contanti - ' + m.descrizione.toLowerCase(), m.id); continue; }
    if (m.conto !== 'banca' || m.tipo === 'G') continue;
    if (m.tipo === 'E') riga(m.data, m.importo, '480', 'bonif. vs. favore - ' + m.descrizione.toLowerCase(), m.categoria ? m.id : '');
    else riga(m.data, -m.importo, m.categoria === 'utenze' ? '110' : m.categoria === 'banca_spese' ? '167' : '260', (m.categoria === 'utenze' ? 'pag. utenze varie - ' : 'vostra disposizione - ') + m.descrizione.toLowerCase(), m.categoria ? m.id : '');
  }
  const pos = {};
  sede.forEach(r => { if (!r.eliminato && r.metodo === 'POS') pos[r.data] = (pos[r.data] || 0) + r.importo; });
  serate.forEach(r => { if (r.metodo === 'POS' && r.data >= '2026-10-01') pos[r.data] = (pos[r.data] || 0) + r.importo; });
  const gruppi = {};
  for (const d of Object.keys(pos).sort()) {
    const x = new Date(d + 'T12:00');
    if (d < '2026-11-01') x.setDate(x.getDate() + 1); else x.setDate(x.getDate() + ((8 - x.getDay()) % 7 || 7));
    const g = gruppi[x.toISOString().slice(0, 10)] || (gruppi[x.toISOString().slice(0, 10)] = { imp: 0, ultimo: d });
    g.imp += pos[d]; g.ultimo = d;
  }
  Object.entries(gruppi).filter(([data]) => data <= oggi()).forEach(([data, g], j) => {
    const d = g.ultimo;
    riga(data, g.imp + (j === 9 ? 15 : 0), caso() < 0.7 ? '92' : '90', `inc.pos carte credit - numia pdv 6115592/00002 del ${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`);
  });
  for (const mese of ['2026-09', '2026-10', '2026-11']) {
    riga(`${mese}-05`, -(8 + Math.round(caso() * 900) / 100), '660', `spese - commissioni ${mese.slice(5)}/26 numia pagobancomat pdv`);
    riga(`${mese}-30`, -1.7, '662', 'comm.su bonifici - rif.mb');
  }
  riga('2026-11-18', 57.5, '480', 'bonif. vs. favore - bon.da rossi mario quota 2027 e assicurazione');
  riga('2026-11-25', 115, '480', 'bonif. vs. favore - bon.da famiglia verdi bollini 2027');
  return out.sort((a, b) => a.data.localeCompare(b.data));
}

const CATEGORIE_INIZIALI = [
    { id: 'quote', nome: 'Quote sociali', tipo: 'E', voce: 'A.E.1' },
    { id: 'gite', nome: 'Quote gite e corsi (soci)', tipo: 'E', voce: 'A.E.3' },
    { id: 'pal_soci', nome: 'Palestra – ingressi soci', tipo: 'E', voce: 'A.E.3' },
    { id: 'pal_terzi', nome: 'Palestra – ingressi non soci', tipo: 'E', voce: 'B.E.3' },
    { id: 'liberali', nome: 'Donazioni', tipo: 'E', voce: 'A.E.4' },
    { id: 'cinque', nome: '5 per mille', tipo: 'E', voce: 'A.E.5' },
    { id: 'comune', nome: 'Contributo Comune', tipo: 'E', voce: 'A.E.8' },
    { id: 'contr_cai', nome: 'Contributi CAI e privati', tipo: 'E', voce: 'A.E.6' },
    { id: 'interessi', nome: 'Interessi bancari', tipo: 'E', voce: 'D.E.1' },
    { id: 'bollini', nome: 'Quote da versare alla Sede centrale', tipo: 'U', voce: 'A.U.5' },
    { id: 'mat_pal', nome: 'Materiale palestra', tipo: 'U', voce: 'A.U.1' },
    { id: 'spese_gite', nome: 'Spese gite e corsi', tipo: 'U', voce: 'A.U.2' },
    { id: 'affitto', nome: 'Affitto sede', tipo: 'U', voce: 'E.U.3' },
    { id: 'utenze', nome: 'Utenze sede', tipo: 'U', voce: 'E.U.2' },
    { id: 'assic', nome: 'Assicurazioni', tipo: 'U', voce: 'E.U.2' },
    { id: 'cancelleria', nome: 'Cancelleria e stampa', tipo: 'U', voce: 'E.U.1' },
    { id: 'banca_spese', nome: 'Commissioni bancarie', tipo: 'U', voce: 'D.U.1' }
  ];

export function configurazioneIniziale() {
  return {
    categorie: CATEGORIE_INIZIALI.map(c => ({ ...c, attiva: true })),
    conti: [
      { id: 'banca', nome: 'Conto corrente', tipo: 'banca', saldoIniziale: 0 },
      { id: 'cassa', nome: 'Cassa sede', tipo: 'cassa', saldoIniziale: 0 },
      { id: 'cassa_pal', nome: 'Cassa palestra', tipo: 'cassa', saldoIniziale: 0 }
    ],
    impostazioni: { nomeSezione: 'CAI Sezione di Cameri APS-ETS', annoCorrente: new Date().getFullYear(), modello: 'D' }
  };
}

export function datiDiProva() {
  const categorie = CATEGORIE_INIZIALI.map(c => ({ ...c, attiva: true }));

  const conti = [
    { id: 'banca', nome: 'Conto corrente', tipo: 'banca', saldoIniziale: 11800 },
    { id: 'cassa', nome: 'Cassa sede', tipo: 'cassa', saldoIniziale: 260 },
    { id: 'cassa_pal', nome: 'Cassa palestra', tipo: 'cassa', saldoIniziale: 120 }
  ];

  let seme = 7;
  const caso = () => { seme = (seme * 16807) % 2147483647; return (seme - 1) / 2147483646; };
  const scegli = a => a[Math.floor(caso() * a.length)];
  const piano = [

    ['quote', 'banca', [16, 46], 290, ['Quota socio ordinario', 'Quota socio familiare', 'Quota socio giovane', 'Rinnovo bollino']],
    ['quote', 'cassa', [16, 46], 70, ['Quota socio in sede']],
    ['gite', 'banca', [25, 180], 75, ['Iscrizione gita sociale', 'Iscrizione corso escursionismo', 'Quota uscita alpinismo giovanile']],
    ['liberali', 'banca', [20, 500], 6, ['Donazione liberale', 'Erogazione liberale in memoria']],
    ['cinque', 'banca', [900, 1600], 1, ['Accredito 5 per mille']],
    ['comune', 'banca', [1000, 2500], 1, ['Contributo comunale attività']],
    ['contr_cai', 'banca', [300, 1200], 2, ['Contributo per progetto sentieri']],
    ['interessi', 'banca', [1, 9], 4, ['Interessi trimestrali']],
    ['bollini', 'banca', [900, 1700], 4, ['Versamento quote alla Sede centrale']],
    ['mat_pal', 'banca', [40, 700], 8, ['Acquisto prese e volumi', 'Corde e moschettoni', 'Materassi di protezione']],
    ['spese_gite', 'banca', [60, 900], 16, ['Pullman gita sociale', 'Rifugio – pernottamento gruppo', 'Istruttori corso']],
    ['affitto', 'banca', [250, 250], 12, ['Affitto sede mensile']],
    ['utenze', 'banca', [40, 220], 12, ['Bolletta luce sede', 'Bolletta gas sede']],
    ['assic', 'banca', [300, 900], 2, ['Polizza responsabilità civile']],
    ['cancelleria', 'cassa', [8, 120], 10, ['Cancelleria sede', 'Stampa locandine']],
    ['banca_spese', 'banca', [3, 12], 12, ['Canone e commissioni conto']]
  ];
  const catTipo = Object.fromEntries(categorie.map(c => [c.id, c.tipo]));
  const movimenti = [];
  let n = 0;
  for (const anno of [2025, 2026]) {
    const fineMese = anno === 2026 ? 11 : 12;
    for (const [cat, conto, [min, max], quante, descr] of piano) {
      for (let i = 0; i < quante; i++) {
        const mese = cat === 'affitto' || cat === 'utenze' || cat === 'banca_spese' ? (i % 12) : Math.floor(caso() * 12);
        if (mese >= fineMese) continue;
        const giorno = 1 + Math.floor(caso() * 28);
        const tipo = catTipo[cat];
        const importo = Math.round((min + caso() * (max - min)) * (max > 100 ? 1 : 100)) / (max > 100 ? 1 : 100);
        movimenti.push({
          id: 'm' + (++n), data: `${anno}-${String(mese + 1).padStart(2, '0')}-${String(giorno).padStart(2, '0')}`,
          descrizione: scegli(descr), importo, tipo, categoria: cat, conto, contoDest: '',
          documento: tipo === 'U' ? (caso() < 0.88 ? 'Fattura/scontrino n. ' + (100 + n) : '') : '',
          nota: '', inseritoDa: 'Sezione (prova)', inseritoIl: `${anno}-${String(mese + 1).padStart(2, '0')}-28T18:00`, eliminato: false
        });
      }
    }
  }

  movimenti.sort((a, b) => a.data.localeCompare(b.data));
  const cassaSaldo = { cassa: 260, cassa_pal: 120 };
  const serate = serateDiProva();
  const contanti = serate.filter(x => x.metodo === 'Contanti');
  const versamenti = [];
  let i = 0, k = 0;
  for (const anno of [2025, 2026]) {
    for (let mese = 1; mese <= (anno === 2026 ? 11 : 12); mese++) {
      const fine = `${anno}-${String(mese).padStart(2, '0')}-27`;
      while (i < movimenti.length && movimenti[i].data <= fine) {
        const m = movimenti[i++];
        if (m.conto in cassaSaldo) cassaSaldo[m.conto] += m.tipo === 'E' ? m.importo : -m.importo;
      }
      while (k < contanti.length && contanti[k].data <= fine) cassaSaldo.cassa_pal += contanti[k++].importo;
      for (const da of ['cassa', 'cassa_pal']) {
        const imp = Math.floor(cassaSaldo[da] * 0.85 / 10) * 10;
        if (imp < 50) continue;
        cassaSaldo[da] -= imp;
        versamenti.push({
          id: 'm' + (++n), data: fine, descrizione: 'Versamento contanti in banca', importo: imp, tipo: 'G', categoria: '', conto: da, contoDest: 'banca',
          documento: 'Distinta di versamento', nota: '', inseritoDa: 'Sezione (prova)', inseritoIl: '', eliminato: false
        });
      }
    }
  }
  movimenti.push(...versamenti);

  movimenti.push({ id: 'm' + (++n), data: '2026-10-14', descrizione: 'Bonifico ricevuto – causale da chiarire', importo: 150, tipo: 'E', categoria: '', conto: 'banca', contoDest: '', documento: '', nota: '', inseritoDa: 'Sezione (prova)', inseritoIl: '', eliminato: false });
  movimenti.push({ id: 'm' + (++n), data: '2026-11-03', descrizione: 'Pagamento POS – da classificare', importo: 64.5, tipo: 'U', categoria: '', conto: 'banca', contoDest: '', documento: '', nota: '', inseritoDa: 'Sezione (prova)', inseritoIl: '', eliminato: false });
  const sede = sedeDiProva(caso);
  const impostazioni = { nomeSezione: 'CAI Sezione di Cameri APS-ETS', annoCorrente: 2026, modello: 'D', quoteCentrale: JSON.stringify({ ord: 27.5, fam: 15.25, gio: 9.5, nuova: 4, ass1: 12.5, ass2: 5.15 }) };
  const finto = { sede, categorie, conti, impostazioni };
  for (const data of new Set(sede.map(r => r.data))) {
    for (const v of movimentiSede(finto, data)) movimenti.push({ ...v, inseritoDa: 'Sezione (prova)', inseritoIl: data + 'T23:00', eliminato: false });
  }
  movimenti.sort((a, b) => a.data.localeCompare(b.data));

  const banca = bancaDiProva(movimenti, sede, serate, caso);
  const anticipo = (id, data, socio, descrizione, categoria, importo, tipoDoc, documento, allegato) => ({ id, data, socio, descrizione, categoria, importo, tipoDoc, documento, allegato, nota: '', movimento: '', inseritoDa: 'Sezione (prova)', inseritoIl: data + 'T21:00', eliminato: false });
  const anticipi = [
    anticipo('a1', '2026-11-22', 'Luca Ferrari', 'Carburante sopralluogo gita', 'spese_gite', 38.5, 'scontrino', '0452', 'prova:scontrino.jpg'),
    anticipo('a2', '2026-11-29', 'Luca Ferrari', 'Pedaggio autostradale sopralluogo', 'spese_gite', 12.4, 'ricevuta', '', ''),
    anticipo('a3', '2026-12-02', 'Elena Fontana', 'Nastro e magnesite palestra', 'mat_pal', 24.9, 'scontrino', '1187', '')
  ];
  return { movimenti, categorie, conti, registro: [], sede, banca, anticipi, impostazioni };
}
