import { esc, euro, dataIt, contabili, sedeAttive, nomeCompleto, chiaveSocio, annoTessera, titoloMovimento, collegatiDi, incassiDi } from './modello.js';
import { icona } from './icone.js';
import { paginaDi, apriMovimento } from './schede/primanota.js';
import { mostraVisita } from './schede/sede.js';
import { leggiGuida, cercaGuida, apriGuida } from './guida.js';

const f = document.querySelector('#cerca');
const lettera = c => { const p = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); return p.length === c.length ? p : c; };
const piatto = t => [...String(t || '').normalize('NFC')].map(lettera).join('');
const GRUPPI = [['sede', 'Serata in sede'], ['palestra', 'Palestra'], ['contributi', 'Contributi e donazioni'], ['spese', 'Spese'], ['banca', 'Banca'], ['cassa', 'Cassa'], ['prima-nota', 'Altri movimenti'], ['soci', 'Solo in piattaforma CAI']];
const POCHI = 4;

function indice(db) {
  const voci = [], cat = Object.fromEntries(db.categorie.map(c => [c.id, c.nome])), visite = new Map(), perId = new Map(db.movimenti.map(m => [m.id, m]));
  const metti = (g, id, data, titolo, sotto, importo, altro, anno, nomi) => voci.push({ g, id, data, titolo, sotto, importo, anno: Number(anno || data.slice(0, 4)), nomi: nomi || [], testo: piatto([titolo, altro, ...(nomi || []), importo === null ? '' : Math.abs(importo).toFixed(2).replace('.', ',')].join(' ')) });
  for (const r of sedeAttive(db)) {
    const v = visite.get(r.visita) || visite.set(r.visita, { nome: nomeCompleto(r), data: r.data, cose: [], tot: 0, metodi: new Set() }).get(r.visita);
    v.cose.push(r.descrizione); v.tot += Number(r.importo) || 0; if (r.metodo) v.metodi.add(r.metodo);
  }
  visite.forEach((v, id) => metti('sede', id, v.data, v.nome || 'Senza nome', [v.cose.join(', '), [...v.metodi].join(' e ')].filter(Boolean).join(' · '), v.tot, v.cose.join(' ')));
  const socio = new Map((db.anticipi || []).filter(a => !a.eliminato && a.movimento).map(a => [a.movimento, a.socio])), contr = new Map((db.contributi || []).filter(c => !c.eliminato).map(c => [c.movimento, c]));
  for (const c of contabili(db)) {
    const m = perId.get(c.id);
    if (!m || m.eliminato || /^sed-/.test(m.id)) continue;
    const k = contr.get(m.id), chi = socio.get(m.id), g = /^pal-/.test(m.id) ? 'palestra' : ['spese', 'contributi', 'cassa'].includes(paginaDi(db, m)) ? paginaDi(db, m) : 'prima-nota';
    metti(g, m.id, m.data, titoloMovimento(m) || 'Movimento', [cat[m.categoria], chi && `rimborso a ${chi}`, k && k.da].filter(Boolean).join(' · '), m.tipo === 'U' ? -m.importo : Number(m.importo), [cat[m.categoria], m.documento, chi, k && k.da, k && k.progetto].filter(Boolean).join(' '), c.data.slice(0, 4));
  }
  for (const a of (db.anticipi || []).filter(x => !x.eliminato && !x.movimento)) metti('spese', '', a.data, a.descrizione, `da rimborsare a ${a.socio}`, -a.importo, [a.socio, a.documento, cat[a.categoria]].filter(Boolean).join(' '));
  for (const r of db.banca.filter(x => !x.eliminato)) {
    const nomi = new Set();
    for (const k of incassiDi(r)) if (/^v:/.test(k)) { const v = visite.get(k.slice(2).replace(/=.*$/, '')); if (v) nomi.add(v.nome); }
    for (const id of [...collegatiDi(r), ...incassiDi(r).filter(k => /^m:/.test(k)).map(k => k.slice(2).replace(/=.*$/, ''))]) { const m = perId.get(id); if (m && !m.eliminato && m.tipo !== 'G' && !/^sed-/.test(id)) nomi.add(titoloMovimento(m)); }
    metti('banca', r.id, r.data, r.descrizione || 'Riga della banca', '', Number(r.importo), '', '', [...nomi].filter(n => piatto(n) !== piatto(r.descrizione)));
  }
  const conosciuti = new Set(sedeAttive(db).map(r => `${annoTessera(r.data)}|${chiaveSocio(r)}`));
  for (const p of db.piattaforma || []) if (!conosciuti.has(`${p.anno}|${chiaveSocio(p)}`)) metti('soci', nomeCompleto(p), String(p.dataRegistrazione || p.dataPagamento || `${p.anno}-01-01`).slice(0, 10), nomeCompleto(p), `Socio ${p.anno}${p.categoria ? ` · ${String(p.categoria).toLowerCase()}` : ''}`, null, '', p.anno);
  return voci.sort((a, b) => b.data.localeCompare(a.data));
}

