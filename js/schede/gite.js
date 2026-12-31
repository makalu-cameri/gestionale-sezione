import { salva, elimina } from '../dati.js';
import { euro, esc, oggi, nuovoId, leggiImporto, dataIt, nomeCompleto } from '../modello.js';

const GIORNI = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const METODI = ['POS', 'Contanti', 'Bonifico'];
const utc = d => new Date(d + 'T00:00:00Z');
const giornoVero = d => /^20\d{2}-\d{2}-\d{2}$/.test(d || '') && !isNaN(utc(d)) && utc(d).toISOString().slice(0, 10) === d;
const giornoDi = d => giornoVero(d) ? `${GIORNI[utc(d).getUTCDay()]} ${Number(d.slice(8))} ${MESI[Number(d.slice(5, 7)) - 1]}` : 'Senza data';
const cifra = n => Number(n) ? String(Number(n)).replace('.', ',') : '';
const soldi = n => Number(n) || 0;
const pulito = t => t.trim().replace(/\s+/g, ' ');
const $ = s => document.querySelector(s);
let aperta = '', daAprire = '';

export function apriInGite(ctx, id) {
  daAprire = id;
  ctx.vai('gite');
}

const gite = ctx => ctx.db.gite.filter(g => g.tipo === 'gita' && !g.eliminato);
const iscritti = (ctx, id) => ctx.db.gite.filter(p => p.tipo === 'iscritto' && !p.eliminato && p.gita === id).sort((a, b) => nomeCompleto(a).localeCompare(nomeCompleto(b), 'it'));
const quante = n => `${n} ${n === 1 ? 'iscritto' : 'iscritti'}`;

function elenco(el, ctx, azioni) {
  const lista = gite(ctx).filter(g => !giornoVero(g.data) || g.data.startsWith(`${ctx.anno}-`)).sort((a, b) => (a.data || '9').localeCompare(b.data || '9'));
  azioni.innerHTML = '<button class="b b-pri" id="gtNuova" type="button">+ Gita</button>';
  $('#gtNuova').onclick = () => finestraGita(ctx, null);
  el.innerHTML = `<div class="griglia gt-pagina"><section class="carta gt-lista"><h2>Gite del ${ctx.anno}</h2>
    ${lista.length ? lista.map(g => {
      const p = iscritti(ctx, g.id), manca = p.filter(x => !x.metodo).length;
      return `<button type="button" class="gt-riga" data-gita="${esc(g.id)}">
        <span class="gt-quando num">${giornoVero(g.data) ? `${GIORNI[utc(g.data).getUTCDay()]} ${Number(g.data.slice(8))}<small>${MESI[Number(g.data.slice(5, 7)) - 1]}</small>` : 'Senza data'}</span>
        <span class="gt-cosa"><b>${esc(g.nome)}</b><small>Quota ${euro(soldi(g.quota))}</small></span>
        <span class="gt-quanti num">${quante(p.length)}</span>
        ${!p.length ? '<span></span>' : manca ? `<span class="pillola warn">${manca} da pagare</span>` : '<span class="pillola ok">Tutti pagati</span>'}
      </button>`;
    }).join('') : '<div class="vuoto">Nessuna gita. Premi «+ Gita».</div>'}</section></div>`;
  el.onclick = e => { const id = e.target.closest('[data-gita]')?.dataset.gita; if (id) { aperta = id; ctx.ridisegna(); } };
}

