import { Router, Response } from 'express';
import crypto from 'node:crypto';
import {
  requireApproved,
  requireCouncil,
  AuthenticatedRequest,
} from '../auth/authMiddleware.js';
import { logCouncilAction, resolveUserRank } from '../auth/authService.js';
import { resolveCharacterAvatar } from '../auth/characterAvatars.js';
import { db } from '../database/sqlite.js';

export const squadRouter = Router();

const VALID_KINDS = ['actividad', 'grupo', 'equipo'] as const;
const VALID_STATUSES = ['abierta', 'completa', 'en_curso', 'cerrada'] as const;
const VALID_APP_STATUSES = ['pendiente', 'aceptada', 'rechazada'] as const;

type SquadKind = (typeof VALID_KINDS)[number];
type SquadStatus = (typeof VALID_STATUSES)[number];
type SquadAppStatus = (typeof VALID_APP_STATUSES)[number];

function parseRolesNeeded(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => String(item ?? '').trim())
      .filter((item) => item.length > 0)
      .slice(0, 12);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => String(item ?? '').trim())
          .filter((item) => item.length > 0)
          .slice(0, 12);
      }
    } catch {
      return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 12);
    }
  }
  return [];
}

function parseMaxMembers(raw: unknown, fallback = 8): { value?: number; error?: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { value: fallback };
  }
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isInteger(n) || n < 1 || n > 100) {
    return { error: 'El cupo máximo de integrantes debe ser un entero entre 1 y 100.' };
  }
  return { value: n };
}

