/* Neon Sprint networking: private rooms over Supabase Realtime.
 *
 * A room is a Realtime channel named "neonsprint:room:<CODE>". It uses
 * broadcast (game messages) and presence (who is in the room) only, so it
 * needs no database tables.
 *
 * For local development, add ?net=local to the URL: rooms then work between
 * tabs of the same browser via BroadcastChannel, with no Supabase at all.
 */
'use strict';

const NET_CHANNEL_PREFIX = 'neonsprint:room:';
const SUPABASE_JS_SRC = 'vendor/supabase-js-2.120.0.min.js';
const ROOM_CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L

function loadScriptOnce(src) {
  if (loadScriptOnce.cache[src]) return loadScriptOnce.cache[src];
  loadScriptOnce.cache[src] = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => { delete loadScriptOnce.cache[src]; reject(new Error(`Could not load ${src}`)); };
    document.head.appendChild(s);
  });
  return loadScriptOnce.cache[src];
}
loadScriptOnce.cache = {};

// ---------------------------------------------------------------------------
// Supabase Realtime room
// ---------------------------------------------------------------------------
class SupabaseRoom {
  constructor(code, me, handlers) {
    this.code = code; this.me = me; this.h = handlers;
    this.channel = null;
  }

  static async client() {
    if (SupabaseRoom._client) return SupabaseRoom._client;
    if (!window.supabase) await loadScriptOnce(SUPABASE_JS_SRC);
    const cfg = window.NEONSPRINT_CONFIG || {};
    SupabaseRoom._client = window.supabase.createClient(cfg.supabaseUrl.trim(), cfg.supabaseAnonKey.trim(), {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      realtime: { params: { eventsPerSecond: 30 } },
    });
    return SupabaseRoom._client;
  }

  async connect() {
    const client = await SupabaseRoom.client();
    const ch = client.channel(NET_CHANNEL_PREFIX + this.code, {
      config: { broadcast: { self: false, ack: false }, presence: { key: this.me.id } },
    });
    this.channel = ch;
    ch.on('broadcast', { event: 'm' }, ({ payload }) => {
      if (payload && payload.f !== this.me.id) this.h.onMessage(payload.t, payload.d, payload.f);
    });
    ch.on('presence', { event: 'sync' }, () => {
      const state = ch.presenceState();
      const peers = Object.values(state).map((metas) => metas[0]).filter(Boolean);
      this.h.onPeers(peers);
    });
    await new Promise((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; reject(new Error('Timed out connecting to the room')); } }, 10000);
      ch.subscribe(async (status, err) => {
        if (status === 'SUBSCRIBED') {
          try { await ch.track(this.me); } catch (e) { /* presence will retry on rejoin */ }
          if (!done) { done = true; clearTimeout(timer); resolve(); }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          if (!done) { done = true; clearTimeout(timer); reject(err || new Error(`Room connection failed (${status})`)); }
          else this.h.onStatus && this.h.onStatus(status);
        } else if (status === 'CLOSED') {
          this.h.onStatus && this.h.onStatus(status);
        }
      });
    });
  }

  send(type, data) {
    if (!this.channel) return;
    this.channel.send({ type: 'broadcast', event: 'm', payload: { t: type, d: data, f: this.me.id } });
  }

  async leave() {
    const ch = this.channel; this.channel = null;
    if (!ch) return;
    try { await ch.untrack(); } catch (e) { /* ignore */ }
    try { await SupabaseRoom._client.removeChannel(ch); } catch (e) { /* ignore */ }
  }
}

// ---------------------------------------------------------------------------
// Same-browser room for development (?net=local)
// ---------------------------------------------------------------------------
class LocalRoom {
  constructor(code, me, handlers) {
    this.code = code; this.me = me; this.h = handlers;
    this.peers = new Map();
  }

  async connect() {
    this.bc = new BroadcastChannel(NET_CHANNEL_PREFIX + this.code);
    this.bc.onmessage = (e) => {
      const m = e.data;
      if (!m || m.f === this.me.id) return;
      if (m.k === 'hello') {
        const isNew = !this.peers.has(m.f);
        this.peers.set(m.f, { meta: m.d, seen: performance.now() });
        if (isNew) { this.bc.postMessage({ k: 'hello', f: this.me.id, d: this.me }); this.emitPeers(); }
      }
      else if (m.k === 'bye') { this.peers.delete(m.f); this.emitPeers(); }
      else if (m.k === 'msg') this.h.onMessage(m.t, m.d, m.f);
    };
    const beat = () => {
      this.bc.postMessage({ k: 'hello', f: this.me.id, d: this.me });
      const now = performance.now();
      let changed = false;
      for (const [id, p] of this.peers) if (now - p.seen > 2500) { this.peers.delete(id); changed = true; }
      if (changed) this.emitPeers();
    };
    beat();
    this.timer = setInterval(beat, 500);
    this.emitPeers();
  }

  emitPeers() {
    this.h.onPeers([this.me, ...[...this.peers.values()].map((p) => p.meta)]);
  }

  send(type, data) {
    if (this.bc) this.bc.postMessage({ k: 'msg', t: type, d: data, f: this.me.id });
  }

  async leave() {
    clearInterval(this.timer);
    if (this.bc) { this.bc.postMessage({ k: 'bye', f: this.me.id }); this.bc.close(); this.bc = null; }
  }
}

const Net = {
  local: new URLSearchParams(location.search).get('net') === 'local',
  get available() {
    const cfg = window.NEONSPRINT_CONFIG || {};
    return this.local || !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
  },
  newCode() {
    const a = new Uint32Array(5);
    crypto.getRandomValues(a);
    return [...a].map((n) => ROOM_CODE_CHARS[n % ROOM_CODE_CHARS.length]).join('');
  },
  cleanCode(s) {
    return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  },
  open(code, me, handlers) {
    return this.local ? new LocalRoom(code, me, handlers) : new SupabaseRoom(code, me, handlers);
  },
};