function scheda(el, ctx, azioni, g) {
  const p = iscritti(ctx, g.id), pagati = p.filter(x => x.metodo), preso = pagati.reduce((t, x) => t + soldi(x.quota), 0);
  azioni.innerHTML = '<button class="b" id="gtModifica" type="button">Modifica gita</button><button class="b b-pri" id="gtPiu" type="button">+ Partecipante</button>';
  $('#gtModifica').onclick = () => finestraGita(ctx, g);
  $('#gtPiu').onclick = () => finestraPersona(ctx, g, null);
  el.innerHTML = `<div class="griglia gt-pagina">
    <span><button type="button" class="link gt-indietro" id="gtIndietro">‹ Tutte le gite</button></span>
    <section class="carta gt-testa">
      <div><h2>${esc(g.nome)}</h2><span class="muto">${giornoDi(g.data)}${giornoVero(g.data) ? ' ' + g.data.slice(0, 4) : ''} · Quota ${euro(soldi(g.quota))}</span></div>
      <div class="gt-numeri num"><span><b>${p.length}</b>${p.length === 1 ? 'iscritto' : 'iscritti'}</span><span><b>${pagati.length}</b>${pagati.length === 1 ? 'ha pagato' : 'hanno pagato'}</span><span><b>${p.length - pagati.length}</b>da pagare</span><span><b>${euro(preso)}</b>incassati</span></div>
    </section>
    <section class="carta gt-lista"><h2>Partecipanti</h2>
    ${p.length ? p.map(x => `<button type="button" class="gt-riga gt-persona" data-p="${esc(x.id)}">
        <span class="gt-cosa"><b>${esc(nomeCompleto(x))}</b><small>${esc([x.telefono, x.info].filter(Boolean).join(' · ')) || '&nbsp;'}</small></span>
        <span class="gt-quanti">iscritto il ${dataIt(x.data).slice(0, 5)}</span>
        ${x.metodo ? `<span class="pillola ok">${esc(x.metodo)}</span>` : '<span class="pillola warn">Da pagare</span>'}
      </button>`).join('') : '<div class="vuoto">Nessun partecipante. Premi «+ Partecipante».</div>'}</section></div>`;
  $('#gtIndietro').onclick = () => { aperta = ''; ctx.ridisegna(); };
  el.onclick = e => { const x = ctx.db.gite.find(r => r.id === e.target.closest('[data-p]')?.dataset.p); if (x) finestraPersona(ctx, g, x); };
}

function finestraGita(ctx, g) {
  ctx.apriFinestra(`<form class="modulo" id="gtGitaMod" novalidate>
      <h2>${g ? 'Modifica gita' : 'Nuova gita'}</h2>
      <label class="campo">Nome della gita<input type="text" id="ggNome" maxlength="100" value="${esc(g?.nome || '')}"></label>
      <div class="due">
        <label class="campo">Giorno<input type="date" id="ggData" value="${esc(g?.data || '')}"></label>
        <label class="campo">Quota (€)<input type="text" inputmode="decimal" id="ggQuota" value="${cifra(g?.quota)}"></label>
      </div>
      <div class="err" id="ggErr" role="alert"></div>
      <div class="riga-bottoni"><span>${g ? '<button type="button" class="b b-peri" id="ggElimina">Elimina</button>' : ''}</span><button type="submit" class="b b-pri">Salva</button></div>
    </form>`, f => {
    const err = t => { $('#ggErr').textContent = t; };
    if (g) $('#ggElimina').onclick = () => {
      if (iscritti(ctx, g.id).length) return err('Questa gita ha dei partecipanti: toglili prima.');
      elimina('gite', g.id, ctx.utente.nome);
      aperta = ''; ctx.chiudiFinestra(); ctx.ridisegna(); ctx.avviso('Gita tolta.');
    };
    f.querySelector('form').onsubmit = e => {
      e.preventDefault();
      const nome = pulito($('#ggNome').value), data = $('#ggData').value, quota = Math.round(leggiImporto($('#ggQuota').value) * 100) / 100;
      if (!nome) return err('Scrivi il nome della gita.');
      if (!giornoVero(data)) return err('Scegli il giorno della gita.');
      if (!(quota > 0) || quota > 99999) return err('Scrivi la quota.');
      const r = { ...(g || { id: nuovoId('gita'), tipo: 'gita', gita: '', cognome: '', telefono: '', info: '', metodo: '', pagatoIl: '', eliminato: false }), nome, data, quota: String(quota) };
      salva('gite', r, ctx.utente.nome);
      aperta = r.id; ctx.chiudiFinestra(); ctx.ridisegna(); ctx.avviso(g ? 'Gita salvata.' : 'Gita aggiunta.');
    };
  });
}

