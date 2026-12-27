import { Router, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { emitLiveRoomEvent, registerLiveRoomSnapshotProvider } from './liveHub.js';

export interface PartyMemberFix {
  system: string;
  body_name: string;
  lat_deg: number;
  lon_deg: number;
  alt_m: number;
  scar: string;
  om_km?: number | null;
  in_space: boolean;
}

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
  fix?: PartyMemberFix;
  updated_at: number;
}

export interface SquadWaypoint {
  id: string;
  label: string;
  system: string;
  body_name: string;
  lat_deg: number;
  lon_deg: number;
  alt_m: number;
  scar: string;
  om_km?: number | null;
  kind: 'rally' | 'extraction' | 'mining' | 'target';
  created_by: string;
  source: 'overlay' | 'web';
  created_at: number;
}

interface PartyRoom {
  code: string;
  members: Map<string, PartyMemberState>;
  waypoints: SquadWaypoint[];
  clients: Set<Response>;
}

const STALE_MS = 30_000;
const MAX_WAYPOINTS = 25;
const WAYPOINTS_FILE = path.join(process.cwd(), 'data', 'waypoints.json');
const rooms = new Map<string, PartyRoom>();

function loadPersistedWaypoints(): void {
  try {
    if (!fs.existsSync(WAYPOINTS_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(WAYPOINTS_FILE, 'utf-8')) as Record<string, SquadWaypoint[]>;
    for (const [code, list] of Object.entries(raw || {})) {
      if (Array.isArray(list) && list.length > 0) {
        const room = getOrCreateRoom(code);
        room.waypoints = list.slice(0, MAX_WAYPOINTS);
      }
    }
  } catch {
    // Ignorar si aún no existe o está corrupto
  }
}

function savePersistedWaypoints(): void {
  try {
    const out: Record<string, SquadWaypoint[]> = {};
    for (const [code, room] of rooms.entries()) {
      if (room.waypoints.length > 0) {
        out[code] = room.waypoints;
      }
    }
    fs.mkdirSync(path.dirname(WAYPOINTS_FILE), { recursive: true });
    fs.writeFileSync(WAYPOINTS_FILE, JSON.stringify(out, null, 2), 'utf-8');
  } catch {
    // No bloquear por error de disco
  }
}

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
    room = { code, members: new Map(), waypoints: [], clients: new Set() };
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
  if (room.members.size === 0 && room.clients.size === 0 && room.waypoints.length === 0) {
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
  emitLiveRoomEvent(room.code, eventName, payload);
}

registerLiveRoomSnapshotProvider((code: string) => {
  const room = getOrCreateRoom(normalizeRoomCode(code));
  pruneRoom(room);
  return {
    members: Array.from(room.members.values()),
    waypoints: room.waypoints,
  };
});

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

function broadcastWaypoints(room: PartyRoom): void {
  broadcastEvent(room, 'waypoints', {
    room: room.code,
    waypoints: room.waypoints,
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
loadPersistedWaypoints();

// Lista de salas activas con conteo de Hermanos
partyRouter.get('/rooms', (_req: Request, res: Response) => {
  const list = Array.from(rooms.values())
    .map((room) => {
      pruneRoom(room);
      const members = Array.from(room.members.values());
      return {
        code: room.code,
        count: members.length,
        waypoints_count: room.waypoints.length,
        has_alert: members.some(
          (m) => m.rescue_beacon || m.status === 'critico' || m.status === 'disuelto',
        ),
      };
    })
    .filter((r) => r.count > 0 || r.waypoints_count > 0)
    .sort((a, b) => b.count - a.count);

  res.json({ rooms: list });
});

// Consultar waypoints activos de una sala
partyRouter.get('/waypoints', (req: Request, res: Response) => {
  const code = normalizeRoomCode(req.query.room);
  const room = rooms.get(code);
  res.json({ room: code, waypoints: room ? room.waypoints : [] });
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

  // Enviar roster y waypoints iniciales
  const members = Array.from(room.members.values());
  res.write(
    `event: roster\ndata: ${JSON.stringify({
      room: room.code,
      members,
      server_time: Date.now(),
    })}\n\n`,
  );
  res.write(
    `event: waypoints\ndata: ${JSON.stringify({
      room: room.code,
      waypoints: room.waypoints,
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

// Latido de telemetría de un Hermano en la Escuadra (incluye fix /showlocation opcional)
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

  let fix: PartyMemberFix | undefined;
  if (raw.fix && typeof raw.fix === 'object' && raw.fix.body_name) {
    fix = {
      system: String(raw.fix.system || 'STANTON').slice(0, 24),
      body_name: String(raw.fix.body_name).slice(0, 48),
      lat_deg: Number(raw.fix.lat_deg) || 0,
      lon_deg: Number(raw.fix.lon_deg) || 0,
      alt_m: Number(raw.fix.alt_m) || 0,
      scar: String(raw.fix.scar || '').slice(0, 16),
      om_km: raw.fix.om_km != null ? Number(raw.fix.om_km) : null,
      in_space: Boolean(raw.fix.in_space),
    };
  }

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
    fix,
    updated_at: Date.now(),
  };

  room.members.set(id, member);
  pruneRoom(room);
  broadcastRoster(room);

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

// Publicar un Waypoint / Baliza de Destino (desde Overlay o desde sc.ancalagongames.com Nexo Estelar)
partyRouter.post('/waypoint', (req: Request, res: Response) => {
  const code = normalizeRoomCode(req.body?.room);
  const raw = req.body?.waypoint;
  if (!raw || !raw.body_name) {
    res.status(400).json({ error: 'waypoint.body_name requerido' });
    return;
  }

  const room = getOrCreateRoom(code);
  const kindRaw = String(raw.kind || 'rally');
  const kind: SquadWaypoint['kind'] =
    kindRaw === 'extraction' || kindRaw === 'mining' || kindRaw === 'target' ? kindRaw : 'rally';

  const wp: SquadWaypoint = {
    id: String(raw.id || `wp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`).slice(0, 48),
    label: String(raw.label || `${raw.body_name} ${raw.scar || ''}`.trim()).slice(0, 64),
    system: String(raw.system || 'STANTON').slice(0, 24),
    body_name: String(raw.body_name).slice(0, 48),
    lat_deg: Number(raw.lat_deg) || 0,
    lon_deg: Number(raw.lon_deg) || 0,
    alt_m: Number(raw.alt_m) || 0,
    scar: String(raw.scar || 'WPT').slice(0, 16),
    om_km: raw.om_km != null ? Number(raw.om_km) : null,
    kind,
    created_by: String(raw.created_by || 'Nexo Estelar').slice(0, 48),
    source: raw.source === 'web' ? 'web' : 'overlay',
    created_at: Date.now(),
  };

  room.waypoints = [wp, ...room.waypoints.filter((w) => w.id !== wp.id)].slice(0, MAX_WAYPOINTS);
  savePersistedWaypoints();
  broadcastWaypoints(room);
  broadcastEvent(room, 'waypoint_added', { room: room.code, waypoint: wp });

  res.json({ ok: true, room: room.code, waypoint: wp, count: room.waypoints.length });
});

// Eliminar un Waypoint de la sala
partyRouter.delete('/waypoint/:id', (req: Request, res: Response) => {
  const code = normalizeRoomCode(req.query.room || req.body?.room);
  const wpId = String(req.params.id || '');
  const room = rooms.get(code);
  if (room && wpId) {
    room.waypoints = room.waypoints.filter((w) => w.id !== wpId);
    savePersistedWaypoints();
    broadcastWaypoints(room);
    pruneRoom(room);
  }
  res.json({ ok: true });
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
