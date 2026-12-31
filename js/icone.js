const P = {
  panoramica: '<rect x="3.5" y="3.5" width="7" height="8" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.5"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.5"/><rect x="3.5" y="14.5" width="7" height="6" rx="1.5"/>',
  'prima-nota': '<path d="M6 3.5h11a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H6z"/><path d="M6 3.5v17M4 7.5h4M4 12h4M4 16.5h4M10.5 8h5M10.5 11.5h5"/>',
  sede: '<path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5v10h13v-10"/><path d="M10 19.5v-5.5h4v5.5"/>',
  cerca: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
  banca: '<path d="M3.5 9.5 12 4l8.5 5.5z"/><path d="M5.5 10v7.5M9.8 10v7.5M14.2 10v7.5M18.5 10v7.5M3.5 20h17"/>',
  soci: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="16.5" cy="9.5" r="2.5"/><path d="M15.5 14.6c2.6-.3 4.5 1.3 5 4.4"/>',
  palestra: '<path d="M9.5 4.5h5a4.5 4.5 0 0 1 4.5 4.5v6a4.5 4.5 0 0 1-4.5 4.5h-5A4.5 4.5 0 0 1 5 15V9a4.5 4.5 0 0 1 4.5-4.5z"/><path d="M15 8.5v7"/>',
  contributi: '<path d="M12 19.5s-7.5-4.4-7.5-9.6A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.5 2.3c0 5.2-7.5 9.6-7.5 9.6z"/>',
  spese: '<path d="M6 3.5h12v17l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3-2 1.3z"/><path d="M9 8h6M9 11.5h6M9 15h3.5"/>',
  cassa: '<rect x="3.5" y="6.5" width="17" height="12" rx="2"/><path d="M3.5 10.5h17"/><circle cx="16.5" cy="14.5" r="1.2"/>',
  documenti: '<path d="M14 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3.5V8h4.5M8.5 12.5h7M8.5 16h5"/>',
  bilancio: '<path d="M4 20.5h16M6.5 17V12M10.5 17V7M14.5 17v-6M18.5 17V4.5"/>',
  social: '<path d="M4.5 6A1.5 1.5 0 0 1 6 4.5h12A1.5 1.5 0 0 1 19.5 6v9a1.5 1.5 0 0 1-1.5 1.5H10l-4 3.5v-3.5H6A1.5 1.5 0 0 1 4.5 15z"/>',
  gite: '<path d="M3 19.5 9.5 7l4 7.5 2.5-3.5 5 8.5z"/><path d="M9.5 7V3.5h3.5l-1 1.5 1 1.5H9.5"/>',
  amministrazione: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>'
};

export function icona(id) {
  return `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${P[id] || ''}</svg>`;
}
