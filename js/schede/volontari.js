import { chiedi } from '../condivise.js';
import { annotaVolontari } from '../dati.js';
import { esc } from '../modello.js';

let elenco = null;

export default function volontari(el, ctx) {
  if (elenco) disegna(el, ctx); else el.innerHTML = '<p class="muto">Un momento…</p>';
  chiedi({ azione: 'persone' }).then(r => { elenco = r; if (el.isConnected && !document.querySelector('#finestra').open) disegna(el, ctx); }, e => {
    if (!el.isConnected) return;
    el.innerHTML = `<div class="spiega warn">L'elenco non si apre: ${esc(e.message)}</div><button type="button" class="b" style="margin-top:12px">Riprova</button>`;
    el.querySelector('button').onclick = () => volontari(el, ctx);
  });
}

const giorno = d => /^\d{4}-\d\d-\d\d$/.test(d) ? ([8, 11].includes(+d.slice(8)) ? 'l\'' : 'il ') + new Date(d + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long' }) : '';
const stato = p => {
  const a = p.entra && giorno(p.accettatoIl), i = p.entra && giorno(p.invitatoIl);
  return a ? `<small class="vo-stato si">Ha accettato ${a}</small>` : i ? `<small class="vo-stato">Invitato ${i}</small>` : '';
};
const nomi = p => elenco.pagine.filter(x => p.pagine.includes(x.id)).map(x => x.nome);

function disegna(el, ctx) {
  el.innerHTML = `<section class="carta vo-elenco"><header><h2>Chi può entrare</h2><button type="button" class="b b-pri" data-nuova>+ Volontario</button></header>
    ${elenco.persone.length ? `<ul>${elenco.persone.map((p, i) => `<li><button type="button" data-persona="${i}"><span><b>${esc(p.nome || 'Senza nome')}</b><small>${esc(p.email)}</small>${stato(p)}</span><span class="vo-pag">${p.entra ? nomi(p).map(n => `<i>${esc(n)}</i>`).join('') : '<i class="no">Non entra</i>'}</span></button></li>`).join('')}</ul>` : '<p class="muto">Per ora nessuno.</p>'}</section>`;
  el.onchange = null;
  el.onclick = e => {
    const b = e.target.closest('[data-persona],[data-nuova]');
    if (b) apri(el, ctx, b.dataset.persona === undefined ? null : elenco.persone[b.dataset.persona]);
  };
}

function apri(el, ctx, p) {
  const v = p || { nome: '', email: '', pagine: [] };
  ctx.apriFinestra(`<form class="modulo" id="fVol" novalidate><h2>${p ? 'Modifica volontario' : 'Nuovo volontario'}</h2>
    <label class="campo">Nome<input type="text" id="voNome" maxlength="60" autocomplete="off" value="${esc(v.nome)}"></label>
    <label class="campo">Gmail<input type="text" inputmode="email" id="voMail" maxlength="120" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(v.email)}"></label>
    <fieldset class="vo-quali"><legend>Cosa può aprire</legend>${elenco.pagine.map(x => `<label class="${x.pronta ? '' : 'spenta'}"><input type="checkbox" value="${esc(x.id)}" ${x.pronta ? '' : 'disabled'} ${x.pronta && v.pagine.includes(x.id) ? 'checked' : ''}><span>${esc(x.nome)}${x.pronta ? '' : ' <small>non ancora pronta</small>'}</span></label>`).join('')}</fieldset>
    <div class="err" id="voErr" role="alert"></div>
    <div class="riga-bottoni">${p ? '<button type="button" class="b b-peri" id="voTogli">Togli</button>' : '<span></span>'}<button type="submit" class="b b-pri">${p ? 'Salva' : 'Avanti'}</button></div></form>${p ? '' : `
    <div class="modulo vo-invito" id="voInvito" hidden><h2>Mando l'invito?</h2>
      <div class="vo-a"><small>La mail parte per</small><b id="viMail"></b><span id="viChi"></span></div>
      <p class="muto">Controlla che l'indirizzo sia giusto. La mail parte da cameri@cai.it.</p>
      <div class="err" id="viErr" role="alert"></div>
      <div class="riga-bottoni"><button type="button" class="b" id="viIndietro">Torna indietro</button><button type="button" class="b b-pri" id="viManda">Manda l'invito</button></div></div>`}`, f => {
    const err = f.querySelector('#voErr'), bottoni = f.querySelectorAll('.riga-bottoni button'), mod = f.querySelector('#fVol'), inv = f.querySelector('#voInvito');
    const manda = async (corpo, testo, detto, qui = err) => {
      bottoni.forEach(b => { b.disabled = true; }); qui.textContent = '';
      try {
        const { mail, ...r } = await chiedi({ azione: 'persona', prima: p ? p.email : '', ...corpo });
        elenco = r;
        const m = mail === 'mandata', dico = x => typeof x === 'function' ? x(m) : x;
        annotaVolontari(dico(testo));
        ctx.chiudiFinestra(); disegna(el, ctx); ctx.avviso(dico(detto));
      } catch (e) { qui.textContent = e.message; bottoni.forEach(b => { b.disabled = false; }); }
    };
    if (inv) {
      const indietro = () => { inv.hidden = true; mod.hidden = false; }, torna = () => { if (!inv.hidden && !inv.querySelector('#viManda').disabled) indietro(); };
      inv.querySelector('#viIndietro').onclick = indietro;
      f.querySelector('.x-chiudi')?.addEventListener('click', torna);
      const via = new AbortController();
      f.addEventListener('cancel', torna, { capture: true, signal: via.signal });
      f.addEventListener('close', () => via.abort(), { once: true });
    }
    f.querySelector('#fVol').onsubmit = e => {
      e.preventDefault();
      const nome = f.querySelector('#voNome').value.trim(), email = f.querySelector('#voMail').value.trim().toLowerCase(), pagine = [...f.querySelectorAll('.vo-quali input:checked')].map(x => x.value);
      if (!nome) { err.textContent = 'Scrivi il nome.'; return; }
      if (!/^[^\s@,;<>"']+@[^\s@,;<>"']+\.[a-z]{2,}$/.test(email)) { err.textContent = 'Il Gmail non è scritto bene.'; return; }
      if (!pagine.length) { err.textContent = 'Scegli almeno una pagina.'; return; }
      const chi = `${nome} (${email})`, quali = nomi({ pagine }).join(', ');
      if (p) { manda({ nome, email, pagine }, `${chi} può aprire: ${quali}`, 'Salvato.'); return; }
      err.textContent = ''; inv.querySelector('#viErr').textContent = '';
      inv.querySelector('#viMail').textContent = email; inv.querySelector('#viChi').textContent = `${nome} · ${quali}`;
      mod.hidden = true; inv.hidden = false;
      inv.querySelector('#viManda').onclick = () => manda({ nome, email, pagine, invita: true }, m => `${chi} ${m ? 'invitato a' : 'può aprire'}: ${quali}`, m => m ? 'Invito mandato.' : 'Salvato, ma la mail non è partita.', inv.querySelector('#viErr'));
    };
    const t = f.querySelector('#voTogli');
    if (t) t.onclick = () => {
      if (t.dataset.conferma !== '1') { t.dataset.conferma = '1'; t.classList.add('rosso'); t.textContent = 'Sì, togli'; err.textContent = `${v.nome || v.email} non potrà più entrare.`; return; }
      manda({ togli: true }, `${v.nome} (${v.email}) non può più entrare`, 'Tolto: non può più entrare.');
    };
  });
}
