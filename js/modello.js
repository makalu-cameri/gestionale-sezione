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

const EUR = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
export const euro = n => EUR.format(Math.abs(n) >= 0.005 ? n : 0);
export const dataIt = d => d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '';
export const oggi = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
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
export const TIPI_CONTRIBUTO = [
  { id: 'cinque', voce: 'A.E.5', nome: '5 per mille', plurale: '5 per mille' },
  { id: 'privati', voce: 'A.E.6', nome: 'Contributo da privati o CAI', plurale: 'Privati e CAI' },
  { id: 'pubblico', voce: 'A.E.8', nome: 'Contributo pubblico', plurale: 'Enti pubblici' },
  { id: 'altro', voce: 'A.E.4', nome: 'Donazione o altro', plurale: 'Donazioni e altro' }
];
export function tipoContributo(db, m) {
  const c = db.categorie.find(x => x.id === m.categoria);
  return c ? TIPI_CONTRIBUTO.find(t => t.voce === c.voce) || null : null;
}
export const daContributi = (db, v) => !!tipoContributo(db, v);
export const TIPI_DOC = [['scontrino', 'Scontrino'], ['fattura', 'Fattura'], ['ricevuta', 'Ricevuta'], ['altro', 'Altro']];
export const SCELTE_DOC = [...TIPI_DOC, ['nessuno', 'Non ce l\'ho']];
export const latoDi = (m, cat) => m.tipo === 'G' ? 'G' : cat[m.categoria]?.tipo || m.tipo;
export const privoDocumento = m => m.tipo === 'U' && !m.documento && !m.allegato;
export const senzaDocumento = (m, cat) => privoDocumento(m) && m.tipoDoc !== 'nessuno' && !(cat && latoDi(m, cat) === 'E');
export function anticipiAperti(db) {
  const vivi = new Set(db.movimenti.filter(m => !m.eliminato).map(m => m.id));
  return (db.anticipi || []).filter(a => !a.eliminato && !(a.movimento && vivi.has(a.movimento)));
}

export function mancantiAperti(db) {
  const ric = {};
  for (const m of attivi(db)) { const k = (/\[ricevuti ([^\]]+)\]/.exec(m.nota || '') || [])[1]; if (k) ric[k] = (ric[k] || 0) + Math.round(m.importo * 100); }
  return attivi(db).filter(m => m.tipo === 'U' && m.conto === POS_TRANSITO && !/^(sed|pal)-/.test(String(m.id))).map(m => ({ m, resta: (Math.round(m.importo * 100) - (ric[m.id] || 0)) / 100 })).filter(x => x.resta > 0);
}