function finestraPersona(ctx, g, p) {
  const quota = p?.metodo ? soldi(p.quota) : soldi(g.quota);
  let metodo = p?.metodo || '';
  ctx.apriFinestra(`<form class="modulo" id="gtMod" novalidate>
      <h2>${p ? esc(nomeCompleto(p)) : 'Nuovo partecipante'}</h2>
      <div class="voce-info">${esc(g.nome)} · ${giornoDi(g.data)}</div>
      <label class="campo">Data di registrazione<input type="date" id="gpData" value="${esc(p?.data || oggi())}"></label>
      <div class="due">
        <label class="campo">Nome<input type="text" id="gpNome" maxlength="60" value="${esc(p?.nome || '')}"></label>
        <label class="campo">Cognome<input type="text" id="gpCognome" maxlength="60" value="${esc(p?.cognome || '')}"></label>
      </div>
      <label class="campo">Telefono<input type="tel" inputmode="tel" id="gpTel" maxlength="30" value="${esc(p?.telefono || '')}"></label>
      <label class="campo">Altre informazioni<textarea id="gpInfo" rows="3" maxlength="1000">${esc(p?.info || '')}</textarea></label>
      <div class="campo">Pagamento della quota · ${euro(quota)}<div class="seg gt-paga" role="group" aria-label="Pagamento della quota">${['', ...METODI].map(m => `<button type="button" data-m="${m}" aria-pressed="${m === metodo}">${m || 'Da pagare'}</button>`).join('')}</div></div>
      <label class="campo" id="gpQuando" ${metodo ? '' : 'hidden'}>Pagato il<input type="date" id="gpPagato" value="${esc(p?.pagatoIl || oggi())}"></label>
      <div class="err" id="gpErr" role="alert"></div>
      <div class="riga-bottoni"><span>${p ? '<button type="button" class="b b-peri" id="gpElimina">Elimina</button>' : ''}</span><button type="submit" class="b b-pri">Salva</button></div>
    </form>`, f => {
    const err = t => { $('#gpErr').textContent = t; };
    f.querySelector('.gt-paga').onclick = e => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      metodo = b.dataset.m;
      f.querySelectorAll('[data-m]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      $('#gpQuando').hidden = !metodo;
    };
    if (p) $('#gpElimina').onclick = () => { elimina('gite', p.id, ctx.utente.nome); ctx.chiudiFinestra(); ctx.ridisegna(); ctx.avviso('Partecipante tolto.'); };
    f.querySelector('form').onsubmit = e => {
      e.preventDefault();
      const nome = pulito($('#gpNome').value), cognome = pulito($('#gpCognome').value), data = $('#gpData').value, pagatoIl = metodo ? $('#gpPagato').value : '';
      if (!nome || !cognome) return err('Scrivi nome e cognome.');
      if (!giornoVero(data)) return err('Scegli la data di registrazione.');
      if (metodo && !giornoVero(pagatoIl)) return err('Scegli il giorno del pagamento.');
      if (metodo && pagatoIl > oggi()) return err('Il giorno del pagamento non può essere dopo oggi.');
      if (metodo && !(quota > 0)) return err('Questa gita non ha una quota: scrivila in «Modifica gita».');
      salva('gite', { ...(p || { id: nuovoId('isc'), tipo: 'iscritto', gita: g.id, eliminato: false }), data, nome, cognome, telefono: pulito($('#gpTel').value), info: $('#gpInfo').value.trim(), metodo, pagatoIl, quota: metodo ? String(quota) : '' }, ctx.utente.nome);
      ctx.chiudiFinestra(); ctx.ridisegna(); ctx.avviso(p ? 'Salvato.' : 'Partecipante aggiunto.');
    };
  });
}

export default {
  id: 'gite', titolo: 'Gite',
  disegna(el, ctx, azioni) {
    const p = daAprire && ctx.db.gite.find(x => x.id === daAprire && x.tipo === 'iscritto' && !x.eliminato);
    if (p) aperta = p.gita;
    daAprire = '';
    const g = gite(ctx).find(x => x.id === aperta);
    if (g) scheda(el, ctx, azioni, g); else { aperta = ''; elenco(el, ctx, azioni); }
    if (g && p) finestraPersona(ctx, g, p);
  }
};
