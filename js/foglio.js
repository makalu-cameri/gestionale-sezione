const FINE = 0xFFFFFFFE;

function cfb(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  const sec = 1 << v.getUint16(30, true), mini = 1 << v.getUint16(32, true);
  const off = s => (s + 1) * sec;
  const difat = [];
  for (let i = 0; i < 109; i++) difat.push(v.getUint32(76 + i * 4, true));
  let d = v.getUint32(68, true);
  for (let n = v.getUint32(72, true); n > 0 && d < FINE; n--) {
    for (let i = 0; i < sec / 4 - 1; i++) difat.push(v.getUint32(off(d) + i * 4, true));
    d = v.getUint32(off(d) + sec - 4, true);
  }
  const fat = [];
  for (const s of difat.slice(0, v.getUint32(44, true))) for (let i = 0; i < sec / 4; i++) fat.push(v.getUint32(off(s) + i * 4, true));
  const catena = (s, tab) => { const out = []; while (s < 0xFFFFFFFA && out.length <= tab.length) { out.push(s); s = tab[s]; } return out; };
  const leggi = (s, size) => {
    const out = new Uint8Array(size);
    let p = 0;
    for (const x of catena(s, fat)) { const n = Math.min(sec, size - p); if (n <= 0) break; out.set(u8.subarray(off(x), off(x) + n), p); p += n; }
    return out;
  };
  const dirB = leggi(v.getUint32(48, true), catena(v.getUint32(48, true), fat).length * sec);
  const dv = new DataView(dirB.buffer);
  const voci = [];
  for (let o = 0; o + 128 <= dirB.length; o += 128) {
    const len = dv.getUint16(o + 64, true);
    const nome = String.fromCharCode(...new Uint16Array(dirB.slice(o, o + Math.max(0, len - 2)).buffer));
    voci.push({ nome, tipo: dirB[o + 66], start: dv.getUint32(o + 116, true), size: dv.getUint32(o + 120, true) });
  }
  const wb = voci.find(x => /^(Workbook|Book)$/i.test(x.nome) && x.tipo === 2);
  if (!wb) throw new Error('Nel file non trovo il foglio di Excel.');
  if (wb.size >= v.getUint32(56, true)) return leggi(wb.start, wb.size);
  const radice = voci.find(x => x.tipo === 5);
  const ms = leggi(radice.start, radice.size);
  const mfB = leggi(v.getUint32(60, true), v.getUint32(64, true) * sec);
  const mf = Array.from({ length: mfB.length / 4 }, (_, i) => new DataView(mfB.buffer).getUint32(i * 4, true));
  const out = new Uint8Array(wb.size);
  let p = 0;
  for (const x of catena(wb.start, mf)) { const n = Math.min(mini, wb.size - p); if (n <= 0) break; out.set(ms.subarray(x * mini, x * mini + n), p); p += n; }
  return out;
}

function rk(x) {
  let n;
  if (x & 2) n = x >> 2;
  else { const b = new DataView(new ArrayBuffer(8)); b.setUint32(0, x & 0xFFFFFFFC); n = b.getFloat64(0); }
  return x & 1 ? n / 100 : n;
}

function stringa(seg, pos) {
  let [i, p] = pos;
  const dv = () => new DataView(seg[i].buffer, seg[i].byteOffset, seg[i].byteLength);
  if (p >= seg[i].length) { i++; p = 0; }
  const cch = dv().getUint16(p, true); let fl = seg[i][p + 2]; p += 3;
  let runs = 0, ext = 0;
  if (fl & 8) { runs = dv().getUint16(p, true); p += 2; }
  if (fl & 4) { ext = dv().getUint32(p, true); p += 4; }
  let s = '', resto = cch;
  while (resto > 0) {
    if (p >= seg[i].length) { i++; p = 0; fl = seg[i][0]; p = 1; }
    const largo = fl & 1 ? 2 : 1, n = Math.min(resto, Math.floor((seg[i].length - p) / largo));
    for (let k = 0; k < n; k++) s += String.fromCharCode(largo === 2 ? seg[i][p + 2 * k] | (seg[i][p + 2 * k + 1] << 8) : seg[i][p + k]);
    p += n * largo; resto -= n;
  }
  let salta = runs * 4 + ext;
  while (salta > 0) { if (p >= seg[i].length) { i++; p = 0; } const n = Math.min(salta, seg[i].length - p); p += n; salta -= n; }
  return [s, [i, p]];
}

