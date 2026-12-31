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

const nomi = p => elenco.pagine.filter(x => p.pagine.includes(x.id)).map(x => x.nome);

function disegna(el, ctx) {
  el.innerHTML = `<section class="carta vo-elenco"><header><h2>Chi può entrare</h2><button type="button" class="b b-pri" data-nuova>+ Volontario</button></header>
    ${elenco.persone.length ? `<ul>${elenco.persone.map((p, i) => `<li><button type="button" data-persona="${i}"><span><b>${esc(p.nome || 'Senza nome')}</b><small>${esc(p.email)}</small></span><span class="vo-pag">${p.entra ? nomi(p).map(n => `<i>${esc(n)}</i>`).join('') : '<i class="no">Non entra</i>'}</span></button></li>`).join('')}</ul>` : '<p class="muto">Per ora nessuno.</p>'}</section>`;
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
    <div class="riga-bottoni">${p ? '<button type="button" class="b b-peri" id="voTogli">Togli</button>' : '<span></span>'}<button type="submit" class="b b-pri">Salva</button></div></form>`, f => {
    const err = f.querySelector('#voErr'), bottoni = f.querySelectorAll('.riga-bottoni button');
    const manda = async (corpo, testo, detto) => {
      bottoni.forEach(b => { b.disabled = true; }); err.textContent = '';
      try {
        elenco = await chiedi({ azione: 'persona', prima: p ? p.email : '', ...corpo });
        annotaVolontari(testo);
        ctx.chiudiFinestra(); disegna(el, ctx); ctx.avviso(detto);
      } catch (e) { err.textContent = e.message; bottoni.forEach(b => { b.disabled = false; }); }
    };
    f.querySelector('#fVol').onsubmit = e => {
      e.preventDefault();
      const nome = f.querySelector('#voNome').value.trim(), email = f.querySelector('#voMail').value.trim().toLowerCase(), pagine = [...f.querySelectorAll('.vo-quali input:checked')].map(x => x.value);
      if (!nome) { err.textContent = 'Scrivi il nome.'; return; }
      if (!/^[^\s@,;<>"']+@[^\s@,;<>"']+\.[a-z]{2,}$/.test(email)) { err.textContent = 'Il Gmail non è scritto bene.'; return; }
      if (!pagine.length) { err.textContent = 'Scegli almeno una pagina.'; return; }
      manda({ nome, email, pagine }, `${nome} (${email}) può aprire: ${nomi({ pagine }).join(', ')}`, 'Salvato.');
    };
    const t = f.querySelector('#voTogli');
    if (t) t.onclick = () => {
      if (t.dataset.conferma !== '1') { t.dataset.conferma = '1'; t.classList.add('rosso'); t.textContent = 'Sì, togli'; err.textContent = `${v.nome || v.email} non potrà più entrare.`; return; }
      manda({ togli: true }, `${v.nome} (${v.email}) non può più entrare`, 'Tolto: non può più entrare.');
    };
  });
}
