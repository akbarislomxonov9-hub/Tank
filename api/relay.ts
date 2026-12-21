interface VercelReq {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface VercelRes {
  status(code: number): VercelRes;
  json(data: unknown): void;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

interface RelayEnvelope {
  seq: number;
  ts: number;
  senderId: string;
  targetId?: string;
  type: string;
  payload: unknown;
}

interface RelayChannel {
  code: string;
  hostId: string;
  serverName: string;
  hostName: string;
  hostHero: string;
  mode: string;
  mapId: string;
  status: 'waiting' | 'playing' | 'finished';
  locked: boolean;
  playerCount: number;
  maxPlayers: number;
  pendingCount: number;
  createdAt: number;
  nextSeq: number;
  updatedAt: number;
  messages: RelayEnvelope[];
}

declare global {
  var __TQ_RELAY_CHANNELS__: Map<string, RelayChannel> | undefined;
}

const channels: Map<string, RelayChannel> =
  globalThis.__TQ_RELAY_CHANNELS__ || new Map<string, RelayChannel>();
globalThis.__TQ_RELAY_CHANNELS__ = channels;

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const INDEX_KEY = 'tq_room_index_v1';

async function kvGetIndex(): Promise<string[]> {
  if (!KV_URL || !KV_TOKEN) {
    return Array.from(channels.keys());
  }
  try {
    const resp = await fetch(`${KV_URL}/get/${encodeURIComponent(INDEX_KEY)}`, {
      headers: { Authorization: `Bearer ${KV_TOKEN}` },
    });
    if (!resp.ok) return Array.from(channels.keys());
    const data = (await resp.json()) as { result?: string | null };
    if (!data.result) return Array.from(channels.keys());
    const parsed = JSON.parse(data.result);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return Array.from(channels.keys());
  }
}

async function kvSetIndex(codes: string[]): Promise<void> {
  if (!KV_URL || !KV_TOKEN) return;
  try {
    const unique = Array.from(new Set(codes)).slice(-80);
    await fetch(
      `${KV_URL}/set/${encodeURIComponent(INDEX_KEY)}/${encodeURIComponent(JSON.stringify(unique))}?EX=3600`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${KV_TOKEN}` },
      },
    );
  } catch {
    // Ignore KV index update errors
  }
}

async function kvGet(key: string): Promise<RelayChannel | null> {
  if (!KV_URL || !KV_TOKEN) {
    return channels.get(key) || null;
  }
  try {
    const resp = await fetch(`${KV_URL}/get/${encodeURIComponent(`tq_room_${key}`)}`, {
      headers: { Authorization: `Bearer ${KV_TOKEN}` },
    });
    if (!resp.ok) return channels.get(key) || null;
    const data = (await resp.json()) as { result?: string | null };
    if (!data.result) return null;
    return JSON.parse(data.result) as RelayChannel;
  } catch {
    return channels.get(key) || null;
  }
}

async function kvSet(key: string, channel: RelayChannel, registerInIndex = false): Promise<void> {
  channels.set(key, channel);
  if (!KV_URL || !KV_TOKEN) return;
  try {
    const serialized = JSON.stringify(channel);
    await fetch(
      `${KV_URL}/set/${encodeURIComponent(`tq_room_${key}`)}/${encodeURIComponent(serialized)}?EX=3600`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${KV_TOKEN}` },
      },
    );
    if (registerInIndex) {
      const idx = await kvGetIndex();
      if (!idx.includes(key)) {
        idx.push(key);
        await kvSetIndex(idx);
      }
    }
  } catch {
    // Fallback to in-memory channels
  }
}

async function kvDelete(key: string): Promise<void> {
  channels.delete(key);
  if (!KV_URL || !KV_TOKEN) return;
  try {
    await fetch(`${KV_URL}/del/${encodeURIComponent(`tq_room_${key}`)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KV_TOKEN}` },
    });
    const idx = await kvGetIndex();
    if (idx.includes(key)) {
      await kvSetIndex(idx.filter((c) => c !== key));
    }
  } catch {
    // Ignore delete failure
  }
}

function pruneChannels(): void {
  const now = Date.now();
  for (const [k, ch] of channels.entries()) {
    if (now - ch.updatedAt > 25 * 60 * 1000) {
      channels.delete(k);
    }
  }
  if (channels.size > 400) {
    const oldest = Array.from(channels.entries())
      .sort((a, b) => a[1].updatedAt - b[1].updatedAt)
      .slice(0, channels.size - 300);
    for (const [k] of oldest) channels.delete(k);
  }
}

