/* Neon Sprint: a side-scrolling party racer.
 * Plain canvas 2D, no dependencies. Open index.html to play.
 */
'use strict';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const VIEW_H = 720;          // world units visible vertically (approx)
const GRAVITY = 2300;
const JUMP_V = 820;
const DJUMP_V = 720;
const RUN_SPEED = 430;
const BOOST_MULT = 1.6;
const ACCEL = 1500;
const MAX_FALL = 1600;
const KILL_Y = 1500;
const TRACK_LEN = 15000;
const STEP = 1 / 120;
const R_SIZE = 36;

const COLORS = [
  { body: '#22d3ee', dark: '#0e7490' },
  { body: '#f472b6', dark: '#9d174d' },
  { body: '#a3e635', dark: '#4d7c0f' },
  { body: '#fbbf24', dark: '#b45309' },
  { body: '#a78bfa', dark: '#5b21b6' },
  { body: '#fb7185', dark: '#9f1239' },
];
const BOT_NAMES = ['Zippy', 'Nova', 'Bolt', 'Mochi', 'Pixel', 'Turbo', 'Fizz', 'Echo', 'Dash', 'Juno'];
const ITEMS = {
  boost:  { icon: '🚀', label: 'Boost!' },
  shield: { icon: '🛡️', label: 'Shield up' },
  mine:   { icon: '💣', label: 'Mine dropped' },
  zap:    { icon: '⚡', label: 'ZAP!' },
};
const DIFFICULTY = {
  easy:   { skill: 0.86, react: 0.2,  smart: 0.4 },
  normal: { skill: 0.94, react: 0.1,  smart: 0.75 },
  hard:   { skill: 1.0,  react: 0.03, smart: 1.0 },
};

// ---------------------------------------------------------------------------
// Utils
// ---------------------------------------------------------------------------
const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const ordinal = (n) => (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');
const fmtTime = (t) => {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
};

// ---------------------------------------------------------------------------
// Audio: tiny synth, no assets
// ---------------------------------------------------------------------------
const Sound = {
  ctx: null,
  muted: localStorage.getItem('neonsprint.muted') === '1',
  init() {
    if (this.ctx) return;
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no audio */ }
  },
  tone(freq, dur = 0.1, type = 'square', vol = 0.05, slide = 0, delay = 0) {
    if (this.muted || !this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t); o.stop(t + dur + 0.02);
  },
  noise(dur = 0.25, vol = 0.12) {
    if (this.muted || !this.ctx) return;
    const c = this.ctx, len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource(), g = c.createGain();
    src.buffer = buf; g.gain.value = vol;
    src.connect(g).connect(c.destination); src.start();
  },
  jump() { this.tone(420, 0.12, 'square', 0.035, 380); },
  djump() { this.tone(620, 0.12, 'triangle', 0.05, 500); },
  pickup() { this.tone(660, 0.08, 'triangle', 0.06); this.tone(990, 0.12, 'triangle', 0.06, 0, 0.07); },
  hurt() { this.tone(220, 0.25, 'sawtooth', 0.06, -160); },
  boom() { this.noise(0.35, 0.18); this.tone(90, 0.3, 'sine', 0.15, -50); },
  zap() { this.noise(0.15, 0.1); this.tone(1200, 0.25, 'sawtooth', 0.05, -1000); },
  boost() { this.tone(200, 0.4, 'sawtooth', 0.04, 600); },
  shield() { this.tone(500, 0.3, 'sine', 0.06, 300); },
  beep(hi) { this.tone(hi ? 880 : 440, hi ? 0.4 : 0.18, 'square', 0.06); },
  finish() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.07, 0, i * 0.1)); },
};

// ---------------------------------------------------------------------------
// Leaderboard (Supabase REST, no SDK). Tables are prefixed neonsprint_.
// ---------------------------------------------------------------------------
const DIFF_LABEL = { easy: 'Chill', normal: 'Normal', hard: 'Ruthless' };
const todayUTC = () => new Date().toISOString().slice(0, 10);
function dailySeed(date) {
  let h = 2166136261;                       // FNV-1a
  for (const ch of 'neonsprint:' + date) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const Board = (() => {
  const cfg = window.NEONSPRINT_CONFIG || {};
  const url = String(cfg.supabaseUrl || '').trim().replace(/\/+$/, '');
  const key = String(cfg.supabaseAnonKey || '').trim();
  let cid = localStorage.getItem('neonsprint.cid');
  if (!cid) {
    cid = crypto.randomUUID ? crypto.randomUUID()
      : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
    localStorage.setItem('neonsprint.cid', cid);
  }
  async function req(path, opts = {}) {
    const headers = { apikey: key, 'Content-Type': 'application/json', ...(opts.headers || {}) };
    // Legacy anon keys are JWTs and also go in Authorization; new publishable keys must not.
    if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
    const res = await fetch(`${url}/rest/v1/${path}`, { ...opts, headers });
    if (!res.ok) throw new Error(`Leaderboard error ${res.status}: ${await res.text()}`);
    return res;
  }
  const view = 'neonsprint_daily_best';
  return {
    enabled: !!(url && key),
    clientId: cid,
    submit(score) {
      return req('neonsprint_scores', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ ...score, client_id: cid }),
      });
    },
    async top(date, limit = 10) {
      const r = await req(`${view}?select=client_id,player_name,time_ms,difficulty,color&track_date=eq.${date}&order=time_ms.asc,created_at.asc&limit=${limit}`);
      return r.json();
    },
    async myBest(date) {
      const r = await req(`${view}?select=time_ms&track_date=eq.${date}&client_id=eq.${cid}`);
      const rows = await r.json();
      return rows.length ? rows[0].time_ms : null;
    },
    async rankFor(date, timeMs) {
      const r = await req(`${view}?select=client_id&track_date=eq.${date}&time_ms=lt.${timeMs}&limit=1`, { headers: { Prefer: 'count=exact' } });
      const total = Number((r.headers.get('content-range') || '').split('/')[1]);
      return Number.isFinite(total) ? total + 1 : null;
    },
  };
})();

function renderBoard(el, rows, emptyMsg) {
  el.innerHTML = '';
  if (!rows.length) { el.innerHTML = `<div class="msg">${emptyMsg}</div>`; return; }
  rows.forEach((row, i) => {
    const d = document.createElement('div');
    d.className = 'row' + (row.client_id === Board.clientId ? ' me' : '');
    d.innerHTML = '<span class="rank"></span><span class="dot"></span><span class="name"></span><span class="diff"></span><span class="time"></span>';
    d.children[0].textContent = `#${i + 1}`;
    d.children[1].style.background = (COLORS[row.color] || COLORS[0]).body;
    d.children[2].textContent = row.player_name;
    d.children[3].textContent = DIFF_LABEL[row.difficulty] || '';
    d.children[4].textContent = fmtTime(row.time_ms / 1000);
    el.appendChild(d);
  });
}

// ---------------------------------------------------------------------------
// Track generation
// ---------------------------------------------------------------------------
function generateTrack(seed) {
  const rng = mulberry32(seed);
  const R = (a, b) => a + rng() * (b - a);
  const solids = [], spikes = [], boxes = [];
  const ground = (x, w, y) => solids.push({ x, y, w, h: 1200, kind: 'ground' });
  const boxRow = (cx, gy) => {
    for (let i = -1; i <= 1; i++) boxes.push({ x: cx + i * 56 - 16, y: gy - 50, w: 32, h: 32, cool: 0, spin: rng() * 6 });
  };

  let x = -700, gy = 520, sinceBox = 0;
  ground(x, 2000, gy); x += 2000;
  boxRow(x - 300, gy);

  while (x < TRACK_LEN) {
    const r = rng();
    if (r < 0.2) {                       // gap
      x += R(130, 210);
      gy = clamp(gy + R(-50, 50), 380, 560);
      const w = R(450, 750); ground(x, w, gy);
      if (++sinceBox >= 2) { boxRow(x + w / 2, gy); sinceBox = 0; }
      x += w;
    } else if (r < 0.38) {               // step up / down
      gy = clamp(gy + (rng() < 0.5 ? -1 : 1) * R(60, 100), 380, 560);
      const w = R(450, 750); ground(x, w, gy);
      if (++sinceBox >= 2) { boxRow(x + w / 2, gy); sinceBox = 0; }
      x += w;
    } else if (r < 0.56) {               // spikes
      const w = R(700, 1000); ground(x, w, gy);
      let sx = x + R(200, 300);
      const n = 1 + Math.floor(rng() * 3);
      for (let i = 0; i < n && sx < x + w - 120; i++) {
        spikes.push({ x: sx, y: gy - 26, w: 36, h: 26 });
        sx += R(230, 330);
      }
      x += w; sinceBox++;
    } else if (r < 0.72) {               // floating platforms over a pit
      const pitW = R(520, 800);
      let px = x + R(70, 110);
      const end = x + pitW;
      while (px < end - 120) {
        const w = R(150, 210);
        solids.push({ x: px, y: gy - R(40, 110), w, h: 22, kind: 'plat' });
        px += w + R(90, 130);
      }
      x = px;
      gy = clamp(gy + R(-40, 40), 380, 560);
      const w = R(400, 600); ground(x, w, gy); x += w; sinceBox++;
    } else {                             // flat stretch with item boxes
      const w = R(600, 900); ground(x, w, gy);
      boxRow(x + w / 2, gy); sinceBox = 0;
      x += w;
    }
  }
  const finishX = x + 400;
  ground(x, 3000, gy);
  return { solids, spikes, boxes, finishX, startX: 0, endX: x + 3000 };
}

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------
const canvas = $('#game');
const ctx = canvas.getContext('2d');
let dpr = 1, cssW = 0, cssH = 0, scale = 1, viewW = 0, viewH = 0;

