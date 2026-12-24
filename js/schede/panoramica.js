import { saldiVeri } from './banca.js';
import { saldi, attivi, contabili, euro, esc, dataIt, MESI, valore, senzaDocumento, anticipiAperti, oggi, rendiconto } from '../modello.js';

export default {
  id: 'panoramica',
  titolo: 'Panoramica',
  disegna(el, ctx) {
    const { db, anno } = ctx;
    const annoInCorso = anno === new Date().getFullYear();
    const finoA = annoInCorso ? oggi() : `${anno}-12-31`;
    const s = saldiVeri(db, finoA), scritti = saldi(db, finoA);
    const daSistemare = id => { if ((db.conti.find(c => c.id === id) || {}).tipo === 'cassa') return ''; const d = Math.round((s[id] || 0) * 100) - Math.round((scritti[id] || 0) * 100); return d ? `<br><small class="muto">senza le righe da sistemare in Banca: ${euro(scritti[id] || 0)}</small>` : ''; };
    const futuri = annoInCorso ? attivi(db).filter(m => m.data > finoA).length : 0;
    const totaleLiquidita = db.conti.reduce((t, c) => t + (s[c.id] || 0), 0);
    const delAnno = contabili(db).filter(m => m.data.startsWith(String(anno)));
    let ent = 0, usc = 0;
    const mesi = Array.from({ length: 12 }, () => ({ e: 0, u: 0 }));
    const perCat = {};
    const cat = Object.fromEntries(db.categorie.map(c => [c.id, c]));
    for (const m of delAnno) {
      const c = cat[m.categoria];
      if (m.tipo === 'G' || !c || !c.voce) continue;
      const i = Number(m.data.slice(5, 7)) - 1;
      const lato = c.tipo || m.tipo, v = c.tipo && c.tipo !== m.tipo ? -m.importo : m.importo;
      if (lato === 'E') { ent += v; mesi[i].e += v; }
      if (lato === 'U') { usc += v; mesi[i].u += v; perCat[m.categoria] = (perCat[m.categoria] || 0) + v; }
    }
    ent = Math.round(ent * 100) / 100; usc = Math.round(usc * 100) / 100;
    const max = Math.max(1, ...mesi.map(x => Math.max(x.e, x.u)));
    const senzaDoc = delAnno.filter(m => senzaDocumento(m, cat)).length;
    const aperti = anticipiAperti(db), daRimb = aperti.reduce((t, a) => t + Number(a.importo || 0), 0);
    const fuori = rendiconto(db, anno).senzaVoce.length;
    const nomeCat = Object.fromEntries(db.categorie.map(c => [c.id, c.nome]));
    const topUscite = Object.entries(perCat).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const ultimi = [...delAnno].sort((a, b) => b.data.localeCompare(a.data) || String(b.inseritoIl || '').localeCompare(String(a.inseritoIl || '')) || String(b.id).localeCompare(String(a.id))).slice(0, 8);
    const nomeConto = Object.fromEntries(db.conti.map(c => [c.id, c.nome]));

    el.innerHTML = `
    <div class="griglia" style="gap:16px">
      <div class="griglia g4">
        <div class="carta cifra"><span class="et">Liquidità ${annoInCorso ? 'oggi' : 'al 31/12/' + anno}</span><span class="val num">${euro(totaleLiquidita)}</span><span class="nota">${db.conti.length} conti e casse${futuri ? ` · ${futuri === 1 ? 'escluso 1 movimento' : `esclusi ${futuri} movimenti`} con data futura` : ''}</span></div>
        <div class="carta cifra"><span class="et">Entrate ${anno}</span><span class="val num e">${euro(ent)}</span></div>
        <div class="carta cifra"><span class="et">Uscite ${anno}</span><span class="val num u">${euro(usc)}</span></div>
        <div class="carta cifra"><span class="et">${ent - usc >= 0 ? 'Avanzo' : 'Disavanzo'} ${anno}</span><span class="val num">${euro(ent - usc)}</span><span class="nota">entrate meno uscite, come nel Bilancio ETS</span></div>
      </div>

      <div class="griglia g2">
        <div class="carta">
          <h2>Entrate e uscite per mese</h2>
          <div class="barre">${mesi.map((x, i) => `
            <div class="mese" title="${MESI[i]}: entrate ${euro(x.e)}, uscite ${euro(x.u)}">
              <div class="coppia"><div class="bar e" style="height:${Math.max(0, x.e) / max * 100}%"></div><div class="bar u" style="height:${Math.max(0, x.u) / max * 100}%"></div></div>
              <small>${MESI[i]}</small></div>`).join('')}
          </div>
          <div class="legenda"><span><i style="background:var(--in)"></i>Entrate</span><span><i style="background:var(--out-bar)"></i>Uscite</span></div>
        </div>

        <div class="carta">
          <h2>Da sistemare</h2>
          <ul class="elenco">
            <li><button class="link" data-vai="senzaDoc">Uscite senza scontrino o fattura</button><span class="pillola ${senzaDoc ? 'warn' : ''}">${senzaDoc}</span></li>
            <li><button class="link" data-vai="senzaCat">Movimenti fuori dal bilancio</button><span class="pillola ${fuori ? 'warn' : ''}">${fuori}</span></li>
            <li><button class="link" data-vai="rimborsi">Spese da rimborsare ai soci (tutti gli anni)</button><span class="pillola ${aperti.length ? 'warn' : ''}">${aperti.length ? euro(daRimb) : 0}</span></li>
          </ul>
          <h2 style="margin-top:16px">Saldi per conto</h2>
          <ul class="elenco">${db.conti.map(c => { const n = daSistemare(c.id), b = `<button class="link" data-conto="${esc(c.id)}">${esc(c.nome)}</button>`; return `<li>${n ? `<span>${b}${n}</span>` : b}<b class="num">${euro(s[c.id])}</b></li>`; }).join('')}</ul>
        </div>
      </div>

      <div class="griglia g2">
        <div class="carta">
          <h2>Dove vanno le uscite</h2>
          <ul class="elenco">${topUscite.map(([id, v]) => `<li><button class="link" data-cat="${esc(nomeCat[id] ? id : '-')}">${esc(nomeCat[id] || 'Senza categoria')}</button><span class="num">${euro(v)} <span class="muto">· ${usc ? Math.round(v / usc * 100) : 0}%</span></span></li>`).join('') || '<li class="muto">Nessuna uscita</li>'}</ul>
        </div>
        <div class="carta">
          <h2>Ultimi movimenti</h2>
          <ul class="elenco">${ultimi.map(m => `<li><span><span class="muto num">${dataIt(m.data)}</span> · ${esc(m.descrizione)}<br><small class="muto">${esc(nomeConto[m.conto] || '')}</small></span><b class="num ${m.tipo === 'E' ? 'e' : m.tipo === 'U' ? 'u' : ''}">${m.tipo === 'G' ? '↔ ' + euro(m.importo) : euro(valore(m))}</b></li>`).join('') || '<li class="muto">Nessun movimento</li>'}</ul>
        </div>
      </div>
    </div>`;

    el.onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.vai === 'rimborsi') ctx.vai('spese');
      else if (b.dataset.vai === 'senzaDoc') ctx.vai('spese', { senzaDoc: true });
      else if (b.dataset.vai) ctx.vai('prima-nota', { [b.dataset.vai]: true });
      if (b.dataset.conto) ctx.vai('prima-nota', { conto: b.dataset.conto });
      if (b.dataset.cat === '-') ctx.vai('prima-nota', { tipo: 'U', senzaCat: true });
      else if (b.dataset.cat) ctx.vai('prima-nota', { categoria: b.dataset.cat });
    };
  }
};