function formatApplication(row: any) {
  const avatar = resolveCharacterAvatar({
    id: row.user_id,
    display_name: row.display_name,
    rsi_handle: row.rsi_handle,
    avatar_url: row.avatar_url,
  });
  return {
    id: row.id,
    squad_id: row.squad_id,
    user_id: row.user_id,
    display_name: row.display_name,
    rsi_handle: row.rsi_handle,
    cargo: row.cargo,
    rank: resolveUserRank(row.rank_id, row.user_status || 'approved'),
    avatar_url: avatar,
    discord_avatar: avatar,
    role_requested: row.role_requested,
    member_ship_id: row.member_ship_id || null,
    ship_brought: row.ship_brought || null,
    note: row.note || null,
    status: row.status as SquadAppStatus,
    reviewed_by: row.reviewed_by || null,
    reviewed_by_name: row.reviewed_by_name || null,
    reviewed_at: row.reviewed_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function hydrateSquads(rows: any[], currentUserId: string, includeAllApplications: boolean) {
  if (rows.length === 0) return [];

  const allApps = db
    .prepare(
      `SELECT sa.*,
              u.display_name, u.rsi_handle, u.cargo, u.rank_id, u.status as user_status, u.avatar_url,
              r.display_name as reviewed_by_name
       FROM squad_applications sa
       JOIN users u ON sa.user_id = u.id
       LEFT JOIN users r ON sa.reviewed_by = r.id
       ORDER BY
         CASE sa.status WHEN 'aceptada' THEN 0 WHEN 'pendiente' THEN 1 ELSE 2 END,
         sa.created_at ASC`
    )
    .all() as any[];

  const appsBySquad = new Map<string, ReturnType<typeof formatApplication>[]>();
  for (const row of allApps) {
    const formatted = formatApplication(row);
    const list = appsBySquad.get(row.squad_id) || [];
    list.push(formatted);
    appsBySquad.set(row.squad_id, list);
  }

  return rows.map((sq) => {
    const apps = appsBySquad.get(sq.id) || [];
    const acceptedMembers = apps.filter((a) => a.status === 'aceptada');
    const pendingCount = apps.filter((a) => a.status === 'pendiente').length;
    const myApplication = apps.find((a) => a.user_id === currentUserId) || null;

    return {
      id: sq.id,
      title: sq.title,
      kind: sq.kind as SquadKind,
      description: sq.description,
      location: sq.location || null,
      scheduled_date: sq.scheduled_date || null,
      max_members: sq.max_members,
      roles_needed: parseRolesNeeded(sq.roles_needed),
      status: sq.status as SquadStatus,
      creator_id: sq.creator_id,
      creator_name: sq.creator_name || 'Concilio del Vacío',
      creator_cargo: sq.creator_cargo || '',
      created_at: sq.created_at,
      updated_at: sq.updated_at,
      accepted_count: acceptedMembers.length,
      pending_count: pendingCount,
      total_applications: apps.length,
      accepted_members: acceptedMembers,
      my_application: myApplication,
      ...(includeAllApplications ? { applications: apps } : {}),
    };
  });
}

// 1. Listar actividades, grupos y equipos
squadRouter.get('/', requireApproved, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.userId;
  const isCouncil = req.user!.role === 'consejo' || req.user!.role === 'admin';
  const kindFilter = typeof req.query.kind === 'string' ? req.query.kind : undefined;
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : undefined;

  const clauses: string[] = [];
  const params: any[] = [];

  if (kindFilter && (VALID_KINDS as readonly string[]).includes(kindFilter)) {
    clauses.push('s.kind = ?');
    params.push(kindFilter);
  }
  if (statusFilter && (VALID_STATUSES as readonly string[]).includes(statusFilter)) {
    clauses.push('s.status = ?');
    params.push(statusFilter);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT s.*, u.display_name as creator_name, u.cargo as creator_cargo
       FROM squad_activities s
       LEFT JOIN users u ON s.creator_id = u.id
       ${whereSql}
       ORDER BY
         CASE s.status WHEN 'abierta' THEN 0 WHEN 'en_curso' THEN 1 WHEN 'completa' THEN 2 ELSE 3 END,
         s.created_at DESC`
    )
    .all(...params) as any[];

  res.json(hydrateSquads(rows, userId, isCouncil));
});

// 2. Detalle de una actividad/grupo/equipo
squadRouter.get('/:id', requireApproved, (req: AuthenticatedRequest, res: Response) => {
  const squadId = String(req.params.id || '');
  const userId = req.user!.userId;
  const isCouncil = req.user!.role === 'consejo' || req.user!.role === 'admin';

  const row = db
    .prepare(
      `SELECT s.*, u.display_name as creator_name, u.cargo as creator_cargo
       FROM squad_activities s
       LEFT JOIN users u ON s.creator_id = u.id
       WHERE s.id = ?`
    )
    .get(squadId) as any;

  if (!row) {
    return res.status(404).json({ error: 'Convocatoria de equipo o actividad no encontrada.' });
  }

  const [hydrated] = hydrateSquads([row], userId, isCouncil);
  res.json(hydrated);
});

// 3. Publicar nueva actividad, grupo o equipo (Solo Concilio / Admin)
squadRouter.post('/', requireCouncil, (req: AuthenticatedRequest, res: Response) => {
  const actorId = req.user!.userId;
  const {
    title,
    kind = 'actividad',
    description,
    location,
    scheduled_date,
    max_members,
    roles_needed = [],
  } = req.body || {};

  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  if (!cleanTitle) {
    return res.status(400).json({ error: 'El título de la actividad, grupo o equipo es obligatorio.' });
  }

  const cleanDesc = typeof description === 'string' ? description.trim() : '';
  if (!cleanDesc) {
    return res.status(400).json({ error: 'La descripción operativa es obligatoria.' });
  }

  if (!(VALID_KINDS as readonly string[]).includes(kind)) {
    return res.status(400).json({ error: `Tipo '${kind}' inválido. Usa: actividad, grupo o equipo.` });
  }

  const maxCheck = parseMaxMembers(max_members, 8);
  if (maxCheck.error || maxCheck.value === undefined) {
    return res.status(400).json({ error: maxCheck.error });
  }

  const roles = parseRolesNeeded(roles_needed);
  const cleanLocation = typeof location === 'string' && location.trim() ? location.trim() : null;
  const cleanDate =
    typeof scheduled_date === 'string' && scheduled_date.trim() ? scheduled_date.trim() : null;

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO squad_activities (
      id, title, kind, description, location, scheduled_date,
      max_members, roles_needed, status, creator_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'abierta', ?)`
  ).run(
    id,
    cleanTitle,
    kind,
    cleanDesc,
    cleanLocation,
    cleanDate,
    maxCheck.value,
    JSON.stringify(roles),
    actorId
  );

  logCouncilAction(actorId, 'SQUAD_CREATED', null, {
    squad_id: id,
    title: cleanTitle,
    kind,
    max_members: maxCheck.value,
  });

  const created = db
    .prepare(
      `SELECT s.*, u.display_name as creator_name, u.cargo as creator_cargo
       FROM squad_activities s
       LEFT JOIN users u ON s.creator_id = u.id
       WHERE s.id = ?`
    )
    .get(id) as any;

  const [hydrated] = hydrateSquads([created], actorId, true);
  res.status(201).json({
    success: true,
    message: `Convocatoria "${cleanTitle}" publicada por el Concilio del Vacío. Los hermanos ya pueden postularse.`,
    squad: hydrated,
  });
});

// 4. Actualizar actividad, grupo o equipo (Solo Concilio / Admin)
squadRouter.patch('/:id', requireCouncil, (req: AuthenticatedRequest, res: Response) => {
  const squadId = String(req.params.id || '');
  const actorId = req.user!.userId;

  const existing = db.prepare('SELECT * FROM squad_activities WHERE id = ?').get(squadId) as any;
  if (!existing) {
    return res.status(404).json({ error: 'Convocatoria no encontrada.' });
  }

  const {
    title,
    kind,
    description,
    location,
    scheduled_date,
    max_members,
    roles_needed,
    status,
  } = req.body || {};

  const updates: string[] = [];
  const params: any[] = [];

  if (title !== undefined) {
    const cleanTitle = String(title).trim();
    if (!cleanTitle) return res.status(400).json({ error: 'El título no puede quedar vacío.' });
    updates.push('title = ?');
    params.push(cleanTitle);
  }
  if (kind !== undefined) {
    if (!(VALID_KINDS as readonly string[]).includes(kind)) {
      return res.status(400).json({ error: `Tipo '${kind}' inválido.` });
    }
    updates.push('kind = ?');
    params.push(kind);
  }
  if (description !== undefined) {
    const cleanDesc = String(description).trim();
    if (!cleanDesc) return res.status(400).json({ error: 'La descripción no puede quedar vacía.' });
    updates.push('description = ?');
    params.push(cleanDesc);
  }
  if (location !== undefined) {
    updates.push('location = ?');
    params.push(typeof location === 'string' && location.trim() ? location.trim() : null);
  }
  if (scheduled_date !== undefined) {
    updates.push('scheduled_date = ?');
    params.push(
      typeof scheduled_date === 'string' && scheduled_date.trim() ? scheduled_date.trim() : null
    );
  }
  if (max_members !== undefined) {
    const maxCheck = parseMaxMembers(max_members);
    if (maxCheck.error || maxCheck.value === undefined) {
      return res.status(400).json({ error: maxCheck.error });
    }
    updates.push('max_members = ?');
    params.push(maxCheck.value);
  }
  if (roles_needed !== undefined) {
    updates.push('roles_needed = ?');
    params.push(JSON.stringify(parseRolesNeeded(roles_needed)));
  }
  if (status !== undefined) {
    if (!(VALID_STATUSES as readonly string[]).includes(status)) {
      return res.status(400).json({ error: `Estado '${status}' inválido.` });
    }
    updates.push('status = ?');
    params.push(status);
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'No se enviaron campos para actualizar.' });
  }

  updates.push('updated_at = CURRENT_TIMESTAMP');
  params.push(squadId);

  db.prepare(`UPDATE squad_activities SET ${updates.join(', ')} WHERE id = ?`).run(...params);

  logCouncilAction(actorId, 'SQUAD_UPDATED', null, {
    squad_id: squadId,
    title: title ?? existing.title,
    status: status ?? existing.status,
  });

  const updated = db
    .prepare(
      `SELECT s.*, u.display_name as creator_name, u.cargo as creator_cargo
       FROM squad_activities s
       LEFT JOIN users u ON s.creator_id = u.id
       WHERE s.id = ?`
    )
    .get(squadId) as any;

  const [hydrated] = hydrateSquads([updated], actorId, true);
  res.json({
    success: true,
    message: 'Convocatoria actualizada en los registros del Concilio.',
    squad: hydrated,
  });
});