const settings = {
  name: localStorage.getItem('neonsprint.name') || '',
  color: +(localStorage.getItem('neonsprint.color') || 0),
  difficulty: localStorage.getItem('neonsprint.diff') || 'normal',
  trackMode: localStorage.getItem('neonsprint.track') || 'daily',
};
const record = JSON.parse(localStorage.getItem('neonsprint.record') || '{"races":0,"wins":0,"podiums":0}');

let mode = 'menu';     // 'menu' (attract demo) | 'race' | 'results'
let paused = false;
let race = null;
let player = null;
const cam = { x: 0, y: 0, shake: 0 };
const input = { jumpBuf: 0, jumpHeld: false, itemPressed: false };
let particles = [], floaters = [], bolts = [];

function makeRacer(opts) {
  return {
    x: opts.x, y: 520 - R_SIZE, w: R_SIZE, h: R_SIZE,
    vx: 0, vy: 0,
    onGround: true, coyote: 0, jumpsLeft: 1,
    id: opts.id || '', remote: !!opts.remote, human: !!opts.human, left: false,
    name: opts.name, color: opts.color, isPlayer: !!opts.isPlayer,
    skill: opts.skill || 1, react: opts.react || 0, smart: opts.smart || 1,
    item: null, itemAge: 0, itemWait: 0,
    boost: 0, shield: 0, stun: 0, invuln: 0,
    safe: null, safeX: opts.x,
    finished: false, place: 0, time: 0,
    pending: -1,
    // visuals
    squash: 0, phase: Math.random() * 6, blink: rand(2, 5), trail: 0,
  };
}

// `net` (multiplayer only): { seed, difficulty, slots: [{ id, name, color, kind: 'human'|'bot', skill }] }
function newRace(withPlayer, net = null) {
  const daily = withPlayer && !net && settings.trackMode === 'daily' ? todayUTC() : null;
  const seed = net ? net.seed : window.__forceSeed ?? (daily ? dailySeed(daily) : (Math.random() * 1e9) | 0);
  const track = generateTrack(seed);
  const diff = DIFFICULTY[settings.difficulty] || DIFFICULTY.normal;
  const names = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
  const botColors = COLORS.map((_, i) => i).filter((i) => !withPlayer || i !== settings.color).sort(() => Math.random() - 0.5);
  const racers = [];
  const lanes = [0, 46, 92, 138];
  if (net) {
    const nd = DIFFICULTY[net.difficulty] || DIFFICULTY.normal;
    net.slots.forEach((sl, i) => {
      const isPlayer = sl.id === mp.me.id;
      racers.push(makeRacer({
        x: lanes[i % lanes.length], id: sl.id, name: sl.name, color: COLORS[sl.color] || COLORS[0],
        isPlayer, human: sl.kind === 'human',
        // Host simulates the computer racers; everyone simulates only their own racer.
        remote: !isPlayer && !(sl.kind === 'bot' && mp.isHost),
        skill: sl.skill || 1, react: nd.react, smart: nd.smart,
      }));
    });
  }
  for (let i = 0; i < 4 && !net; i++) {
    const isPlayer = withPlayer && i === 1;
    const r = makeRacer({
      x: lanes[i], id: isPlayer ? 'me' : `bot${i}`,
      name: isPlayer ? (settings.name || 'You') : names[i],
      color: isPlayer ? COLORS[settings.color] : COLORS[botColors[i % botColors.length]],
      isPlayer,
      skill: withPlayer ? diff.skill * rand(0.97, 1.02) : rand(0.93, 1.0),
      react: withPlayer ? diff.react : 0.08,
      smart: withPlayer ? diff.smart : 0.8,
    });
    racers.push(r);
  }
  race = {
    seed, daily, track, racers, mines: [],
    time: 0, countdown: withPlayer ? 3.6 : 0.5, started: false,
    finishCount: 0, endTimer: -1, withPlayer, net: !!net,
  };
  player = withPlayer ? racers.find((r) => r.isPlayer) || null : null;
  particles = []; floaters = []; bolts = [];
  const focus = player || racers[0];
  cam.x = focus.x - viewW * 0.3;
  cam.y = focus.y - viewH * 0.6;
}

// ---------------------------------------------------------------------------
// Physics & gameplay
// ---------------------------------------------------------------------------
function solidUnder(x, yMin, yMax, allowPlat = true) {
  for (const s of race.track.solids) {
    if (x >= s.x && x <= s.x + s.w && s.y >= yMin && s.y <= yMax && (allowPlat || s.kind !== 'plat')) return s;
  }
  return null;
}

function doJump(r) {
  if (r.stun > 0 || !race.started) return false;
  if (r.coyote > 0) {
    r.vy = -JUMP_V; r.coyote = 0; r.onGround = false; r.jumpsLeft = 1;
    r.squash = -0.35;
    puff(r.x + r.w / 2, r.y + r.h, 6, 'rgba(255,255,255,0.6)');
    if (r.isPlayer) Sound.jump();
    return true;
  }
  if (r.jumpsLeft > 0) {
    r.vy = -DJUMP_V; r.jumpsLeft--;
    r.squash = -0.3;
    ring(r.x + r.w / 2, r.y + r.h, r.color.body);
    if (r.isPlayer) Sound.djump();
    return true;
  }
  return false;
}

function hit(r, dur, kind) {
  if (r.finished) return false;
  if (r.invuln > 0) return false;
  if (r.shield > 0) {
    r.shield = 0; r.invuln = 0.5;
    burst(r.x + r.w / 2, r.y + r.h / 2, 18, '#7dd3fc');
    if (r.isPlayer) { Sound.shield(); toast('Shield blocked it!'); }
    return false;
  }
  r.stun = dur; r.invuln = dur + 0.7;
  r.vx = kind === 'spike' ? -220 : r.vx * 0.2;
  r.vy = Math.min(r.vy, -420);
  r.onGround = false; r.coyote = 0;
  burst(r.x + r.w / 2, r.y + r.h / 2, 14, r.color.body);
  if (r.isPlayer) { Sound.hurt(); cam.shake = 10; }
  return true;
}

function rankOf(r) {
  return 1 + race.racers.filter((o) => o !== r && ahead(o, r)).length;
}
function ahead(a, b) {
  if (a.finished && b.finished) return a.place < b.place;
  if (a.finished) return true;
  if (b.finished) return false;
  return a.x > b.x;
}

function rollItem(r) {
  const n = race.racers.length;
  const t = (rankOf(r) - 1) / (n - 1);    // 0 = leader, 1 = last
  const w = {
    boost: lerp(18, 40, t),
    zap: lerp(4, 32, t),
    shield: lerp(36, 16, t),
    mine: lerp(42, 12, t),
  };
  let total = 0; for (const k in w) total += w[k];
  let p = Math.random() * total;
  for (const k in w) { p -= w[k]; if (p <= 0) return k; }
  return 'boost';
}

function useItem(r) {
  const it = r.item;
  if (!it || r.stun > 0 || !race.started) return;
  r.item = null;
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  if (it === 'boost') {
    r.boost = 1.9; if (r.isPlayer) Sound.boost();
    burst(cx, cy, 12, '#fb923c');
  } else if (it === 'shield') {
    r.shield = 7; if (r.isPlayer) Sound.shield();
    ring(cx, cy, '#7dd3fc');
  } else if (it === 'mine') {
    const m = { id: `${mp ? mp.me.id : 'l'}-${mineSeq++}`, x: r.x - 26, y: r.y + r.h - 20, w: 22, h: 20, vy: 0, owner: r, arm: 0.6, t: 0 };
    race.mines.push(m);
    if (race.net) mpSend('mine', { id: m.id, x: Math.round(m.x), y: Math.round(m.y), o: r.id });
    if (r.isPlayer) Sound.tone(300, 0.1, 'square', 0.05);
  } else if (it === 'zap') {
    let any = false;
    for (const o of race.racers) {
      if (o === r || o.finished || o.x <= r.x) continue;
      bolts.push({ x: o.x + o.w / 2, y: o.y + o.h / 2, t: 0.35, seed: Math.random() * 1000 });
      if (!o.remote) hit(o, 1.1, 'zap');   // remote racers apply the hit on their own device
      any = true;
    }
    if (race.net) mpSend('zap', { f: r.id, x: Math.round(r.x) });
    if (any || r.isPlayer) Sound.zap();
    if (player && player !== r && bolts.length) cam.shake = Math.max(cam.shake, 6);
    if (r.isPlayer && !any) toast('Nobody ahead to zap!');
  }
  if (r.isPlayer) toast(ITEMS[it].label);
  else if (player && Math.abs(r.x - player.x) < viewW && it !== 'zap') floatText(r.x + r.w / 2, r.y - 30, ITEMS[it].icon);
}

function respawn(r) {
  let s = r.safe || race.track.solids[0];
  r.fails = r.lastFailSeg === s ? (r.fails || 0) + 1 : 1;
  r.lastFailSeg = s;
  let x = Math.max(s.x + 10, Math.min(r.safeX - 160, s.x + s.w - r.w - 10));
  if (!r.isPlayer && r.fails >= 3) {
    // Safety net: a bot that keeps failing the same jump gets carried past it
    const next = race.track.solids.filter((o) => o.x > s.x + s.w - 1).sort((a, b) => a.x - b.x)[0];
    if (next) { s = next; x = next.x + 10; r.fails = 0; }
  }
  r.x = x;
  r.y = s.y - r.h - 60;
  r.vx = 0; r.vy = 0;
  r.stun = 0.5; r.invuln = 1.6;
  ring(r.x + r.w / 2, r.y + r.h / 2, r.color.body);
  if (r.isPlayer) { Sound.hurt(); toast('Oops! Respawned'); }
}