export function contabili(db) {
  const banca = contoBanca(db), righe = (db.banca || []).filter(r => !r.eliminato), arrivo = new Map(), adesso = oggi().slice(0, 4);
  for (const r of righe) for (const k of [...collegatiDi(r).map(x => 'm:' + x), ...incassiDi(r).map(x => x.replace(/^\?/, '').replace(/=.*$/, ''))]) if (!arrivo.has(k) || r.data > arrivo.get(k)) arrivo.set(k, r.data);
  let persone = null;
  const diSerata = id => {
    if (!persone) { persone = new Map(); for (const r of sedeAttive(db)) { const k = `sed-${r.data}-${r.categoria || 'senza'}-${String(r.metodo).toLowerCase()}`; if (!persone.has(k)) persone.set(k, []); persone.get(k).push(r); } }
    return persone.get(id) || [];
  };
  const sposta = (data, k, diretta) => {
    const y = data.slice(0, 4), a = arrivo.get(k);
    if (a) return a.slice(0, 4) !== y ? a : '';
    return y < adesso && righe.length && (diretta ? data >= `${y}-11-16` : fuori.get(y)?.has(k)) ? `${Number(y) + 1}-01-01` : '';
  };
  const fuori = new Map(), vivi = attivi(db), conNomi = new Set(righe.filter(r => incassiDi(r).length).flatMap(r => collegatiDi(r)));
  if (righe.length) for (const y of new Set(vivi.map(m => m.data.slice(0, 4)).filter(a => a < adesso))) {
    const fine = `${y}-12-31`, c = m => Math.round(m.importo * 100);
    let resta = Math.round((Number(db.conti.find(x => x.id === POS_TRANSITO)?.saldoIniziale) || 0) * 100);
    const voci = [];
    for (const m of vivi) {
      if (m.data > fine || conNomi.has(m.id)) continue;
      if (m.tipo === 'G') { if (m.contoDest === POS_TRANSITO) resta += c(m); if (m.conto === POS_TRANSITO) resta -= c(m); continue; }
      if (m.conto !== POS_TRANSITO) continue;
      const parti = new Map();
      if (String(m.id).startsWith('sed-')) for (const r of diSerata(m.id)) parti.set('v:' + r.visita, (parti.get('v:' + r.visita) || 0) + Math.round(Number(r.importo) * 100));
      else parti.set('m:' + m.id, c(m));
      for (const [k, i] of parti) {
        if (arrivo.has(k)) continue;
        resta += m.tipo === 'E' ? i : -i;
        if (m.tipo === 'E' && m.data >= `${y}-11-16`) voci.push({ k, i, data: m.data });
      }
    }
    const set = new Set();
    for (const v of voci.sort((a, b) => b.data.localeCompare(a.data))) { if (resta <= 0) break; if (v.i <= resta) { set.add(v.k); resta -= v.i; } }
    fuori.set(y, set);
  }
  const out = [];
  for (const m of attivi(db)) {
    if (m.tipo === 'G' || (m.conto !== banca && m.conto !== POS_TRANSITO)) { out.push(m); continue; }
    const parti = new Map();
    if (String(m.id).startsWith('sed-')) for (const r of diSerata(m.id)) { const d = sposta(m.data, 'v:' + r.visita); if (d) parti.set(d, (parti.get(d) || 0) + Math.round(Number(r.importo) * 100)); }
    else { const d = sposta(m.data, 'm:' + m.id, m.conto === banca); if (d) parti.set(d, Math.round(m.importo * 100)); }
    if (!parti.size) { out.push(m); continue; }
    const resto = Math.round(m.importo * 100) - [...parti.values()].reduce((t, c) => t + c, 0);
    if (resto) out.push({ ...m, importo: resto / 100 });
    for (const [d, c] of parti) out.push({ ...m, importo: c / 100, data: d, pagato: m.data, attesa: d.endsWith('-01-01') });
  }
  return out;
}

