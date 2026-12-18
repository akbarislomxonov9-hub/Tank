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
  mode: string;
  mapId: string;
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

async function kvSet(key: string, channel: RelayChannel): Promise<void> {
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
  } catch {
    // Ignore delete failure
  }
}

function pruneChannels(): void {
  const now = Date.now();
  for (const [k, ch] of channels.entries()) {
    if (now - ch.updatedAt > 45 * 60 * 1000) {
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

    const code = normalizeCode(req.query?.code);
    const clientId = String(req.query?.clientId || '').slice(0, 32);
    const afterSeq = Math.max(0, Number(req.query?.afterSeq || 0) || 0);

    if (code.length < 4) {
      res.status(400).json({ ok: false, message: 'Xona kodi noto‘g‘ri.' });
      return;
    }

    const ch = await kvGet(code);
    if (!ch) {
      res.status(404).json({ ok: false, message: `Xona kodi "${code}" topilmadi.` });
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
      code: ch.code,
      hostId: ch.hostId,
      mode: ch.mode,
      mapId: ch.mapId,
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
      res.status(400).json({ ok: false, message: 'Xona kodi yoki foydalanuvchi ID noto‘g‘ri.' });
      return;
    }

    if (action === 'create') {
      const ch: RelayChannel = {
        code,
        hostId: clientId,
        mode: String(body.mode || 'duel'),
        mapId: String(body.mapId || 'erangel'),
        nextSeq: 1,
        updatedAt: Date.now(),
        messages: [],
      };
      await kvSet(code, ch);
      res.status(200).json({ ok: true, code: ch.code, hostId: ch.hostId });
      return;
    }

    const ch = await kvGet(code);
    if (!ch) {
      res.status(404).json({ ok: false, message: `Xona kodi "${code}" topilmadi.` });
      return;
    }

    if (action === 'close' && ch.hostId === clientId) {
      await kvDelete(code);
      res.status(200).json({ ok: true });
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
