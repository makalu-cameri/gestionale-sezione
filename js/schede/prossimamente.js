import { esc } from '../modello.js';

export function prossima(id, titolo, sintesi, punti) {
  return {
    id, titolo, prossima: true,
    disegna(el) {
      el.innerHTML = `<div class="prossima">
        <div class="spiega">Questa scheda arriva in una prossima versione.</div>
        <div class="carta"><h2>${esc(sintesi)}</h2>
          <ul>${punti.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
        </div></div>`;
    }
  };
}
