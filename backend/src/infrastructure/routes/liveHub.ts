import { Router, Request, Response } from 'express';

interface LiveClient {
  res: Response;
  room: string | null;
}

const clients = new Set<LiveClient>();

type RoomSnapshotProvider = (room: string) => { members: unknown[]; waypoints: unknown[] };
type ThreatsSnapshotProvider = () => unknown[];

let roomSnapshotProvider: RoomSnapshotProvider | null = null;
let threatsSnapshotProvider: ThreatsSnapshotProvider | null = null;

export function registerLiveRoomSnapshotProvider(fn: RoomSnapshotProvider): void {
  roomSnapshotProvider = fn;
}

export function registerLiveThreatsSnapshotProvider(fn: ThreatsSnapshotProvider): void {
  threatsSnapshotProvider = fn;
}

function writeFrame(client: LiveClient, eventName: string, payload: unknown): void {
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  try {
    client.res.write(frame);
  } catch {
    clients.delete(client);
  }
}

export function emitLiveRoomEvent(roomCode: string, eventName: string, payload: unknown): void {
  const normalized = roomCode.trim().toUpperCase();
  for (const c of Array.from(clients)) {
    if (c.room && c.room === normalized) {
      writeFrame(c, eventName, payload);
    }
  }
}

export function emitLiveGlobalEvent(eventName: string, payload: unknown): void {
  for (const c of Array.from(clients)) {
    writeFrame(c, eventName, payload);
  }
}

export const liveRouter = Router();

// GET /api/live/stream?room=OBLIVION-ALPHA (room opcional)
// Unifica en 1 sola conexión SSE: Escuadra (roster, waypoints, rescue_alert) + Amenazas por Shard + Refinerías
liveRouter.get('/stream', (req: Request, res: Response) => {
  const rawRoom = String(req.query.room || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
  const room = rawRoom || null;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const client: LiveClient = { res, room };
  clients.add(client);

  // Enviar snapshots iniciales en la misma conexión
  if (threatsSnapshotProvider) {
    writeFrame(client, 'threats', { threats: threatsSnapshotProvider() });
  }
  if (room && roomSnapshotProvider) {
    const snap = roomSnapshotProvider(room);
    writeFrame(client, 'roster', { room, members: snap.members });
    writeFrame(client, 'waypoints', { room, waypoints: snap.waypoints });
  }

  const hb = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(hb);
      clients.delete(client);
    }
  }, 20_000);

  req.on('close', () => {
    clearInterval(hb);
    clients.delete(client);
  });
});
