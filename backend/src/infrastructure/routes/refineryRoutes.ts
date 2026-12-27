import { Router, Response } from 'express';
import crypto from 'node:crypto';
import { optionalAuth, AuthenticatedRequest } from '../auth/authMiddleware.js';
import { db } from '../database/sqlite.js';
import { emitLiveGlobalEvent } from './liveHub.js';

export const refineryRouter = Router();

function serializeRow(r: any) {
  return {
    id: r.id,
    station: r.station,
    mineral: r.mineral,
    scu: Number(r.scu) || 0,
    method: r.method || 'Dinyx Solventation',
    duration_mins: Number(r.duration_mins) || 0,
    started_at: Number(r.started_at) || 0,
    finishes_at: Number(r.finishes_at) || 0,
    is_fleet_offering: Boolean(r.is_fleet_offering),
    collected: Boolean(r.collected),
    owner_id: r.owner_id || '',
    owner_name: r.owner_name || 'Hermano del Vacío',
  };
}

// GET /api/refinery — trabajos personales del usuario autenticado + ofrendas públicas de la Flota
refineryRouter.get('/', optionalAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user?.userId || '';
  const rows = userId
    ? db
        .prepare(
          `SELECT * FROM refinery_jobs
           WHERE (owner_id = ? OR is_fleet_offering = 1)
           ORDER BY collected ASC, finishes_at ASC
           LIMIT 80`,
        )
        .all(userId)
    : db
        .prepare(
          `SELECT * FROM refinery_jobs
           WHERE is_fleet_offering = 1
           ORDER BY collected ASC, finishes_at ASC
           LIMIT 50`,
        )
        .all();

  res.json({ jobs: rows.map(serializeRow) });
});

// POST /api/refinery — registrar orden de refinería
refineryRouter.post('/', optionalAuth, (req: AuthenticatedRequest, res: Response) => {
  const body = req.body || {};
  const station = String(body.station || '').trim().slice(0, 80);
  const mineral = String(body.mineral || '').trim().slice(0, 60);
  const scu = Math.max(0.1, Number(body.scu) || 0);
  const method = String(body.method || 'Dinyx Solventation').trim().slice(0, 60);
  const duration_mins = Math.max(1, Math.min(10080, Math.round(Number(body.duration_mins) || 60)));
  const is_fleet_offering = body.is_fleet_offering ? 1 : 0;

  if (!station || !mineral) {
    return res.status(400).json({ error: 'Estación y mineral son obligatorios.' });
  }

  const owner_id = req.user?.userId || String(body.owner_id || 'guest').slice(0, 64);
  const owner_name =
    req.user?.fullUser?.display_name ||
    String(body.owner_name || 'Hermano del Vacío').trim().slice(0, 48);

  const now = Date.now();
  const started_at = typeof body.started_at === 'number' && body.started_at > 0 ? body.started_at : now;
  const finishes_at =
    typeof body.finishes_at === 'number' && body.finishes_at > started_at
      ? body.finishes_at
      : started_at + duration_mins * 60_000;

  const id = `ref-${crypto.randomBytes(5).toString('hex')}`;
  db.prepare(
    `INSERT INTO refinery_jobs
      (id, owner_id, owner_name, station, mineral, scu, method, duration_mins, started_at, finishes_at, is_fleet_offering, collected)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
  ).run(
    id,
    owner_id,
    owner_name,
    station,
    mineral,
    scu,
    method,
    duration_mins,
    started_at,
    finishes_at,
    is_fleet_offering,
  );

  const created = db.prepare('SELECT * FROM refinery_jobs WHERE id = ?').get(id);
  emitLiveGlobalEvent('refinery_updated', { ts: Date.now() });
  res.status(201).json({ job: serializeRow(created) });
});

// PATCH /api/refinery/:id — marcar como recolectada o cambiar visibilidad de Flota
refineryRouter.patch('/:id', optionalAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id || '');
  const existing = db.prepare('SELECT * FROM refinery_jobs WHERE id = ?').get(id) as any;
  if (!existing) {
    return res.status(404).json({ error: 'Orden de refinería no encontrada.' });
  }
  const body = req.body || {};
  const collected = typeof body.collected === 'boolean' ? (body.collected ? 1 : 0) : existing.collected;
  const is_fleet_offering =
    typeof body.is_fleet_offering === 'boolean'
      ? body.is_fleet_offering
        ? 1
        : 0
      : existing.is_fleet_offering;

  db.prepare('UPDATE refinery_jobs SET collected = ?, is_fleet_offering = ? WHERE id = ?').run(
    collected,
    is_fleet_offering,
    id,
  );
  const updated = db.prepare('SELECT * FROM refinery_jobs WHERE id = ?').get(id);
  emitLiveGlobalEvent('refinery_updated', { ts: Date.now() });
  res.json({ job: serializeRow(updated) });
});

// DELETE /api/refinery/:id
refineryRouter.delete('/:id', optionalAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id || '');
  db.prepare('DELETE FROM refinery_jobs WHERE id = ?').run(id);
  emitLiveGlobalEvent('refinery_updated', { ts: Date.now() });
  res.json({ ok: true });
});
