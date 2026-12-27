import { Router, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { emitLiveGlobalEvent, registerLiveThreatsSnapshotProvider } from './liveHub.js';

export type ShardThreatKind = 'pirates' | 'interdiction' | 'camped' | 'pvp';

export interface ShardThreat {
  id: string;
  shard: string;
  system: string;
  location_label: string;
  lat_deg?: number | null;
  lon_deg?: number | null;
  kind: ShardThreatKind;
  note: string;
  reported_by: string;
  room_code?: string;
  created_at: number;
  expires_at: number;
}

const THREAT_TTL_MS = 30 * 60 * 1000; // 30 minutos
const DATA_PATH = path.join(process.cwd(), 'data', 'threats.json');

let threats: ShardThreat[] = [];
const sseClients = new Set<Response>();

function loadThreats() {
  try {
    if (fs.existsSync(DATA_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
      if (Array.isArray(parsed)) {
        const now = Date.now();
        threats = parsed.filter((t) => t && typeof t.expires_at === 'number' && t.expires_at > now);
      }
    }
  } catch {
    threats = [];
  }
}

function saveThreats() {
  try {
    fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
    fs.writeFileSync(DATA_PATH, JSON.stringify(threats, null, 2), 'utf8');
  } catch {
    // Ignorar error de disco puntual
  }
}

function pruneExpired(): boolean {
  const now = Date.now();
  const before = threats.length;
  threats = threats.filter((t) => t.expires_at > now);
  if (threats.length !== before) {
    saveThreats();
    return true;
  }
  return false;
}

function broadcast(event: string, data: unknown) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
  emitLiveGlobalEvent(event, data);
}

loadThreats();
registerLiveThreatsSnapshotProvider(() => {
  pruneExpired();
  return threats;
});

setInterval(() => {
  if (pruneExpired()) {
    broadcast('threats', { threats });
  }
}, 30_000);

export const threatRouter = Router();

threatRouter.get('/', (_req: Request, res: Response) => {
  pruneExpired();
  res.json({ threats });
});

threatRouter.get('/stream', (req: Request, res: Response) => {
  pruneExpired();
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  sseClients.add(res);
  res.write(`event: threats\ndata: ${JSON.stringify({ threats })}\n\n`);

  const hb = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(hb);
      sseClients.delete(res);
    }
  }, 20_000);

  req.on('close', () => {
    clearInterval(hb);
    sseClients.delete(res);
  });
});

threatRouter.post('/', (req: Request, res: Response) => {
  pruneExpired();
  const body = req.body || {};
  const location_label = String(body.location_label || '').trim().slice(0, 90);
  if (!location_label) {
    return res.status(400).json({ error: 'Debes indicar la ubicación del peligro.' });
  }

  const validKinds: ShardThreatKind[] = ['pirates', 'interdiction', 'camped', 'pvp'];
  const kind: ShardThreatKind = validKinds.includes(body.kind) ? body.kind : 'pirates';
  const now = Date.now();

  const item: ShardThreat = {
    id: `thr-${crypto.randomBytes(5).toString('hex')}`,
    shard: String(body.shard || '').trim().slice(0, 64),
    system: String(body.system || 'STANTON').trim().toUpperCase().slice(0, 24),
    location_label,
    lat_deg: typeof body.lat_deg === 'number' && Number.isFinite(body.lat_deg) ? body.lat_deg : null,
    lon_deg: typeof body.lon_deg === 'number' && Number.isFinite(body.lon_deg) ? body.lon_deg : null,
    kind,
    note: String(body.note || '').trim().slice(0, 180),
    reported_by: String(body.reported_by || 'Hermano del Vacío').trim().slice(0, 48),
    room_code: String(body.room_code || '').trim().toUpperCase().slice(0, 32) || undefined,
    created_at: now,
    expires_at: now + THREAT_TTL_MS,
  };

  threats.unshift(item);
  if (threats.length > 50) {
    threats = threats.slice(0, 50);
  }
  saveThreats();
  broadcast('threat_added', { threat: item });
  broadcast('threats', { threats });
  res.status(201).json({ threat: item });
});

threatRouter.delete('/:id', (req: Request, res: Response) => {
  const id = String(req.params.id || '');
  const before = threats.length;
  threats = threats.filter((t) => t.id !== id);
  if (threats.length !== before) {
    saveThreats();
    broadcast('threats', { threats });
  }
  res.json({ ok: true });
});
