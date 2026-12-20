// THE TANK AMBATUKAM - server relay multiplayer 1v1 (WebSocket)
// Server hanya meneruskan pesan antar 2 pemain dalam satu room. Tidak ada akun, tidak ada database.
const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const MAX_PER_ROOM = 2;
const rooms = new Map(); // kode -> Map(id -> client)
let nextId = 1;

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*' });
  res.end('THE TANK AMBATUKAM server OK | room aktif: ' + rooms.size);
});

const wss = new WebSocketServer({ server, maxPayload: 2048 });

const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(+v) ? +v : 0));
const str = (v, n) => String(v == null ? '' : v).slice(0, n);

// Hanya field yang dikenal yang boleh lewat
function cleanPresence(d) {
  const o = {};
  if (!d || typeof d !== 'object') return o;
  if ('role' in d) o.role = d.role === 'a' ? 'a' : 'b';
  if ('vi' in d) o.vi = num(d.vi, 0, 7) | 0;
  if ('name' in d) o.name = str(d.name, 12);
  if ('ready' in d) o.ready = !!d.ready;
  if ('hp' in d) o.hp = num(d.hp, 0, 100000);
  for (const k of ['x', 'z']) if (k in d) o[k] = num(d[k], -400, 400);
  for (const k of ['h', 'ty']) if (k in d) o[k] = num(d[k], -1000, 1000);
  if ('el' in d) o.el = num(d.el, -3, 3);
  if ('v' in d) o.v = num(d.v, -200, 200);
  if ('mi' in d) o.mi = num(d.mi, 0, 9) | 0;
  return o;
}

function cleanEvent(k, d) {
  if (k === 'fire') return { mi: num(d && d.mi, 0, 9) | 0 };
  if (k === 'go') {
    return {
      map: d && d.map === 'f' ? 'f' : 'u',
      time: str(d && d.time, 12),
      wx: str(d && d.wx, 12),
      seed: num(d && d.seed, 0, 2e9) | 0,
    };
  }
  return null;
}

function send(ws, o) {
  if (ws.readyState === 1) ws.send(JSON.stringify(o));
}
function others(room, id) {
  return [...room.values()].filter((c) => c.id !== id);
}

wss.on('connection', (ws) => {
  const c = { ws, id: 'p' + nextId++, code: null, presence: {}, alive: true, creator: false, n: 0 };

  // batas pesan per detik (anti-spam)
  const rl = setInterval(() => { c.n = 0; }, 1000);
  ws.on('pong', () => { c.alive = true; });

  ws.on('message', (raw) => {
    if (++c.n > 90) return;
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;

    if (m.t === 'join') {
      if (c.code) return;
      const code = str(m.room, 4).toUpperCase();
      if (!/^[A-Z0-9]{4}$/.test(code)) return send(ws, { t: 'err', code: 'bad', m: 'Kode room harus 4 huruf/angka' });
      let room = rooms.get(code);
      if (m.create) {
        if (room && room.size > 0) return send(ws, { t: 'err', code: 'exists', m: 'Kode room sudah dipakai' });
        room = new Map();
        rooms.set(code, room);
        c.creator = true;
      } else {
        if (!room) return send(ws, { t: 'err', code: 'notfound', m: 'Room ' + code + ' tidak ditemukan' });
        if (room.size >= MAX_PER_ROOM) return send(ws, { t: 'err', code: 'full', m: 'Room sudah penuh' });
      }
      c.code = code;
      room.set(c.id, c);
      send(ws, { t: 'welcome', id: c.id, peers: others(room, c.id).map((o) => ({ id: o.id, p: o.presence })) });
      for (const o of others(room, c.id)) send(o.ws, { t: 'joined', id: c.id, p: c.presence });
      return;
    }

    const room = c.code && rooms.get(c.code);
    if (!room) return;

    if (m.t === 'pres') {
      const d = cleanPresence(m.d);
      Object.assign(c.presence, d);
      for (const o of others(room, c.id)) send(o.ws, { t: 'pres', id: c.id, d });
    } else if (m.t === 'ev') {
      const k = str(m.k, 8);
      if (k === 'go' && !c.creator) return; // hanya pembuat room yang boleh memulai
      const d = cleanEvent(k, m.d);
      if (!d) return;
      for (const o of others(room, c.id)) send(o.ws, { t: 'ev', id: c.id, k, d });
    }
  });

  ws.on('close', () => {
    clearInterval(rl);
    const room = c.code && rooms.get(c.code);
    if (!room) return;
    room.delete(c.id);
    for (const o of others(room, c.id)) send(o.ws, { t: 'left', id: c.id });
    if (room.size === 0) rooms.delete(c.code);
  });
  ws.on('error', () => {});
});

// deteksi koneksi mati
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 25000);
wss.on('connection', (ws) => { ws.isAlive = true; ws.on('pong', () => { ws.isAlive = true; }); });

server.listen(PORT, () => console.log('Server jalan di port ' + PORT));