function normalizeCode(raw: unknown): string {
  const s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.slice(0, 8);
}

function sanitizeLabel(raw: unknown, fallback: string, maxLen = 28): string {
  const clean = String(raw || '').replace(/[\r\n\t<>]/g, ' ').trim().slice(0, maxLen);
  return clean || fallback;
}

function sanitizeMode(raw: unknown): 'duel' | 'squad2' | 'squad4' {
  if (raw === 'squad2' || raw === 'squad4') return raw;
  return 'duel';
}

function sanitizeMap(raw: unknown): 'erangel' | 'miramar' | 'vikendi' | 'sanhok' {
  if (raw === 'miramar' || raw === 'vikendi' || raw === 'sanhok') return raw;
  return 'erangel';
}

function sanitizeHero(raw: unknown): string {
  const allowed = ['t90', 'abrams', 'leopard', 'k2', 'terminator'];
  return allowed.includes(String(raw)) ? String(raw) : 't90';
}

function maxPlayersForMode(mode: string): number {
  if (mode === 'squad2') return 4;
  if (mode === 'squad4') return 8;
  return 2;
}

function toSummary(ch: RelayChannel) {
  return {
    code: ch.code,
    serverName: ch.serverName || `${ch.hostName || 'Arena'} (${ch.code})`,
    hostName: ch.hostName || 'Komandir',
    hostHero: sanitizeHero(ch.hostHero),
    mode: sanitizeMode(ch.mode),
    mapId: sanitizeMap(ch.mapId),
    status: ch.status || 'waiting',
    locked: Boolean(ch.locked),
    playerCount: Math.max(1, Math.min(ch.maxPlayers || maxPlayersForMode(ch.mode), ch.playerCount || 1)),
    maxPlayers: ch.maxPlayers || maxPlayersForMode(ch.mode),
    pendingCount: Math.max(0, Math.min(20, ch.pendingCount || 0)),
    createdAt: ch.createdAt || ch.updatedAt,
  };
}

