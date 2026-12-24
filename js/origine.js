import { collegatiDi, dataIt } from './modello.js';

const FONTI = {
  sed: { pagina: 'sede', nome: 'Serata in sede', tutto: true },
  pal: { pagina: 'palestra', nome: 'Palestra', tutto: true },
  cnt: { pagina: 'cassa', nome: 'Cassa', tutto: false },
  bnk: { pagina: 'banca', nome: 'Banca', tutto: false },
  rim: { pagina: 'spese', nome: 'Spese', tutto: false }
};

export function origine(db, m) {
  if (!m || !m.id) return null;
  const f = FONTI[String(m.id).split('-')[0]];
  const nata = r => { const p = `bnk-${r.id}-`, s = String(m.id); return s.startsWith(p) && /^\d+$/.test(s.slice(p.length)); };
  const riga = (db.banca || []).find(r => !r.eliminato && collegatiDi(r).includes(m.id)) || (f && f.pagina === 'banca' ? (db.banca || []).find(r => !r.eliminato && nata(r)) : null);
  const chiuso = !!(f && f.pagina === 'banca' && (/\[ricevuti [^\]]+\]/.test(m.nota || '') || (m.tipo === 'U' && m.conto === 'pos_transito')));
  if (!f && !riga) return null;
  const parti = [];
  if (f && f.pagina === 'spese') parti.push(`Rimborso di una spesa anticipata da un socio: data, importo e conto sono bloccati. Se è sbagliato, usa <b>Annulla rimborso</b> nella pagina Spese.`);
  else if (f && f.pagina === 'banca' && riga) parti.push(`Creato dalla riga dell'estratto conto del ${dataIt(riga.data)}: si modifica o si toglie da quella riga, in <b>Banca</b>.`);
  else if (f) parti.push(f.tutto
    ? `Creato da <b>${f.nome}</b>: si modifica o si toglie solo lì.`
    : `Creato da <b>${f.nome}</b>: data, importo e conto si cambiano solo lì.`);
  if (riga && !(f && f.pagina === 'banca')) parti.push(`Abbinato alla riga dell'estratto conto del ${dataIt(riga.data)}: per cambiare data, importo o conto, o per eliminarlo, prima togli l'abbinamento in <b>Banca</b>.`);
  return {
    pagina: f ? f.pagina : 'banca',
    nome: f ? f.nome : 'Banca',
    soloLettura: !!(f && f.tutto) || chiuso,
    riga: riga ? riga.id : '',
    fissi: true,
    eliminabile: false,
    testo: parti.join(' ')
  };
}
