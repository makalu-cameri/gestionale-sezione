import { salva, salvaMolti, elimina, caricaFoto, leggiFoto } from '../dati.js';
import { esc, dataIt, nuovoId, oggi, MESI } from '../modello.js';

const ARGOMENTI = ['Gite', '80 anni', 'Sede', 'Palestra', 'Altro'];
const MESI_LUNGHI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const MAX_FOTO = 10, MAX_TESTO = 2200, MAX_HASHTAG = 30, LATO = 1920;
const CONTROLLI = {
  post: [
    ['foto', 'Le foto sono nostre o abbiamo il permesso di usarle.'],
    ['persone', 'Le persone che si riconoscono sono d\'accordo.'],
    ['minori', 'Se ci sono minori, hanno firmato entrambi i genitori.'],
    ['temi', 'Il post non parla di incidenti, politica, polemiche o temi ambientali discussi.']
  ],
  storia: [
    ['immagine', 'L\'immagine è nostra o abbiamo il permesso.'],
    ['consensi', 'Se si vedono persone sono d\'accordo; per i minori hanno firmato entrambi i genitori.']
  ]
};
const SULLE_FOTO = ['foto', 'persone', 'minori', 'immagine', 'consensi'];

let filtro = 'tutto', mese = null, annoMese = null;
window.addEventListener('hashchange', () => { if (location.hash !== '#/social') mese = null; });

const giornoVero = d => /^20\d{2}-\d{2}-\d{2}$/.test(d);
const utc = d => { const [a, m, g] = d.split('-').map(Number); return new Date(Date.UTC(a, m - 1, g)); };
const sposta = (d, n) => { const x = utc(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const mercoledi = d => sposta(d, -(((utc(d).getUTCDay() + 2) % 7 || 7) + 2));
const giornoEsteso = d => `${GIORNI[utc(d).getUTCDay()]} ${dataIt(d)}`;

const pezzi = s => String(s || '').split(/\s+/).filter(Boolean);
const leggiRiga = p => ({
  ...p,
  data: giornoVero(String(p.data || '')) ? p.data : '',
  ora: (/^\d{2}:\d{2}/.exec(p.ora || '') || [''])[0],
  tipo: p.tipo === 'storia' ? 'storia' : 'post',
  titolo: p.titolo || '', argomento: p.argomento || '', note: p.note || '', testo: p.testo || '',
  fb: !!p.fb, ig: !!p.ig, foto: pezzi(p.foto), controlli: pezzi(p.controlli),
  stato: ['pronto', 'uscito'].includes(p.stato) ? p.stato : ''
});
const righeVive = db => (db.social || []).filter(p => !p.eliminato).map(leggiRiga);
const daFare = p => !p.stato;
const passata = d => !!d && d < oggi();
const nomeDi = p => p.titolo || p.testo.trim().split('\n')[0] || 'Senza titolo';
const quantiHashtag = t => (t.match(/#[\p{L}\p{N}_]+/gu) || []).length;
const quantiCaratteri = t => [...t].length;
const conta = v => {
  const p = v.filter(x => x.tipo === 'post').length, s = v.length - p;
  return [p && `${p} post`, s && `${s} ${s === 1 ? 'storia' : 'storie'}`].filter(Boolean).join(', ') || 'niente';
};

function pillolaStato(p) {
  if (p.stato === 'uscito') return '<span class="pillola scl-uscito">Pubblicato</span>';
  if (p.stato === 'pronto') return '<span class="pillola ok">Pronto</span>';
  return passata(p.data) ? '<span class="pillola warn">Data passata</span>' : '<span class="pillola">Da riempire</span>';
}

function mancanze(v) {
  const m = [], storia = v.tipo === 'storia';
  if (!storia && !v.testo.trim()) m.push('Scrivi il testo.');
  if (!v.data || !v.ora) m.push('Scegli giorno e ora.');
  if (storia && passata(v.data)) m.push('Il giorno è già passato: scegline un altro.');
  if (!v.fb && !v.ig) m.push('Scegli almeno Facebook o Instagram.');
  if (storia && !v.foto.length) m.push('Aggiungi la foto della storia.');
  if (storia && v.foto.length > 1) m.push('Lascia una foto sola: una storia ne ha una.');
  if (!storia && v.ig) {
    if (!v.foto.length) m.push('Aggiungi una foto: su Instagram serve sempre.');
    if (quantiCaratteri(v.testo) > MAX_TESTO) m.push(`Accorcia il testo: su Instagram al massimo ${MAX_TESTO} caratteri.`);
    if (quantiHashtag(v.testo) > MAX_HASHTAG) m.push(`Togli qualche hashtag: su Instagram al massimo ${MAX_HASHTAG}.`);
  }
  if (CONTROLLI[v.tipo].some(([id]) => !v.controlli.includes(id))) m.push('Spunta tutti i controlli.');
  return m;
}

function riduci(file) {
  return new Promise((bene, male) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      try {
        const k = Math.min(1, LATO / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k));
        c.height = Math.max(1, Math.round(img.naturalHeight * k));
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(b => b ? bene(new File([b], 'foto.jpg', { type: 'image/jpeg' })) : male(new Error('foto non leggibile')), 'image/jpeg', 0.88);
      } catch (e) { male(e); } finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); male(new Error('foto non leggibile')); };
    img.src = url;
  });
}

