import React, { useCallback, useEffect, useId, useState } from 'react';
import {
  Calendar,
  Check,
  Clock,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Rocket,
  RotateCcw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  createSquad,
  deleteSquad,
  getSquads,
  reviewSquadApplication,
  updateSquad,
} from '../../api/client';
import type {
  SquadActivity,
  SquadApplication,
  SquadApplicationStatus,
  SquadKind,
  SquadStatus,
} from '../../types';
import { CRUSADE_CREW_ROLES } from '../../constants/terminology';
import { useToast } from '../AbyssalToast';
import CharacterPortrait from '../CharacterPortrait';
import DualLabel from '../DualLabel';
import SealConfirmModal from '../SealConfirmModal';
import { extractApiError, formatSqliteAbyssalTimestamp } from './concilioHelpers';

export const SQUAD_KIND_META: Record<SquadKind, { label: string; sacred: string; color: string }> = {
  actividad: { label: 'Actividad', sacred: 'Actividad Táctica', color: 'var(--accent-rsi)' },
  grupo: { label: 'Grupo', sacred: 'Grupo de Expedición', color: 'var(--secondary)' },
  equipo: { label: 'Equipo', sacred: 'Equipo / Escuadra', color: 'var(--primary)' },
};

export const SQUAD_STATUS_META: Record<SquadStatus, { label: string; color: string }> = {
  abierta: { label: 'Abierta (Aceptando Postulaciones)', color: 'var(--status-ok)' },
  completa: { label: 'Completa (Cupo Cerrado)', color: 'var(--secondary)' },
  en_curso: { label: 'En Curso', color: 'var(--accent-rsi)' },
  cerrada: { label: 'Cerrada / Archivada', color: 'var(--text-muted)' },
};

const QUICK_ROLE_SUGGESTIONS = [
  ...CRUSADE_CREW_ROLES.map((r) => r.label.split(' / ')[0] ?? r.label),
  'Minero / Extracción',
  'Salvamento (Salvage)',
  'Explorador / Recon',
];

interface ConcilioEquiposTabProps {
  onPendingApplicationsChange?: (count: number) => void;
}

