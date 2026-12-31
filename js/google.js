import { CONFIG } from './config.js';

const DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file';
let token = null, scadenza = 0, email = '';

export const clientId = () => CONFIG.google.clientId || localStorage.getItem('gs.clientId') || '';
export const foglioId = () => CONFIG.google.foglioId || localStorage.getItem('gs.foglioId') || '';
export function ricordaClientId(id) { localStorage.setItem('gs.clientId', id.trim()); }
export function ricordaFoglio(id) { localStorage.setItem('gs.foglioId', id.trim()); }
export const emailCollegata = () => email;
export const gettone = () => token;
export const sessioneValida = () => !!token && Date.now() < scadenza - 60000;

function caricaLibreria() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((ok, ko) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => ok();
    s.onerror = () => ko(new Error('Impossibile raggiungere Google: controlla la connessione.'));
    document.head.appendChild(s);
  });
}

export async function accedi(scegliAccount) {
  await caricaLibreria();
  return new Promise((ok, ko) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId(),
      scope: DRIVE_FILE + ' openid email',
      callback: async r => {
        if (r.error) { ko(new Error(spiegaErroreAccesso(r.error))); return; }
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, DRIVE_FILE)) {
          google.accounts.oauth2.revoke(r.access_token, () => {});
          ko(new Error('Manca il permesso sui file di Drive: nella finestra di Google va spuntata la casella dei file di Google Drive.'));
          return;
        }

        let u = {};
        try {
          u = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: 'Bearer ' + r.access_token } }).then(x => x.json());
        } catch (e) {  }
        if (!u.email || u.email_verified === false || !(await ammesso(u.email))) {
          google.accounts.oauth2.revoke(r.access_token, () => {});
          token = null; email = '';
          ko(new Error('Accesso non consentito con questo account.'));
          return;
        }
        token = r.access_token;
        scadenza = Date.now() + (Number(r.expires_in) || 3600) * 1000;
        email = u.email;
        ok(email);
      },
      error_callback: e => ko(new Error(e?.type === 'popup_closed' ? 'La finestra di Google è stata chiusa prima di finire.'
        : e?.type === 'popup_failed_to_open' ? 'Il browser ha bloccato la finestra di Google: consenti i popup per questa pagina.'
        : 'Accesso non riuscito.'))
    });
    client.requestAccessToken({ prompt: scegliAccount ? 'select_account' : '' });
  });
}

async function ammesso(indirizzo) {
  const atteso = (CONFIG.google.accountAmmesso || '').toLowerCase();
  if (!atteso) return false;
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(indirizzo.trim().toLowerCase()));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('') === atteso;
}

function spiegaErroreAccesso(cod) {
  if (/access_denied/.test(cod)) return 'Accesso negato da Google. Con un\'app "Interna" possono entrare solo gli account dell\'organizzazione.';
  if (/admin_policy|access_not_configured/.test(cod)) return 'Accesso bloccato dalle regole degli amministratori dell\'account.';
  if (/origin|redirect_uri/.test(cod)) return 'Questo indirizzo non è tra le "origini autorizzate" del client Google: va aggiunto nella console.';
  return 'Google ha rifiutato l\'accesso (' + cod + ').';
}

export function esci() {
  if (token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token, () => {});
  token = null; email = '';
}

export async function scaricaFile(url) {
  if (!sessioneValida()) { const e = new Error('Sessione Google scaduta'); e.scaduta = true; throw e; }
  const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok) {
    const e = new Error(r.status === 404 ? 'il file non si trova più sul Drive.' : 'errore ' + r.status);
    e.status = r.status;
    if (r.status === 401) { e.scaduta = true; token = null; }
    throw e;
  }
  return r.blob();
}

export async function api(metodo, url, corpo, tipo) {
  if (!sessioneValida()) { const e = new Error('Sessione Google scaduta'); e.scaduta = true; throw e; }
  const r = await fetch(url, {
    method: metodo,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': tipo || 'application/json' },
    body: tipo ? corpo : corpo ? JSON.stringify(corpo) : undefined
  });
  const testo = await r.text();
  let dati = null;
  try { dati = testo ? JSON.parse(testo) : null; } catch (e) {  }
  if (!r.ok) {
    let msg = dati?.error?.message || ('Errore ' + r.status);
    if (/has not been used|is disabled/i.test(msg)) msg = 'Un servizio Google non è attivo nel progetto: ' + msg;
    const e = new Error(msg);
    e.status = r.status;
    if (r.status === 401) { e.scaduta = true; token = null; }
    throw e;
  }
  return dati;
}
