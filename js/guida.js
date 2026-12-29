import { leggiDocumento } from './dati.js';
import { apriPagina } from './visore.js';

let letta = { chiave: '', attesa: null }, prova = '';
const piano = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const VUOTE = new Set('a ad al alla alle allo ai agli anche c che chi ci come con cosa d da dal dalla dei del della delle dello devo di dove e ed era essere fa faccio fare gli ha hai ho i il in io l la le lo ma mi mia mio mie miei ne nei nel nella no non o ogni per perche piu poi posso puo qual quale quali quando quanto quanti quella quello questa questo qui riesco riesce se si sono su sul sulla sui tra tutti un una uno vorrei voglio'.split(' '));
const radice = p => /^entra/.test(p) ? p.slice(0, 6) : p.length > 5 ? p.replace(/(are|ere|ire|ando|endo|ato|ata|ati|ate|uto|uta|uti|ute|ito|ita|iti|ite|io|ia|ie|a|e|i|o)$/, '') : p.length > 3 ? p.replace(/[aeio]$/, '') : p;
const parole = t => piano(t).split(/[^a-z0-9]+/).filter(p => p && !VUOTE.has(p)).map(radice);
const pulito = e => e.textContent.replace(/\s+/g, ' ').trim();

function titoloRiga(td) {
  const c = td.cloneNode(true);
  c.querySelectorAll('.muto').forEach(x => x.remove());
  c.querySelectorAll('br').forEach(x => x.replaceWith(' '));
  return pulito(c);
}