const ConcilioEquiposTab: React.FC<ConcilioEquiposTabProps> = ({
  onPendingApplicationsChange,
}) => {
  const { showToast } = useToast();
  const fieldPrefix = useId();

  const [squads, setSquads] = useState<SquadActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | SquadStatus>('all');

  // Create form state
  const [showForm, setShowForm] = useState(false);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<SquadKind>('equipo');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [maxMembers, setMaxMembers] = useState<number>(6);
  const [rolesInput, setRolesInput] = useState('');

  // Confirm delete modal
  const [deleteTarget, setDeleteTarget] = useState<SquadActivity | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadSquads = useCallback(async () => {
    try {
      const data = await getSquads();
      setSquads(data);
      setError(null);
      const totalPending = data.reduce((sum, s) => sum + (s.pending_count || 0), 0);
      onPendingApplicationsChange?.(totalPending);
    } catch (err: unknown) {
      setError(extractApiError(err, 'No se pudieron cargar las convocatorias de equipos.'));
    } finally {
      setLoading(false);
    }
  }, [onPendingApplicationsChange]);

  useEffect(() => {
    void loadSquads();
  }, [loadSquads]);

  const toggleSuggestedRole = (roleName: string) => {
    const current = rolesInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = current.some((r) => r.toLowerCase() === roleName.toLowerCase());
    const next = exists
      ? current.filter((r) => r.toLowerCase() !== roleName.toLowerCase())
      : [...current, roleName];
    setRolesInput(next.join(', '));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      showToast('Completa el título y la descripción de la convocatoria.', 'error');
      return;
    }
    setCreating(true);
    try {
      const roles = rolesInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await createSquad({
        title: title.trim(),
        kind,
        description: description.trim(),
        location: location.trim() || null,
        scheduled_date: scheduledDate ? new Date(scheduledDate).toISOString() : null,
        max_members: maxMembers,
        roles_needed: roles,
      });

      showToast(res.message || 'Convocatoria publicada correctamente.', 'success');
      setTitle('');
      setDescription('');
      setLocation('');
      setScheduledDate('');
      setMaxMembers(6);
      setRolesInput('');
      setShowForm(false);
      await loadSquads();
    } catch (err: unknown) {
      showToast(extractApiError(err, 'No se pudo publicar la convocatoria.'), 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleStatusChange = async (squad: SquadActivity, nextStatus: SquadStatus) => {
    if (nextStatus === squad.status) return;
    setBusyId(squad.id);
    try {
      await updateSquad(squad.id, { status: nextStatus });
      showToast(`Estado actualizado a ${SQUAD_STATUS_META[nextStatus].label}.`, 'success');
      await loadSquads();
    } catch (err: unknown) {
      showToast(extractApiError(err, 'No se pudo cambiar el estado.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewApplication = async (
    squad: SquadActivity,
    app: SquadApplication,
    nextStatus: SquadApplicationStatus,
  ) => {
    setBusyId(app.id);
    try {
      const res = await reviewSquadApplication(squad.id, app.id, nextStatus);
      showToast(res.message || 'Postulación actualizada.', 'success');
      await loadSquads();
    } catch (err: unknown) {
      showToast(extractApiError(err, 'No se pudo actualizar la postulación.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteSquad(deleteTarget.id);
      showToast(`Convocatoria "${deleteTarget.title}" eliminada.`, 'success');
      setDeleteTarget(null);
      await loadSquads();
    } catch (err: unknown) {
      showToast(extractApiError(err, 'No se pudo eliminar la convocatoria.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const filteredSquads =
    statusFilter === 'all' ? squads : squads.filter((s) => s.status === statusFilter);

  const selectedRolesSet = new Set(
    rolesInput
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Header & Action Bar */}
      <section
        className="surface-monolith"
        style={{
          padding: '1.35rem 1.5rem',
          borderLeft: '3px solid var(--secondary)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '1rem',
          flexWrap: 'wrap',
        }}
      >
        <DualLabel
          sacred="CONVOCATORIAS DE ESCUADRA Y EQUIPOS"
          tactical="Publica actividades, grupos o equipos y selecciona a los hermanos postulados"
          size="md"
          sacredColor="var(--secondary)"
        />
        <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void loadSquads()}
            disabled={loading}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem' }}
          >
            <RefreshCw size={15} className={loading ? 'spin' : undefined} aria-hidden="true" />
            <span>Actualizar</span>
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => setShowForm((v) => !v)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem' }}
          >
            {showForm ? <X size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
            <span>{showForm ? 'Cerrar Formulario' : 'Publicar Actividad / Grupo / Equipo'}</span>
          </button>
        </div>
      </section>

      {/* Creation Form */}
      {showForm && (
        <form
          onSubmit={handleCreate}
          className="surface-monolith"
          style={{
            padding: '1.75rem',
            borderTop: '3px solid var(--secondary)',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.25rem',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '1rem',
              flexWrap: 'wrap',
              paddingBottom: '0.85rem',
              borderBottom: '1px solid rgba(212, 175, 55, 0.18)',
            }}
          >
            <DualLabel
              sacred="PROCLAMAR NUEVA CONVOCATORIA DEL CONCILIO"
              tactical="Define una actividad, grupo o equipo para que los hermanos puedan postularse"
              size="md"
              sacredColor="var(--secondary)"
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '1.1rem' }}>
            <div>
              <label
                htmlFor={`${fieldPrefix}-kind`}
                style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--secondary)', marginBottom: '0.35rem' }}
              >
                Tipo de Convocatoria
              </label>
              <select
                id={`${fieldPrefix}-kind`}
                value={kind}
                onChange={(e) => setKind(e.target.value as SquadKind)}
                className="select-filter"
              >
                <option value="actividad">Actividad Táctica (Evento / Sesión)</option>
                <option value="grupo">Grupo de Expedición (Minería / Comercio / Exploración)</option>
                <option value="equipo">Equipo / Escuadra Permanente (Combate / FPS / Flota)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor={`${fieldPrefix}-title`}
                style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--secondary)', marginBottom: '0.35rem' }}
              >
                Título *
              </label>
              <input
                id={`${fieldPrefix}-title`}
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej. Escuadra de Asalto FPS — Orison…"
                className="search-input"
              />
            </div>

            <div>
              <label
                htmlFor={`${fieldPrefix}-max`}
                style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--secondary)', marginBottom: '0.35rem' }}
              >
                Cupo Máximo de Jugadores *
              </label>
              <input
                id={`${fieldPrefix}-max`}
                type="number"
                min={1}
                max={100}
                required
                value={maxMembers}
                onChange={(e) => setMaxMembers(Math.max(1, Number(e.target.value) || 1))}
                className="search-input tabular-nums"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor={`${fieldPrefix}-desc`}
              style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--secondary)', marginBottom: '0.35rem' }}
            >
              Descripción, Requisitos y Propósito *
            </label>
            <textarea
              id={`${fieldPrefix}-desc`}
              required
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe el objetivo de la actividad, grupo o equipo, horario habitual o equipamiento recomendado…"
              className="search-input"
              style={{ resize: 'vertical' }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '1.1rem' }}>
            <div>
              <label
                htmlFor={`${fieldPrefix}-loc`}
                style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--secondary)', marginBottom: '0.35rem' }}
              >
                Sector / Ubicación (Opcional)
              </label>
              <input
                id={`${fieldPrefix}-loc`}
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Ej. Pyro VI, Stanton — Orison, Nyx…"
                className="search-input"
              />
            </div>

            <div>
              <label
                htmlFor={`${fieldPrefix}-date`}
                style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--secondary)', marginBottom: '0.35rem' }}
              >
                Fecha y Hora (Opcional)
              </label>
              <input
                id={`${fieldPrefix}-date`}
                type="datetime-local"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="search-input"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor={`${fieldPrefix}-roles`}
              style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--secondary)', marginBottom: '0.35rem' }}
            >
              Roles Buscados (separados por coma o elige abajo)
            </label>
            <input
              id={`${fieldPrefix}-roles`}
              type="text"
              value={rolesInput}
              onChange={(e) => setRolesInput(e.target.value)}
              placeholder="Ej. Comandante, Artillero, Infantería, Médico…"
              className="search-input"
              style={{ marginBottom: '0.65rem' }}
            />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
              {QUICK_ROLE_SUGGESTIONS.map((role) => {
                const active = selectedRolesSet.has(role.toLowerCase());
                return (
                  <button
                    key={role}
                    type="button"
                    onClick={() => toggleSuggestedRole(role)}
                    className={`filter-btn ${active ? 'active' : ''}`}
                    style={{
                      padding: '0.32rem 0.72rem',
                      fontSize: '0.74rem',
                      borderRadius: '999px',
                      borderColor: active ? 'var(--secondary)' : undefined,
                      background: active ? 'rgba(212, 175, 55, 0.22)' : undefined,
                      color: active ? 'var(--secondary)' : undefined,
                    }}
                  >
                    {active ? '✓ ' : '+ '}
                    {role}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '0.75rem',
              paddingTop: '0.85rem',
              borderTop: '1px solid rgba(255, 255, 255, 0.07)',
            }}
          >
            <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={creating}>
              {creating ? 'Publicando…' : 'Publicar Convocatoria'}
            </button>
          </div>
        </form>
      )}

      {/* Status Filter Pills */}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {(['all', 'abierta', 'en_curso', 'completa', 'cerrada'] as const).map((st) => {
          const active = statusFilter === st;
          const label =
            st === 'all'
              ? `Todas (${squads.length})`
              : `${SQUAD_STATUS_META[st].label.split(' ')[0]} (${squads.filter((s) => s.status === st).length})`;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              style={{
                padding: '0.42rem 0.85rem',
                borderRadius: '4px',
                fontSize: '0.78rem',
                cursor: 'pointer',
                border: `1px solid ${active ? 'var(--secondary)' : 'var(--border)'}`,
                background: active ? 'rgba(212, 175, 55, 0.14)' : 'rgba(15, 7, 9, 0.75)',
                color: active ? 'var(--secondary)' : 'var(--text-muted)',
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Loading / Error / Empty */}
      {loading && (
        <div className="surface-monolith" style={{ padding: '3rem', textAlign: 'center' }}>
          <Loader2 size={28} className="spin" style={{ color: 'var(--secondary)' }} />
        </div>
      )}

      {!loading && error && (
        <div className="surface-monolith" style={{ padding: '1.25rem', borderLeft: '3px solid var(--primary)', color: '#fca5a5' }}>
          {error}
        </div>
      )}

      {!loading && !error && filteredSquads.length === 0 && (
        <div className="surface-monolith" style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>
          <Users size={34} style={{ opacity: 0.5, marginBottom: '0.75rem' }} />
          <p style={{ margin: 0 }}>
            No hay actividades, grupos ni equipos publicados en este filtro. Usa el botón superior para crear el primero.
          </p>
        </div>
      )}

      {/* Squad Cards */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
        {filteredSquads.map((squad) => {
          const kindMeta = SQUAD_KIND_META[squad.kind] ?? SQUAD_KIND_META.actividad;
          const statusMeta = SQUAD_STATUS_META[squad.status] ?? SQUAD_STATUS_META.abierta;
          const apps = squad.applications || [];
          const pendingApps = apps.filter((a) => a.status === 'pendiente');
          const acceptedApps = apps.filter((a) => a.status === 'aceptada');
          const rejectedApps = apps.filter((a) => a.status === 'rechazada');

          return (
            <article
              key={squad.id}
              className="surface-monolith"
              style={{
                padding: '1.35rem 1.5rem',
                borderTop: `2px solid ${kindMeta.color}`,
                display: 'flex',
                flexDirection: 'column',
                gap: '1rem',
              }}
            >
              {/* Top Row */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 320px', minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap', marginBottom: '0.4rem' }}>
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        letterSpacing: '0.8px',
                        textTransform: 'uppercase',
                        padding: '0.18rem 0.55rem',
                        borderRadius: '3px',
                        border: `1px solid ${kindMeta.color}`,
                        color: kindMeta.color,
                        background: 'rgba(10, 4, 6, 0.7)',
                      }}
                    >
                      {kindMeta.label}
                    </span>
                    <span
                      className="tabular-nums"
                      style={{
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        padding: '0.18rem 0.55rem',
                        borderRadius: '3px',
                        background: 'rgba(212, 175, 55, 0.14)',
                        color: 'var(--secondary)',
                        border: '1px solid rgba(212, 175, 55, 0.35)',
                      }}
                    >
                      Cupo: {squad.accepted_count} / {squad.max_members}
                    </span>
                    {squad.pending_count > 0 && (
                      <span
                        className="tabular-nums"
                        style={{
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          padding: '0.18rem 0.55rem',
                          borderRadius: '3px',
                          background: 'rgba(245, 158, 11, 0.2)',
                          color: 'var(--status-warn)',
                          border: '1px solid rgba(245, 158, 11, 0.5)',
                        }}
                      >
                        {squad.pending_count} postulación{squad.pending_count === 1 ? '' : 'es'} pendiente{squad.pending_count === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>

                  <h3 style={{ margin: '0 0 0.35rem', fontFamily: 'var(--cinzel-font)', color: 'var(--text-main)', fontSize: '1.15rem' }}>
                    {squad.title}
                  </h3>
                  <p style={{ margin: '0 0 0.65rem', color: 'var(--accent-silver)', fontSize: '0.88rem', lineHeight: 1.55 }}>
                    {squad.description}
                  </p>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.9rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    {squad.location && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                        <MapPin size={14} aria-hidden="true" />
                        {squad.location}
                      </span>
                    )}
                    {squad.scheduled_date && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                        <Calendar size={14} aria-hidden="true" />
                        {formatSqliteAbyssalTimestamp(squad.scheduled_date, { includeTime: true })}
                      </span>
                    )}
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                      <Clock size={14} aria-hidden="true" />
                      Publicado por {squad.creator_name}
                    </span>
                  </div>

                  {squad.roles_needed.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.65rem' }}>
                      {squad.roles_needed.map((r) => (
                        <span
                          key={r}
                          style={{
                            fontSize: '0.72rem',
                            padding: '0.16rem 0.55rem',
                            borderRadius: '999px',
                            background: 'rgba(255,255,255,0.06)',
                            border: '1px solid rgba(255,255,255,0.12)',
                            color: 'var(--accent-silver)',
                          }}
                        >
                          {r}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Status Control & Delete */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
                  <select
                    aria-label={`Estado de ${squad.title}`}
                    value={squad.status}
                    disabled={busyId === squad.id}
                    onChange={(e) => void handleStatusChange(squad, e.target.value as SquadStatus)}
                    className="select-filter"
                    style={{
                      width: 'auto',
                      fontSize: '0.8rem',
                      padding: '0.45rem 0.75rem',
                      borderColor: statusMeta.color,
                      color: statusMeta.color,
                    }}
                  >
                    <option value="abierta">Abierta (Postulaciones)</option>
                    <option value="completa">Completa (Cupo Cerrado)</option>
                    <option value="en_curso">En Curso</option>
                    <option value="cerrada">Cerrada / Archivada</option>
                  </select>

                  <button
                    type="button"
                    className="btn-secondary"
                    aria-label={`Eliminar ${squad.title}`}
                    onClick={() => setDeleteTarget(squad)}
                    style={{ padding: '0.45rem 0.6rem', color: '#fca5a5', borderColor: 'rgba(220,38,38,0.4)' }}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Applications & Confirmed Roster */}
              <div
                style={{
                  borderTop: '1px solid rgba(255,255,255,0.08)',
                  paddingTop: '0.95rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.75rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--secondary)', fontFamily: 'var(--cinzel-font)', letterSpacing: '0.7px' }}>
                    POSTULACIONES E INTEGRANTES ({apps.length})
                  </span>
                  <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                    Confirmados: {acceptedApps.length} · Pendientes: {pendingApps.length} · No seleccionados: {rejectedApps.length}
                  </span>
                </div>

                {apps.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                    Aún no hay hermanos postulados. Los miembros pueden postularse desde Edictos Sagrados → Escuadras y Equipos.
                  </p>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '0.75rem' }}>
                    {apps.map((app) => {
                      const appBorder =
                        app.status === 'aceptada'
                          ? 'rgba(34, 197, 94, 0.45)'
                          : app.status === 'pendiente'
                            ? 'rgba(245, 158, 11, 0.45)'
                            : 'rgba(220, 38, 38, 0.35)';
                      const appLabel =
                        app.status === 'aceptada'
                          ? 'Confirmado'
                          : app.status === 'pendiente'
                            ? 'Pendiente'
                            : 'No seleccionado';
                      const appColor =
                        app.status === 'aceptada'
                          ? 'var(--status-ok)'
                          : app.status === 'pendiente'
                            ? 'var(--status-warn)'
                            : '#fca5a5';

                      return (
                        <div
                          key={app.id}
                          style={{
                            padding: '0.75rem 0.85rem',
                            borderRadius: '4px',
                            border: `1px solid ${appBorder}`,
                            background: 'rgba(12, 6, 8, 0.78)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.55rem',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
                              <CharacterPortrait
                                src={app.avatar_url || app.discord_avatar}
                                alt={app.display_name}
                                size={38}
                                borderColor={app.rank?.color || 'var(--secondary)'}
                              />
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {app.display_name}
                                </div>
                                <div style={{ fontSize: '0.72rem', color: app.rank?.color || 'var(--secondary)' }}>
                                  {app.rank?.name || app.cargo}
                                </div>
                              </div>
                            </div>

                            <span
                              style={{
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                padding: '0.15rem 0.5rem',
                                borderRadius: '999px',
                                border: `1px solid ${appBorder}`,
                                color: appColor,
                                flexShrink: 0,
                              }}
                            >
                              {appLabel}
                            </span>
                          </div>

                          <div style={{ fontSize: '0.78rem', color: 'var(--accent-silver)', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                            <div>
                              <strong style={{ color: 'var(--text-main)' }}>Rol:</strong> {app.role_requested}
                            </div>
                            {app.ship_brought && (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                                <Rocket size={13} aria-hidden="true" style={{ color: 'var(--secondary)' }} />
                                <span>{app.ship_brought}</span>
                              </div>
                            )}
                            {app.note && (
                              <div style={{ fontStyle: 'italic', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                                “{app.note}”
                              </div>
                            )}
                          </div>

                          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: '0.15rem' }}>
                            {app.status !== 'aceptada' && (
                              <button
                                type="button"
                                disabled={busyId === app.id || squad.accepted_count >= squad.max_members}
                                onClick={() => void handleReviewApplication(squad, app, 'aceptada')}
                                style={{
                                  flex: 1,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: '0.35rem',
                                  padding: '0.38rem 0.6rem',
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  borderRadius: '4px',
                                  cursor: busyId === app.id || squad.accepted_count >= squad.max_members ? 'not-allowed' : 'pointer',
                                  opacity: squad.accepted_count >= squad.max_members ? 0.5 : 1,
                                  background: 'rgba(34, 197, 94, 0.18)',
                                  border: '1px solid rgba(34, 197, 94, 0.55)',
                                  color: 'var(--status-ok)',
                                }}
                              >
                                <Check size={14} aria-hidden="true" />
                                <span>Aceptar</span>
                              </button>
                            )}

                            {app.status !== 'rechazada' && (
                              <button
                                type="button"
                                disabled={busyId === app.id}
                                onClick={() => void handleReviewApplication(squad, app, 'rechazada')}
                                style={{
                                  flex: 1,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: '0.35rem',
                                  padding: '0.38rem 0.6rem',
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  borderRadius: '4px',
                                  cursor: busyId === app.id ? 'not-allowed' : 'pointer',
                                  background: 'rgba(220, 38, 38, 0.16)',
                                  border: '1px solid rgba(220, 38, 38, 0.5)',
                                  color: '#fca5a5',
                                }}
                              >
                                <X size={14} aria-hidden="true" />
                                <span>{app.status === 'aceptada' ? 'Remover' : 'Rechazar'}</span>
                              </button>
                            )}

                            {app.status !== 'pendiente' && (
                              <button
                                type="button"
                                disabled={busyId === app.id}
                                onClick={() => void handleReviewApplication(squad, app, 'pendiente')}
                                title="Devolver a pendiente"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: '0.3rem',
                                  padding: '0.38rem 0.55rem',
                                  fontSize: '0.74rem',
                                  borderRadius: '4px',
                                  cursor: busyId === app.id ? 'not-allowed' : 'pointer',
                                  background: 'rgba(255,255,255,0.06)',
                                  border: '1px solid rgba(255,255,255,0.16)',
                                  color: 'var(--accent-silver)',
                                }}
                              >
                                <RotateCcw size={13} aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <SealConfirmModal
        isOpen={deleteTarget !== null}
        title="Eliminar Convocatoria"
        message={
          deleteTarget
            ? `¿Deseas eliminar "${deleteTarget.title}" y todas sus postulaciones registradas? Esta acción no se puede deshacer.`
            : ''
        }
        confirmLabel={deleting ? 'Eliminando…' : 'Eliminar Convocatoria'}
        variant="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
};

export default ConcilioEquiposTab;
