import * as condivise from '../js/condivise.js';

export const db = { social: [] };
let passi = [];
const posto = id => db.social.findIndex(x => x.id === id);
export function metti(r) { const i = posto(r.id); if (i < 0) db.social.push(r); else db.social[i] = r; }
export async function carica() {
  const righe = await condivise.leggi();
  if (righe) db.social.splice(0, db.social.length, ...righe);
}

export const prendiPassi = () => { const p = passi; passi = []; return p; };
export function annulla(lista) {
  const righe = lista.map(p => p.prima ? JSON.parse(p.prima) : { ...db.social[posto(p.id)], eliminato: true });
  righe.forEach(metti);
  condivise.manda(righe);
}
export async function salvaMolti(t, righe) {
  righe.forEach(r => { const p = db.social[posto(r.id)]; passi.push({ id: r.id, prima: p ? JSON.stringify(p) : '' }); metti(r); });
  condivise.manda(righe);
}
export const salva = (t, r) => salvaMolti(t, [r]);
export const elimina = (t, id) => salvaMolti(t, [{ ...db.social[posto(id)], eliminato: true }]);
export const caricaFoto = condivise.caricaFoto;
export const leggiFoto = condivise.leggiFoto;
export function dimentica() { passi = []; db.social.length = 0; condivise.dimentica(); }