// Simulate the racer's ballistic arc to see if it lands on something
function willLand(r) {
  const h = 1 / 30;
  let x = r.x, y = r.y, vy = r.vy;
  const vx = Math.max(r.vx, 200);
  for (let i = 0; i < 60; i++) {
    const prevBottom = y + r.h;
    vy = Math.min(vy + GRAVITY * h, MAX_FALL);
    x += vx * h; y += vy * h;
    for (const s of race.track.solids) {
      if (x + r.w > s.x + 4 && x < s.x + s.w - 4 && prevBottom <= s.y + 2 && y + r.h >= s.y) return true;
    }
    if (y > KILL_Y) return false;
  }
  return false;
}

function botThink(r, dt) {
  if (r.stun > 0 || r.finished && r.x > race.track.finishX + 400) return;
  const { solids, spikes } = race.track;
  const feet = r.y + r.h, front = r.x + r.w, v = Math.max(r.vx, 160);
  let want = false;

  if (r.onGround) {
    // Gap ahead?
    const probe = front + 12 + v * 0.04;
    if (!solidUnder(probe, feet - 8, feet + 70)) want = true;
    // Wall ahead?
    const wp = front + v * 0.2;
    for (const s of solids) {
      if (s.kind === 'plat') continue;
      if (wp >= s.x && front <= s.x + 4 && s.y < feet - 8 && s.y > feet - 220) { want = true; break; }
    }
    // Hazards ahead?
    for (const sp of spikes) {
      const d = sp.x - front;
      if (d > -4 && d < v * 0.16 + 14 && Math.abs(sp.y + sp.h - feet) < 30) { want = true; break; }
    }
    for (const m of race.mines) {
      if (m.owner === r && m.t < 1) continue;
      const d = m.x - front;
      if (d > -4 && d < v * 0.16 + 14 && Math.abs(m.y + m.h - feet) < 40) { want = true; break; }
    }
  } else if (r.vy > 60 && r.jumpsLeft > 0) {
    // Falling: double-jump if the current arc won't land anywhere
    if (!willLand(r)) want = true;
  }

  if (want && r.pending < 0) r.pending = Math.random() * r.react;
  if (r.pending >= 0) {
    r.pending -= dt;
    if (r.pending < 0) doJump(r);
  }

  // Items
  if (r.item) {
    r.itemAge += dt;
    if (r.itemAge < r.itemWait) return;
    const rank = rankOf(r);
    const smart = Math.random() < r.smart;
    let use = false;
    if (r.item === 'shield') use = true;
    else if (r.item === 'boost') use = r.onGround || !smart;
    else if (r.item === 'zap') use = rank > 1 || r.itemAge > 8;
    else if (r.item === 'mine') {
      const close = race.racers.some((o) => o !== r && o.x < r.x && r.x - o.x < 500);
      use = (close && r.onGround) || r.itemAge > 6 || !smart;
    }
    if (use) useItem(r);
  }
}

function updateRacer(r, dt) {
  const t = race.track;
  r.boost = Math.max(0, r.boost - dt);
  r.shield = Math.max(0, r.shield - dt);
  r.stun = Math.max(0, r.stun - dt);
  r.invuln = Math.max(0, r.invuln - dt);
  r.squash *= Math.pow(0.0005, dt);

  // Horizontal speed: auto-run
  let target = RUN_SPEED * r.skill * (r.boost > 0 ? BOOST_MULT : 1);
  if (!r.isPlayer && player && !r.finished && !race.net) {
    // Gentle rubber-banding so races stay close
    target *= 1 + clamp((player.x - r.x) / 4000, -0.05, 0.07);
  }
  if (r.stun > 0 || !race.started) target = 0;
  if (r.finished && r.x > t.finishX + 900) target = 0;
  const dv = target - r.vx;
  r.vx += clamp(dv, -ACCEL * 1.5 * dt, ACCEL * dt);

  r.x += r.vx * dt;
  for (const s of t.solids) {
    if (s.kind === 'plat' || !overlap(r, s)) continue;
    // Tiny ledges (and float error on same-height segments): step up instead of stopping
    if (r.y + r.h - s.y <= 12 && r.vy >= 0) { r.y = s.y - r.h; continue; }
    if (r.x + r.w / 2 < s.x + s.w / 2) r.x = s.x - r.w; else r.x = s.x + s.w;
    r.vx = 0;
  }

  // Vertical
  const prevBottom = r.y + r.h;
  r.vy = Math.min(r.vy + GRAVITY * dt, MAX_FALL);
  r.y += r.vy * dt;
  const wasGround = r.onGround;
  r.onGround = false;
  for (const s of t.solids) {
    if (!overlap(r, s)) continue;
    if (s.kind === 'plat') {
      if (r.vy >= 0 && prevBottom <= s.y + 2) { r.y = s.y - r.h; landed(r, s, wasGround); }
    } else if (r.vy >= 0 && prevBottom <= s.y + 24) {
      r.y = s.y - r.h; landed(r, s, wasGround);
    } else if (r.vy < 0) {
      r.y = s.y + s.h; r.vy = 0;
    }
  }
  if (r.onGround) { r.coyote = 0.09; r.jumpsLeft = 1; } else r.coyote -= dt;

  if (r.y > KILL_Y) respawn(r);

  // Hazards
  for (const sp of t.spikes) {
    const hb = { x: sp.x + 6, y: sp.y + 8, w: sp.w - 12, h: sp.h - 8 };
    if (overlap(r, hb)) hit(r, 0.85, 'spike');
  }
  for (let i = race.mines.length - 1; i >= 0; i--) {
    const m = race.mines[i];
    if (m.arm > 0 && m.owner === r) continue;
    if (overlap(r, m)) {
      race.mines.splice(i, 1);
      if (race.net) mpSend('mineHit', { id: m.id });
      burst(m.x + m.w / 2, m.y + m.h / 2, 26, '#f97316');
      if (player && Math.abs(m.x - player.x) < viewW) Sound.boom();
      if (r.isPlayer) cam.shake = 14;
      hit(r, 1.2, 'mine');
    }
  }
  for (const b of t.boxes) {
    if (b.cool > 0 || !overlap(r, b)) continue;
    b.cool = 3;
    burst(b.x + b.w / 2, b.y + b.h / 2, 10, '#fbbf24');
    if (!r.item) {
      r.item = rollItem(r); r.itemAge = 0; r.itemWait = rand(0.4, 2.2);
      if (r.isPlayer) { Sound.pickup(); toast(`Got ${ITEMS[r.item].icon}  press E / tap to use`); }
    }
  }

  // Finish line
  if (!r.finished && r.x + r.w >= t.finishX) {
    markFinished(r, race.time);
    if (race.net) mpSend('finish', { id: r.id, time: r.time });
    burst(t.finishX, r.y, 30, r.color.body);
    if (r.isPlayer) {
      if (race.net) mpSetStatus('done');
      Sound.finish();
      race.endTimer = 3.5;
      toast(`${r.place}${ordinal(r.place)} place!`);
    }
  }

  animate(r, dt);
}

// Places are decided by finish time (finish messages from other players can arrive late)
function markFinished(r, time) {
  r.finished = true;
  r.time = time;
  const done = race.racers.filter((o) => o.finished).sort((a, b) => a.time - b.time);
  done.forEach((o, i) => { o.place = i + 1; });
  race.finishCount = done.length;
}

function animate(r, dt) {
  r.phase += dt * (6 + Math.abs(r.vx) / 40);
  r.blink -= dt; if (r.blink < -0.12) r.blink = rand(2, 5);
  if (r.boost > 0) {
    r.trail += dt;
    if (r.trail > 0.02) {
      r.trail = 0;
      particles.push({ x: r.x, y: r.y + r.h * rand(0.3, 0.9), vx: rand(-200, -80), vy: rand(-40, 40), life: 0.4, max: 0.4, size: rand(5, 9), color: Math.random() < 0.5 ? '#fb923c' : '#fde047' });
    }
  }
}

function landed(r, s, wasGround) {
  if (!wasGround && r.vy > 400) {
    r.squash = clamp(r.vy / 2600, 0.1, 0.4);
    puff(r.x + r.w / 2, s.y, 4, 'rgba(255,255,255,0.45)');
  }
  r.vy = 0; r.onGround = true;
  if (s.kind === 'ground') { r.safe = s; r.safeX = r.x; }
}

function update(dt) {
  if (!race) return;
  const t = race.track;
  if (!race.started) {
    const before = Math.ceil(race.countdown - 0.6);
    race.countdown -= dt;
    const after = Math.ceil(race.countdown - 0.6);
    if (race.withPlayer && after !== before) showCount(after > 0 ? String(after) : 'GO!', after <= 0);
    if (race.countdown <= 0.6) race.started = true;
  } else {
    race.time += dt;
  }

  // Input
  if (player) {
    input.jumpBuf -= dt;
    if (input.jumpBuf > 0 && doJump(player)) input.jumpBuf = 0;
    if (!input.jumpHeld && player.vy < -430 && !player.onGround) player.vy = -430;
    if (input.itemPressed) { useItem(player); input.itemPressed = false; }
    if (window.__autopilot && !player.finished) botThink(player, dt);   // automated tests only
  }

  for (const r of race.racers) {
    if (r.remote) { updateRemote(r, dt); continue; }
    if (!r.isPlayer) botThink(r, dt);
    updateRacer(r, dt);
  }
  if (race.net) mpTick(dt);

  // Mines fall onto ground
  for (const m of race.mines) {
    m.arm -= dt; m.t += dt;
    m.vy = Math.min(m.vy + GRAVITY * dt, MAX_FALL);
    const prev = m.y + m.h;
    m.y += m.vy * dt;
    for (const s of t.solids) {
      if (overlap(m, s) && prev <= s.y + 24) { m.y = s.y - m.h; m.vy = 0; }
    }
  }
  race.mines = race.mines.filter((m) => m.y < KILL_Y && m.t < 25);
  for (const b of t.boxes) { b.cool = Math.max(0, b.cool - dt); b.spin += dt; }

  // Effects
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.g || 0) * dt; p.life -= dt; }
  particles = particles.filter((p) => p.life > 0);
  for (const f of floaters) { f.y -= 40 * dt; f.life -= dt; }
  floaters = floaters.filter((f) => f.life > 0);
  for (const b of bolts) b.t -= dt;
  bolts = bolts.filter((b) => b.t > 0);

  // End-of-race handling
  if (race.withPlayer) {
    if (race.endTimer > 0) {
      race.endTimer -= dt;
      // Online, only wait for the humans who are still in the race
      const waiting = race.racers.some((r) => !r.finished && !r.left && (!race.net || r.human));
      if (race.endTimer <= 0 || !waiting) showResults();
    }
  } else if (race.finishCount >= 1 && race.racers.every((r) => r.finished || r.x > t.finishX + 600) || race.time > 70) {
    newRace(false);
  }
}

