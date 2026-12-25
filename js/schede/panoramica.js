import { saldiVeri } from './banca.js';
import { saldi, attivi, contabili, euro, esc, dataIt, MESI, valore, senzaDocumento, anticipiAperti, oggi, rendiconto, tondo, POS_TRANSITO } from '../modello.js';

export default {
  id: 'panoramica',
  titolo: 'Panoramica',
  disegna(el, ctx) {
    const { db, anno } = ctx;
    const annoInCorso = anno === new Date().getFullYear();
    const finoA = annoInCorso ? oggi() : `${anno}-12-31`;
    const s = saldiVeri(db, finoA), scritti = saldi(db, finoA);
    const diversi = db.conti.filter(c => c.tipo !== 'cassa' && Math.round((s[c.id] || 0) * 100) !== Math.round((scritti[c.id] || 0) * 100));
    const breve = c => c.id === POS_TRANSITO ? 'In arrivo in banca' : c.nome;
    const futuri = annoInCorso ? attivi(db).filter(m => m.data > finoA).length : 0;
    const totaleLiquidita = db.conti.reduce((t, c) => t + (s[c.id] || 0), 0);
    const delAnno = contabili(db).filter(m => m.data.startsWith(String(anno)));
    let ent = 0, usc = 0;
    const mesi = Array.from({ length: 12 }, () => ({ e: 0, u: 0 }));
    const cat = Object.fromEntries(db.categorie.map(c => [c.id, c]));
    for (const m of delAnno) {
      const c = cat[m.categoria];
      if (m.tipo === 'G' || !c || !c.voce) continue;
      const i = Number(m.data.slice(5, 7)) - 1;
      const lato = c.tipo || m.tipo, v = c.tipo && c.tipo !== m.tipo ? -m.importo : m.importo;
      if (lato === 'E') { ent += v; mesi[i].e += v; }
      if (lato === 'U') { usc += v; mesi[i].u += v; }
    }
    ent = Math.round(ent * 100) / 100; usc = Math.round(usc * 100) / 100;
    const max = Math.max(1, ...mesi.map(x => Math.max(x.e, x.u)));
    const senzaDoc = delAnno.filter(m => senzaDocumento(m, cat)).length;
    const aperti = anticipiAperti(db), daRimb = aperti.reduce((t, a) => t + Number(a.importo || 0), 0);
    const fuori = rendiconto(db, anno).senzaVoce.length;
    const ultimi = [...delAnno].sort((a, b) => b.data.localeCompare(a.data) || String(b.inseritoIl || '').localeCompare(String(a.inseritoIl || '')) || String(b.id).localeCompare(String(a.id))).slice(0, 8);
    const nomeConto = Object.fromEntries(db.conti.map(c => [c.id, c.nome]));

    el.innerHTML = `
    <div class="griglia" style="gap:16px">
      ${tondo({
        sx: ['Dove sono i soldi', db.conti.map(c => [breve(c), euro(s[c.id] || 0), `data-conto="${esc(c.id)}"`])],
        tot: [annoInCorso ? 'Soldi oggi' : 'Soldi', euro(totaleLiquidita), annoInCorso ? '' : `al 31/12/${anno}`],
        dx: ["Com'è andato l'anno", [['Entrate', euro(ent), '', 'pf-e'], ['Uscite', euro(usc), '', 'pf-u'], [ent - usc >= 0 ? 'Avanzo' : 'Disavanzo', euro(ent - usc), '', 'pf-a']]],
        sotto: [diversi.length ? `Senza le righe da sistemare in Banca: ${diversi.map(c => `${esc(breve(c))} ${euro(scritti[c.id] || 0)}`).join(' · ')}` : '', futuri ? `${futuri === 1 ? 'Escluso 1 movimento' : `Esclusi ${futuri} movimenti`} con data futura` : '']
      })}

      <div class="griglia g2">
        <div class="carta">
          <h2>Entrate e uscite per mese</h2>
          <div class="barre">${mesi.map((x, i) => `
            <div class="mese" title="${MESI[i]}: entrate ${euro(x.e)}, uscite ${euro(x.u)}">
              <div class="coppia"><div class="bar e" style="height:${Math.max(0, x.e) / max * 100}%"></div><div class="bar u" style="height:${Math.max(0, x.u) / max * 100}%"></div></div>
              <small>${MESI[i]}</small></div>`).join('')}
          </div>
          <div class="legenda"><span><i style="background:var(--in-bar)"></i>Entrate</span><span><i style="background:var(--out-bar)"></i>Uscite</span></div>
        </div>

        <div class="carta">
          <h2>Da sistemare</h2>
          <ul class="elenco">
            <li><button class="link" data-vai="senzaDoc">Uscite senza scontrino o fattura</button><span class="pillola ${senzaDoc ? 'warn' : ''}">${senzaDoc}</span></li>
            <li><button class="link" data-vai="senzaCat">Movimenti fuori dal bilancio</button><span class="pillola ${fuori ? 'warn' : ''}">${fuori}</span></li>
            <li><button class="link" data-vai="rimborsi">Spese da rimborsare ai soci (tutti gli anni)</button><span class="pillola ${aperti.length ? 'warn' : ''}">${aperti.length ? euro(daRimb) : 0}</span></li>
          </ul>
        </div>
      </div>

        <div class="carta">
          <h2>Ultimi movimenti</h2>
          <ul class="elenco">${ultimi.map(m => `<li><span><span class="muto num">${dataIt(m.data)}</span> · ${esc(m.descrizione)}<br><small class="muto">${esc(nomeConto[m.conto] || '')}</small></span><b class="num ${m.tipo === 'E' ? 'e' : m.tipo === 'U' ? 'u' : ''}">${m.tipo === 'G' ? '↔ ' + euro(m.importo) : euro(valore(m))}</b></li>`).join('') || '<li class="muto">Nessun movimento</li>'}</ul>
        </div>
    </div>`;

    el.onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.vai === 'rimborsi') ctx.vai('spese');
      else if (b.dataset.vai === 'senzaDoc') ctx.vai('spese', { senzaDoc: true });
      else if (b.dataset.vai) ctx.vai('prima-nota', { [b.dataset.vai]: true });
      if (b.dataset.conto) ctx.vai('prima-nota', { conto: b.dataset.conto });
    };
  }
};
