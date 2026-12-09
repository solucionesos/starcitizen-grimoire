import React, { useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  Rocket,
  Send,
  Shield,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  applyToSquad,
  getSquads,
  withdrawSquadApplication,
} from '../../api/client';
import type { MemberShip, SquadActivity, SquadKind } from '../../types';
import { CRUSADE_CREW_ROLES } from '../../constants/terminology';
import { useAuth } from '../../context/useAuth';
import { useToast } from '../AbyssalToast';
import CharacterPortrait from '../CharacterPortrait';
import DualLabel from '../DualLabel';
import {
  SQUAD_KIND_META,
  SQUAD_STATUS_META,
} from '../concilio/ConcilioEquiposTab';
import { extractApiError, formatSqliteAbyssalTimestamp } from '../concilio/concilioHelpers';

interface SquadsApplicationBoardProps {
  operationalShips: MemberShip[];
}

const SquadsApplicationBoard: React.FC<SquadsApplicationBoardProps> = ({
  operationalShips,
}) => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const fieldPrefix = useId();
  const isCouncil = Boolean(user && (user.role === 'consejo' || user.role === 'admin'));

  const [squads, setSquads] = useState<SquadActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<'all' | SquadKind>('all');

  // Active inline application form
  const [applyingSquadId, setApplyingSquadId] = useState<string | null>(null);
  const [roleRequested, setRoleRequested] = useState('');
  const [selectedShipId, setSelectedShipId] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);

  const loadSquads = useCallback(async () => {
    try {
      const data = await getSquads();
      setSquads(data);
      setError(null);
    } catch (err: unknown) {
      setError(extractApiError(err, 'No se pudieron cargar las convocatorias de escuadra.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSquads();
  }, [loadSquads]);

  const openApplyForm = (squad: SquadActivity) => {
    const existing = squad.my_application;
    const defaultRole =
      existing?.role_requested ||
      squad.roles_needed[0] ||
      CRUSADE_CREW_ROLES[0]?.label ||
      'Operativo';
    setApplyingSquadId(squad.id);
    setRoleRequested(defaultRole);
    setSelectedShipId(existing?.member_ship_id || '');
    setNote(existing?.note || '');
  };

  const handleApplySubmit = async (e: React.FormEvent, squad: SquadActivity) => {
    e.preventDefault();
    if (!roleRequested.trim()) {
      showToast('Indica el rol con el que deseas postularte.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await applyToSquad(squad.id, {
        role_requested: roleRequested.trim(),
        member_ship_id: selectedShipId || null,
        note: note.trim() || null,
      });
      showToast(res.message || 'Postulación enviada al Concilio.', 'success');
      setApplyingSquadId(null);
      await loadSquads();
    } catch (err: unknown) {
      showToast(extractApiError(err, 'No se pudo enviar la postulación.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async (squad: SquadActivity) => {
    setWithdrawingId(squad.id);
    try {
      const res = await withdrawSquadApplication(squad.id);
      showToast(res.message || 'Postulación retirada.', 'success');
      await loadSquads();
    } catch (err: unknown) {
      showToast(extractApiError(err, 'No se pudo retirar la postulación.'), 'error');
    } finally {
      setWithdrawingId(null);
    }
  };

  const filtered =
    kindFilter === 'all' ? squads : squads.filter((s) => s.kind === kindFilter);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Top Bar */}
      <div
        className="surface-monolith"
        style={{
          padding: '1.25rem 1.5rem',
          borderLeft: '3px solid var(--secondary)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '1rem',
          flexWrap: 'wrap',
        }}
      >
        <DualLabel
          sacred="CONVOCATORIAS DE ESCUADRA, GRUPOS Y EQUIPOS"
          tactical="Postúlate a las actividades y equipos publicados por el Concilio del Vacío"
          size="md"
          sacredColor="var(--secondary)"
        />

        {isCouncil && (
          <Link
            to="/concilio?tab=equipos"
            className="btn-primary"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              fontSize: '0.8rem',
              textDecoration: 'none',
            }}
          >
            <Shield size={15} aria-hidden="true" />
            <span>Publicar / Gestionar en Concilio</span>
          </Link>
        )}
      </div>

      {/* Filter Pills */}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {(['all', 'actividad', 'grupo', 'equipo'] as const).map((k) => {
          const active = kindFilter === k;
          const label =
            k === 'all'
              ? `Todas (${squads.length})`
              : `${SQUAD_KIND_META[k].label}s (${squads.filter((s) => s.kind === k).length})`;
          return (
            <button
              key={k}
              type="button"
              onClick={() => setKindFilter(k)}
              style={{
                padding: '0.45rem 0.9rem',
                borderRadius: '4px',
                fontSize: '0.8rem',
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

      {!loading && !error && filtered.length === 0 && (
        <div className="surface-monolith" style={{ padding: '3rem 2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
          <Users size={38} style={{ opacity: 0.45, marginBottom: '0.75rem' }} />
          <p style={{ margin: 0, fontSize: '0.95rem' }}>
            El Concilio aún no ha publicado convocatorias en esta categoría.
          </p>
        </div>
      )}

      {/* Cards Grid */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        {filtered.map((squad) => {
          const kindMeta = SQUAD_KIND_META[squad.kind] ?? SQUAD_KIND_META.actividad;
          const statusMeta = SQUAD_STATUS_META[squad.status] ?? SQUAD_STATUS_META.abierta;
          const myApp = squad.my_application;
          const isOpen = squad.status === 'abierta';
          const isFormOpen = applyingSquadId === squad.id;

          return (
            <article
              key={squad.id}
              className="surface-monolith"
              style={{
                padding: '1.5rem',
                borderTop: `3px solid ${kindMeta.color}`,
                display: 'flex',
                flexDirection: 'column',
                gap: '1rem',
              }}
            >
              {/* Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 320px', minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap', marginBottom: '0.45rem' }}>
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
                      {kindMeta.sacred}
                    </span>

                    <span
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        padding: '0.18rem 0.55rem',
                        borderRadius: '3px',
                        border: `1px solid ${statusMeta.color}`,
                        color: statusMeta.color,
                        background: 'rgba(10, 4, 6, 0.65)',
                      }}
                    >
                      {statusMeta.label}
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
                      Integrantes: {squad.accepted_count} / {squad.max_members}
                    </span>
                  </div>

                  <h3 style={{ margin: '0 0 0.4rem', fontFamily: 'var(--cinzel-font)', color: 'var(--text-main)', fontSize: '1.22rem' }}>
                    {squad.title}
                  </h3>
                  <p style={{ margin: '0 0 0.7rem', color: 'var(--accent-silver)', fontSize: '0.92rem', lineHeight: 1.6 }}>
                    {squad.description}
                  </p>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    {squad.location && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                        <MapPin size={14} aria-hidden="true" style={{ color: 'var(--secondary)' }} />
                        {squad.location}
                      </span>
                    )}
                    {squad.scheduled_date && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                        <Calendar size={14} aria-hidden="true" style={{ color: 'var(--secondary)' }} />
                        {formatSqliteAbyssalTimestamp(squad.scheduled_date, { includeTime: true })}
                      </span>
                    )}
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      <Clock size={14} aria-hidden="true" />
                      Convocado por {squad.creator_name}
                    </span>
                  </div>

                  {squad.roles_needed.length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.75rem' }}>
                      <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginRight: '0.2rem' }}>
                        Roles buscados:
                      </span>
                      {squad.roles_needed.map((r) => (
                        <span
                          key={r}
                          style={{
                            fontSize: '0.74rem',
                            padding: '0.18rem 0.6rem',
                            borderRadius: '999px',
                            background: 'rgba(212, 175, 55, 0.08)',
                            border: '1px solid rgba(212, 175, 55, 0.28)',
                            color: 'var(--secondary)',
                          }}
                        >
                          {r}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Member Action / Status Box */}
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.5rem', flexShrink: 0 }}>
                  {myApp?.status === 'aceptada' && (
                    <>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.4rem',
                          padding: '0.45rem 0.85rem',
                          borderRadius: '4px',
                          background: 'rgba(34, 197, 94, 0.16)',
                          border: '1px solid rgba(34, 197, 94, 0.5)',
                          color: 'var(--status-ok)',
                          fontSize: '0.8rem',
                          fontWeight: 700,
                        }}
                      >
                        <CheckCircle2 size={16} aria-hidden="true" />
                        Confirmado ({myApp.role_requested})
                      </span>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={withdrawingId === squad.id}
                        onClick={() => void handleWithdraw(squad)}
                        style={{ fontSize: '0.74rem', padding: '0.32rem 0.7rem', color: '#fca5a5' }}
                      >
                        {withdrawingId === squad.id ? 'Retirando…' : 'Salir del equipo'}
                      </button>
                    </>
                  )}

                  {myApp?.status === 'pendiente' && (
                    <>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.4rem',
                          padding: '0.45rem 0.85rem',
                          borderRadius: '4px',
                          background: 'rgba(245, 158, 11, 0.16)',
                          border: '1px solid rgba(245, 158, 11, 0.5)',
                          color: 'var(--status-warn)',
                          fontSize: '0.8rem',
                          fontWeight: 700,
                        }}
                      >
                        <Clock size={15} aria-hidden="true" />
                        Postulación pendiente ({myApp.role_requested})
                      </span>
                      <div style={{ display: 'flex', gap: '0.45rem' }}>
                        {isOpen && (
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => (isFormOpen ? setApplyingSquadId(null) : openApplyForm(squad))}
                            style={{ fontSize: '0.74rem', padding: '0.32rem 0.7rem' }}
                          >
                            Editar postulación
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={withdrawingId === squad.id}
                          onClick={() => void handleWithdraw(squad)}
                          style={{ fontSize: '0.74rem', padding: '0.32rem 0.7rem', color: '#fca5a5' }}
                        >
                          {withdrawingId === squad.id ? 'Retirando…' : 'Retirar'}
                        </button>
                      </div>
                    </>
                  )}

                  {myApp?.status === 'rechazada' && (
                    <>
                      <span
                        style={{
                          padding: '0.4rem 0.8rem',
                          borderRadius: '4px',
                          background: 'rgba(220, 38, 38, 0.14)',
                          border: '1px solid rgba(220, 38, 38, 0.45)',
                          color: '#fca5a5',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                        }}
                      >
                        No seleccionado en esta ronda
                      </span>
                      {isOpen && (
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => openApplyForm(squad)}
                          style={{ fontSize: '0.76rem', padding: '0.35rem 0.75rem' }}
                        >
                          Postularme de nuevo
                        </button>
                      )}
                    </>
                  )}

                  {!myApp && isOpen && (
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => (isFormOpen ? setApplyingSquadId(null) : openApplyForm(squad))}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.45rem',
                        fontSize: '0.82rem',
                      }}
                    >
                      {isFormOpen ? <X size={15} aria-hidden="true" /> : <UserPlus size={15} aria-hidden="true" />}
                      <span>{isFormOpen ? 'Cancelar' : 'Postularme'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Inline Application Form */}
              {isFormOpen && (
                <form
                  onSubmit={(e) => void handleApplySubmit(e, squad)}
                  style={{
                    padding: '1.1rem 1.2rem',
                    borderRadius: '6px',
                    border: '1px solid rgba(212, 175, 55, 0.38)',
                    background: 'rgba(10, 4, 6, 0.82)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.85rem',
                  }}
                >
                  <div style={{ fontFamily: 'var(--cinzel-font)', color: 'var(--secondary)', fontSize: '0.88rem', letterSpacing: '0.8px' }}>
                    POSTULACIÓN PARA «{squad.title.toUpperCase()}»
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.85rem' }}>
                    <div>
                      <label
                        htmlFor={`${fieldPrefix}-role-${squad.id}`}
                        style={{ display: 'block', fontSize: '0.76rem', color: 'var(--accent-silver)', marginBottom: '0.3rem' }}
                      >
                        Rol con el que te postulas *
                      </label>
                      <input
                        id={`${fieldPrefix}-role-${squad.id}`}
                        type="text"
                        required
                        value={roleRequested}
                        onChange={(e) => setRoleRequested(e.target.value)}
                        placeholder="Ej. Artillero, Piloto, Infantería..."
                        className="input-abyssal"
                        style={{ width: '100%' }}
                      />
                      {squad.roles_needed.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.4rem' }}>
                          {squad.roles_needed.map((r) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() => setRoleRequested(r)}
                              style={{
                                padding: '0.16rem 0.5rem',
                                fontSize: '0.7rem',
                                borderRadius: '999px',
                                cursor: 'pointer',
                                border: `1px solid ${roleRequested === r ? 'var(--secondary)' : 'rgba(255,255,255,0.16)'}`,
                                background: roleRequested === r ? 'rgba(212, 175, 55, 0.2)' : 'transparent',
                                color: roleRequested === r ? 'var(--secondary)' : 'var(--text-muted)',
                              }}
                            >
                              {r}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor={`${fieldPrefix}-ship-${squad.id}`}
                        style={{ display: 'block', fontSize: '0.76rem', color: 'var(--accent-silver)', marginBottom: '0.3rem' }}
                      >
                        Arca Estelar de tu Hangar (Opcional)
                      </label>
                      <select
                        id={`${fieldPrefix}-ship-${squad.id}`}
                        value={selectedShipId}
                        onChange={(e) => setSelectedShipId(e.target.value)}
                        className="input-abyssal"
                        style={{ width: '100%' }}
                      >
                        <option value="">Sin nave propia (Tripulante / Infantería)</option>
                        {operationalShips.map((ship) => (
                          <option key={ship.id} value={ship.id}>
                            {ship.ship_name}
                            {ship.callsign ? ` "${ship.callsign}"` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor={`${fieldPrefix}-note-${squad.id}`}
                      style={{ display: 'block', fontSize: '0.76rem', color: 'var(--accent-silver)', marginBottom: '0.3rem' }}
                    >
                      Nota / Disponibilidad (Opcional)
                    </label>
                    <textarea
                      id={`${fieldPrefix}-note-${squad.id}`}
                      rows={2}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Indica tu disponibilidad horaria, experiencia o equipamiento..."
                      className="input-abyssal"
                      style={{ width: '100%', resize: 'vertical' }}
                    />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setApplyingSquadId(null)}
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="btn-primary"
                      disabled={submitting}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
                    >
                      <Send size={14} aria-hidden="true" />
                      <span>{submitting ? 'Enviando…' : 'Enviar Postulación'}</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Confirmed Members Roster */}
              <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '0.85rem' }}>
                <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--secondary)', fontFamily: 'var(--cinzel-font)', marginBottom: '0.6rem', letterSpacing: '0.6px' }}>
                  ALINEACIÓN CONFIRMADA ({squad.accepted_members.length} / {squad.max_members})
                </div>

                {squad.accepted_members.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                    Aún no hay integrantes confirmados por el Concilio. ¡Sé el primero en postularte!
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem' }}>
                    {squad.accepted_members.map((member) => (
                      <div
                        key={member.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.55rem',
                          padding: '0.45rem 0.75rem',
                          borderRadius: '4px',
                          background: 'rgba(14, 7, 9, 0.85)',
                          border: '1px solid rgba(212, 175, 55, 0.25)',
                        }}
                      >
                        <CharacterPortrait
                          src={member.avatar_url || member.discord_avatar}
                          alt={member.display_name}
                          size={30}
                          borderColor={member.rank?.color || 'var(--secondary)'}
                        />
                        <div style={{ lineHeight: 1.25 }}>
                          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-main)' }}>
                            {member.display_name}
                          </div>
                          <div style={{ fontSize: '0.71rem', color: 'var(--accent-silver)', display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                            <span style={{ color: 'var(--secondary)' }}>{member.role_requested}</span>
                            {member.ship_brought && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem', opacity: 0.85 }}>
                                · <Rocket size={11} aria-hidden="true" /> {member.ship_brought}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};

export default SquadsApplicationBoard;