// ---------------------------------------------------------------------------
// Effects helpers
// ---------------------------------------------------------------------------
function burst(x, y, n, color) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = rand(80, 380);
    particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 600, life: rand(0.3, 0.7), max: 0.7, size: rand(3, 7), color });
  }
}
function puff(x, y, n, color) {
  for (let i = 0; i < n; i++) {
    particles.push({ x: x + rand(-10, 10), y, vx: rand(-90, 90), vy: rand(-80, -10), life: 0.35, max: 0.35, size: rand(4, 8), color });
  }
}
function ring(x, y, color) {
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    particles.push({ x, y, vx: Math.cos(a) * 220, vy: Math.sin(a) * 120, life: 0.35, max: 0.35, size: 4, color });
  }
}
function floatText(x, y, text) { floaters.push({ x, y, text, life: 1 }); }

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
const stars = Array.from({ length: 140 }, () => ({ x: Math.random(), y: Math.random() * 0.7, s: Math.random() * 1.6 + 0.3, tw: Math.random() * 6 }));
const ridge = (n, amp, seed) => {
  const rng = mulberry32(seed); const a = [];
  let v = 0.5;
  for (let i = 0; i < n; i++) { v = clamp(v + (rng() - 0.5) * 0.5, 0, 1); a.push(v * amp); }
  return a;
};
const ridgeFar = ridge(64, 1, 7), ridgeNear = ridge(64, 1, 99);
const cityRng = mulberry32(42);
const city = Array.from({ length: 48 }, () => ({ w: 0.5 + cityRng() * 1.2, h: 0.25 + cityRng() * 0.75, lit: cityRng() }));

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  cssW = window.innerWidth; cssH = window.innerHeight;
  canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
  // Portrait phones show a narrower slice of track so racers stay readable
  scale = Math.min(cssH / VIEW_H, cssW / (cssW < cssH ? 520 : 960));
  viewW = cssW / scale; viewH = cssH / scale;
}

function hueAt(x) {
  const f = race ? clamp(x / race.track.finishX, 0, 1) : 0;
  return 188 + f * 130;
}

function drawBackground(time) {
  const W = cssW, H = cssH;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#05021a');
  g.addColorStop(0.55, '#1b0a3d');
  g.addColorStop(1, '#3d0f52');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  // stars
  for (const s of stars) {
    const x = ((s.x * W - cam.x * scale * 0.02) % W + W) % W;
    ctx.globalAlpha = 0.35 + 0.35 * Math.sin(time * 2 + s.tw);
    ctx.fillStyle = '#fff';
    ctx.fillRect(x, s.y * H, s.s, s.s);
  }
  ctx.globalAlpha = 1;

  // sun
  const horizon = H * 0.62;
  const sr = Math.min(W, H) * 0.22, sx = W * 0.68;
  const sg = ctx.createLinearGradient(0, horizon - sr, 0, horizon);
  sg.addColorStop(0, '#fde047'); sg.addColorStop(0.5, '#fb7185'); sg.addColorStop(1, '#c026d3');
  ctx.save();
  ctx.beginPath(); ctx.arc(sx, horizon, sr, Math.PI, 0); ctx.closePath(); ctx.clip();
  ctx.fillStyle = sg; ctx.fillRect(sx - sr, horizon - sr, sr * 2, sr);
  ctx.fillStyle = '#1b0a3d';
  for (let i = 0; i < 7; i++) {
    const yy = horizon - sr * 0.5 + i * sr * 0.08 + ((time * 8) % (sr * 0.08));
    ctx.fillRect(sx - sr, yy, sr * 2, 2 + i * 1.3);
  }
  ctx.restore();
  ctx.save();
  ctx.globalAlpha = 0.25;
  const glow = ctx.createRadialGradient(sx, horizon, 0, sx, horizon, sr * 2);
  glow.addColorStop(0, '#fb7185'); glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // mountain layers
  const layer = (arr, par, base, amp, fill, stroke) => {
    const seg = W / 12;
    const off = (cam.x * scale * par) % (seg * arr.length);
    const start = Math.floor(off / seg);
    ctx.beginPath(); ctx.moveTo(0, H);
    for (let i = 0; i <= 13; i++) {
      const v = arr[(start + i) % arr.length];
      ctx.lineTo(i * seg - (off % seg), base - v * amp);
    }
    ctx.lineTo(W, H); ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke();
  };
  layer(ridgeFar, 0.05, horizon, H * 0.22, '#170834', 'rgba(167,139,250,0.35)');

  // city skyline
  {
    const par = 0.12, unit = Math.max(26, W / 30);
    let total = 0; for (const b of city) total += b.w * unit;
    let x = -((cam.x * scale * par) % total);
    let i = 0;
    while (x < W) {
      const b = city[i % city.length];
      const bw = b.w * unit, bh = b.h * H * 0.25;
      ctx.fillStyle = '#12062b';
      ctx.fillRect(x, horizon + H * 0.04 - bh, bw - 3, bh + H);
      if (b.lit > 0.4) {
        ctx.fillStyle = `hsla(${hueAt(cam.x)},90%,70%,0.35)`;
        for (let wy = horizon + H * 0.04 - bh + 8; wy < horizon + H * 0.04 - 6; wy += 12) {
          for (let wx = x + 5; wx < x + bw - 8; wx += 9) if ((wx * 7 + wy * 3) % 5 < 2) ctx.fillRect(wx, wy, 3, 4);
        }
      }
      x += bw; i++;
    }
  }
  layer(ridgeNear, 0.22, H * 0.86, H * 0.2, '#0d0424', `hsla(${hueAt(cam.x)},90%,60%,0.4)`);
}