// 5. Eliminar actividad, grupo o equipo (Solo Concilio / Admin)
squadRouter.delete('/:id', requireCouncil, (req: AuthenticatedRequest, res: Response) => {
  const squadId = String(req.params.id || '');
  const actorId = req.user!.userId;

  const existing = db.prepare('SELECT id, title, kind FROM squad_activities WHERE id = ?').get(squadId) as any;
  if (!existing) {
    return res.status(404).json({ error: 'Convocatoria no encontrada.' });
  }

  db.prepare('DELETE FROM squad_activities WHERE id = ?').run(squadId);

  logCouncilAction(actorId, 'SQUAD_DELETED', null, {
    squad_id: squadId,
    title: existing.title,
    kind: existing.kind,
  });

  res.json({
    success: true,
    message: `Convocatoria "${existing.title}" retirada del Grimoire.`,
  });
});

// 6. Postularse a una actividad, grupo o equipo (Miembro aprobado)
squadRouter.post('/:id/apply', requireApproved, (req: AuthenticatedRequest, res: Response) => {
  const squadId = String(req.params.id || '');
  const userId = req.user!.userId;
  const { role_requested, member_ship_id, ship_brought, note } = req.body || {};

  const squad = db.prepare('SELECT * FROM squad_activities WHERE id = ?').get(squadId) as any;
  if (!squad) {
    return res.status(404).json({ error: 'Convocatoria no encontrada.' });
  }

  if (squad.status !== 'abierta') {
    return res.status(400).json({
      error: `Esta convocatoria se encuentra en estado "${squad.status}" y ya no acepta nuevas postulaciones.`,
    });
  }

  const cleanRole =
    typeof role_requested === 'string' && role_requested.trim()
      ? role_requested.trim().slice(0, 80)
      : 'Operativo';
  const cleanNote =
    typeof note === 'string' && note.trim() ? note.trim().slice(0, 400) : null;

  let resolvedMemberShipId: string | null = null;
  let resolvedShipName: string | null =
    typeof ship_brought === 'string' && ship_brought.trim() ? ship_brought.trim().slice(0, 120) : null;

  if (member_ship_id && typeof member_ship_id === 'string') {
    const ownedShip = db
      .prepare('SELECT id, ship_name, callsign FROM member_ships WHERE id = ? AND user_id = ?')
      .get(member_ship_id, userId) as any;
    if (!ownedShip) {
      return res.status(400).json({ error: 'La nave seleccionada no pertenece a tu Hangar Personal.' });
    }
    resolvedMemberShipId = ownedShip.id;
    resolvedShipName = ownedShip.callsign
      ? `${ownedShip.ship_name} "${ownedShip.callsign}"`
      : ownedShip.ship_name;
  }

  const existingApp = db
    .prepare('SELECT id, status FROM squad_applications WHERE squad_id = ? AND user_id = ?')
    .get(squadId, userId) as any;

  if (existingApp) {
    if (existingApp.status === 'aceptada') {
      return res.status(400).json({
        error: 'Ya formas parte confirmada de esta actividad/equipo.',
      });
    }
    db.prepare(
      `UPDATE squad_applications
       SET role_requested = ?,
           member_ship_id = ?,
           ship_brought = ?,
           note = ?,
           status = 'pendiente',
           reviewed_by = NULL,
           reviewed_at = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).run(cleanRole, resolvedMemberShipId, resolvedShipName, cleanNote, existingApp.id);

    return res.json({
      success: true,
      message: `Tu postulación para "${squad.title}" ha sido actualizada y espera revisión del Concilio.`,
    });
  }

  db.prepare(
    `INSERT INTO squad_applications (
      id, squad_id, user_id, role_requested, member_ship_id, ship_brought, note, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pendiente')`
  ).run(
    crypto.randomUUID(),
    squadId,
    userId,
    cleanRole,
    resolvedMemberShipId,
    resolvedShipName,
    cleanNote
  );

  res.status(201).json({
    success: true,
    message: `Postulación enviada para "${squad.title}". El Concilio evaluará tu incorporación.`,
  });
});

// 7. Retirar mi postulación / salir de la convocatoria
squadRouter.delete('/:id/apply', requireApproved, (req: AuthenticatedRequest, res: Response) => {
  const squadId = String(req.params.id || '');
  const userId = req.user!.userId;

  const existing = db
    .prepare('SELECT id FROM squad_applications WHERE squad_id = ? AND user_id = ?')
    .get(squadId, userId) as any;

  if (!existing) {
    return res.status(404).json({ error: 'No tienes ninguna postulación registrada en esta convocatoria.' });
  }

  db.prepare('DELETE FROM squad_applications WHERE id = ?').run(existing.id);

  res.json({
    success: true,
    message: 'Has retirado tu postulación de esta convocatoria.',
  });
});

// 8. Aceptar, rechazar o volver a pendiente una postulación (Solo Concilio / Admin)
squadRouter.patch(
  '/:id/applications/:appId',
  requireCouncil,
  (req: AuthenticatedRequest, res: Response) => {
    const squadId = String(req.params.id || '');
    const appId = String(req.params.appId || '');
    const actorId = req.user!.userId;
    const { status } = req.body || {};

    if (!(VALID_APP_STATUSES as readonly string[]).includes(status)) {
      return res.status(400).json({
        error: `Estado '${status}' inválido. Usa: pendiente, aceptada o rechazada.`,
      });
    }

    const squad = db.prepare('SELECT * FROM squad_activities WHERE id = ?').get(squadId) as any;
    if (!squad) {
      return res.status(404).json({ error: 'Convocatoria no encontrada.' });
    }

    const app = db
      .prepare('SELECT * FROM squad_applications WHERE id = ? AND squad_id = ?')
      .get(appId, squadId) as any;
    if (!app) {
      return res.status(404).json({ error: 'Postulación no encontrada en esta convocatoria.' });
    }

    if (status === 'aceptada' && app.status !== 'aceptada') {
      const countRow = db
        .prepare(
          "SELECT COUNT(*) as c FROM squad_applications WHERE squad_id = ? AND status = 'aceptada'"
        )
        .get(squadId) as { c: number };
      if ((countRow?.c || 0) >= squad.max_members) {
        return res.status(400).json({
          error: `Cupo lleno (${squad.max_members}/${squad.max_members}). Amplía el cupo o libera una plaza antes de aceptar más integrantes.`,
        });
      }
    }

    db.prepare(
      `UPDATE squad_applications
       SET status = ?,
           reviewed_by = ?,
           reviewed_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).run(status, actorId, appId);

    // Si alcanzó el cupo máximo y estaba abierta, sugerir o mantener estado controlado por el Concilio
    logCouncilAction(actorId, 'SQUAD_APPLICATION_REVIEWED', app.user_id, {
      squad_id: squadId,
      squad_title: squad.title,
      application_id: appId,
      decision: status,
      role_requested: app.role_requested,
    });

    const msgMap: Record<SquadAppStatus, string> = {
      aceptada: 'Hermano confirmado en la alineación del equipo.',
      rechazada: 'Postulación marcada como no seleccionada.',
      pendiente: 'Postulación devuelta a estado pendiente.',
    };

    res.json({
      success: true,
      message: msgMap[status as SquadAppStatus],
    });
  }
);
