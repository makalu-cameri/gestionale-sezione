import { leggiDocumento } from './dati.js';
import { esc } from './modello.js';

let indirizzo = '', giro = 0;

function finestra() {
  let d = document.getElementById('visore');
  if (!d) {
    d = document.createElement('dialog');
    d.id = 'visore';
    d.className = 'visore';
    d.addEventListener('close', () => { giro++; if (indirizzo) URL.revokeObjectURL(indirizzo); indirizzo = ''; d.innerHTML = ''; });
    document.body.append(d);
  }
  return d;
}

function apri(titolo, corpo, stampa) {
  const d = finestra();
  d.innerHTML = `<div class="vs-testa"><b>${esc(titolo)}</b><span class="vs-bottoni">${stampa ? '<button type="button" class="b" id="vsStampa">Stampa</button>' : ''}<button type="button" class="b b-pri" id="vsChiudi">Chiudi</button></span></div><div class="vs-corpo">${corpo}</div>`;
  d.querySelector('#vsChiudi').onclick = () => d.close();
  if (!d.open) { if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', ''); }
  return d;
}

function mostraFile(d, src, tipo, titolo) {
  d.querySelector('.vs-corpo').innerHTML = /^image\//.test(tipo)
    ? `<div class="vs-foto"><img src="${esc(src)}" alt="${esc(titolo)}"></div>`
    : `<iframe src="${esc(src)}" title="${esc(titolo)}"></iframe>`;
}

export async function apriDocumento(id, titolo = 'Documento') {
  const d = apri(titolo, '<p class="vs-attesa">Apro il documento…</p>');
  const mio = ++giro;
  try {
    const blob = await leggiDocumento(id);
    if (mio !== giro) return;
    indirizzo = URL.createObjectURL(blob);
    mostraFile(d, indirizzo, blob.type, titolo);
  } catch (e) {
    if (mio !== giro) return;
    d.querySelector('.vs-corpo').innerHTML = `<p class="vs-attesa err">Non riesco ad aprire il documento: ${esc(e.message)}</p>`;
  }
}

export function apriIndirizzo(src, titolo = 'Documento', tipo = 'application/pdf') {
  giro++;
  mostraFile(apri(titolo, ''), src, tipo, titolo);
}

export function apriStampa(titolo, html) {
  giro++;
  const d = apri(titolo, `<iframe class="vs-bianco" title="${esc(titolo)}"></iframe>`, true);
  const f = d.querySelector('iframe');
  f.srcdoc = html;
  d.querySelector('#vsStampa').onclick = () => { f.contentWindow.focus(); f.contentWindow.print(); };
}

export async function apriPagina(titolo, attesa, pronta) {
  const d = apri(titolo, '<p class="vs-attesa">Apro il documento…</p>'), mio = ++giro, corpo = d.querySelector('.vs-corpo');
  try {
    const html = await attesa;
    if (mio !== giro) return;
    corpo.innerHTML = `<iframe class="vs-bianco" title="${esc(titolo)}"></iframe>`;
    const f = corpo.querySelector('iframe');
    f.onload = () => pronta(f, () => d.close());
    f.srcdoc = html;
  } catch (e) {
    if (mio !== giro) return;
    corpo.innerHTML = `<p class="vs-attesa err">Non riesco ad aprire il documento: ${esc(e.message)}</p>`;
  }
}

document.addEventListener('click', e => {
  const a = e.target.closest('[data-allegato],[data-indirizzo]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  e.stopPropagation();
  if (a.dataset.allegato) apriDocumento(a.dataset.allegato, a.dataset.titolo);
  else apriIndirizzo(a.dataset.indirizzo, a.dataset.titolo, a.dataset.tipo);
}, true);