function worldTransform() {
  const sh = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake : 0;
  const k = scale * dpr;
  ctx.setTransform(k, 0, 0, k, (-cam.x + sh) * k, (-cam.y + sh * 0.6) * k);
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawTrack(time) {
  const t = race.track;
  const x0 = cam.x - 50, x1 = cam.x + viewW + 50;
  const bottom = cam.y + viewH + 20;

  for (const s of t.solids) {
    if (s.x + s.w < x0 || s.x > x1) continue;
    const hue = hueAt(s.x);
    if (s.kind === 'ground') {
      const h = Math.max(0, bottom - s.y);
      const g = ctx.createLinearGradient(0, s.y, 0, s.y + 260);
      g.addColorStop(0, `hsl(${hue + 40},60%,16%)`);
      g.addColorStop(1, '#07021a');
      ctx.fillStyle = g;
      ctx.fillRect(s.x, s.y, s.w, h);
      // grid lines
      ctx.strokeStyle = `hsla(${hue},90%,60%,0.12)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = Math.ceil(s.x / 60) * 60; gx < s.x + s.w; gx += 60) { ctx.moveTo(gx, s.y); ctx.lineTo(gx, s.y + 220); }
      for (let gy = s.y + 30; gy < s.y + 220; gy += 34) { ctx.moveTo(s.x, gy); ctx.lineTo(s.x + s.w, gy); }
      ctx.stroke();
      // neon edge
      ctx.strokeStyle = `hsla(${hue},100%,60%,0.25)`; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.moveTo(s.x, s.y + 2); ctx.lineTo(s.x + s.w, s.y + 2); ctx.stroke();
      ctx.strokeStyle = `hsl(${hue},100%,72%)`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(s.x, s.y + 1.5); ctx.lineTo(s.x + s.w, s.y + 1.5); ctx.stroke();
      ctx.strokeStyle = `hsla(${hue},100%,60%,0.5)`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(s.x + 1, s.y); ctx.lineTo(s.x + 1, s.y + 200); ctx.moveTo(s.x + s.w - 1, s.y); ctx.lineTo(s.x + s.w - 1, s.y + 200); ctx.stroke();
    } else {
      const hp = hue + 90;
      roundRect(s.x, s.y, s.w, s.h, 8);
      ctx.fillStyle = `hsla(${hp},60%,18%,0.9)`; ctx.fill();
      ctx.strokeStyle = `hsla(${hp},100%,65%,0.3)`; ctx.lineWidth = 8; ctx.stroke();
      ctx.strokeStyle = `hsl(${hp},100%,72%)`; ctx.lineWidth = 2.5; ctx.stroke();
    }
  }

  // spikes
  for (const sp of t.spikes) {
    if (sp.x + sp.w < x0 || sp.x > x1) continue;
    const n = 3, w = sp.w / n;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      ctx.moveTo(sp.x + i * w, sp.y + sp.h);
      ctx.lineTo(sp.x + i * w + w / 2, sp.y);
      ctx.lineTo(sp.x + (i + 1) * w, sp.y + sp.h);
    }
    ctx.fillStyle = '#3b0a1e'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,46,99,0.35)'; ctx.lineWidth = 7; ctx.stroke();
    ctx.strokeStyle = '#ff2e63'; ctx.lineWidth = 2.2; ctx.stroke();
  }

  // item boxes
  for (const b of t.boxes) {
    if (b.x + b.w < x0 || b.x > x1) continue;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2 + Math.sin(b.spin * 2.5) * 4;
    ctx.save();
    ctx.translate(cx, cy);
    if (b.cool > 0) {
      const k = 1 - clamp(b.cool / 3, 0, 1);
      ctx.globalAlpha = 0.25; ctx.scale(k, k);
    }
    ctx.rotate(Math.sin(b.spin * 1.5) * 0.2);
    roundRect(-b.w / 2, -b.h / 2, b.w, b.h, 8);
    ctx.fillStyle = 'rgba(251,191,36,0.18)'; ctx.fill();
    ctx.strokeStyle = 'rgba(251,191,36,0.35)'; ctx.lineWidth = 8; ctx.stroke();
    ctx.strokeStyle = '#fde047'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = '#fef3c7';
    ctx.font = '900 20px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 1);
    ctx.restore();
  }

  // start & finish lines
  const drawLine = (x, label, checker) => {
    const s = solidUnder(x, -1e4, 1e4, false);
    if (!s || x < x0 - 200 || x > x1 + 200) return;
    const top = s.y - 300;
    for (let y = top, i = 0; y < s.y; y += 14, i++) {
      for (let j = 0; j < 2; j++) {
        ctx.fillStyle = checker ? ((i + j) % 2 ? '#fff' : '#111') : `hsla(${hueAt(x)},100%,70%,${(i + j) % 2 ? 0.8 : 0.15})`;
        ctx.fillRect(x - 14 + j * 14, y, 14, 14);
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = '900 italic 36px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, x, top - 18);
  };
  drawLine(race.racers[race.racers.length - 1].w + 160, 'GO', false);
  drawLine(t.finishX, 'FINISH', true);

  // mines
  for (const m of race.mines) {
    const blinkOn = Math.sin(m.t * 14) > 0;
    ctx.beginPath(); ctx.arc(m.x + m.w / 2, m.y + m.h / 2 + 2, m.w / 2, 0, Math.PI * 2);
    ctx.fillStyle = '#1f1235'; ctx.fill();
    ctx.strokeStyle = '#f97316'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = blinkOn ? '#ff3b3b' : '#5a1010';
    ctx.beginPath(); ctx.arc(m.x + m.w / 2, m.y + 4, 3.5, 0, Math.PI * 2); ctx.fill();
  }
}

function drawRacer(r, time) {
  if (r.left) ctx.globalAlpha = 0.3;
  if (r.invuln > 0 && r.stun <= 0 && Math.floor(time * 20) % 2 === 0) ctx.globalAlpha = 0.45;
  const cx = r.x + r.w / 2, by = r.y + r.h;
  const air = !r.onGround;
  const stretch = air ? clamp(-r.vy / 3000, -0.15, 0.2) : 0;
  const sq = r.squash;
  const sx = 1 + sq * 0.8 - stretch * 0.6, sy = 1 - sq * 0.8 + stretch;
  const lean = clamp(r.vx / 3000, -0.15, 0.18);

  // shadow
  if (!air) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(cx, by + 1, r.w * 0.55, 4, 0, 0, Math.PI * 2); ctx.fill();
  }

  ctx.save();
  ctx.translate(cx, by);
  ctx.rotate(lean);
  ctx.scale(sx, sy);

  // legs
  const run = r.onGround && Math.abs(r.vx) > 20;
  const p = r.phase;
  ctx.strokeStyle = r.color.dark; ctx.lineWidth = 6; ctx.lineCap = 'round';
  const legs = [[-8, 0], [8, Math.PI]];
  for (const [ox, ph] of legs) {
    const swing = run ? Math.sin(p + ph) * 9 : air ? (ox < 0 ? -5 : 6) : 0;
    const lift = run ? Math.max(0, Math.cos(p + ph)) * 6 : air ? 4 : 0;
    ctx.beginPath(); ctx.moveTo(ox * 0.7, -10); ctx.lineTo(ox + swing, -lift); ctx.stroke();
  }

  // body
  const bw = r.w, bh = r.h - 6;
  const bob = run ? Math.abs(Math.sin(p)) * 2.5 : 0;
  ctx.translate(0, -6 - bob);
  const g = ctx.createLinearGradient(0, -bh, 0, 0);
  g.addColorStop(0, r.color.body); g.addColorStop(1, r.color.dark);
  roundRect(-bw / 2, -bh, bw, bh, 13);
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
  // shine
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  roundRect(-bw / 2 + 5, -bh + 4, bw * 0.35, 6, 3); ctx.fill();
  // antenna
  ctx.strokeStyle = r.color.body; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(-4, -bh); ctx.quadraticCurveTo(-10, -bh - 10, -14 - lean * 40, -bh - 12); ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(-14 - lean * 40, -bh - 12, 3, 0, Math.PI * 2); ctx.fill();

  // visor / eyes
  ctx.fillStyle = '#0b0420';
  roundRect(-bw / 2 + 9, -bh + 9, bw - 12, 13, 6); ctx.fill();
  if (r.stun > 0) {
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    for (const ex of [2, 12]) {
      ctx.beginPath(); ctx.moveTo(ex - 3, -bh + 12); ctx.lineTo(ex + 3, -bh + 19); ctx.moveTo(ex + 3, -bh + 12); ctx.lineTo(ex - 3, -bh + 19); ctx.stroke();
    }
  } else {
    const eh = r.blink < 0 ? 1.5 : 7;
    ctx.fillStyle = r.color.body;
    ctx.shadowColor = r.color.body; ctx.shadowBlur = 8;
    roundRect(0, -bh + 15.5 - eh / 2, 5, eh, 2); ctx.fill();
    roundRect(10, -bh + 15.5 - eh / 2, 5, eh, 2); ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.restore();
  ctx.globalAlpha = 1;

  // shield bubble
  if (r.shield > 0) {
    const pulse = 1 + Math.sin(time * 8) * 0.04;
    const fading = r.shield < 1.5 && Math.floor(time * 10) % 2 === 0;
    if (!fading) {
      ctx.beginPath(); ctx.arc(cx, r.y + r.h / 2, r.w * 0.95 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(125,211,252,0.12)'; ctx.fill();
      ctx.strokeStyle = 'rgba(125,211,252,0.8)'; ctx.lineWidth = 2.5; ctx.stroke();
    }
  }
  // stun stars
  if (r.stun > 0) {
    for (let i = 0; i < 3; i++) {
      const a = time * 6 + (i * Math.PI * 2) / 3;
      ctx.fillStyle = '#fde047';
      ctx.font = '14px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('★', cx + Math.cos(a) * 18, r.y - 10 + Math.sin(a) * 5);
    }
  }

  // name tag
  ctx.font = `700 ${r.isPlayer ? 14 : 12}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const label = r.name;
  const tw = ctx.measureText(label).width + 12;
  const ty = r.y - 26 - (r.tagOff || 0);
  roundRect(cx - tw / 2, ty - 13, tw, 18, 9);
  ctx.fillStyle = r.isPlayer ? r.color.body : 'rgba(10,4,30,0.65)'; ctx.fill();
  ctx.fillStyle = r.isPlayer ? '#0b0420' : '#fff';
  ctx.fillText(label, cx, ty + 1);
  if (r.isPlayer) {
    ctx.fillStyle = r.color.body;
    ctx.beginPath(); ctx.moveTo(cx - 5, ty + 5); ctx.lineTo(cx + 5, ty + 5); ctx.lineTo(cx, ty + 10); ctx.fill();
  }
  if (r.item && !r.isPlayer) {
    ctx.font = '14px system-ui';
    ctx.fillText(ITEMS[r.item].icon, cx + tw / 2 + 10, ty + 1);
  }
}

function drawBolt(b) {
  const rng = mulberry32(b.seed | 0);
  ctx.save();
  ctx.globalAlpha = clamp(b.t / 0.35, 0, 1);
  for (const [w, c] of [[10, 'rgba(165,243,252,0.35)'], [3, '#ecfeff']]) {
    ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineJoin = 'round';
    ctx.beginPath();
    let x = b.x + (rng() - 0.5) * 60, y = b.y - 700;
    ctx.moveTo(x, y);
    while (y < b.y) { y += 40 + rng() * 30; x = lerp(x, b.x, 0.3) + (rng() - 0.5) * 50; ctx.lineTo(x, Math.min(y, b.y)); }
    ctx.stroke();
  }
  ctx.restore();
}

function render(time) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawBackground(time);
  if (!race) return;

  worldTransform();
  drawTrack(time);

  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;

  // Draw player last so they're always on top
  // Stack name tags of bunched-up racers so they don't overlap
  const byX = race.racers.slice().sort((a, b) => a.x - b.x);
  byX.forEach((r, i) => {
    r.tagOff = 0;
    for (let j = 0; j < i; j++) {
      const o = byX[j];
      if (Math.abs(o.x - r.x) < 64 && Math.abs(o.y - r.y) < 40 && Math.abs(o.tagOff - r.tagOff) < 1) r.tagOff += 20;
    }
  });
  const order = race.racers.slice().sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
  for (const r of order) drawRacer(r, time);
  for (const b of bolts) drawBolt(b);

  ctx.font = '22px system-ui'; ctx.textAlign = 'center';
  for (const f of floaters) { ctx.globalAlpha = clamp(f.life, 0, 1); ctx.fillText(f.text, f.x, f.y); }
  ctx.globalAlpha = 1;

  // Off-screen indicators for rivals ahead/behind
  if (player) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const marks = [];
    for (const r of race.racers) {
      if (r === player || r.left) continue;
      const sxp = (r.x - cam.x) * scale;
      if (sxp > -20 && sxp < cssW + 20) continue;
      marks.push({ r, right: sxp > cssW, sy: clamp((r.y + r.h / 2 - cam.y) * scale, 90, cssH - 130) });
    }
    // Stack markers on the same side so labels don't overlap
    for (const side of [false, true]) {
      const list = marks.filter((m) => m.right === side).sort((a, b) => a.sy - b.sy);
      for (let i = 1; i < list.length; i++) list[i].sy = Math.max(list[i].sy, list[i - 1].sy + 40);
    }
    for (const { r, right, sy } of marks) {
      const ex = right ? cssW - 18 : 18;
      ctx.fillStyle = r.color.body;
      ctx.beginPath();
      ctx.moveTo(ex + (right ? 10 : -10), sy);
      ctx.lineTo(ex, sy - 10); ctx.lineTo(ex, sy + 10); ctx.fill();
      const dist = Math.round(Math.abs(r.x - player.x) / 50);
      ctx.font = '700 11px system-ui'; ctx.textAlign = right ? 'right' : 'left';
      ctx.fillText(`${r.name} ${dist}m`, right ? ex - 4 : ex + 4, sy + 24);
    }
  }
}

function updateCamera(dt) {
  if (!race) return;
  let focus = player;
  if (!focus) {
    // demo: follow the leader
    focus = race.racers.reduce((a, b) => (b.x > a.x ? b : a));
  }
  const lookAhead = focus.boost > 0 ? 0.24 : 0.3;
  const tx = focus.x - viewW * lookAhead;
  const ty = focus.y - viewH * 0.58;
  cam.x = lerp(cam.x, tx, 1 - Math.pow(0.0001, dt));
  cam.y = lerp(cam.y, Math.min(ty, 560 - viewH * 0.35), 1 - Math.pow(0.02, dt));
  cam.shake = Math.max(0, cam.shake - dt * 40);
}

// ---------------------------------------------------------------------------
// HUD / UI
// ---------------------------------------------------------------------------
const ui = {
  hud: $('#hud'), controls: $('#controls'), menu: $('#menu'), pause: $('#pause'), results: $('#results'),
  lobby: $('#lobby'),
  posNum: $('#posNum'), posSuf: $('#posSuf'), posOf: $('#posOf'), pos: $('#pos'), timer: $('#timer'),
  dots: $('#dots'), itemIcon: $('#itemIcon'), btnItem: $('#btnItem'), countdown: $('#countdown'), toast: $('#toast'),
};
let toastTimer = 0, lastHud = {};

function toast(msg) {
  ui.toast.textContent = msg;
  ui.toast.classList.remove('hidden');
  ui.toast.style.animation = 'none'; void ui.toast.offsetWidth; ui.toast.style.animation = '';
  toastTimer = 1.6;
}
function showCount(text, go) {
  ui.countdown.classList.remove('hidden');
  ui.countdown.innerHTML = `<span style="color:${go ? '#a3e635' : '#fff'}">${text}</span>`;
  Sound.beep(go);
  if (go) setTimeout(() => ui.countdown.classList.add('hidden'), 900);
}

function buildDots() {
  ui.dots.innerHTML = '';
  for (const r of race.racers) {
    const d = document.createElement('div');
    d.className = 'd' + (r.isPlayer ? ' me' : '');
    d.style.background = r.color.body;
    ui.dots.appendChild(d);
    r.dot = d;
  }
}

function updateHud(dt) {
  if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) ui.toast.classList.add('hidden'); }
  if (mode !== 'race' || !player) return;
  const rank = rankOf(player);
  if (lastHud.rank !== rank) {
    ui.posNum.textContent = rank; ui.posSuf.textContent = ordinal(rank);
    ui.posOf.textContent = '/' + race.racers.length;
    ui.pos.classList.toggle('first', rank === 1);
    lastHud.rank = rank;
  }
  ui.timer.textContent = fmtTime(player.finished ? player.time : race.time);
  const fx = race.track.finishX;
  for (const r of race.racers) r.dot.style.left = `${clamp(r.x / fx, 0, 1) * 100}%`;
  const item = player.item;
  if (lastHud.item !== item) {
    ui.itemIcon.textContent = item ? ITEMS[item].icon : '';
    ui.btnItem.classList.toggle('ready', !!item);
    lastHud.item = item;
  }
}

