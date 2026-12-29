import { AREE, VOCI, rendiconto, saldi, valore, nomeVoce, euro, esc, contabili, mancantiAperti, POS_TRANSITO, nomeTransito } from '../modello.js';

export default {
  id: 'bilancio',
  titolo: 'Bilancio ETS',
  disegna(el, ctx, azioni) {
    const { db, anno } = ctx;
    const prec = anno - 1;
    const r = rendiconto(db, anno), p = rendiconto(db, prec);
    const v = (rr, cod) => rr.perVoce[cod] || 0;
    const attesa = {}, catE = Object.fromEntries(db.categorie.filter(c => c.tipo === 'E' && c.voce).map(c => [c.id, c.voce]));
    for (const x of mancantiAperti(db)) { const cod = catE[x.m.categoria], y = x.m.data.slice(0, 4); if (cod && (y === String(anno) || y === String(prec))) { attesa[cod] = attesa[cod] || { a: 0, p: 0 }; attesa[cod][y === String(anno) ? 'a' : 'p'] += x.resta; } }
    let negative = 0;
    const cifra = n => n < 0
      ? `<td class="v num warn-testo" title="Cifra negativa: rimborsi o storni registrati in questa voce superano gli importi">${euro(n)}</td>`
      : `<td class="v num">${euro(n)}</td>`;

    azioni.innerHTML = '<button class="b" type="button" id="stampa">Stampa o salva PDF</button>';
    azioni.querySelector('#stampa').onclick = () => window.print();

    let totUa = 0, totEa = 0, totUp = 0, totEp = 0;
    const blocchi = Object.keys(AREE).map(a => {
      const tab = (tipo) => {
        let ta = 0, tp = 0;
        const righe = VOCI[a][tipo].map((nome, i) => {
          const cod = `${a}.${tipo}.${i + 1}`, x = v(r, cod), y = v(p, cod);
          ta += x; tp += y;
          if (x < 0 || y < 0) negative++;
          return `<tr class="${x || y ? '' : 'zero'}"><td>${i + 1}) ${x ? `<a class="voce-link" href="#/prima-nota" data-voce="${cod}">${esc(nome)}</a>` : esc(nome)}</td>
            ${cifra(x)}${cifra(y)}</tr>${attesa[cod] ? `<tr class="no-stampa bil-attesa"><td>Da ricevere, non contati sopra</td><td class="v num">${attesa[cod].a ? euro(attesa[cod].a) : ''}</td><td class="v num">${attesa[cod].p ? euro(attesa[cod].p) : ''}</td></tr>` : ''}`;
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
    const transito = db.conti.some(c => c.id === POS_TRANSITO && c.tipo === 'cassa'), arrivo = s => transito ? Math.round((s[POS_TRANSITO] || 0) * 100) / 100 : 0, inCassa = s => somma(s, 'cassa') - arrivo(s);
    const senza = r.senzaVoce.length;
    const cbFine = somma(sFine, 'cassa') + somma(sFine, 'banca'), cbFineP = somma(sFineP, 'cassa') + somma(sFineP, 'banca');
    const esclusi = r.senzaVoce.reduce((t, m) => t + valore(m), 0);
    const avanzo = totEa - totUa, avanzoP = totEp - totUp;
    const inViaggio = Math.round((somma(sFine, 'altro') - somma(sFineP, 'altro')) * 100) / 100, atteso = cbFineP + avanzo + esclusi - inViaggio, scarto = Math.round((cbFine - atteso) * 100) / 100;
    const fuoriSchema = Object.keys(r.perVoce).filter(c => !nomeVoce(c) && r.perVoce[c]).length;
    const quadra = Math.abs(scarto) <= 0.01;
    const controllo = `<div class="spiega${quadra ? '' : ' warn'} no-stampa" style="margin:0 16px 12px">
      <b>${quadra ? 'I conti tornano.' : 'I conti non tornano.'}</b>
      Cassa e banca al 31/12/${prec} ${euro(cbFineP)} ${avanzo < 0 ? '− disavanzo' : '+ avanzo'} ${euro(Math.abs(avanzo))}${esclusi ? ` ${esclusi < 0 ? '−' : '+'} fuori dal bilancio ${euro(Math.abs(esclusi))}` : ''}${inViaggio ? ` ${inViaggio < 0 ? '+ arrivati dall\'anno prima' : '− non ancora in banca'} ${euro(Math.abs(inViaggio))}` : ''}
      = ${euro(atteso)}${quadra ? '' : `; cassa e banca al 31/12/${anno} ${euro(cbFine)}`}.
      ${quadra ? '' : `<br>Differenza: <b>${euro(scarto)}</b>. Possibili cause: ${fuoriSchema ? `${fuoriSchema === 1 ? '1 voce delle categorie non esiste' : `${fuoriSchema} voci delle categorie non esistono`} nello schema del Modello D; ` : ''}movimenti o giroconti su conti eliminati o mancanti;
        saldi iniziali dei conti (Amministrazione › Conti e casse) da ricontrollare.`}
    </div>`;

    const lista = contabili(db).filter(m => m.pagato), y = d => Number(d.slice(0, 4));
    const tot = l => euro(l.reduce((t, m) => t + m.importo, 0));
    const dopo = lista.filter(m => y(m.pagato) === anno && y(m.data) > anno), prima = lista.filter(m => y(m.data) === anno && y(m.pagato) < anno);
    const di = (l, t) => l.filter(m => m.tipo === t), frasi = [];
    if (di(dopo, 'E').length) frasi.push(`<b>${tot(di(dopo, 'E'))}</b> pagati nel ${anno} non erano ancora in banca al 31/12: contano nel ${anno + 1}.`);
    if (di(dopo, 'U').length) frasi.push(`<b>${tot(di(dopo, 'U'))}</b> di spese del ${anno} non erano ancora usciti dalla banca al 31/12: contano nel ${anno + 1}.`);
    if (di(prima, 'E').length) frasi.push(`<b>${tot(di(prima, 'E'))}</b> pagati nel ${prec} non erano ancora in banca al 31/12: contano qui.`);
    if (di(prima, 'U').length) frasi.push(`<b>${tot(di(prima, 'U'))}</b> di spese del ${prec} non erano ancora usciti dalla banca al 31/12: contano qui.`);
    const cavallo = frasi.length ? `<div class="spiega no-stampa" style="margin:0 16px 12px">${frasi.join('<br>')}</div>` : '';

    el.innerHTML = `<div class="bil">
      <div class="spiega warn no-stampa">Bozza calcolata dai movimenti. Le voci seguono lo schema del Modello D
        (rendiconto per cassa, DM 5 marzo 2020); l'abbinamento categoria → voce è un esempio da verificare con il commercialista
        e si cambia in Amministrazione › Categorie e voci di bilancio.</div>
      ${senza ? `<div class="spiega warn no-stampa">${senza === 1 ? `1 movimento del ${anno} non ha una categoria ed è escluso dal rendiconto.` : `${senza} movimenti del ${anno} non hanno una categoria e sono esclusi dal rendiconto.`}
        <button class="link" id="vediSenza">${senza === 1 ? 'Sistemalo' : 'Sistemali'} nei movimenti</button></div>` : ''}
      ${negative ? `<div class="spiega warn no-stampa">${negative === 1 ? 'Una voce ha' : `${negative} voci hanno`} una cifra negativa (in arancione): i rimborsi o gli storni registrati con quella categoria superano gli importi.
        Clicca la voce per controllare i movimenti.</div>` : ''}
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
          <tr class="tot"><td>Avanzo/<wbr>disavanzo d'esercizio prima di investimenti e disinvestimenti patrimoniali, e imposte</td><td class="v num">${euro(avanzo)}</td><td class="v num">${euro(avanzoP)}</td></tr>
          <tr><td>Imposte</td><td class="v num muto">–</td><td class="v num muto">–</td></tr>
          <tr><td>Investimenti/<wbr>disinvestimenti patrimoniali e finanziamenti</td><td class="v num muto">–</td><td class="v num muto">–</td></tr>
          <tr class="tot"><td>Avanzo/<wbr>disavanzo complessivo</td><td class="v num">${euro(avanzo)}</td><td class="v num">${euro(avanzoP)}</td></tr>
          <tr class="tot"><td>Cassa e banca al 31/12</td><td class="v num">${euro(cbFine)}</td><td class="v num">${euro(cbFineP)}</td></tr>
          <tr><td style="padding-left:24px">Cassa</td><td class="v num">${euro(inCassa(sFine))}</td><td class="v num">${euro(inCassa(sFineP))}</td></tr>
          <tr><td style="padding-left:24px">Depositi bancari e postali</td><td class="v num">${euro(somma(sFine, 'banca'))}</td><td class="v num">${euro(somma(sFineP, 'banca'))}</td></tr>
          ${arrivo(sFine) || arrivo(sFineP) ? `<tr><td style="padding-left:24px">${esc(nomeTransito(db))}</td><td class="v num">${euro(arrivo(sFine))}</td><td class="v num">${euro(arrivo(sFineP))}</td></tr>` : ''}
          <tr><td>Costi e proventi figurativi</td><td class="v num muto">–</td><td class="v num muto">–</td></tr>
        </table>
        <p class="muto no-stampa" style="padding:10px 16px 12px;font-size:13px">Imposte, investimenti, disinvestimenti, finanziamenti e costi/proventi figurativi non sono ancora gestiti: per ora valgono zero,
          quindi l'avanzo/disavanzo complessivo coincide con quello della gestione. Li aggiungeremo quando avremo i vostri bilanci passati come riferimento.</p>
        ${cavallo}${controllo}
      </section>
    </div>`;

    el.onclick = e => {
      const b = e.target.closest('[data-voce]');
      if (b) { e.preventDefault(); ctx.vai('prima-nota', { voce: b.dataset.voce }); }
      if (e.target.id === 'vediSenza') ctx.vai('prima-nota', { senzaCat: true });
    };
  }
};
