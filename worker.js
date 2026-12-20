// THE TANK AMBATUKAM - server relay multiplayer 1v1 di Cloudflare Workers + Durable Objects.
// Satu Durable Object = satu room (kode 4 karakter). Hanya meneruskan pesan antar 2 pemain.

const MAX_PER_ROOM = 2;
const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(+v) ? +v : 0));
const str = (v, n) => String(v == null ? '' : v).slice(0, n);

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

export class Room {
  constructor(ctx, env) {
    this.clients = new Map(); // id -> client
    this.nextId = 1;
  }

  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Butuh WebSocket', { status: 426 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    this.handle(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  send(ws, o) {
    try { if (ws.readyState === 1) ws.send(JSON.stringify(o)); } catch (e) {}
  }
  others(id) {
    return [...this.clients.values()].filter((c) => c.id !== id);
  }

  handle(ws) {
    const c = { ws, id: 'p' + this.nextId++, joined: false, creator: false, presence: {}, n: 0, w: 0 };

    ws.addEventListener('message', (ev) => {
      const raw = ev.data;
      if (typeof raw !== 'string' || raw.length > 2048) return;
      const now = Date.now();
      if (now - c.w > 1000) { c.w = now; c.n = 0; }
      if (++c.n > 90) return;
      let m;
      try { m = JSON.parse(raw); } catch (e) { return; }
      if (!m || typeof m.t !== 'string') return;

      if (m.t === 'join') {
        if (c.joined) return;
        const size = this.clients.size;
        if (m.create) {
          if (size > 0) return this.send(ws, { t: 'err', code: 'exists', m: 'Kode room sudah dipakai' });
          c.creator = true;
        } else {
          if (size === 0) return this.send(ws, { t: 'err', code: 'notfound', m: 'Room tidak ditemukan' });
          if (size >= MAX_PER_ROOM) return this.send(ws, { t: 'err', code: 'full', m: 'Room sudah penuh' });
        }
        c.joined = true;
        this.clients.set(c.id, c);
        this.send(ws, { t: 'welcome', id: c.id, peers: this.others(c.id).map((o) => ({ id: o.id, p: o.presence })) });
        for (const o of this.others(c.id)) this.send(o.ws, { t: 'joined', id: c.id, p: c.presence });
        return;
      }
      if (!c.joined) return;

      if (m.t === 'pres') {
        const d = cleanPresence(m.d);
        Object.assign(c.presence, d);
        for (const o of this.others(c.id)) this.send(o.ws, { t: 'pres', id: c.id, d });
      } else if (m.t === 'ev') {
        const k = str(m.k, 8);
        if (k === 'go' && !c.creator) return;
        const d = cleanEvent(k, m.d);
        if (!d) return;
        for (const o of this.others(c.id)) this.send(o.ws, { t: 'ev', id: c.id, k, d });
      }
    });

    const bye = () => {
      if (!this.clients.delete(c.id)) return;
      for (const o of this.others(c.id)) this.send(o.ws, { t: 'left', id: c.id });
    };
    ws.addEventListener('close', bye);
    ws.addEventListener('error', bye);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = url.pathname.match(/^\/room\/([A-Za-z0-9]{4})$/);
    if (!m) {
      return new Response('THE TANK AMBATUKAM server OK', {
        headers: { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*' },
      });
    }
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Butuh WebSocket', { status: 426 });
    const id = env.ROOMS.idFromName(m[1].toUpperCase());
    return env.ROOMS.get(id).fetch(request);
  },
};