function setScreen(name) {
  ui.menu.classList.toggle('hidden', name !== 'menu');
  ui.results.classList.toggle('hidden', name !== 'results');
  ui.lobby.classList.toggle('hidden', name !== 'lobby');
  ui.pause.classList.add('hidden');
  const racing = name === 'race';
  ui.hud.classList.toggle('hidden', !racing);
  ui.controls.classList.toggle('hidden', !racing);
  ui.countdown.classList.add('hidden');
}

function startRace() {
  Sound.init();
  settings.name = $('#nameInput').value.trim().slice(0, 12);
  localStorage.setItem('neonsprint.name', settings.name);
  mode = 'race'; paused = false; lastHud = {};
  newRace(true);
  buildDots();
  setScreen('race');
  canvas.focus?.();
}

function showResults() {
  if (mode !== 'race') return;
  mode = 'results';
  const me = rankOf(player);
  record.races++;
  if (me === 1) record.wins++;
  if (me <= 3) record.podiums++;
  localStorage.setItem('neonsprint.record', JSON.stringify(record));

  $('#resultTitle').textContent = me === 1 ? '🏆 You win!' : me <= 3 ? `${me}${ordinal(me)} place, nice!` : 'Better luck next time';
  $('#btnAgain').textContent = race.net ? 'Back to lobby ▶' : 'Race again ▶';
  $('#btnMenu').textContent = race.net ? 'Leave room' : 'Menu';
  renderStandings(true);
  setScreen('results');
  submitDaily(me);
}

function renderStandings(animate) {
  const list = race.racers.slice().sort((a, b) => (ahead(a, b) ? -1 : ahead(b, a) ? 1 : 0));
  const ol = $('#standings'); ol.innerHTML = '';
  list.forEach((r, i) => {
    const li = document.createElement('li');
    if (r.isPlayer) li.className = 'me';
    li.style.animationDelay = animate ? `${i * 0.08}s` : '0s';
    if (!animate) li.style.animation = 'none';
    const time = r.finished ? fmtTime(r.time) : r.left ? 'left' : `${Math.max(0, Math.round((race.track.finishX - r.x) / 50))}m left`;
    li.innerHTML = `<span class="place">${i + 1}${ordinal(i + 1)}</span><span class="dot" style="background:${r.color.body}"></span><span></span><span class="time">${time}</span>`;
    li.children[2].textContent = r.name + (r.isPlayer && r.name !== 'You' ? ' (you)' : '');
    ol.appendChild(li);
  });
}

async function submitDaily(place) {
  const el = $('#resultBoard');
  const thisRace = race;
  if (!race.daily || !Board.enabled || !player.finished) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.innerHTML = '<div class="msg">Posting your time to today\'s leaderboard…</div>';
  const date = race.daily;
  const timeMs = Math.round(player.time * 1000);
  try {
    await Board.submit({
      track_date: date,
      player_name: (settings.name || 'Racer').slice(0, 12),
      time_ms: timeMs,
      place,
      difficulty: settings.difficulty,
      color: settings.color,
    });
    const best = Math.min(timeMs, (await Board.myBest(date)) ?? timeMs);
    const [rows, rank] = await Promise.all([Board.top(date, 10), Board.rankFor(date, best)]);
    if (race !== thisRace || mode !== 'results') return;
    const note = timeMs <= best ? 'New personal best today!' : `Your best today: ${fmtTime(best / 1000)}`;
    el.innerHTML = `<h3>Daily top 10 · you're #${rank ?? '?'}</h3><div class="msg" style="padding:0 0 4px">${note}</div><div class="list"></div>`;
    renderBoard(el.querySelector('.list'), rows, 'No times yet');
    el.querySelector('.list').className = 'board';
  } catch (err) {
    console.warn(err);
    if (race === thisRace) el.innerHTML = '<div class="msg">Couldn\'t reach the leaderboard. Your time wasn\'t posted.</div>';
  }
}

async function openBoard() {
  const date = todayUTC();
  $('#boardOverlay').classList.remove('hidden');
  $('#boardDate').textContent = `Daily challenge for ${date} (UTC) · new track every day`;
  const list = $('#boardList');
  list.innerHTML = '<div class="msg">Loading…</div>';
  try {
    renderBoard(list, await Board.top(date, 20), 'No times yet today. Be the first!');
  } catch (err) {
    console.warn(err);
    list.innerHTML = '<div class="msg">Couldn\'t reach the leaderboard.</div>';
  }
}

function goMenu() {
  mode = 'menu'; paused = false;
  newRace(false);
  setScreen('menu');
  renderStats();
}

const pauseOpen = () => !ui.pause.classList.contains('hidden');
function setPaused(p) {
  if (mode !== 'race') return;
  $('#pause h2').textContent = race.net ? 'Race in progress' : 'Paused';
  $('#btnResume').textContent = race.net ? 'Back to race' : 'Resume';
  $('#btnQuit').textContent = race.net ? 'Leave race' : 'Quit to menu';
  paused = race.net ? false : p;    // online races keep running
  ui.pause.classList.toggle('hidden', !p);
}

function renderStats() {
  $('#stats').textContent = record.races
    ? `Races: ${record.races} · Wins: ${record.wins} · Podiums: ${record.podiums}`
    : '';
}

