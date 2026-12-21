/**
 * RoadOptimiser — canal temps réel (WebSocket natif, zéro dépendance).
 * Remplace les sondages : le serveur pousse publish / tour / status / position / ws.
 * Reconnexion automatique avec backoff (1 s → 30 s), jeton dans l'URL (HTTPS).
 */
import { auth, apiBase } from './auth.js';

let ws = null;
let wanted = false;
let retry = 0;
let timer = null;
const listeners = new Set();

function emit(msg) {
  for (const fn of listeners) { try { fn(msg); } catch (e) { console.warn('[live]', e); } }
}

function schedule() {
  if (!wanted) return;
  clearTimeout(timer);
  const delay = Math.min(30000, 1000 * Math.pow(1.6, retry++));
  timer = setTimeout(connect, delay);
}

function connect() {
  if (!wanted || !auth.online || typeof WebSocket === 'undefined') return;
  let url;
  try {
    const u = new URL(apiBase() + '/ws-live', location.href);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.searchParams.set('token', auth.token);
    url = u.toString();
  } catch { schedule(); return; }
  try { ws = new WebSocket(url); } catch { schedule(); return; }
  ws.onopen = () => { retry = 0; emit({ type: '_status', connected: true, t: Date.now() }); };
  ws.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m && m.type) emit(m);
  };
  ws.onerror = () => { try { ws.close(); } catch {} };
  ws.onclose = () => {
    if (ws) { ws.onclose = null; ws = null; }
    emit({ type: '_status', connected: false, t: Date.now() });
    schedule();
  };
}

export const liveChannel = {
  /** Ouvre le canal (idempotent). */
  start() { wanted = true; if (!ws) { retry = 0; connect(); } },
  /** Ferme le canal et stoppe les reconnexions. */
  stop() {
    wanted = false; clearTimeout(timer); timer = null;
    if (ws) { ws.onclose = null; try { ws.close(); } catch {} ws = null; }
    emit({ type: '_status', connected: false, t: Date.now() });
  },
  /** Abonnement aux messages ; retourne une fonction de désabonnement. */
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  get connected() { return !!ws && ws.readyState === 1; },
};