function meseIniziale(righe, anno) {
  const adesso = Number(oggi().slice(5, 7)), del = righe.filter(p => p.data.startsWith(String(anno)));
  const meseDi = p => Number(p.data.slice(5, 7));
  if (oggi().startsWith(String(anno)) && del.some(p => meseDi(p) === adesso)) return adesso;
  const aperti = del.filter(daFare).map(meseDi);
  return aperti.length ? Math.min(...aperti) : adesso;
}
function vaiA(ctx, data) {
  if (!data) mese = 'senza';
  else if (data.startsWith(String(ctx.anno))) mese = Number(data.slice(5, 7));
}

function riga(p) {
  const sotto = [p.argomento, ...p.note.split('\n')].map(x => x.trim()).filter(Boolean).join(' · ');
  return `<button type="button" class="scl-riga" data-riga="${esc(p.id)}">
    <span class="scl-quando num">${p.data ? `${GIORNI[utc(p.data).getUTCDay()]} ${Number(p.data.slice(8))}` : 'Senza data'}${p.ora ? `<small>ore ${esc(p.ora)}</small>` : ''}</span>
    <span class="pillola scl-${p.tipo}">${p.tipo === 'storia' ? 'Storia' : 'Post'}</span>
    <span class="scl-cosa"><b>${esc(nomeDi(p))}</b>${sotto ? `<small>${esc(sotto)}</small>` : ''}</span>
    ${pillolaStato(p)}
  </button>`;
}

export default {
  id: 'social',
  titolo: 'Social',
  disegna(el, ctx, azioni) {
    const anno = String(ctx.anno), tutte = righeVive(ctx.db);
    const senza = tutte.filter(p => !p.data), delAnno = tutte.filter(p => p.data.startsWith(anno));
    if (mese === null || annoMese !== anno || (mese === 'senza' && !senza.length)) mese = meseIniziale(tutte, anno);
    annoMese = anno;

    azioni.innerHTML = '<button class="b" id="sclGita" type="button">+ Gita</button><button class="b b-pri" id="sclNuovo" type="button">+ Nuovo</button>';
    azioni.querySelector('#sclGita').onclick = () => apriGita(ctx);
    azioni.querySelector('#sclNuovo').onclick = () => apri(ctx, null);

    const filtra = v => filtro === 'tutto' ? v : v.filter(p => p.tipo === filtro);
    const delMese = n => filtra(delAnno.filter(p => Number(p.data.slice(5, 7)) === n));
    const bottone = (id, corto, lungo, v) => {
      const n = v.filter(daFare).length, testo = n ? `${n} da fare` : v.length ? 'a posto' : '–';
      return `<button type="button" class="${id === 'senza' ? 'scl-senzadata' : ''}" data-mese="${id}" aria-pressed="${mese === id}" aria-label="${lungo}: ${v.length ? testo : 'niente'}"><b>${corto}</b><small${n ? ' class="scl-aperti"' : ''}>${testo}</small></button>`;
    };
    const chiave = p => `${p.data} ${p.ora || '99'} ${p.inseritoIl || ''}`;
    const elenco = (mese === 'senza' ? filtra(senza) : delMese(mese)).sort((a, b) => chiave(a).localeCompare(chiave(b)));
    const altri = [...new Set(tutte.filter(p => p.data && !p.data.startsWith(anno)).map(p => p.data.slice(0, 4)))].sort();
    const vuoto = !tutte.length ? 'Non c\'è ancora niente. Premi «+ Gita» o «+ Nuovo» per cominciare.'
      : mese !== 'senza' && !delAnno.length && altri.length ? `Nel ${anno} non c'è niente. Ci sono post e storie nel ${altri.join(' e nel ')}: per vederli cambia anno in alto.`
      : filtro === 'post' ? 'Qui non ci sono post.' : filtro === 'storia' ? 'Qui non ci sono storie.' : 'Qui non c\'è niente.';

    el.innerHTML = `<div class="griglia scl-pagina">
      <div class="spiega">Qui prepari post e storie. Per ora non esce niente da solo: quando è pronto lo copi in Meta Business Suite.</div>
      <div class="filtri" role="group" aria-label="Cosa vedere">
        ${[['tutto', 'Tutto'], ['post', 'Post'], ['storia', 'Storie']].map(([id, n]) => `<button type="button" class="chip" data-f="${id}" aria-pressed="${filtro === id}">${n}</button>`).join('')}
      </div>
      <div class="scl-mesi" role="group" aria-label="Mesi del ${anno}">
        ${MESI.map((m, i) => bottone(i + 1, m, MESI_LUNGHI[i], delMese(i + 1))).join('')}
        ${senza.length ? bottone('senza', 'Senza data', 'Senza data', filtra(senza)) : ''}
      </div>
      <section class="carta scl-lista"><h2>${mese === 'senza' ? 'Senza data' : MESI_LUNGHI[mese - 1]}: ${conta(elenco)}</h2>
        ${elenco.length ? elenco.map(riga).join('') : `<div class="vuoto">${vuoto}</div>`}</section>
    </div>`;
    el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filtro = b.dataset.f; ctx.ridisegna(); document.querySelector(`#vista [data-f="${filtro}"]`)?.focus(); });
    el.querySelectorAll('[data-mese]').forEach(b => b.onclick = () => { mese = b.dataset.mese === 'senza' ? 'senza' : Number(b.dataset.mese); ctx.ridisegna(); document.querySelector(`#vista [data-mese="${mese}"]`)?.focus(); });
    el.querySelectorAll('[data-riga]').forEach(b => b.onclick = () => apri(ctx, ctx.db.social.find(p => p.id === b.dataset.riga)));
  }
};