function prepara(html) {
  const d = new DOMParser().parseFromString(html, 'text/html'), pezzi = [], uguali = new Map();
  for (const g of (d.querySelector('meta[name="parole-uguali"]')?.content || '').split(';')) {
    const l = parole(g);
    for (const p of l) uguali.set(p, [...new Set([...(uguali.get(p) || []), ...l])]);
  }
  d.querySelectorAll('script,iframe,object,embed,form,base,meta,link,.prima').forEach(e => e.remove());
  d.querySelectorAll('*').forEach(e => [...e.attributes].forEach(a => { if (/^on/i.test(a.name) || (/^(href|src)$/i.test(a.name) && !/^(#|data:image\/)/i.test(a.value.trim()))) e.removeAttribute(a.name); }));
  const minuscole = new Set(d.body.textContent.match(/(?<![\p{L}])\p{Ll}\p{L}+/gu) || []);
  const senzaNomi = t => t.replace(/(?<![\p{L}])(\p{Lu}\p{Ll}+) \p{Lu}\p{Ll}+/gu, (tutto, n) => minuscole.has(n.toLowerCase()) ? tutto : ' ').replace(/(?<![\p{L}])\p{Lu}\p{Ll}+/gu, p => minuscole.has(p.toLowerCase()) ? p : ' ');
  const metti = (segno, capitolo, titolo, testo, extra) => {
    segno.setAttribute('data-gp', pezzi.length);
    pezzi.push({ n: pezzi.length, capitolo, titolo, testo, wt: parole(`${titolo} ${extra || ''}`), w: parole(senzaNomi(testo)) });
  };
  for (const s of d.querySelectorAll('.capitolo')) {
    if (s.matches('.promemoria,.legenda')) continue;
    const h1 = s.querySelector('h1'), t = h1 && h1.cloneNode(true);
    if (t) t.querySelectorAll('.num').forEach(x => x.remove());
    const cap = t ? pulito(t) : '';
    let segno = h1, titolo = cap, testo = [];
    const chiudi = () => { if (segno) metti(segno, cap, titolo, testo.join(' '), segno.dataset.parole); testo = []; };
    for (const e of s.children) {
      if (e === h1) continue;
      if (e.tagName === 'H2') { chiudi(); segno = e; titolo = pulito(e).replace(/^\d+\.\s*/, ''); continue; }
      const c = e.cloneNode(true);
      c.querySelectorAll('.schermo,tr').forEach(x => x.remove());
      testo.push(pulito(c));
      for (const r of e.querySelectorAll('tr')) {
        const td = [...r.children].filter(x => x.tagName === 'TD');
        if (td.length > 1) metti(r, cap, titoloRiga(td[0]), td.slice(1).map(pulito).join(' '), `${r.dataset.parole || ''}`);
      }
    }
    chiudi();
  }
  return { pagina: d, pezzi, uguali };
}

export function guidaInProva(testo) { prova = testo; letta = { chiave: '', attesa: null }; }

export function leggiGuida(ctx) {
  const id = ctx.modalita === 'google' ? ctx.db.impostazioni.guidaWeb : prova && 'prova';
  if (!id) return Promise.resolve(null);
  if (letta.chiave !== id) {
    const attesa = (id === 'prova' ? Promise.resolve(prova) : leggiDocumento(id).then(b => b.text())).then(prepara);
    letta = { chiave: id, attesa };
    attesa.catch(() => { if (letta.attesa === attesa) letta = { chiave: '', attesa: null }; });
  }
  return letta.attesa;
}

export function cercaGuida(g, domanda, soloTitoli) {
  const ws = [...new Set(parole(domanda))].filter(p => /[a-z]/.test(p));
  if (!ws.length || ws.join('').length < 3) return [];
  const simili = w => { for (const [p, l] of g.uguali) if (p === w || (w.length > 3 && p.startsWith(w))) return [...new Set([w, ...l])]; return [w]; };
  const gruppi = new Map(ws.map(w => [w, simili(w)]));
  const ha = (l, w) => l.filter(x => (gruppi.get(w) || [w]).some(y => y.length > 3 ? x.startsWith(y) : x === y)).length;
  const peso = new Map(ws.map(w => [w, Math.log(1 + g.pezzi.length / (1 + g.pezzi.filter(p => ha(p.w, w) || ha(p.wt, w)).length))]));
  const numeri = [...new Set(parole(domanda))].filter(p => !/[a-z]/.test(p));
  const l = g.pezzi.map(p => {
    let v = 0, n = 0, titolo = 0;
    for (const w of ws) { const c = ha(p.w, w), t = ha(p.wt, w); if (c || t) n++; if (t) titolo++; v += peso.get(w) * (c / (c + 1.2) + (t ? 1.8 : 0)); }
    for (const w of numeri) if (ha(p.wt, w)) v += 2;
    return { p, v: v * (n / ws.length) ** 1.5, n, titolo };
  }).filter(x => x.n * 2 >= ws.length && (!soloTitoli || x.titolo === ws.length)).sort((a, b) => b.v - a.v);
  return l.filter(x => x.v > l[0].v * .45).slice(0, 3).map(x => x.p);
}

const STILE = `html{font-size:16px}body{max-width:720px!important;padding:8px 24px 60px!important;font-size:16px}.indice .pg,.indice .pun{display:none}
[data-gp].gp-qui,[data-gp].gp-qui>td{background:#ffe7a3!important}h1.gp-qui,h2.gp-qui{border-radius:4px;box-shadow:0 0 0 5px #ffe7a3}
@media(max-width:720px){body{padding:4px 16px 60px!important}.figura,.pm-griglia{grid-template-columns:minmax(0,1fr)!important}.seg{flex-wrap:wrap}.k,.msg,.campo-k,.rimando{white-space:normal!important}.indice{columns:1!important}table,tbody,tr,td{display:block!important;width:auto!important}th{display:none!important}tr{padding:10px 0;border-bottom:1px solid #dce4ef}td{border:0!important;padding:2px 0!important}.schermo{max-width:100%;overflow:auto}}`;

function componi(g, n) {
  const d = g.pagina.cloneNode(true), st = d.createElement('style'), csp = d.createElement('meta');
  csp.setAttribute('http-equiv', 'Content-Security-Policy'); csp.content = "default-src 'none'; img-src data:; style-src 'unsafe-inline'";
  const vp = d.createElement('meta'); vp.name = 'viewport'; vp.content = 'width=device-width,initial-scale=1';
  st.textContent = STILE; d.head.prepend(csp, vp); d.head.append(st);
  const qui = d.querySelector(`[data-gp="${n}"]`);
  if (qui) qui.classList.add('gp-qui');
  return '<!doctype html>' + d.documentElement.outerHTML;
}

export function apriGuida(guida, n) {
  apriPagina('Guida all\'uso', Promise.resolve(guida).then(g => componi(g, n)), (f, chiudi) => {
    const p = f.contentDocument, e = p.querySelector('.gp-qui');
    const porta = x => f.contentWindow.scrollTo(0, x.getBoundingClientRect().top + f.contentWindow.scrollY - 16);
    if (e) porta(e);
    p.addEventListener('click', ev => { const a = ev.target.closest('a'); if (!a) return; ev.preventDefault(); const x = p.getElementById((a.getAttribute('href') || '').slice(1)); if (x) porta(x); });
    p.addEventListener('keydown', ev => { if (ev.key === 'Escape') chiudi(); });
    f.contentWindow.focus();
  });
}