export function saldi(db, finoA) {
  const s = {};
  db.conti.forEach(c => { s[c.id] = Number(c.saldoIniziale) || 0; });
  for (const m of contabili(db)) {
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
  for (const m of contabili(db)) {
    if (!m.data.startsWith(String(anno)) || m.tipo === 'G') continue;
    const c = cat[m.categoria];
    if (!c || !c.voce) { senzaVoce.push(m); continue; }
    perVoce[c.voce] = Math.round(((perVoce[c.voce] || 0) + (c.tipo && c.tipo !== m.tipo ? -m.importo : m.importo)) * 100) / 100;
  }
  return { perVoce, senzaVoce };
}

export const METODI_SEDE = ['POS', 'Contanti', 'Bonifico'];
const LISTINO_INIZIALE = [
  { id: 'ord', nome: 'Rinnovo socio ordinario', prezzo: 45, categoria: 'quote' },
  { id: 'fam', nome: 'Rinnovo socio familiare', prezzo: 25, categoria: 'quote' },
  { id: 'jun', nome: 'Rinnovo socio juniores', prezzo: 25, categoria: 'quote' },
  { id: 'gio', nome: 'Rinnovo socio giovane', prezzo: 16, categoria: 'quote' },
  { id: 'gio2', nome: 'Rinnovo socio giovane (secondo figlio)', prezzo: 9, categoria: 'quote' },
  { id: 'nuova', nome: 'Nuova iscrizione', prezzo: 6, categoria: 'quote' },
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
export const nuovaIscrizione = v => !!v && CONSEGNA.tessera.voce(v);
export const gratis = v => !!v && v.gratis === true;

const DAVANTI = ['ord', 'fam', 'jun', 'gio', 'gio2', 'nuova'];
export const vociDavanti = () => new Set(DAVANTI);
export const GRUPPI_SEDE = [
  { id: 'omaggi', nome: 'Omaggi', voce: gratis },
  { id: 'recupero', nome: 'Recupero quote', voce: v => /recuper/i.test(v.nome) },
  { id: 'assicurazioni', nome: 'Assicurazioni', voce: v => v.categoria === 'assic_tess' || /assicur|massimal|infortun/i.test(v.nome) },
  { id: 'quote', nome: 'Altre quote', voce: v => v.categoria === 'quote' },
  { id: 'altro', nome: 'Gite e altro', voce: () => true }
];
export const gruppoSede = v => GRUPPI_SEDE.find(g => g.voce(v)).id;

export function listiniSedeAnni(db) {
  let a = {};
  try { a = JSON.parse(db.impostazioni.sedeListinoAnni || '{}') || {}; } catch (e) { a = {}; }
  return a && typeof a === 'object' && !Array.isArray(a) ? a : {};
}

export const listinoProprio = (db, anno) => Array.isArray(listiniSedeAnni(db)[anno]);

export function listinoSede(db, anno) {
  let l = listiniSedeAnni(db)[anno || annoTessera(oggi())];
  if (!Array.isArray(l)) try { l = JSON.parse(db.impostazioni.sedeListino || ''); } catch (e) { l = null; }
  if (!Array.isArray(l)) l = LISTINO_INIZIALE.map(v => ({ ...v, attiva: v.id !== 'jun' }));
  return l.map(v => gratis(v) ? { ...v, prezzo: 0 } : v);
}

export function vociSedeTutte(db) {
  const A = listiniSedeAnni(db), m = new Map();
  [...Object.keys(A).sort().map(k => listinoSede(db, Number(k))), listinoSede(db)].forEach(l => l.forEach(v => m.set(v.id, v)));
  return [...m.values()];
}

export function valoriListino(db, anno, L) {
  const v = { sedeListinoAnni: JSON.stringify({ ...listiniSedeAnni(db), [anno]: L }) };
  if (anno >= annoTessera(oggi())) v.sedeListino = JSON.stringify(L);
  return v;
}

export function listinoNegliAltriAnni(db, valori, anno, cambia) {
  const A = valori.sedeListinoAnni ? JSON.parse(valori.sedeListinoAnni) : listiniSedeAnni(db);
  for (const k of Object.keys(A)) if (Number(k) !== Number(anno) && Array.isArray(A[k])) A[k] = cambia(A[k]);
  const v = { ...valori, sedeListinoAnni: JSON.stringify(A) };
  if (!valori.sedeListino) {
    let base = null;
    try { base = JSON.parse(db.impostazioni.sedeListino || ''); } catch (e) { base = null; }
    if (!Array.isArray(base)) base = LISTINO_INIZIALE.map(x => ({ ...x, attiva: x.id !== 'jun' }));
    v.sedeListino = JSON.stringify(cambia(base));
  }
  return v;
}

export const tesseramentiEsercizio = anno => [{ anno, da: 1, a: 10 }, { anno: anno + 1, da: 11, a: 12 }];

export function consegneCoerenti(righe, listino) {
  const voce = Object.fromEntries(listino.map(v => [v.id, v]));
  const tessera = righe.filter(r => voce[r.voce] && consegnaDi(voce[r.voce]) === 'tessera');
  if (!tessera.some(r => r.consegnato === 'no')) return righe;
  return righe.map(r => voce[r.voce] && consegnaDi(voce[r.voce]) === 'bollino' && r.consegnato !== 'no' ? { ...r, consegnato: 'no' } : r);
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
      categoria: /junior/i.test(testo(r, 'AGEVOLAZIONE_PROMOZIONE')) ? testo(r, 'AGEVOLAZIONE_PROMOZIONE') : testo(r, 'CATEGORIA'), capoNucleo: testo(r, 'CAPO_NUCLEO_UUID'), annoPrima: String(val(r, 'ANNO_PRIMA_ASSOCIAZIONE')).slice(0, 4),
      dataPagamento: giornoIso(val(r, 'DATA_PAGAMENTO')), dataRegistrazione: giornoIso(val(r, 'DATA_REGISTRAZIONE'))
    });
  }
  return out;
}