function buildMenu() {
  $('#nameInput').value = settings.name;
  const sw = $('#swatches');
  COLORS.forEach((c, i) => {
    const b = document.createElement('button');
    b.className = 'swatch' + (i === settings.color ? ' on' : '');
    b.style.background = `linear-gradient(160deg, ${c.body}, ${c.dark})`;
    b.style.color = c.body;
    b.setAttribute('aria-label', `Color ${i + 1}`);
    b.onclick = () => {
      settings.color = i; localStorage.setItem('neonsprint.color', i);
      sw.querySelectorAll('.swatch').forEach((el, j) => el.classList.toggle('on', j === i));
    };
    sw.appendChild(b);
  });
  document.querySelectorAll('#difficulty button').forEach((b) => {
    b.classList.toggle('on', b.dataset.d === settings.difficulty);
    b.onclick = () => {
      settings.difficulty = b.dataset.d; localStorage.setItem('neonsprint.diff', b.dataset.d);
      document.querySelectorAll('#difficulty button').forEach((x) => x.classList.toggle('on', x === b));
    };
  });
  const syncTrack = () => {
    document.querySelectorAll('#trackMode button').forEach((x) => x.classList.toggle('on', x.dataset.t === settings.trackMode));
    $('#trackNote').textContent = settings.trackMode === 'daily'
      ? `Same track for everyone today (resets 00:00 UTC)${Board.enabled ? ' · finish to post your time' : ''}`
      : 'A brand-new track every race · not on the leaderboard';
  };
  document.querySelectorAll('#trackMode button').forEach((b) => {
    b.onclick = () => { settings.trackMode = b.dataset.t; localStorage.setItem('neonsprint.track', b.dataset.t); syncTrack(); };
  });
  syncTrack();
  $('#btnBoard').classList.toggle('hidden', !Board.enabled);
  $('#btnBoard').onclick = openBoard;
  $('#btnBoardClose').onclick = () => $('#boardOverlay').classList.add('hidden');
  $('#btnStart').onclick = startRace;
  $('#btnAgain').onclick = () => (race && race.net && mp ? goLobby() : startRace());
  $('#btnMenu').onclick = () => { if (mp) leaveRoom(); goMenu(); };
  $('#btnResume').onclick = () => setPaused(false);
  $('#btnQuit').onclick = () => {
    if (race && race.net && mp) { mpSend('quit', {}); goLobby(); } else goMenu();
  };
  $('#btnPause').onclick = () => setPaused(!pauseOpen());
  buildLobby();
  const mute = $('#btnMute');
  const syncMute = () => { mute.textContent = Sound.muted ? '🔇' : '🔊'; };
  syncMute();
  mute.onclick = () => { Sound.init(); Sound.muted = !Sound.muted; localStorage.setItem('neonsprint.muted', Sound.muted ? '1' : '0'); syncMute(); mute.blur(); };
  renderStats();
}

// ---------------------------------------------------------------------------
// Multiplayer: private rooms (see net.js for the transport)
// ---------------------------------------------------------------------------
const NET_HZ = 8;           // position updates per second (keeps Supabase message use low)
const MAX_HUMANS = 4;
let mp = null;              // { room, code, me, peers, isHost, sendT, status, starting }
let mineSeq = 0;

function mpSend(type, data) { if (mp && mp.room) mp.room.send(type, data); }
function findRacer(id) { return race ? race.racers.find((r) => r.id === id) : null; }

function mpSetStatus(st) {
  if (!mp) return;
  mp.status[mp.me.id] = st;
  mpSend('status', { s: st });
  renderLobby();
}

// Send our own racer (and, on the host, the computer racers)
function mpTick(dt) {
  if (!mp) return;
  mp.sendT += dt;
  if (mp.sendT < 1 / NET_HZ) return;
  mp.sendT = 0;
  const rs = race.racers.filter((r) => !r.remote && !r.left).map((r) => ({
    i: r.id, x: Math.round(r.x), y: Math.round(r.y), vx: Math.round(r.vx), vy: Math.round(r.vy),
    g: r.onGround ? 1 : 0, b: +r.boost.toFixed(2), sh: +r.shield.toFixed(1), st: +r.stun.toFixed(2), it: r.item || 0,
  }));
  if (rs.length) mpSend('state', { r: rs });
}

// Draw other players from their latest update, projected forward and smoothed
function updateRemote(r, dt) {
  const n = r.net;
  if (n && !r.left) {
    const age = Math.min((performance.now() - n.t) / 1000, 0.5);
    const tx = n.x + n.vx * age;
    const ya = n.g ? 0 : Math.min(age, 0.15);
    const ty = n.y + n.vy * ya + 0.5 * GRAVITY * ya * ya;
    if (Math.abs(tx - r.x) > 400 || Math.abs(ty - r.y) > 400) { r.x = tx; r.y = ty; }
    else { const k = 1 - Math.pow(0.0001, dt); r.x = lerp(r.x, tx, k); r.y = lerp(r.y, ty, k); }
    r.vx = n.vx; r.vy = n.vy; r.onGround = n.g;
  }
  r.boost = Math.max(0, r.boost - dt);
  r.shield = Math.max(0, r.shield - dt);
  r.stun = Math.max(0, r.stun - dt);
  r.squash *= Math.pow(0.0005, dt);
  animate(r, dt);
}

function mpOnMessage(type, d, from) {
  if (!mp || !d) return;
  if (type === 'status') { mp.status[from] = d.s; renderLobby(); return; }
  if (type === 'start') {
    if (mode === 'race' && player && !player.finished) return;   // still busy with a race
    if (!Array.isArray(d.slots) || !d.slots.some((sl) => sl.id === mp.me.id)) {
      setLobbyNote('A race started without you (room full). You\'ll be in the next one.');
      return;
    }
    startNetRace(d);
    return;
  }
  if (!race || !race.net) return;
  if (type === 'state') {
    for (const s of d.r || []) {
      const r = findRacer(s.i);
      if (!r || !r.remote) continue;
      r.net = { x: s.x, y: s.y, vx: s.vx, vy: s.vy, g: !!s.g, t: performance.now() };
      r.boost = s.b || 0; r.shield = s.sh || 0; r.stun = s.st || 0; r.item = s.it || null;
    }
  } else if (type === 'zap') {
    let any = false;
    for (const o of race.racers) {
      if (o.id === d.f || o.finished || o.left || o.x <= d.x) continue;
      bolts.push({ x: o.x + o.w / 2, y: o.y + o.h / 2, t: 0.35, seed: Math.random() * 1000 });
      if (!o.remote) hit(o, 1.1, 'zap');
      any = true;
    }
    if (any) Sound.zap();
    if (player && !player.remote && !player.finished && player.x > d.x) cam.shake = Math.max(cam.shake, 6);
  } else if (type === 'mine') {
    race.mines.push({ id: d.id, x: d.x, y: d.y, w: 22, h: 20, vy: 0, owner: findRacer(d.o), arm: 0.6, t: 0 });
  } else if (type === 'mineHit') {
    const i = race.mines.findIndex((m) => m.id === d.id);
    if (i >= 0) {
      const m = race.mines[i];
      race.mines.splice(i, 1);
      burst(m.x + m.w / 2, m.y + m.h / 2, 26, '#f97316');
      if (player && Math.abs(m.x - player.x) < viewW) Sound.boom();
    }
  } else if (type === 'finish') {
    const r = findRacer(d.id);
    if (r && !r.finished && typeof d.time === 'number') {
      markFinished(r, d.time);
      burst(race.track.finishX, r.y, 30, r.color.body);
      if (mode === 'results') renderStandings(false);
    }
  } else if (type === 'quit') {
    const r = findRacer(from);
    if (r && !r.finished && !r.left) { r.left = true; toast(`${r.name} left the race`); }
    if (mode === 'results') renderStandings(false);
  }
}

function mpOnPeers(list) {
  if (!mp) return;
  const seen = new Set();
  const peers = list.filter((p) => p && p.id && !seen.has(p.id) && seen.add(p.id))
    .sort((a, b) => (a.joinedAt - b.joinedAt) || (a.id < b.id ? -1 : 1));
  const before = new Set(mp.peers.map((p) => p.id));
  const wasHost = mp.isHost;
  mp.peers = peers;
  mp.isHost = peers.length > 0 && peers[0].id === mp.me.id;

  // Too many people: the latest arrivals can't play
  const myIndex = peers.findIndex((p) => p.id === mp.me.id);
  if (myIndex >= MAX_HUMANS && !(race && race.net && player)) {
    leaveRoom();
    setLobbyNote('That room is full (4 players).');
    renderLobby();
    return;
  }
  // Tell newcomers what we're doing
  if (peers.some((p) => !before.has(p.id) && p.id !== mp.me.id)) mpSend('status', { s: mp.status[mp.me.id] || 'lobby' });

  if (race && race.net) {
    for (const r of race.racers) {
      if (r.human && !r.isPlayer && !r.finished && !r.left && !peers.some((p) => p.id === r.id)) {
        r.left = true;
        toast(`${r.name} disconnected`);
      }
    }
    // Host left mid-race: the new host takes over the computer racers
    if (mp.isHost && !wasHost) {
      for (const r of race.racers) {
        if (r.human || !r.remote) continue;
        r.remote = false;
        r.safe = race.track.solids.filter((s) => s.kind === 'ground' && s.x <= r.x).pop() || race.track.solids[0];
        r.safeX = r.x;
      }
    }
    if (mode === 'results') renderStandings(false);
  }
  renderLobby();
}

function startNetRace(d) {
  Sound.init();
  mode = 'race'; paused = false; lastHud = {};
  for (const sl of d.slots) if (sl.kind === 'human') mp.status[sl.id] = 'racing';
  newRace(true, d);
  buildDots();
  setScreen('race');
}