function apriGita(ctx) {
  let aperturaMia = false, sociMia = false;
  ctx.apriFinestra(`
    <form class="modulo" id="sclGitaMod" novalidate>
      <h2>Nuova gita</h2>
      <label class="campo">Nome della gita<input type="text" id="sgNome" maxlength="100"></label>
      <div class="due">
        <label class="campo">Giorno<input type="date" id="sgDal"></label>
        <label class="campo">Ultimo giorno, se dura di più<input type="date" id="sgAl"></label>
      </div>
      <label class="campo">Quando aprono le iscrizioni<input type="date" id="sgApre"></label>
      <label class="campo">Dati della gita (facoltativo)<textarea id="sgDati" rows="4" maxlength="1500"></textarea></label>
      <label class="scl-spunta"><input type="checkbox" id="sgSoci"> Riservata ai soci</label>
      <div class="voce-info" id="sgTre" aria-live="polite"></div>
      <div class="err" id="sgErr" role="alert"></div>
      <div class="riga-bottoni"><span></span><button type="submit" class="b b-pri">Salva</button></div>
    </form>`, fin => {
    const $ = s => fin.querySelector(s);
    const leggi = () => ({ nome: $('#sgNome').value.trim(), dal: $('#sgDal').value, al: $('#sgAl').value, apre: $('#sgApre').value });
    const treRighe = ({ nome, dal, al, apre }) => [
      ['storia', `Iscrizioni aperte: ${nome}`, giornoVero(apre) ? apre : ''],
      ['storia', `Ultimi giorni: ${nome}`, mercoledi(dal)],
      ['post', `Com'è andata: ${nome}`, sposta(giornoVero(al) && al > dal ? al : dal, 2)]
    ];
    const mostra = () => {
      const v = leggi();
      $('#sgTre').innerHTML = giornoVero(v.dal)
        ? `Salvando si creano:<ul class="scl-tre">${treRighe({ ...v, nome: v.nome || '…' }).map(([t, n, d]) => `<li>${t === 'storia' ? 'Storia' : 'Post'} «${esc(n)}» · ${d ? giornoEsteso(d) : 'senza data'}</li>`).join('')}</ul>`
        : 'Scegli il giorno: qui vedi le due storie e il post che si creano.';
    };
    $('#sclGitaMod').oninput = e => {
      if (e.target.id === 'sgApre') aperturaMia = true;
      if (e.target.id === 'sgSoci') sociMia = true;
      const { dal, al } = leggi();
      if (e.target.id === 'sgDal' && !aperturaMia) $('#sgApre').value = giornoVero(dal) ? sposta(dal, -21) : '';
      if (!sociMia) $('#sgSoci').checked = giornoVero(dal) && giornoVero(al) && al > dal;
      mostra();
    };
    mostra();
    $('#sgNome').focus();

    $('#sclGitaMod').onsubmit = e => {
      e.preventDefault();
      const v = leggi(), storto = id => $(id).validity.badInput || ($(id).value && !giornoVero($(id).value));
      const [err, dove] = !v.nome ? ['Scrivi il nome della gita.', '#sgNome']
        : !giornoVero(v.dal) ? ['Scegli il giorno della gita.', '#sgDal']
        : storto('#sgAl') ? ['Controlla l\'ultimo giorno.', '#sgAl']
        : v.al && v.al < v.dal ? ['L\'ultimo giorno non può essere prima del primo.', '#sgAl']
        : storto('#sgApre') ? ['Controlla quando aprono le iscrizioni.', '#sgApre'] : [];
      if (err) { $('#sgErr').textContent = err; $(dove).focus(); return; }
      const chi = ctx.utente.nome, ora = new Date().toISOString(), gruppo = nuovoId('gita-');
      const note = [v.al > v.dal ? `Gita dal ${dataIt(v.dal)} al ${dataIt(v.al)}` : `Gita del ${dataIt(v.dal)}`, $('#sgDati').value.trim(), $('#sgSoci').checked ? 'Riservata ai soci' : ''].filter(Boolean).join('\n');
      const nuove = treRighe(v).map(([tipo, titolo, data], i) => ({
        id: `${gruppo}-${i + 1}`, data, ora: '', tipo, titolo, argomento: 'Gite', note, fb: true, ig: true, testo: '', foto: '', controlli: '', stato: '', gruppo,
        inseritoDa: chi, inseritoIl: ora, modificatoDa: '', modificatoIl: '', eliminato: false
      }));
      salvaMolti('social', nuove, chi, `Gita: ${v.nome}`, 'inserimento');
      const altri = [...new Set(nuove.filter(p => p.data && !p.data.startsWith(String(ctx.anno))).map(p => p.data.slice(0, 4)))].sort();
      const prima = nuove.find(p => p.data.startsWith(String(ctx.anno)));
      filtro = 'tutto';
      if (prima) vaiA(ctx, prima.data);
      ctx.chiudiFinestra();
      ctx.avviso(`Gita salvata: due storie e un post.${altri.length ? ` Per vedere quelli del ${altri.join(' e del ')} cambia anno in alto.` : ''}`);
      ctx.ridisegna();
    };
  });
}