export function quoteCentraleAnni(db) {
  let a = {};
  try { a = JSON.parse(db.impostazioni.quoteCentraleAnni || '{}') || {}; } catch (e) { a = {}; }
  return typeof a === 'object' && !Array.isArray(a) ? a : {};
}

export function quoteCentrale(db, anno) {
  let q = {};
  const proprie = anno ? quoteCentraleAnni(db)[anno] : null;
  if (proprie && typeof proprie === 'object') q = { ...proprie };
  else try { q = JSON.parse(db.impostazioni.quoteCentrale || '{}') || {}; } catch (e) { q = {}; }
  listinoSede(db, anno).filter(nuovaIscrizione).forEach(v => { delete q[v.id]; });
  delete q.nuova;
  return q;
}

export function contiSede(db) {
  let r = {};
  try { r = JSON.parse(db.impostazioni.sedeConti || '{}') || {}; } catch (e) { r = {}; }
  const trova = f => (db.conti.find(f) || {}).id || '';
  const cassa = trova(c => c.tipo === 'cassa' && /sede/i.test(c.nome)) || trova(c => c.tipo === 'cassa');
  const banca = trova(c => c.tipo === 'banca');
  return Object.assign({ POS: banca, Contanti: cassa, Bonifico: banca }, r);
}

export const SERATE = 'Aperture serali adulti';
export const GIOVANI = 'Attività giovani';
const nomeAttivita = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f']/g, '').replace(/\s+/g, ' ');
export const attivitaPalestra = a => { const t = String(a ?? '').trim(), n = nomeAttivita(t); return n === 'corsi giovani' || n === 'attivita giovani' ? GIOVANI : n === nomeAttivita(SERATE) ? SERATE : t; };

export const LISTINO_PALESTRA_BASE = [
  { nome: 'Abbonamento giovani 1 ora', prezzo: 65, attivita: GIOVANI },
  { nome: 'Abbonamento giovani 1 ora e mezza', prezzo: 80, attivita: GIOVANI },
  { nome: 'Carnet adulti 10 ingressi', prezzo: 40, attivita: SERATE },
  { nome: 'Ingresso singolo adulti', prezzo: 5, attivita: SERATE }
];

export function titoloMovimento(m) {
  const d = String(m.descrizione || ''), p = d.split(' · ');
  return String(m.id).startsWith('pal-t-') && p.length > 3 ? `${p[2]} · ${p[1]}` : d;
}

export function movimentoTransazione(t, R) {
  return {
    id: `pal-t-${t.id}`, data: t.data,
    descrizione: ['Palestra', t.voce, t.nome, t.metodo].filter(Boolean).join(' · '),
    importo: t.importo, tipo: 'E',
    categoria: R.cat[t.attivita] || '', conto: R.conto[t.metodo] || '', contoDest: '',
    documento: 'Ponte palestra',
    nota: `Dal gestionale della palestra: ${t.attivita}, pagamento ${t.metodo.toLowerCase()}.`
  };
}

