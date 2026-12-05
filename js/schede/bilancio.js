import { AREE, VOCI, rendiconto, saldi, euro, esc } from '../modello.js';

export default {
  id: 'bilancio',
  titolo: 'Bilancio ETS',
  disegna(el, ctx, azioni) {
    const { db, anno } = ctx;
    const prec = anno - 1;
    const r = rendiconto(db, anno), p = rendiconto(db, prec);
    const v = (rr, cod) => rr.perVoce[cod] || 0;

    azioni.innerHTML = '<button class="b" type="button" id="stampa">Stampa o salva PDF</button>';
    azioni.querySelector('#stampa').onclick = () => window.print();

    let totUa = 0, totEa = 0, totUp = 0, totEp = 0;
    const blocchi = Object.keys(AREE).map(a => {
      const tab = (tipo) => {
        let ta = 0, tp = 0;
        const righe = VOCI[a][tipo].map((nome, i) => {
          const cod = `${a}.${tipo}.${i + 1}`, x = v(r, cod), y = v(p, cod);
          ta += x; tp += y;
          return `<tr class="${x || y ? '' : 'zero'}"><td>${i + 1}) ${x ? `<a class="voce-link" href="#/prima-nota" data-voce="${cod}">${esc(nome)}</a>` : esc(nome)}</td>
            <td class="v num">${euro(x)}</td><td class="v num">${euro(y)}</td></tr>`;
        }).join('');
        return { html: righe, ta, tp };
      };
      const u = tab('U'), e = tab('E');
      totUa += u.ta; totEa += e.ta; totUp += u.tp; totEp += e.tp;
      const testa = t => `<tr><th>${t}</th><th>${anno}</th><th>${prec}</th></tr>`;
      return `<section class="bil-area">
        <h2>${a}) ${esc(AREE[a])}</h2>
        <div class="bil-col">
          <div><table>${testa('Uscite')}${u.html}<tr class="tot"><td>Totale</td><td class="v num">${euro(u.ta)}</td><td class="v num">${euro(u.tp)}</td></tr></table></div>
          <div><table>${testa('Entrate')}${e.html}<tr class="tot"><td>Totale</td><td class="v num">${euro(e.ta)}</td><td class="v num">${euro(e.tp)}</td></tr></table></div>
        </div>
        <div class="bil-esito"><span>Avanzo/disavanzo ${esc(AREE[a].toLowerCase())}</span><span class="num">${euro(e.ta - u.ta)} <span class="muto" style="font-weight:400">· ${prec}: ${euro(e.tp - u.tp)}</span></span></div>
      </section>`;
    }).join('');

    const sFine = saldi(db, `${anno}-12-31`), sFineP = saldi(db, `${prec}-12-31`);
    const somma = (s, tipo) => db.conti.filter(c => c.tipo === tipo).reduce((t, c) => t + (s[c.id] || 0), 0);
    const senza = r.senzaVoce.length;

    el.innerHTML = `<div class="bil">
      <div class="spiega warn no-stampa">Bozza calcolata dai movimenti. Le voci seguono lo schema del Modello D
        (rendiconto per cassa, DM 5 marzo 2020); l'abbinamento categoria → voce è un esempio da verificare con il commercialista
        e si cambia in Amministrazione › Categorie.</div>
      ${senza ? `<div class="spiega warn no-stampa">${senza} movimenti del ${anno} non hanno una categoria e sono esclusi dal rendiconto.
        <button class="link" id="vediSenza">Sistemali nei movimenti</button></div>` : ''}
      <div class="carta" style="padding:12px 16px">
        <b>${esc(db.impostazioni.nomeSezione || 'Sezione')}</b> · Rendiconto per cassa dell'esercizio ${anno}
      </div>
      ${blocchi}
      <section class="bil-area bil-sintesi">
        <h2>Sintesi</h2>
        <table>
          <tr><th>Voce</th><th>${anno}</th><th>${prec}</th></tr>
          <tr><td>Totale uscite della gestione</td><td class="v num">${euro(totUa)}</td><td class="v num">${euro(totUp)}</td></tr>
          <tr><td>Totale entrate della gestione</td><td class="v num">${euro(totEa)}</td><td class="v num">${euro(totEp)}</td></tr>
          <tr class="tot"><td>Avanzo/disavanzo d'esercizio prima di investimenti e disinvestimenti patrimoniali, e imposte</td><td class="v num">${euro(totEa - totUa)}</td><td class="v num">${euro(totEp - totUp)}</td></tr>
          <tr><td>Imposte</td><td class="v num muto">–</td><td class="v num muto">–</td></tr>
          <tr><td>Investimenti/disinvestimenti patrimoniali e finanziamenti</td><td class="v num muto">–</td><td class="v num muto">–</td></tr>
          <tr class="tot"><td>Cassa e banca al 31/12</td><td class="v num">${euro(somma(sFine, 'cassa') + somma(sFine, 'banca'))}</td><td class="v num">${euro(somma(sFineP, 'cassa') + somma(sFineP, 'banca'))}</td></tr>
          <tr><td style="padding-left:24px">Cassa</td><td class="v num">${euro(somma(sFine, 'cassa'))}</td><td class="v num">${euro(somma(sFineP, 'cassa'))}</td></tr>
          <tr><td style="padding-left:24px">Depositi bancari e postali</td><td class="v num">${euro(somma(sFine, 'banca'))}</td><td class="v num">${euro(somma(sFineP, 'banca'))}</td></tr>
        </table>
        <p class="muto no-stampa" style="padding:0 16px 12px;font-size:13px">Imposte, investimenti e costi/proventi figurativi saranno gestiti quando avremo i vostri bilanci passati come riferimento.</p>
      </section>
    </div>`;

    el.onclick = e => {
      const b = e.target.closest('[data-voce]');
      if (b) { e.preventDefault(); ctx.vai('prima-nota', { voce: b.dataset.voce }); }
      if (e.target.id === 'vediSenza') ctx.vai('prima-nota', { senzaCat: true });
    };
  }
};
