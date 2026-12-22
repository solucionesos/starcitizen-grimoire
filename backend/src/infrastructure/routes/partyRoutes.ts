import { Router, Request, Response } from 'express';

export interface PartyMemberState {
  id: string;
  name: string;
  role: string;
  ship_name: string;
  location: string;
  shard: string;
  health_pct: number;
  shield_pct: number;
  oxygen_pct: number;
  in_combat: boolean;
  status: 'ok' | 'herido' | 'critico' | 'disuelto';
  rescue_beacon: boolean;
  beacon_note?: string;
  updated_at: number;
}

interface PartyRoom {
  code: string;
  members: Map<string, PartyMemberState>;
  clients: Set<Response>;
}

const STALE_MS = 30_000;
const rooms = new Map<string, PartyRoom>();

function normalizeRoomCode(raw: unknown): string {
  const clean = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
  return clean || 'OBLIVION-ALPHA';
}

function getOrCreateRoom(code: string): PartyRoom {
  let room = rooms.get(code);
  if (!room) {
    room = { code, members: new Map(), clients: new Set() };
    rooms.set(code, room);
  }
  return room;
}

function pruneRoom(room: PartyRoom): boolean {
  const now = Date.now();
  let changed = false;
  for (const [id, m] of room.members.entries()) {
    if (now - m.updated_at > STALE_MS) {
      room.members.delete(id);
      changed = true;
    }
  }
  if (room.members.size === 0 && room.clients.size === 0) {
    rooms.delete(room.code);
  }
  return changed;
}

function broadcastEvent(room: PartyRoom, eventName: string, payload: unknown): void {
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of Array.from(room.clients)) {
    try {
      res.write(frame);
    } catch {
      room.clients.delete(res);
    }
  }
}

function broadcastRoster(room: PartyRoom): void {
  const members = Array.from(room.members.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'es'),
  );
  broadcastEvent(room, 'roster', {
    room: room.code,
    members,
    server_time: Date.now(),
  });
}

// Limpieza periódica de miembros desconectados abruptamente
setInterval(() => {
  for (const room of Array.from(rooms.values())) {
    if (pruneRoom(room) && room.clients.size > 0) {
      broadcastRoster(room);
    }
  }
}, 10_000);

export const partyRouter = Router();

// Lista de salas activas con conteo de Hermanos
partyRouter.get('/rooms', (_req: Request, res: Response) => {
  const list = Array.from(rooms.values())
    .map((room) => {
      pruneRoom(room);
      const members = Array.from(room.members.values());
      return {
        code: room.code,
        count: members.length,
        has_alert: members.some(
          (m) => m.rescue_beacon || m.status === 'critico' || m.status === 'disuelto',
        ),
      };
    })
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count);

  res.json({ rooms: list });
});

// Flujo SSE en vivo para una sala de Escuadra
partyRouter.get('/stream', (req: Request, res: Response) => {
  const code = normalizeRoomCode(req.query.room);
  const room = getOrCreateRoom(code);
  pruneRoom(room);

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  room.clients.add(res);

  // Enviar roster inicial
  const members = Array.from(room.members.values());
  res.write(
    `event: roster\ndata: ${JSON.stringify({
      room: room.code,
      members,
      server_time: Date.now(),
    })}\n\n`,
  );

  const keepAlive = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      clearInterval(keepAlive);
      room.clients.delete(res);
    }
  }, 20_000);

  req.on('close', () => {
    clearInterval(keepAlive);
    room.clients.delete(res);
    pruneRoom(room);
  });
});

// Latido de telemetría de un Hermano en la Escuadra
partyRouter.post('/heartbeat', (req: Request, res: Response) => {
  const code = normalizeRoomCode(req.body?.room);
  const raw = req.body?.member;
  if (!raw || !raw.id) {
    res.status(400).json({ error: 'member.id requerido' });
    return;
  }

  const room = getOrCreateRoom(code);
  const id = String(raw.id).slice(0, 64);
  const prev = room.members.get(id);

  const statusVal = String(raw.status || 'ok');
  const status: PartyMemberState['status'] =
    statusVal === 'herido' || statusVal === 'critico' || statusVal === 'disuelto'
      ? statusVal
      : 'ok';

  const member: PartyMemberState = {
    id,
    name: String(raw.name || 'Hermano').slice(0, 48),
    role: String(raw.role || 'Piloto').slice(0, 40),
    ship_name: String(raw.ship_name || '').slice(0, 64),
    location: String(raw.location || '').slice(0, 96),
    shard: String(raw.shard || '').slice(0, 48),
    health_pct: Math.max(0, Math.min(100, Number(raw.health_pct ?? 100))),
    shield_pct: Math.max(0, Math.min(100, Number(raw.shield_pct ?? 100))),
    oxygen_pct: Math.max(0, Math.min(100, Number(raw.oxygen_pct ?? 100))),
    in_combat: Boolean(raw.in_combat),
    status,
    rescue_beacon: Boolean(raw.rescue_beacon),
    beacon_note: raw.beacon_note ? String(raw.beacon_note).slice(0, 120) : undefined,
    updated_at: Date.now(),
  };

  room.members.set(id, member);
  pruneRoom(room);
  broadcastRoster(room);

  // Si acaba de entrar en estado crítico/disuelto o activar baliza, emitir alerta inmediata
  const wasCritical =
    prev && (prev.status === 'critico' || prev.status === 'disuelto' || prev.rescue_beacon);
  const isCritical =
    member.status === 'critico' || member.status === 'disuelto' || member.rescue_beacon;

  if (isCritical && !wasCritical) {
    broadcastEvent(room, 'rescue_alert', {
      room: room.code,
      member,
      timestamp: Date.now(),
    });
  }

  res.json({ ok: true, room: room.code, count: room.members.size });
});

// Activar o desactivar Baliza de Sangre (Vigilia de la Sangre Viva)
partyRouter.post('/beacon', (req: Request, res: Response) => {
  const code = normalizeRoomCode(req.body?.room);
  const id = String(req.body?.member_id || '').slice(0, 64);
  if (!id) {
    res.status(400).json({ error: 'member_id requerido' });
    return;
  }

  const room = getOrCreateRoom(code);
  const existing = room.members.get(id);
  const active = Boolean(req.body?.active);
  const note = req.body?.note ? String(req.body.note).slice(0, 120) : undefined;

  if (existing) {
    existing.rescue_beacon = active;
    existing.beacon_note = active ? note : undefined;
    existing.updated_at = Date.now();
    room.members.set(id, existing);
    broadcastRoster(room);
    if (active) {
      broadcastEvent(room, 'rescue_alert', {
        room: room.code,
        member: existing,
        timestamp: Date.now(),
      });
    }
  }

  res.json({ ok: true, active });
});

// Salir limpiamente de la sala
partyRouter.post('/leave', (req: Request, res: Response) => {
  const code = normalizeRoomCode(req.body?.room);
  const id = String(req.body?.member_id || '').slice(0, 64);
  const room = rooms.get(code);
  if (room && id) {
    room.members.delete(id);
    broadcastRoster(room);
    pruneRoom(room);
  }
  res.json({ ok: true });
});