export function versamentiPalestra(db, incassi, cassa = 'cassa_pal') {
  const banca = contoBanca(db);
  const contanti = (incassi || []).filter(x => x.metodo === 'Contanti');
  const vers = db.movimenti.filter(m => !m.eliminato && m.tipo === 'G' && m.conto === cassa && m.contoDest === banca).sort((a, b) => a.data.localeCompare(b.data) || String(a.id).localeCompare(String(b.id)));
  let da = '';
  const out = vers.map(m => {
    const tra = contanti.filter(x => x.data > da && x.data <= m.data);
    const somma = Math.round(tra.reduce((t, x) => t + x.importo, 0) * 100) / 100;
    const v = { m, da, a: m.data, giorni: new Set(tra.map(x => x.data)).size, contanti: somma, versato: m.importo, diff: Math.round((somma - m.importo) * 100) / 100 };
    da = m.data;
    return v;
  });
  const dopo = contanti.filter(x => x.data > da);
  return { elenco: out, dopo: { da, giorni: new Set(dopo.map(x => x.data)).size, contanti: Math.round(dopo.reduce((t, x) => t + x.importo, 0) * 100) / 100 } };
}

export function contantiPrimaDi(db, incassi, data, cassa = 'cassa_pal', esclusi = []) {
  const banca = contoBanca(db);
  const prima = db.movimenti.filter(m => !m.eliminato && !esclusi.includes(m.id) && m.tipo === 'G' && m.conto === cassa && m.contoDest === banca && m.data < data).reduce((u, m) => m.data > u ? m.data : u, '');
  const tra = (incassi || []).filter(x => x.metodo === 'Contanti' && x.data > prima && x.data <= data);
  return { da: prima, giorni: new Set(tra.map(x => x.data)).size, contanti: Math.round(tra.reduce((t, x) => t + x.importo, 0) * 100) / 100 };
}

export function categoriePalestra(db) {
  let c = {};
  try { c = (JSON.parse(db.impostazioni.palRegole || '{}') || {}).cat || {}; } catch (e) { c = {}; }
  const out = {};
  for (const [k, v] of Object.entries(c)) if (v && (k === attivitaPalestra(k) || !out[attivitaPalestra(k)])) out[attivitaPalestra(k)] = v;
  return out;
}

export const sedeAttive = db => (db.sede || []).filter(r => !r.eliminato);
export const inizioConti = db => /^\d{4}-\d{2}-\d{2}$/.test(String(db.impostazioni.inizioConti || '')) ? db.impostazioni.inizioConti : '';
export const primaDeiConti = (db, data) => !!inizioConti(db) && String(data).slice(0, 10) < inizioConti(db);

export function movimentiSede(db, data) {
  if (primaDeiConti(db, data)) return [];
  const conti = contiSede(db), veri = new Set(db.conti.map(c => c.id)), scritti = {};
  for (const m of db.movimenti) if (!m.eliminato && veri.has(m.conto) && String(m.id).startsWith(`sed-${data}-`)) scritti[String(m.id).split('-').pop()] = m.conto;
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
    categoria: g.categoria, conto: scritti[String(g.metodo).toLowerCase()] || conti[g.metodo] || '', contoDest: '', documento: 'Serata in sede',
    nota: Object.entries(g.voci).map(([d, n]) => `${n} × ${d}`).join(', ')
  }));
}

export const POS_TRANSITO = 'pos_transito';
export const NOME_TRANSITO = 'In arrivo in banca';
export const nomeTransito = db => (db.conti.find(c => c.id === POS_TRANSITO) || {}).nome || NOME_TRANSITO;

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
export const incassiDi = r => String(r.incassi || '').split(/\s+/).filter(Boolean);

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
  const peso = g => (g.testo ? 2 : 0) + (g.causale ? 1 : 0);
  const elenco = regoleBanca(db).map((g, i) => ({ g, i })).sort((a, b) => peso(b.g) - peso(a.g) || a.i - b.i).map(x => x.g);
  for (const g of elenco) {
    if (g.causale && String(g.causale).toUpperCase() !== String(r.causale).toUpperCase()) continue;
    if (g.testo && !String(r.descrizione).toLowerCase().includes(String(g.testo).toLowerCase())) continue;
    if (!g.causale && !g.testo) continue;
    if (g.conto) { if (conti.has(g.conto) && g.conto !== banca) return g; continue; }
    const c = cat[g.categoria];
    if (c && c.tipo === (r.importo > 0 ? 'E' : 'U')) return g;
  }
  return null;
}