function parseBody(req: VercelReq): Record<string, unknown> {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  if (typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  return {};
}

export default async function handler(req: VercelReq, res: VercelRes): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  pruneChannels();

  if (req.method === 'GET') {
    const action = String(req.query?.action || 'poll');
    if (action === 'ping') {
      res.status(200).json({ ok: true, mode: 'vercel-relay', kvEnabled: Boolean(KV_URL && KV_TOKEN) });
      return;
    }

    if (action === 'list') {
      const now = Date.now();
      const codes = await kvGetIndex();
      const list: ReturnType<typeof toSummary>[] = [];
      const staleCodes: string[] = [];

      const fetched = await Promise.all(
        codes.slice(-60).map(async (c) => ({ code: c, ch: await kvGet(normalizeCode(c)) })),
      );
      for (const item of fetched) {
        if (!item.ch || now - item.ch.updatedAt > 20 * 60 * 1000) {
          staleCodes.push(item.code);
          continue;
        }
        list.push(toSummary(item.ch));
      }
      if (KV_URL && KV_TOKEN && staleCodes.length > 0) {
        const keep = codes.filter((c) => !staleCodes.includes(c));
        await kvSetIndex(keep);
      }

      list.sort((a, b) => Number(a.locked) - Number(b.locked) || b.createdAt - a.createdAt);
      res.status(200).json({ ok: true, servers: list });
      return;
    }

    const code = normalizeCode(req.query?.code);
    const clientId = String(req.query?.clientId || '').slice(0, 32);
    const afterSeq = Math.max(0, Number(req.query?.afterSeq || 0) || 0);

    if (code.length < 4) {
      res.status(400).json({ ok: false, message: 'Xona kodi noto‘g‘ri.' });
      return;
    }

    const ch = await kvGet(code);
    if (!ch) {
      res.status(404).json({ ok: false, message: `Server "${code}" topilmadi.` });
      return;
    }

    const messages = ch.messages.filter(
      (m) =>
        m.seq > afterSeq &&
        m.senderId !== clientId &&
        (!m.targetId || m.targetId === clientId),
    );

    res.status(200).json({
      ok: true,
      ...toSummary(ch),
      hostId: ch.hostId,
      lastSeq: ch.nextSeq - 1,
      messages,
    });
    return;
  }

  if (req.method === 'POST') {
    const body = parseBody(req);
    const action = String(body.action || '');
    const code = normalizeCode(body.code);
    const clientId = String(body.clientId || '').slice(0, 32);

    if (code.length < 4 || !clientId) {
      res.status(400).json({ ok: false, message: 'Server kodi yoki foydalanuvchi ID noto‘g‘ri.' });
      return;
    }

    if (action === 'create') {
      const mode = sanitizeMode(body.mode);
      const hostName = sanitizeLabel(body.hostName, 'Komandir', 18);
      const serverName = sanitizeLabel(body.serverName, `${hostName} Arenasi`, 28);
      const now = Date.now();
      const ch: RelayChannel = {
        code,
        hostId: clientId,
        serverName,
        hostName,
        hostHero: sanitizeHero(body.hostHero),
        mode,
        mapId: sanitizeMap(body.mapId),
        status: 'waiting',
        locked: false,
        playerCount: 1,
        maxPlayers: maxPlayersForMode(mode),
        pendingCount: 0,
        createdAt: now,
        nextSeq: 1,
        updatedAt: now,
        messages: [],
      };
      await kvSet(code, ch, true);
      res.status(200).json({ ok: true, ...toSummary(ch), hostId: ch.hostId });
      return;
    }

    const ch = await kvGet(code);
    if (!ch) {
      res.status(404).json({ ok: false, message: `Server "${code}" topilmadi.` });
      return;
    }

    if (action === 'close' && ch.hostId === clientId) {
      await kvDelete(code);
      res.status(200).json({ ok: true });
      return;
    }

    if (action === 'meta') {
      if (ch.hostId !== clientId) {
        res.status(403).json({ ok: false, message: 'Faqat server egasi yangilay oladi.' });
        return;
      }
      if (body.mode !== undefined) {
        ch.mode = sanitizeMode(body.mode);
        ch.maxPlayers = maxPlayersForMode(ch.mode);
      }
      if (body.mapId !== undefined) ch.mapId = sanitizeMap(body.mapId);
      if (body.serverName !== undefined) ch.serverName = sanitizeLabel(body.serverName, ch.serverName, 28);
      if (body.hostHero !== undefined) ch.hostHero = sanitizeHero(body.hostHero);
      if (body.status === 'waiting' || body.status === 'playing' || body.status === 'finished') {
        ch.status = body.status;
      }
      if (typeof body.locked === 'boolean') ch.locked = body.locked;
      if (typeof body.playerCount === 'number' && Number.isFinite(body.playerCount)) {
        ch.playerCount = Math.max(1, Math.min(ch.maxPlayers, Math.floor(body.playerCount)));
      }
      if (typeof body.pendingCount === 'number' && Number.isFinite(body.pendingCount)) {
        ch.pendingCount = Math.max(0, Math.min(20, Math.floor(body.pendingCount)));
      }
      ch.updatedAt = Date.now();
      await kvSet(code, ch);
      res.status(200).json({ ok: true, ...toSummary(ch) });
      return;
    }

    if (action === 'send') {
      const msgType = String(body.type || '').slice(0, 48);
      if (!msgType) {
        res.status(400).json({ ok: false, message: 'Xabar turi kerak.' });
        return;
      }

      const rawPayload = body.payload ?? {};
      const serializedSize = JSON.stringify(rawPayload).length;
      if (serializedSize > 180000) {
        res.status(413).json({ ok: false, message: 'Xabar hajmi juda katta.' });
        return;
      }

      ch.messages.push({
        seq: ch.nextSeq++,
        ts: Date.now(),
        senderId: clientId,
        targetId: typeof body.targetId === 'string' ? body.targetId.slice(0, 32) : undefined,
        type: msgType,
        payload: rawPayload,
      });

      if (ch.messages.length > 90) {
        ch.messages = ch.messages.slice(-90);
      }
      ch.updatedAt = Date.now();
      await kvSet(code, ch);
      res.status(200).json({ ok: true, seq: ch.nextSeq - 1 });
      return;
    }

    res.status(400).json({ ok: false, message: 'Noma‘lum amal.' });
    return;
  }

  res.status(405).json({ ok: false, message: 'Method not allowed' });
}