function segna(testo, parole) {
  const t = String(testo || '').normalize('NFC'), p = piatto(t), pezzi = [];
  if (p.length !== t.length) return esc(t);
  for (const w of parole) for (let i = p.indexOf(w); i >= 0; i = p.indexOf(w, i + w.length)) pezzi.push([i, i + w.length]);
  pezzi.sort((a, b) => a[0] - b[0]);
  let out = '', da = 0;
  for (const [i, j] of pezzi) { if (j <= da) continue; const k = Math.max(i, da); out += esc(t.slice(da, k)) + `<mark>${esc(t.slice(k, j))}</mark>`; da = j; }
  return out + esc(t.slice(da));
}

export function apriCerca(ctx, cambiaAnno) {
  const voci = indice(ctx.db), aperti = new Set();
  let scelto = 0, visibili = [], guida = null;
  f.innerHTML = `<div class="ce-campo">${icona('cerca')}<input type="search" placeholder="Nome, importo o domanda" aria-label="Cerca ovunque" autocomplete="off" spellcheck="false" enterkeyhint="search"><button type="button" class="ce-x" aria-label="Chiudi">×</button></div><div class="ce-esiti" role="listbox" aria-label="Risultati"></div>`;
  const campo = f.querySelector('input'), box = f.querySelector('.ce-esiti');
  const accendi = i => {
    const l = [...box.querySelectorAll('.ce-voce')];
    scelto = Math.max(0, Math.min(i, l.length - 1));
    l.forEach((b, k) => b.setAttribute('aria-selected', String(k === scelto)));
    l[scelto]?.scrollIntoView({ block: 'nearest' });
  };
  const mostra = () => {
    const parole = piatto(campo.value).split(/\s+/).filter(Boolean).map(p => /^\d+[.,]\d+$/.test(p) ? p.replace('.', ',') : p);
    visibili = [];
    if (parole.join('').length < 2) { box.innerHTML = ''; return; }
    const prove = parole.map(p => /^\d/.test(p) ? (r => t => r.test(t))(new RegExp(`(^|[^\\d,.])${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)) : t => t.includes(p));
    const inizia = v => parole.every(p => (' ' + v.testo).split(p).slice(0, -1).some(x => /[^\p{L}\d]$/u.test(x)));
    const buoni = voci.filter(v => prove.every(x => x(v.testo))), primi = new Set(buoni.filter(inizia)), trovati = [...primi, ...buoni.filter(v => !primi.has(v))];
    const aiuti = guida ? cercaGuida(guida, campo.value, trovati.length > 0) : [];
    if (!trovati.length && !aiuti.length) { box.innerHTML = `<p class="ce-niente">Nessun risultato per «${esc(campo.value.trim())}»</p>`; return; }
    const davanti = new Set([...primi].map(v => v.g));
    box.innerHTML = [...GRUPPI].sort((a, b) => davanti.has(b[0]) - davanti.has(a[0])).map(([g, nome]) => {
      const l = trovati.filter(v => v.g === g);
      if (!l.length) return '';
      const qui = aperti.has(g) ? l : l.slice(0, POCHI);
      return `<div class="ce-gruppo"><h3>${icona(g)}${nome}<i class="num">${l.length}</i></h3>${qui.map(v => {
        visibili.push(v);
        const nomi = v.nomi.filter(n => parole.some(p => piatto(n).includes(p)));
        const sotto = nomi.length ? `con ${nomi.slice(0, 3).join(', ')}` : v.sotto || (v.nomi.length ? `con ${v.nomi.slice(0, 2).join(', ')}${v.nomi.length > 2 ? ` e altri ${v.nomi.length - 2}` : ''}` : '');
        return `<button type="button" class="ce-voce" role="option" data-i="${visibili.length - 1}"><span class="ce-data num">${dataIt(v.data)}</span><span class="ce-cosa"><b>${segna(v.titolo, parole)}</b>${sotto ? `<small>${segna(sotto, parole)}</small>` : ''}</span>${v.importo === null ? '' : `<b class="num ${v.importo < 0 ? 'u' : 'e'}">${v.importo < 0 ? '−' : ''}${euro(Math.abs(v.importo))}</b>`}</button>`;
      }).join('')}${l.length > qui.length ? `<button type="button" class="ce-altri" data-g="${g}">Mostra tutti e ${l.length}</button>` : ''}</div>`;
    }).join('') + (aiuti.length ? `<div class="ce-gruppo"><h3>${icona('documenti')}Guida</h3>${aiuti.map(p => {
      visibili.push({ g: 'guida', id: p.n });
      return `<button type="button" class="ce-voce ce-guida" role="option" data-i="${visibili.length - 1}"><span class="ce-cosa"><b>${esc(p.titolo)}</b>${p.capitolo === p.titolo ? '' : `<small>${esc(p.capitolo)}</small>`}</span></button>`;
    }).join('')}</div>` : '');
    accendi(0);
  };
  const vai = v => {
    f.close();
    if (v.g === 'guida') { apriGuida(guida, v.id); return; }
    if (v.anno && v.anno !== ctx.anno) cambiaAnno(v.anno);
    const prima = location.hash;
    if (v.g === 'sede') mostraVisita(ctx, v.id);
    else if (v.g === 'banca') ctx.vai('banca', { riga: v.id });
    else if (v.g === 'soci') ctx.vai('soci', { q: v.id });
    else if (v.g === 'cassa') ctx.vai('cassa', { sposta: v.id });
    else if (v.g === 'spese' || v.g === 'contributi') ctx.vai(v.g, v.id ? { apri: v.id } : null);
    else { ctx.ridisegna(); apriMovimento(ctx, v.id); return; }
    if (location.hash === prima) ctx.ridisegna();
  };
  campo.oninput = () => { aperti.clear(); mostra(); };
  f.onkeydown = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); accendi(scelto + (e.key === 'ArrowDown' ? 1 : -1)); }
    else if (e.key === 'Enter' && e.target === campo) { e.preventDefault(); if (visibili[scelto]) vai(visibili[scelto]); }
  };
  f.onclick = e => {
    if (e.target === f || e.target.closest('.ce-x')) { f.close(); return; }
    const a = e.target.closest('.ce-altri'), b = e.target.closest('.ce-voce');
    if (a) { aperti.add(a.dataset.g); const s = box.scrollTop; mostra(); box.scrollTop = s; }
    else if (b) vai(visibili[Number(b.dataset.i)]);
  };
  f.onclose = () => { f.innerHTML = ''; };
  f.showModal();
  campo.focus();
  leggiGuida(ctx).then(g => { if (!g || !campo.isConnected) return; guida = g; if (campo.value) mostra(); }).catch(() => {});
}