function biff(dati) {
  const v = new DataView(dati.buffer, dati.byteOffset, dati.byteLength);
  const rec = [];
  for (let o = 0; o + 4 <= dati.length;) {
    const t = v.getUint16(o, true), l = v.getUint16(o + 2, true);
    rec.push({ t, o: o + 4, d: dati.subarray(o + 4, o + 4 + l) });
    o += 4 + l;
  }
  const sst = [], fogli = [];
  for (let k = 0; k < rec.length; k++) {
    const r = rec[k];
    if (r.t === 0x85) fogli.push({ pos: new DataView(r.d.buffer, r.d.byteOffset).getUint32(0, true), tipo: r.d[5] });
    if (r.t === 0xFC) {
      const seg = [r.d];
      for (let j = k + 1; j < rec.length && rec[j].t === 0x3C; j++) seg.push(rec[j].d);
      const n = new DataView(r.d.buffer, r.d.byteOffset).getUint32(4, true);
      let pos = [0, 8];
      for (let j = 0; j < n; j++) { const [s, p] = stringa(seg, pos); sst.push(s); pos = p; }
    }
    if (r.t === 0x0A) break;
  }
  const foglio = fogli.find(f => f.tipo === 0) || fogli[0];
  const inizio = rec.findIndex(r => r.o - 4 === (foglio ? foglio.pos : -1));
  const righe = [];
  const metti = (r, c, x) => { (righe[r] = righe[r] || [])[c] = x; };
  let attesa = null;
  for (let k = inizio + 1; k > 0 && k < rec.length; k++) {
    const { t, d } = rec[k];
    if (t === 0x0A) break;
    const w = new DataView(d.buffer, d.byteOffset, d.byteLength);
    const r = d.length >= 4 ? w.getUint16(0, true) : 0, c = d.length >= 4 ? w.getUint16(2, true) : 0;
    if (t === 0xFD) metti(r, c, sst[w.getUint32(6, true)] ?? '');
    else if (t === 0x203) metti(r, c, w.getFloat64(6, true));
    else if (t === 0x27E) metti(r, c, rk(w.getUint32(6, true)));
    else if (t === 0xBD) { const ultima = w.getUint16(d.length - 2, true); for (let cc = c, p = 4; cc <= ultima; cc++, p += 6) metti(r, cc, rk(w.getUint32(p + 2, true))); }
    else if (t === 0x204) metti(r, c, stringa([d.subarray(6)], [0, 0])[0]);
    else if (t === 0x205) metti(r, c, d[7] ? '' : d[6]);
    else if (t === 0x06) {
      if (w.getUint16(12, true) === 0xFFFF) { if (d[6] === 0) attesa = [r, c]; else metti(r, c, d[6] === 1 ? d[8] : ''); }
      else metti(r, c, w.getFloat64(6, true));
    } else if (t === 0x207 && attesa) { metti(attesa[0], attesa[1], stringa([d], [0, 0])[0]); attesa = null; }
  }
  return Array.from(righe, x => Array.from(x || [], y => y ?? ''));
}

async function zip(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('File .xlsx non valido.');
  const file = {};
  for (let o = v.getUint32(e + 16, true), n = v.getUint16(e + 10, true); n > 0; n--) {
    const metodo = v.getUint16(o + 10, true), dim = v.getUint32(o + 20, true), ln = v.getUint16(o + 28, true);
    const nome = new TextDecoder().decode(u8.subarray(o + 46, o + 46 + ln));
    const loc = v.getUint32(o + 42, true);
    const dati = u8.subarray(loc + 30 + v.getUint16(loc + 26, true) + v.getUint16(loc + 28, true)).subarray(0, dim);
    file[nome] = { metodo, dati };
    o += 46 + ln + v.getUint16(o + 30, true) + v.getUint16(o + 32, true);
  }
  return async nome => {
    const f = file[nome];
    if (!f) return '';
    if (f.metodo === 0) return new TextDecoder().decode(f.dati);
    const s = new Blob([f.dati]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(s).text();
  };
}

async function xlsx(buf) {
  const apri = await zip(buf);
  const xml = t => new DOMParser().parseFromString(t, 'application/xml');
  const testo = n => Array.from(n.getElementsByTagName('t'), x => x.textContent).join('');
  const condivise = Array.from(xml(await apri('xl/sharedStrings.xml') || '<sst/>').getElementsByTagName('si'), testo);
  const foglio = xml(await apri('xl/worksheets/sheet1.xml'));
  const righe = [];
  for (const c of foglio.getElementsByTagName('c')) {
    const m = /^([A-Z]+)(\d+)$/.exec(c.getAttribute('r') || '');
    if (!m) continue;
    const col = [...m[1]].reduce((t, ch) => t * 26 + ch.charCodeAt(0) - 64, 0) - 1, riga = Number(m[2]) - 1;
    const tipo = c.getAttribute('t'), val = (c.getElementsByTagName('v')[0] || {}).textContent ?? '';
    const x = tipo === 's' ? condivise[Number(val)] ?? '' : tipo === 'inlineStr' ? testo(c) : tipo === 'str' || tipo === 'b' ? val : val === '' ? '' : Number(val);
    (righe[riga] = righe[riga] || [])[col] = x;
  }
  return Array.from(righe, x => Array.from(x || [], y => y ?? ''));
}

function testoTabella(t) {
  if (/^\s*</.test(t)) {
    const doc = new DOMParser().parseFromString(t, 'text/html');
    return Array.from(doc.querySelectorAll('tr'), tr => Array.from(tr.querySelectorAll('td,th'), x => x.textContent.trim()));
  }
  const prima = t.split(/\r?\n/)[0] || '';
  const sep = [';', '\t', ','].sort((a, b) => prima.split(b).length - prima.split(a).length)[0];
  const righe = [];
  let riga = [], campo = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { campo += '"'; i++; } else q = false; } else campo += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { riga.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; riga.push(campo); righe.push(riga); riga = []; campo = ''; }
    else campo += ch;
  }
  if (campo || riga.length) { riga.push(campo); righe.push(riga); }
  return righe;
}

export async function leggiFoglio(file) {
  const buf = await file.arrayBuffer();
  const u8 = new Uint8Array(buf);
  if (u8[0] === 0xD0 && u8[1] === 0xCF && u8[2] === 0x11 && u8[3] === 0xE0) return biff(cfb(buf));
  if (u8[0] === 0x50 && u8[1] === 0x4B) return xlsx(buf);
  let t = new TextDecoder('utf-8').decode(buf);
  if (t.includes('�')) t = new TextDecoder('windows-1252').decode(buf);
  return testoTabella(t.replace(/^﻿/, ''));
}