export function movimentoBanca(db, r, n, { categoria = '', conto = '', importo, descrizione, tipoDoc = '', documento = '', allegato = '' } = {}) {
  const banca = contoBanca(db), imp = Math.abs(importo ?? r.importo), entra = (importo ?? r.importo) > 0;
  const base = { id: `bnk-${r.id}-${n}`, data: r.data, descrizione: descrizione || r.descrizione, importo: Math.round(imp * 100) / 100, nota: `Dall'estratto conto: causale ${r.causale}`, eliminato: false };
  if (conto) return { ...base, documento: 'Estratto conto', tipo: 'G', categoria: '', conto: entra ? conto : banca, contoDest: entra ? banca : conto };
  return { ...base, tipoDoc, documento, allegato, tipo: entra ? 'E' : 'U', categoria, conto: banca, contoDest: '' };
}

export const dataPos = r => { const m = /del (\d{1,2}\/\d{1,2}\/\d{2,4})/i.exec(r.descrizione || ''); return m ? dataIso(m[1]) : ''; };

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

export function statoSimulazione() {
  const c = configurazioneIniziale();
  return {
    movimenti: [], categorie: c.categorie, conti: c.conti, registro: [], sede: [], banca: [], piattaforma: [], anticipi: [], contributi: [], conte: [], promemoria: [], social: [],
    impostazioni: { ...c.impostazioni, nomeSezione: 'CAI Sezione di Cameri (simulazione)', inizioConti: '2025-01-01', quoteCentrale: JSON.stringify({ ord: 27.5, fam: 15.25, gio: 9.5, ass1: 12.5, ass2: 5.15 }) }
  };
}

const quadro = (classe, [nome, val, attr, tinta]) => { const t = attr ? 'button' : 'div'; return `<${t}${attr ? ` type="button" ${attr}` : ''} class="pf-voce ${classe}${tinta ? ` ${tinta}` : ''}"><span title="${esc(nome)}">${esc(nome)}</span><b class="num">${val}</b></${t}>`; };
export function tondo({ sx, tot, dx, sotto = [], grande, coda = '' }) {
  const colonna = ([nome, v]) => `<div class="pf-col"><h3>${nome}</h3><div class="pf-quadri">${v.map((x, i) => quadro('pf-' + (i + 1), x)).join('')}</div></div>`;
  return `<div class="carta"><div class="pf${grande ? ' pf-grande' : ''}">${colonna(sx)}<div class="pf-tot"><span>${tot[0]}</span><b class="num">${tot[1]}</b>${tot[2] ? `<small>${tot[2]}</small>` : ''}</div>${colonna(dx)}</div>${coda}${sotto.filter(Boolean).map(t => `<p class="pf-sotto">${t}</p>`).join('')}</div>`;
}
export function fila(v) {
  return `<div class="pf-fila">${v.map((x, i) => quadro(`pf-${Math.min(i, 3)}`, x)).join('')}</div>`;
}

export const scadenzaF24 = pagata => {
  const [a, m] = pagata.split('-').map(Number), d = new Date(Date.UTC(m === 12 ? a + 1 : a, m % 12, 16)), g = d.getUTCDay();
  if (g === 6 || g === 0) d.setUTCDate(g === 6 ? 18 : 17);
  return d.toISOString().slice(0, 10);
};
export function pagataIl(db, m) {
  const c = db.conti.find(x => x.id === m.conto);
  if (c && c.tipo === 'cassa' && c.id !== POS_TRANSITO) return m.data;
  return (db.banca || []).filter(r => !r.eliminato && collegatiDi(r).includes(m.id)).map(r => r.data).sort()[0] || '';
}
export const f24Aperti = db => attivi(db).filter(m => m.tipo === 'U' && Number(m.ritenuta) > 0 && !m.f24).map(m => {
  const pagata = pagataIl(db, m);
  return { m, importo: Number(m.ritenuta), pagata, entro: pagata ? scadenzaF24(pagata) : '' };
}).sort((a, b) => (a.entro || '9').localeCompare(b.entro || '9'));

