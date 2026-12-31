import * as condivise from '../js/condivise.js';

export const db = { social: [], gite: [] };
let passi = [];
const posto = (t, id) => db[t].findIndex(x => x.id === id);
export function metti(r, t = 'social') { const i = posto(t, r.id); if (i < 0) db[t].push(r); else db[t][i] = r; }
export async function carica(pagine) {
  for (const t of pagine) {
    const righe = await condivise.leggi(t);
    if (righe) db[t].splice(0, db[t].length, ...righe);
  }
}

export const prendiPassi = () => { const p = passi; passi = []; return p; };
export function annulla(lista) {
  for (const t of new Set(lista.map(p => p.t))) {
    const righe = lista.filter(p => p.t === t).map(p => p.prima ? JSON.parse(p.prima) : { ...db[t][posto(t, p.id)], eliminato: true });
    righe.forEach(r => metti(r, t));
    condivise.manda(righe, t);
  }
}
export async function salvaMolti(t, righe) {
  righe.forEach(r => { const p = db[t][posto(t, r.id)]; passi.push({ t, id: r.id, prima: p ? JSON.stringify(p) : '' }); metti(r, t); });
  condivise.manda(righe, t);
}
export const salva = (t, r) => salvaMolti(t, [r]);
export const elimina = (t, id) => salvaMolti(t, [{ ...db[t][posto(t, id)], eliminato: true }]);
export const caricaFoto = condivise.caricaFoto;
export const leggiFoto = condivise.leggiFoto;
export function dimentica() { passi = []; db.social.length = 0; db.gite.length = 0; condivise.dimentica(); }