function apri(ctx, p) {
  const r = leggiRiga(p || { fb: true, ig: true, argomento: 'Altro' });
  const nuovo = !p, sola = r.stato === 'uscito', pronto = r.stato === 'pronto', blocco = sola ? 'disabled' : '';
  let tipo = r.tipo, argomento = r.argomento, rete = r.ig || !r.fb ? 'ig' : 'fb', numero = 0, occupato = false;
  const foto = r.foto.map(doc => ({ k: String(++numero), doc, url: '', file: null, guasta: false }));
  const indirizzi = [];

  ctx.apriFinestra(`
    <form class="modulo scl-mod" id="sclMod" novalidate>
      <h2 id="sclTit"></h2>
      ${sola ? '<div class="voce-info">È già pubblicato: qui si può solo guardare.</div>' : pronto ? '<div class="voce-info">È pronto. Se cambi qualcosa torna da riempire.</div>' : ''}
      <div class="scl-corpo">
        <div class="scl-campi">
          <div class="campo">Cosa prepari<div class="seg" role="group" aria-label="Cosa prepari">${[['post', 'Post'], ['storia', 'Storia']].map(([id, n]) => `<button type="button" data-tipo="${id}" ${blocco}>${n}</button>`).join('')}</div></div>
          <label class="campo">Titolo breve (non esce sui social)<input type="text" id="sclTitolo" value="${esc(r.titolo)}" maxlength="140" ${blocco}></label>
          <div class="campo">Argomento<div class="seg scl-scelte" role="group" aria-label="Argomento">${ARGOMENTI.map(a => `<button type="button" data-arg="${a}" ${blocco}>${a}</button>`).join('')}</div></div>
          <div class="due">
            <label class="campo">Giorno<input type="date" id="sclData" value="${esc(r.data)}" ${blocco}></label>
            <label class="campo">Ora<input type="time" id="sclOra" class="scl-ora" value="${esc(r.ora)}" ${blocco}></label>
          </div>
          <div class="spiega warn" id="sclPassata" role="status" hidden></div>
          <div class="campo" role="group" aria-label="Dove esce">Dove esce<div class="scl-dove">
            <label><input type="checkbox" id="sclFb" ${r.fb ? 'checked' : ''} ${blocco}> Facebook</label>
            <label><input type="checkbox" id="sclIg" ${r.ig ? 'checked' : ''} ${blocco}> Instagram</label>
          </div></div>
          <label class="campo">Cosa ricordare<textarea id="sclNote" rows="3" maxlength="3000" ${blocco}></textarea></label>
          <label class="campo"><span id="sclTestoT"></span><textarea id="sclTesto" rows="6" maxlength="20000" aria-describedby="sclConta" ${blocco}></textarea></label>
          <small class="muto" id="sclConta"></small>
          <div class="campo">Foto<div id="sclFoto"></div>
            <div class="spiega warn" id="sclTroppe" role="status" hidden>Una storia ha una foto sola: esce la prima. Le altre restano qui finché non le togli tu.</div>
            ${sola ? '' : '<span><button type="button" class="b" id="sclScegli">Scegli le foto</button></span><input type="file" id="sclFile" accept="image/*" multiple hidden><small class="muto" id="sclQuante"></small>'}
            <input type="hidden" id="sclElenco"><div class="err" id="sclFotoErr" role="alert"></div></div>
          ${Object.entries(CONTROLLI).map(([t, voci]) => `<fieldset class="scl-controlli" data-controlli="${t}"><legend>Prima di segnare «Pronto»</legend>
            ${voci.map(([id, testo]) => `<label><input type="checkbox" data-con="${id}" ${r.controlli.includes(id) ? 'checked' : ''} ${blocco}> <span>${testo}</span></label>`).join('')}
            ${t === 'post' ? '<small class="muto">Se ne parla, manda prima il testo a comunicazione@cai.it, almeno 7 giorni lavorativi prima, e aspetta la risposta.</small>' : ''}
          </fieldset>`).join('')}
        </div>
        <div class="scl-lato">
          <div class="scl-reti" role="group" aria-label="Anteprima">Anteprima <button type="button" data-rete="fb">Facebook</button><button type="button" data-rete="ig">Instagram</button></div>
          <div id="sclAnte"></div>
        </div>
      </div>
      <div class="spiega warn" id="sclCambiato" role="status" hidden>Era pronto e hai cambiato qualcosa: se salvi torna da riempire.</div>
      <div class="err" id="sclErr" role="alert"></div>
      <div class="muto" id="sclAttesa" role="status"></div>
      <div class="riga-bottoni">
        <span>${nuovo || sola ? '' : '<button type="button" class="b b-peri" id="sclElimina">Elimina</button>'}</span>
        <span class="riga-bottoni">${sola ? '<button type="button" class="b" id="sclNonUscito">Non è uscito</button><button type="button" class="b" id="sclChiudi">Chiudi</button>'
          : `<button type="submit" class="b" id="sclSalva">Salva</button><button type="button" class="b b-pri" id="sclPronto">Pronto</button>${pronto ? '<button type="button" class="b b-pri" id="sclUscito">Segna come pubblicato</button>' : ''}`}</span>
      </div>
    </form>`, fin => {
    const $ = s => fin.querySelector(s), tutti = s => fin.querySelectorAll(s), modulo = $('#sclMod');
    $('#sclNote').value = r.note;
    $('#sclTesto').value = r.testo;
    const indirizzo = blob => { const u = URL.createObjectURL(blob); indirizzi.push(u); return u; };
    const chiusa = () => !fin.open || !modulo.isConnected;
    const pulisci = () => { if (!chiusa()) return; fin.removeEventListener('close', pulisci); indirizzi.forEach(u => URL.revokeObjectURL(u)); };
    fin.addEventListener('close', pulisci);

    const leggi = () => ({
      tipo, argomento, titolo: $('#sclTitolo').value.trim(), data: $('#sclData').value, ora: $('#sclOra').value,
      fb: $('#sclFb').checked, ig: $('#sclIg').checked, note: $('#sclNote').value.trim(), testo: $('#sclTesto').value,
      foto: foto.map(f => f.k), controlli: CONTROLLI[tipo].map(([id]) => id).filter(id => $(`[data-con="${id}"]`).checked)
    });
    const prima = JSON.stringify(leggi());
    const cambiato = () => JSON.stringify(leggi()) !== prima;

    const vista = (f, alt) => f.url && !f.guasta ? `<img src="${esc(f.url)}" alt="${alt}">` : `<div class="scl-buco">${f.guasta ? 'Questa foto non si apre' : 'Apro la foto…'}</div>`;
    const anteprima = v => {
      const storia = tipo === 'storia', chi = `<div class="scl-chi"><img src="${new URL('../../img/simbolo.png', import.meta.url).href}" alt=""><b>CAI Cameri</b></div>`;
      tutti('[data-rete]').forEach(b => { b.hidden = storia; if (b.dataset.rete === rete) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
      if (storia) {
        $('#sclAnte').innerHTML = `<div class="scl-storia-ante">${foto.length ? vista(foto[0], 'Foto della storia') : '<div class="scl-buco">Manca la foto</div>'}${chi}${v.testo.trim() ? `<div class="scl-testo">${esc(v.testo)}</div>` : ''}</div>
          <small class="muto">Sul social può essere un po' diversa.</small>`;
        return;
      }
      const testo = `<div class="scl-testo">${v.testo.trim() ? esc(v.testo) : '<span class="muto">Qui compare il testo.</span>'}</div>`;
      const immagine = foto.length ? `<div class="scl-img ${rete}">${vista(foto[0], 'Prima foto del post')}${foto.length > 1 ? `<span>1 di ${foto.length}</span>` : ''}</div>`
        : rete === 'ig' ? '<div class="scl-img ig"><div class="scl-buco">Manca la foto</div></div>' : '';
      $('#sclAnte').innerHTML = `${(rete === 'ig' ? v.ig : v.fb) ? '' : `<p class="muto scl-spento">Non hai scelto ${rete === 'ig' ? 'Instagram' : 'Facebook'}: qui non esce.</p>`}
        <div class="scl-post">${chi}${rete === 'ig' ? immagine + testo : testo + immagine}</div>
        <small class="muto">Sul social può essere un po' diverso.</small>`;
    };
    const massimo = () => tipo === 'storia' ? 1 : MAX_FOTO;
    const aggiorna = () => {
      const v = leggi(), storia = tipo === 'storia', limiti = v.ig && !storia, n = quantiCaratteri(v.testo), h = quantiHashtag(v.testo);
      $('#sclTit').textContent = nuovo ? (storia ? 'Nuova storia' : 'Nuovo post') : storia ? 'Storia' : 'Post';
      tutti('[data-tipo]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tipo === tipo)));
      tutti('[data-arg]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.arg === argomento)));
      tutti('[data-controlli]').forEach(f => { f.hidden = f.dataset.controlli !== tipo; });
      $('#sclTestoT').textContent = storia ? 'Testo (facoltativo)' : 'Testo';
      $('#sclConta').textContent = limiti ? `${n} caratteri su ${MAX_TESTO} · ${h} hashtag su ${MAX_HASHTAG} (limiti di Instagram)` : `${n} caratteri · ${h} hashtag`;
      $('#sclConta').classList.toggle('scl-troppo', limiti && (n > MAX_TESTO || h > MAX_HASHTAG));
      $('#sclTroppe').hidden = !storia || foto.length < 2 || sola;
      $('#sclPassata').hidden = sola || !giornoVero(v.data) || !passata(v.data);
      $('#sclPassata').textContent = storia ? 'Il giorno è già passato: per una storia scegline un altro.' : 'Il giorno è già passato: puoi pubblicarlo lo stesso, in ritardo.';
      if (!sola) {
        $('#sclScegli').textContent = storia ? 'Scegli la foto' : 'Scegli le foto';
        $('#sclScegli').disabled = occupato || foto.length >= massimo();
        $('#sclQuante').textContent = storia ? 'Una foto sola, meglio se in verticale.' : `Al massimo ${MAX_FOTO}.`;
      }
      if (pronto) { const c = cambiato(); $('#sclCambiato').hidden = !c; $('#sclPronto').hidden = !c; $('#sclUscito').hidden = c; }
      anteprima(v);
    };
    const disegnaFoto = () => {
      $('#sclElenco').value = foto.map(f => f.k).join(' ');
      $('#sclFoto').innerHTML = foto.length ? `<ol class="scl-foto">${foto.map((f, i) => `<li data-foto="${f.k}">${vista(f, `Foto ${i + 1}`)}${sola ? '' : `<span>
        <button type="button" data-sposta="-1" data-i="${i}" aria-label="Sposta prima la foto ${i + 1}" title="Sposta prima" ${i ? '' : 'disabled'}>←</button>
        <button type="button" data-sposta="1" data-i="${i}" aria-label="Sposta dopo la foto ${i + 1}" title="Sposta dopo" ${i < foto.length - 1 ? '' : 'disabled'}>→</button>
        <button type="button" data-togli data-i="${i}" aria-label="Togli la foto ${i + 1}" title="Togli">×</button></span>`}</li>`).join('')}</ol>` : '<span class="muto">Nessuna foto.</span>';
    };
    const rivedi = f => {
      const li = $(`[data-foto="${f.k}"]`);
      if (li) li.firstElementChild.outerHTML = vista(f, `Foto ${foto.indexOf(f) + 1}`);
      if (foto[0] === f) anteprima(leggi());
    };
    modulo.addEventListener('error', e => {
      const li = e.target.closest?.('[data-foto]'), f = li && foto.find(x => x.k === li.dataset.foto);
      if (f && !f.guasta) { f.guasta = true; rivedi(f); }
    }, true);
    foto.forEach(async f => {
      try { const b = await leggiFoto(f.doc); if (chiusa()) return; f.url = indirizzo(b); }
      catch { if (chiusa()) return; f.guasta = true; }
      rivedi(f);
    });

    const registra = (v, stato, messaggio) => {
      const chi = ctx.utente.nome, adesso = new Date().toISOString();
      const dopo = {
        gruppo: '', ...(p || {}), ...v, id: nuovo ? nuovoId('soc-') : p.id, foto: foto.map(f => f.doc).join(' '), controlli: v.controlli.join(' '), stato, eliminato: false,
        ...(nuovo ? { inseritoDa: chi, inseritoIl: adesso, modificatoDa: '', modificatoIl: '' } : { modificatoDa: chi, modificatoIl: adesso })
      };
      salva('social', dopo, chi, `${dopo.tipo === 'storia' ? 'Storia' : 'Post'}: ${nomeDi(dopo)}`);
      if (filtro !== 'tutto' && filtro !== dopo.tipo) filtro = 'tutto';
      vaiA(ctx, dopo.data);
      const altro = dopo.data && !dopo.data.startsWith(String(ctx.anno)) ? ` È nel ${dopo.data.slice(0, 4)}: per vederlo cambia anno in alto.` : '';
      ctx.chiudiFinestra(); ctx.avviso(messaggio + altro); ctx.ridisegna();
    };

    tutti('[data-rete]').forEach(b => b.onclick = () => { rete = b.dataset.rete; anteprima(leggi()); });
    disegnaFoto(); aggiorna();
    if (sola) {
      modulo.onsubmit = e => e.preventDefault();
      $('#sclChiudi').onclick = ctx.chiudiFinestra;
      $('#sclNonUscito').onclick = () => {
        const chi = ctx.utente.nome;
        salva('social', { ...p, stato: 'pronto', modificatoDa: chi, modificatoIl: new Date().toISOString() }, chi, `Non è uscito: ${nomeDi(r)}`);
        ctx.chiudiFinestra(); ctx.avviso('Segnato come non uscito: è di nuovo pronto.'); ctx.ridisegna();
      };
      return;
    }
    if (nuovo) $('#sclTitolo').focus();

    let fermati = [];
    const blocca = testo => {
      occupato = true;
      fermati = [...modulo.elements].filter(x => !x.disabled && x.tagName !== 'FIELDSET');
      fermati.forEach(x => { x.disabled = true; });
      $('#sclAttesa').textContent = testo;
    };
    const sblocca = () => {
      occupato = false;
      fermati.forEach(x => { x.disabled = false; });
      fermati = [];
      $('#sclAttesa').textContent = '';
    };

    modulo.oninput = aggiorna;
    modulo.onchange = aggiorna;
    tutti('[data-tipo]').forEach(b => b.onclick = () => { tipo = b.dataset.tipo; aggiorna(); });
    tutti('[data-arg]').forEach(b => b.onclick = () => { argomento = b.dataset.arg; aggiorna(); });
    $('#sclFoto').onclick = e => {
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      const i = Number(b.dataset.i);
      if ('togli' in b.dataset) {
        foto.splice(i, 1);
        disegnaFoto(); aggiorna();
        ($(`[data-togli][data-i="${Math.min(i, foto.length - 1)}"]`) || $('#sclScegli')).focus();
        return;
      }
      const verso = Number(b.dataset.sposta), j = i + verso;
      [foto[i], foto[j]] = [foto[j], foto[i]];
      disegnaFoto(); aggiorna();
      const stesso = $(`[data-sposta="${verso}"][data-i="${j}"]`);
      (stesso.disabled ? $(`[data-sposta="${-verso}"][data-i="${j}"]`) : stesso).focus();
    };
    $('#sclScegli').onclick = () => $('#sclFile').click();
    $('#sclFile').onchange = async e => {
      e.stopPropagation();
      const scelte = [...$('#sclFile').files], posto = massimo() - foto.length, messaggi = [];
      $('#sclFile').value = '';
      if (!scelte.length || occupato) return;
      if (scelte.length > posto) messaggi.push(tipo === 'storia' ? 'Una storia ha una foto sola: ho preso la prima.' : `Al massimo ${MAX_FOTO} foto: le altre non sono state aggiunte.`);
      blocca('Preparo le foto…');
      let buone = 0, illeggibili = 0;
      for (const s of scelte.slice(0, posto)) {
        try {
          const file = await riduci(s);
          if (chiusa()) return;
          foto.push({ k: String(++numero), doc: '', url: indirizzo(file), file, guasta: false });
          buone++;
        } catch { illeggibili++; }
        if (chiusa()) return;
      }
      sblocca();
      if (illeggibili) messaggi.push(`${illeggibili === 1 ? 'Una foto non si apre' : `${illeggibili} foto non si aprono`}: prova con un file JPG o PNG.`);
      const tolte = buone ? SULLE_FOTO.map(id => $(`[data-con="${id}"]`)).filter(c => c.checked) : [];
      tolte.forEach(c => { c.checked = false; });
      if (tolte.length) messaggi.push('Foto nuove: ricontrolla le spunte sulle foto qui sotto.');
      $('#sclFotoErr').textContent = messaggi.join(' ');
      disegnaFoto(); aggiorna();
    };

    const errore = html => { $('#sclErr').innerHTML = html; $('#sclErr').scrollIntoView({ block: 'nearest' }); };
    const controlla = v => {
      if ($('#sclData').validity.badInput || (v.data && !giornoVero(v.data))) { errore('Controlla il giorno.'); $('#sclData').focus(); return false; }
      if ($('#sclOra').validity.badInput) { errore('Controlla l\'ora.'); $('#sclOra').focus(); return false; }
      if (!v.titolo && !v.testo.trim()) { errore('Scrivi almeno un titolo o il testo.'); $('#sclTitolo').focus(); return false; }
      return true;
    };
    const conFoto = async (v, stato, messaggio) => {
      const nuove = foto.filter(f => !f.doc);
      $('#sclErr').textContent = '';
      if (nuove.length) {
        blocca('Carico le foto…');
        for (const f of nuove) {
          try { f.doc = await caricaFoto(f.file, `Social ${v.data || 'senza data'} ${v.titolo}`.trim(), v.data ? v.data.slice(0, 4) : String(ctx.anno)); }
          catch (e) {
            if (chiusa()) return;
            sblocca(); aggiorna();
            errore(`Foto non caricata, non ho salvato niente: ${esc(e.message)}`);
            return;
          }
          if (chiusa()) return;
        }
      }
      registra(v, stato, messaggio);
    };

    modulo.onsubmit = e => {
      e.preventDefault();
      const v = leggi();
      if (occupato || !controlla(v)) return;
      if (!nuovo && !cambiato()) { ctx.chiudiFinestra(); return; }
      conFoto(v, '', pronto ? 'Salvato: è tornato da riempire.' : 'Salvato.');
    };
    $('#sclPronto').onclick = () => {
      const v = leggi();
      if (occupato || !controlla(v)) return;
      const m = mancanze(v);
      if (m.length) { errore(`<b>Per segnarlo pronto manca ancora:</b><ul>${m.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`); return; }
      conFoto(v, 'pronto', passata(v.data) ? 'Pronto. Attenzione: il giorno è già passato.' : 'Pronto: ora puoi copiarlo in Meta Business Suite.');
    };
    if (pronto) $('#sclUscito').onclick = () => { if (!occupato) registra(leggi(), 'uscito', 'Segnato come pubblicato.'); };
    const del = $('#sclElimina');
    if (del) del.onclick = () => {
      if (del.dataset.conferma !== '1') { del.dataset.conferma = '1'; del.textContent = 'Conferma eliminazione'; return; }
      elimina('social', p.id, ctx.utente.nome, `${r.tipo === 'storia' ? 'Storia' : 'Post'}: ${nomeDi(r)}`);
      ctx.chiudiFinestra(); ctx.avviso(r.tipo === 'storia' ? 'Storia eliminata.' : 'Post eliminato.'); ctx.ridisegna();
    };
  });
}
