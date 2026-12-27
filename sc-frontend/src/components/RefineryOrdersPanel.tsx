import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Flame, Plus, Trash2, Users } from 'lucide-react';
import { useAuth } from '../context/useAuth';

export interface RefineryJobWeb {
  id: string;
  station: string;
  mineral: string;
  scu: number;
  method: string;
  duration_mins: number;
  started_at: number;
  finishes_at: number;
  is_fleet_offering: boolean;
  collected: boolean;
  owner_id?: string;
  owner_name?: string;
}

const REFINERY_STATIONS = [
  'ARC-L1 Wide Forest',
  'ARC-L2 Lively Pathway',
  'CRU-L1 Ambitious Dream',
  'HUR-L1 Green Glade',
  'HUR-L2 Faithful Dream',
  'MIC-L1 Shallow Frontier',
  'MIC-L2 Long Forest',
  'Pyro — Checkmate',
  'Pyro — Orbituary',
  'Pyro — Ruin Station',
  'Nyx — Levski',
];

const REFINERY_METHODS = [
  'Dinyx Solventation',
  'Ferron Exchange',
  'Cormac Method',
  'Pyrometric Chromalysis',
  'Thermonatic Deposition',
  'Electrostarolysis',
];

function formatRemaining(ms: number): string {
  if (ms <= 0) return 'LISTA PARA RECOGER';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

interface RefineryOrdersPanelProps {
  neededMaterials: string[];
}

export const RefineryOrdersPanel: React.FC<RefineryOrdersPanelProps> = ({ neededMaterials }) => {
  const { user } = useAuth();
  const [jobs, setJobs] = useState<RefineryJobWeb[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [showForm, setShowForm] = useState(false);

  const [station, setStation] = useState(REFINERY_STATIONS[0]);
  const [mineral, setMineral] = useState('Quantainium');
  const [scu, setScu] = useState('16');
  const [method, setMethod] = useState(REFINERY_METHODS[0]);
  const [durationMins, setDurationMins] = useState('180');
  const [isFleet, setIsFleet] = useState(false);
  const [saving, setSaving] = useState(false);

  const getAuthHeaders = useCallback((): Record<string, string> => {
    const token = localStorage.getItem('ancalagon_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, []);

  const loadJobs = useCallback(async () => {
    try {
      const res = await fetch('/api/refinery', { headers: getAuthHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.jobs)) setJobs(data.jobs);
    } catch {
      // Ignorar fallo puntual
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    void loadJobs();
    const poll = window.setInterval(() => void loadJobs(), 30_000);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, [loadJobs]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!station.trim() || !mineral.trim()) return;
    setSaving(true);
    try {
      const res = await fetch('/api/refinery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          station,
          mineral,
          scu: Number(scu) || 1,
          method,
          duration_mins: Number(durationMins) || 60,
          is_fleet_offering: isFleet,
          owner_name: user?.display_name || 'Hermano del Vacío',
        }),
      });
      if (res.ok) {
        setShowForm(false);
        await loadJobs();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleMarkCollected = async (id: string, collected: boolean) => {
    await fetch(`/api/refinery/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify({ collected }),
    });
    await loadJobs();
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/refinery/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    await loadJobs();
  };

  const neededLower = neededMaterials.map((m) => m.toLowerCase());

  return (
    <section
      className="surface-monolith"
      style={{ marginTop: '2.5rem', padding: '1.5rem', borderTop: '3px solid var(--secondary)' }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '1rem',
          flexWrap: 'wrap',
          marginBottom: '1rem',
          borderBottom: '1px solid rgba(212,175,55,0.2)',
          paddingBottom: '0.75rem',
        }}
      >
        <div>
          <h2
            style={{
              fontFamily: 'var(--cinzel-font)',
              letterSpacing: '2px',
              color: 'var(--secondary)',
              margin: 0,
              fontSize: '1.08rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
            }}
          >
            <Flame size={16} aria-hidden="true" />
            <span>ÓRDENES DE REFINERÍA ({jobs.filter((j) => !j.collected).length} ACTIVAS)</span>
          </h2>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Sincronizadas con Ancalagon Overlay. Las órdenes marcadas como Ofrenda para la Flota son
            visibles para toda la hermandad.
          </p>
        </div>
        <button
          type="button"
          className="btn-primary"
          onClick={() => setShowForm((v) => !v)}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem' }}
        >
          <Plus size={14} /> {showForm ? 'CERRAR' : 'NUEVA ORDEN'}
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleCreate}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
            gap: '0.75rem',
            padding: '1rem',
            marginBottom: '1.25rem',
            borderRadius: '6px',
            background: 'rgba(0,0,0,0.35)',
            border: '1px solid rgba(212,175,55,0.25)',
          }}
        >
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.76rem' }}>
            <span style={{ color: 'var(--secondary)' }}>Estación</span>
            <select
              value={station}
              onChange={(e) => setStation(e.target.value)}
              style={{ padding: '0.45rem', background: '#120607', color: '#fff', border: '1px solid var(--border)', borderRadius: 4 }}
            >
              {REFINERY_STATIONS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.76rem' }}>
            <span style={{ color: 'var(--secondary)' }}>Mineral</span>
            <input
              type="text"
              value={mineral}
              onChange={(e) => setMineral(e.target.value)}
              placeholder="Quantainium, Bexalite…"
              required
              style={{ padding: '0.45rem', background: '#120607', color: '#fff', border: '1px solid var(--border)', borderRadius: 4 }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.76rem' }}>
            <span style={{ color: 'var(--secondary)' }}>Cantidad (SCU)</span>
            <input
              type="number"
              step="0.5"
              min="0.5"
              value={scu}
              onChange={(e) => setScu(e.target.value)}
              required
              style={{ padding: '0.45rem', background: '#120607', color: '#fff', border: '1px solid var(--border)', borderRadius: 4 }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.76rem' }}>
            <span style={{ color: 'var(--secondary)' }}>Método</span>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              style={{ padding: '0.45rem', background: '#120607', color: '#fff', border: '1px solid var(--border)', borderRadius: 4 }}
            >
              {REFINERY_METHODS.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.76rem' }}>
            <span style={{ color: 'var(--secondary)' }}>Duración (min)</span>
            <input
              type="number"
              min="1"
              value={durationMins}
              onChange={(e) => setDurationMins(e.target.value)}
              required
              style={{ padding: '0.45rem', background: '#120607', color: '#fff', border: '1px solid var(--border)', borderRadius: 4 }}
            />
          </label>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem',
              fontSize: '0.8rem',
              alignSelf: 'end',
              paddingBottom: '0.4rem',
              cursor: 'pointer',
            }}
          >
            <input type="checkbox" checked={isFleet} onChange={(e) => setIsFleet(e.target.checked)} />
            <span>Ofrenda para la Flota</span>
          </label>
          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? 'REGISTRANDO…' : 'CONSAGRAR ORDEN'}
            </button>
          </div>
        </form>
      )}

      {jobs.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
          No hay órdenes de refinería activas. Registra una aquí o desde <strong>Campo → Minería</strong> en tu Overlay.
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '0.9rem' }}>
          {jobs.map((job) => {
            const remMs = job.finishes_at - now;
            const totalMs = Math.max(1, job.finishes_at - job.started_at);
            const pct = job.collected ? 100 : Math.max(0, Math.min(100, ((now - job.started_at) / totalMs) * 100));
            const ready = !job.collected && remMs <= 0;
            const matchesAltar = neededLower.some((n) => n.includes(job.mineral.toLowerCase()));

            return (
              <div
                key={job.id}
                style={{
                  padding: '0.9rem',
                  borderRadius: '6px',
                  background: ready ? 'rgba(16, 185, 129, 0.08)' : 'rgba(255,255,255,0.03)',
                  border: `1px solid ${ready ? 'var(--status-ok)' : matchesAltar ? 'var(--secondary)' : 'var(--border)'}`,
                  opacity: job.collected ? 0.55 : 1,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <strong style={{ color: 'var(--secondary)', fontSize: '0.95rem' }}>
                    {job.mineral} · {job.scu} SCU
                  </strong>
                  <div style={{ display: 'inline-flex', gap: 4 }}>
                    {matchesAltar && (
                      <span
                        style={{
                          fontSize: '0.65rem',
                          padding: '2px 6px',
                          borderRadius: 4,
                          background: 'rgba(212,175,55,0.2)',
                          color: 'var(--secondary)',
                          fontWeight: 700,
                        }}
                      >
                        ALTAR
                      </span>
                    )}
                    {job.is_fleet_offering && (
                      <span
                        style={{
                          fontSize: '0.65rem',
                          padding: '2px 6px',
                          borderRadius: 4,
                          background: 'rgba(196,30,58,0.22)',
                          color: '#fca5a5',
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 3,
                        }}
                      >
                        <Users size={10} /> FLOTA
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 4 }}>
                  {job.station} · {job.method}
                  {job.owner_name ? ` · ${job.owner_name}` : ''}
                </div>
                <div
                  style={{
                    height: 5,
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.08)',
                    margin: '0.6rem 0 0.4rem',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${pct}%`,
                      height: '100%',
                      background: ready || job.collected ? 'var(--status-ok)' : 'var(--secondary)',
                      transition: 'width 0.5s ease',
                    }}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.76rem' }}>
                  <span
                    className="tabular-nums"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      color: ready ? 'var(--status-ok)' : 'var(--text-main)',
                      fontWeight: ready ? 700 : 500,
                    }}
                  >
                    <Clock size={12} />
                    {job.collected ? 'Recolectada' : formatRemaining(remMs)}
                  </span>
                  <div style={{ display: 'inline-flex', gap: 6 }}>
                    {!job.collected && (
                      <button
                        type="button"
                        onClick={() => void handleMarkCollected(job.id, true)}
                        title="Marcar como recolectada"
                        style={{
                          background: 'rgba(16,185,129,0.16)',
                          border: '1px solid var(--status-ok)',
                          color: 'var(--status-ok)',
                          borderRadius: 4,
                          padding: '2px 7px',
                          cursor: 'pointer',
                          fontSize: '0.7rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 3,
                        }}
                      >
                        <CheckCircle2 size={11} /> Recoger
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDelete(job.id)}
                      title="Eliminar orden"
                      style={{
                        background: 'none',
                        border: '1px solid rgba(239,68,68,0.35)',
                        color: 'var(--status-danger)',
                        borderRadius: 4,
                        padding: '2px 6px',
                        cursor: 'pointer',
                      }}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