export const traUnAnno = d => { const a = Number(d.slice(0, 4)) + 1; return `${a}${d.slice(4) === '-02-29' ? '-02-28' : d.slice(4)}`; };
export const rendicontiAperti = db => attivi(db).filter(m => m.tipo === 'E').map(m => {
  const t = tipoContributo(db, m), c = t && (db.contributi || []).find(x => x.movimento === m.id && !x.eliminato) || null;
  return t && t.id !== 'altro' ? { m, t, c, entro: (c && c.scadenza) || (t.id === 'cinque' ? traUnAnno(m.data) : '') } : null;
}).filter(x => x && x.entro && !(x.c && x.c.rendicontatoIl)).sort((a, b) => a.entro.localeCompare(b.entro));

export function prossimaVolta(p, oggi) {
  if (!p.ripete) return '';
  const [a, m, g] = (p.dal || p.data).split('-').map(Number), dopo = p.data > oggi ? p.data : oggi;
  for (let k = 1; ; k++) {
    const mesi = m - 1 + k * (p.ripete === 'anno' ? 12 : 1), anno = a + Math.floor(mesi / 12), mese = mesi % 12;
    const d = new Date(Date.UTC(anno, mese, Math.min(g, new Date(Date.UTC(anno, mese + 1, 0)).getUTCDate()))).toISOString().slice(0, 10);
    if (d > dopo) return d;
  }
}
export const promemoriaAperti = db => (db.promemoria || []).filter(p => !p.eliminato && !p.fatto && p.data);

export const COLORI_GRUPPI = ['#3f73b8', '#e39a4a', '#7a5fc0', '#14a096', '#a45f3c', '#e58ab0'];
const GRUPPI_BASE = {
  gruppi: [['soci', 'Soci'], ['palestra', 'Palestra'], ['contributi', 'Contributi e donazioni'], ['attivita', 'Gite e attività'], ['sede', 'Sede e banca']].map(([id, nome], colore) => ({ id, nome, colore })),
  di: { quote: 'soci', assic_tess: 'soci', bollini: 'soci', tessere_gadget: 'soci',
    pal_soci: 'palestra', pal_terzi: 'palestra', mat_pal: 'palestra', assist_parete: 'palestra', cert_parete: 'palestra', pasti_istr: 'palestra',
    contr_cai: 'contributi', cinque: 'contributi', comune: 'contributi', liberali: 'contributi',
    gite: 'attivita', spese_gite: 'attivita', promozionale: 'attivita', eventi: 'attivita', mat_sezione: 'attivita', erogazioni: 'attivita',
    interessi: 'sede', affitto: 'sede', utenze: 'sede', assic: 'sede', cancelleria: 'sede', banca_spese: 'sede', servizi_web: 'sede', commercialista: 'sede', imposte: 'sede' }
};
export function gruppiPanoramica(db) {
  let g = null;
  try { g = JSON.parse(db.impostazioni.gruppi || ''); } catch (e) { g = null; }
  const gruppi = g && Array.isArray(g.gruppi) && g.gruppi.length ? g.gruppi : GRUPPI_BASE.gruppi, vivi = new Set(gruppi.map(x => x.id)), di = {};
  for (const [k, v] of Object.entries({ ...GRUPPI_BASE.di, ...(g && g.di) })) if (vivi.has(v)) di[k] = v;
  return { gruppi: gruppi.map(x => ({ ...x })), di };
}