// Each player keeps their chosen color unless someone who joined earlier already has it
function resolveColors(peers, used) {
  return peers.map((p) => {
    let c = Number.isInteger(p.color) && p.color >= 0 && p.color < COLORS.length ? p.color : 0;
    if (used.has(c)) c = COLORS.findIndex((_, i) => !used.has(i));
    used.add(c);
    return c;
  });
}

function hostStart() {
  if (!mp || !mp.isHost) return;
  const used = new Set();
  const freeColor = () => COLORS.findIndex((_, i) => !used.has(i));
  const humans = mp.peers.slice(0, MAX_HUMANS);
  const colors = resolveColors(humans, used);
  const slots = humans.map((p, i) => ({ id: p.id, name: String(p.name || 'Racer').slice(0, 12), color: colors[i], kind: 'human' }));
  const names = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
  const diff = DIFFICULTY[settings.difficulty] || DIFFICULTY.normal;
  while (slots.length < 4) {
    const c = freeColor(); used.add(c);
    slots.push({ id: `bot${slots.length}`, name: names[slots.length], color: c, kind: 'bot', skill: +(diff.skill * rand(0.97, 1.02)).toFixed(3) });
  }
  const payload = { seed: (Math.random() * 1e9) | 0, difficulty: settings.difficulty, slots };
  mpSend('start', payload);
  startNetRace(payload);
}

function newPeerId() {
  const a = new Uint8Array(8); crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function setRoomInUrl(code) {
  const q = new URLSearchParams(location.search);
  if (code) q.set('room', code); else q.delete('room');
  const qs = q.toString();
  history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : '') + location.hash);
}

function inviteLink(code) {
  const q = new URLSearchParams(location.search);
  q.set('room', code);
  return `${location.origin}${location.pathname}?${q.toString()}`;
}

async function enterRoom(code) {
  if (mp) await leaveRoom();
  settings.name = $('#nameInput').value.trim().slice(0, 12);
  localStorage.setItem('neonsprint.name', settings.name);
  const me = { id: newPeerId(), name: settings.name || 'Racer', color: settings.color, joinedAt: Date.now() };
  const state = { code, me, peers: [], isHost: false, sendT: 0, status: { [me.id]: 'lobby' }, room: null, connecting: true };
  mp = state;
  setLobbyNote('Connecting…');
  renderLobby();
  const room = Net.open(code, me, {
    onMessage: (t, d, f) => { if (mp === state) mpOnMessage(t, d, f); },
    onPeers: (p) => { if (mp === state) mpOnPeers(p); },
    onStatus: (st) => { if (mp === state && st !== 'SUBSCRIBED') setLobbyNote('Connection lost. Trying to reconnect…'); },
  });
  state.room = room;
  try {
    await room.connect();
  } catch (err) {
    console.warn(err);
    if (mp === state) mp = null;
    room.leave();
    setLobbyNote('Couldn\'t connect to the room. Check your connection and try again.');
    renderLobby();
    return;
  }
  if (mp !== state) { room.leave(); return; }
  state.connecting = false;
  setRoomInUrl(code);
  setLobbyNote('');
  renderLobby();
}

async function leaveRoom() {
  const state = mp;
  mp = null;
  setRoomInUrl(null);
  if (state && state.room) await state.room.leave();
}

function setLobbyNote(text) { $('#lobbyNote').textContent = text; }

function renderLobby() {
  const inRoom = !!mp && !mp.connecting;
  $('#lobbyJoin').classList.toggle('hidden', !!mp);
  $('#lobbyRoom').classList.toggle('hidden', !inRoom);
  $('#btnLobbyLeave').textContent = mp ? 'Leave room' : 'Back';
  if (!inRoom) return;
  $('#roomCode').textContent = mp.code;
  const list = $('#lobbyPlayers');
  list.innerHTML = '';
  const colors = resolveColors(mp.peers.slice(0, MAX_HUMANS), new Set());
  mp.peers.slice(0, MAX_HUMANS).forEach((p, i) => {
    const row = document.createElement('div');
    row.className = 'row' + (p.id === mp.me.id ? ' me' : '');
    row.innerHTML = '<span class="rank"></span><span class="dot"></span><span class="name"></span><span class="diff"></span><span class="time"></span>';
    row.children[0].textContent = `P${i + 1}`;
    row.children[1].style.background = COLORS[colors[i]].body;
    row.children[2].textContent = String(p.name || 'Racer').slice(0, 12) + (p.id === mp.me.id ? ' (you)' : '');
    row.children[3].textContent = i === 0 ? '👑 host' : '';
    row.children[4].textContent = mp.status[p.id] === 'racing' ? 'racing…' : '';
    list.appendChild(row);
  });
  const bots = Math.max(0, 4 - Math.min(mp.peers.length, MAX_HUMANS));
  const racing = mp.peers.some((p) => p.id !== mp.me.id && mp.status[p.id] === 'racing');
  const start = $('#btnLobbyStart');
  start.classList.toggle('hidden', !mp.isHost);
  start.disabled = racing;
  start.textContent = racing ? 'Waiting for racers to finish…' : 'Start race ▶';
  $('#lobbyNote').textContent = mp.isHost
    ? (mp.peers.length < 2 ? 'Share the code or invite link with friends.' : 'Everyone in? Start when ready.') + (bots ? ` ${bots} computer racer${bots > 1 ? 's' : ''} will join.` : '')
    : 'Waiting for the host to start the race…';
}

function openLobby() {
  settings.name = $('#nameInput').value.trim().slice(0, 12);
  mode = mode === 'race' ? 'menu' : mode;
  setScreen('lobby');
  setLobbyNote('');
  renderLobby();
  if (!mp) setTimeout(() => $('#roomInput').focus(), 50);
}

function goLobby() {
  mode = 'menu'; paused = false;
  newRace(false);
  setScreen('lobby');
  mpSetStatus('lobby');
}

function joinFromInput() {
  const code = Net.cleanCode($('#roomInput').value);
  if (code.length !== 5) { setLobbyNote('Room codes are 5 characters.'); return; }
  enterRoom(code);
}

function buildLobby() {
  $('#btnFriends').classList.toggle('hidden', !Net.available);
  $('#btnFriends').onclick = openLobby;
  $('#btnCreateRoom').onclick = () => enterRoom(Net.newCode());
  $('#btnJoinRoom').onclick = joinFromInput;
  $('#roomInput').addEventListener('input', (e) => { e.target.value = Net.cleanCode(e.target.value); });
  $('#btnLobbyStart').onclick = hostStart;
  $('#btnLobbyLeave').onclick = async () => { await leaveRoom(); goMenu(); };
  $('#btnCopyLink').onclick = async () => {
    const link = inviteLink(mp.code);
    try { await navigator.clipboard.writeText(link); setLobbyNote('Invite link copied!'); }
    catch (e) { setLobbyNote(link); }
  };
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
function pressJump() { Sound.init(); input.jumpBuf = 0.13; input.jumpHeld = true; }
function releaseJump() { input.jumpHeld = false; }
function pressItem() { input.itemPressed = true; }

window.addEventListener('keydown', (e) => {
  if (!ui.lobby.classList.contains('hidden')) {
    if (e.code === 'Enter' && e.target.id === 'roomInput') joinFromInput();
    else if (e.code === 'Escape') $('#btnLobbyLeave').click();
    return;
  }
  if (e.target.tagName === 'INPUT') { if (e.code === 'Enter') startRace(); return; }
  const k = e.code;
  if (!$('#boardOverlay').classList.contains('hidden')) {
    if (k === 'Escape') $('#boardOverlay').classList.add('hidden');
    return;
  }
  if (k === 'Space' || k === 'ArrowUp' || k === 'KeyW') {
    e.preventDefault();
    if (mode === 'menu' && k === 'Space') { startRace(); return; }
    if (!e.repeat) pressJump();
  } else if (k === 'KeyE' || k === 'ShiftLeft' || k === 'ShiftRight' || k === 'KeyX') {
    pressItem();
  } else if (k === 'Escape' || k === 'KeyP') {
    setPaused(!pauseOpen());
  } else if (k === 'KeyM') {
    $('#btnMute').click();
  } else if (k === 'Enter') {
    e.preventDefault();
    if (mode === 'results') $('#btnAgain').click();
    else if (mode === 'menu') startRace();
  }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') releaseJump();
});

const bindHold = (el, down, up) => {
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.classList.add('pressed'); down(); });
  const end = () => { el.classList.remove('pressed'); up && up(); };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('pointerleave', end);
};
bindHold($('#btnJump'), pressJump, releaseJump);
bindHold($('#btnItem'), pressItem);
canvas.addEventListener('pointerdown', (e) => { if (mode === 'race') { e.preventDefault(); pressJump(); } });
canvas.addEventListener('pointerup', releaseJump);
window.addEventListener('pagehide', () => {
  if (!mp) return;
  if (race && race.net && player && !player.finished) mpSend('quit', {});
  mp.room.leave();
});
document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });
window.addEventListener('resize', resize);

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
let lastT = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  if (!paused) {
    // (the world keeps running behind the menu and results panels)
    acc += dt;
    while (acc >= STEP) { update(STEP); acc -= STEP; }
    updateCamera(dt);
  }
  updateHud(dt);
  render(now / 1000);
  requestAnimationFrame(frame);
}

resize();
buildMenu();
newRace(false);
setScreen('menu');
{
  const code = Net.cleanCode(new URLSearchParams(location.search).get('room'));
  if (code.length === 5 && Net.available) { openLobby(); enterRoom(code); }
}
requestAnimationFrame(frame);

// Expose for debugging / automated tests
window.__neon = { get race() { return race; }, get player() { return player; }, get mode() { return mode; }, get mp() { return mp; }, input, update, startRace };
