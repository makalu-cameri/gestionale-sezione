const x = s => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const col = n => (n >= 26 ? col(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + n % 26);
const giorni = iso => Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000);

const FORMATI = ['testo', 'data', 'euro', 'entra', 'esce', 'testa', 'titolo', 'forte', 'euroForte', 'nota', 'avviso', 'totale', 'euroTotale', 'testaDx'];
const STILI = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="#,##0.00&quot; €&quot;"/></numFmts><fonts count="7"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="16"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF1E7A1E"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FFB01414"/><name val="Calibri"/></font><font><i/><sz val="10"/><color rgb="FF666666"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFB4410E"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFC000"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFD9D9D9"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="14">${[
  [0, 0, 0, 1, 'wrapText="1"'], [164, 0, 0, 1, 'horizontal="left"'], [165, 0, 0, 1], [165, 3, 0, 1], [165, 4, 0, 1], [0, 1, 2, 0, 'wrapText="1"'], [0, 2, 0, 0], [0, 1, 0, 1], [165, 1, 0, 1], [0, 5, 0, 0], [0, 6, 0, 1, 'wrapText="1"'], [0, 1, 3, 0], [165, 1, 3, 0], [0, 1, 2, 0, 'horizontal="right"']
].map(([n, f, r, b, a = '']) => `<xf numFmtId="${n}" fontId="${f}" fillId="${r}" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" ${a}/></xf>`).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function foglio(f) {
  const cella = (c, r, i) => {
    if (c === null || c === undefined || c === '') return `<c r="${col(i)}${r}" s="0"/>`;
    const { v, s = 'testo', f: formula } = typeof c === 'object' ? c : { v: c }, qui = `r="${col(i)}${r}" s="${FORMATI.indexOf(s)}"`;
    if (s === 'data' && v) return `<c ${qui}><v>${giorni(v)}</v></c>`;
    if (typeof v === 'number') return `<c ${qui}>${formula ? `<f>${x(formula)}</f>` : ''}<v>${Math.round(v * 100) / 100}</v></c>`;
    return `<c ${qui} t="inlineStr"><is><t>${x(v)}</t></is></c>`;
  };
  const ultima = col(f.larghezze.length - 1);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0">${f.ferma ? `<pane ySplit="${f.ferma}" topLeftCell="A${f.ferma + 1}" activePane="bottomLeft" state="frozen"/>` : ''}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${f.larghezze.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${f.righe.map((r, i) => `<row r="${i + 1}">${r.map((c, j) => cella(c, i + 1, j)).join('')}</row>`).join('')}</sheetData>${f.filtro ? `<autoFilter ref="A${f.ferma}:${ultima}${f.righe.length}"/>` : ''}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${f.larga ? 'landscape' : 'portrait'}" fitToHeight="0"/></worksheet>`;
}

const TAVOLA = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = 0xFFFFFFFF; for (const y of b) c = TAVOLA[(c ^ y) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zip(file) {
  const parti = [], indice = [], num = (...l) => { const b = new Uint8Array(l.reduce((t, [, n]) => t + n, 0)), d = new DataView(b.buffer); let p = 0; for (const [v, n] of l) { n === 2 ? d.setUint16(p, v, true) : d.setUint32(p, v, true); p += n; } return b; };
  let pos = 0;
  for (const [nome, testo] of file) {
    const n = new TextEncoder().encode(nome), b = new TextEncoder().encode(testo), comuni = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x21, 2], [crc(b), 4], [b.length, 4], [b.length, 4], [n.length, 2], [0, 2]];
    const testa = num([0x04034b50, 4], ...comuni);
    parti.push(testa, n, b);
    indice.push(num([0x02014b50, 4], [20, 2], ...comuni, [0, 2], [0, 2], [0, 2], [0, 4], [pos, 4]), n);
    pos += testa.length + n.length + b.length;
  }
  const peso = indice.reduce((t, b) => t + b.length, 0);
  return new Blob([...parti, ...indice, num([0x06054b50, 4], [0, 2], [0, 2], [file.length, 2], [file.length, 2], [peso, 4], [pos, 4], [0, 2])], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export function excel(fogli) {
  const testa = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', uff = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', pac = 'http://schemas.openxmlformats.org/package/2006', tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const filtri = fogli.map((f, i) => f.filtro ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${x(f.nome)}'!$A$${f.ferma}:$${col(f.larghezze.length - 1)}$${f.righe.length}</definedName>` : '').join('');
  return zip([
    ['[Content_Types].xml', `${testa}<Types xmlns="${pac}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${tipo}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${tipo}.styles+xml"/>${fogli.map((f, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${tipo}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${testa}<Relationships xmlns="${pac}/relationships"><Relationship Id="rId1" Type="${uff}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${testa}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${uff}"><sheets>${fogli.map((f, i) => `<sheet name="${x(f.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${filtri ? `<definedNames>${filtri}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${testa}<Relationships xmlns="${pac}/relationships">${fogli.map((f, i) => `<Relationship Id="rId${i + 1}" Type="${uff}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${fogli.length + 1}" Type="${uff}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STILI],
    ...fogli.map((f, i) => [`xl/worksheets/sheet${i + 1}.xml`, foglio(f)])
  ]);
}
