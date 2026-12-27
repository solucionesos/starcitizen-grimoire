import React, { useEffect, useState } from 'react';
import { AlertTriangle, Plus, Server, Skull, Trash2 } from 'lucide-react';
import { useAuth } from '../context/useAuth';

export type ShardThreatKind = 'pirates' | 'interdiction' | 'camped' | 'pvp';

export interface ShardThreatWeb {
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

const KIND_LABELS: Record<ShardThreatKind, string> = {
  pirates: 'PIRATAS',
  interdiction: 'INTERDICCIÓN',
  camped: 'EMBOSCADA / CAMP',
  pvp: 'COMBATE PVP',
};

interface ShardThreatsPanelProps {
  activeSystem: string;
}

export const ShardThreatsPanel: React.FC<ShardThreatsPanelProps> = ({ activeSystem }) => {
  const { user } = useAuth();
  const [threats, setThreats] = useState<ShardThreatWeb[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [showForm, setShowForm] = useState(false);

  const [shard, setShard] = useState('');
  const [locationLabel, setLocationLabel] = useState('');
  const [kind, setKind] = useState<ShardThreatKind>('interdiction');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const es = new EventSource('/api/threats/stream');
    es.addEventListener('threats', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data);
        if (Array.isArray(parsed.threats)) setThreats(parsed.threats);
      } catch {
        // Ignorar
      }
    });
    const tick = window.setInterval(() => setNow(Date.now()), 5000);
    return () => {
      es.close();
      window.clearInterval(tick);
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locationLabel.trim()) return;
    setSending(true);
    try {
      const res = await fetch('/api/threats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shard: shard.trim(),
          system: activeSystem.toUpperCase(),
          location_label: locationLabel.trim(),
          kind,
          note: note.trim(),
          reported_by: user?.display_name || 'Centinela del Vacío',
        }),
      });
      if (res.ok) {
        setLocationLabel('');
        setNote('');
        setShowForm(false);
      }
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/threats/${encodeURIComponent(id)}`, { method: 'DELETE' });
  };

  return (
    <div
      className="surface-monolith"
      style={{
        marginTop: '1.25rem',
        padding: '1rem 1.25rem',
        borderTop: '3px solid var(--primary)',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          flexWrap: 'wrap',
          marginBottom: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <AlertTriangle size={16} style={{ color: 'var(--primary)' }} />
          <strong style={{ fontFamily: 'var(--cinzel-font)', color: '#fca5a5', letterSpacing: '1.5px', fontSize: '0.9rem' }}>
            ALERTAS DE PELIGRO POR SHARD ({threats.length})
          </strong>
        </div>
        <button
          type="button"
          className="btn-primary"
          onClick={() => setShowForm((v) => !v)}
          style={{ fontSize: '0.74rem', padding: '0.35rem 0.7rem', display: 'inline-flex', alignItems: 'center', gap: 4 }}
        >
          <Plus size={12} /> {showForm ? 'CERRAR' : 'REPORTAR PELIGRO'}
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: '0.6rem',
            marginBottom: '0.85rem',
            padding: '0.75rem',
            borderRadius: 6,
            background: 'rgba(196,30,58,0.08)',
            border: '1px solid rgba(196,30,58,0.35)',
          }}
        >
          <input
            type="text"
            placeholder="Ubicación (ej. OM-1 Daymar, Brio's…)"
            value={locationLabel}
            onChange={(e) => setLocationLabel(e.target.value)}
            required
            style={{ padding: '0.42rem', background: '#120607', color: '#fff', border: '1px solid var(--border)', borderRadius: 4, fontSize: '0.8rem' }}
          />
          <input
            type="text"
            placeholder="Shard (ej. pub_use1b_…)"
            value={shard}
            onChange={(e) => setShard(e.target.value)}
            style={{ padding: '0.42rem', background: '#120607', color: '#fff', border: '1px solid var(--border)', borderRadius: 4, fontSize: '0.8rem' }}
          />
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as ShardThreatKind)}
            style={{ padding: '0.42rem', background: '#120607', color: '#fff', border: '1px solid var(--border)', borderRadius: 4, fontSize: '0.8rem' }}
          >
            <option value="interdiction">Interdicción (Mantis/QED)</option>
            <option value="pirates">Piratas</option>
            <option value="camped">Emboscada / Outpost campeado</option>
            <option value="pvp">Combate PvP activo</option>
          </select>
          <input
            type="text"
            placeholder="Nota (ej. 2 F7A + Mantis)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            style={{ padding: '0.42rem', background: '#120607', color: '#fff', border: '1px solid var(--border)', borderRadius: 4, fontSize: '0.8rem' }}
          />
          <button type="submit" className="btn-primary" disabled={sending} style={{ fontSize: '0.78rem' }}>
            {sending ? 'ENVIANDO…' : 'EMITIR ALERTA (30m)'}
          </button>
        </form>
      )}

      {threats.length === 0 ? (
        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
          Sin hostiles reportados en los últimos 30 minutos. Las alertas emitidas aquí notifican por
          voz EVA a los hermanos en el mismo Shard.
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '0.65rem' }}>
          {threats.map((t) => {
            const minsLeft = Math.max(1, Math.ceil((t.expires_at - now) / 60_000));
            return (
              <div
                key={t.id}
                style={{
                  padding: '0.65rem 0.8rem',
                  borderRadius: 6,
                  background: 'rgba(120, 12, 24, 0.24)',
                  border: '1px solid rgba(196, 30, 58, 0.5)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700, color: '#fecaca', fontSize: '0.84rem' }}>
                    <Skull size={13} /> {t.location_label}
                  </span>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span
                      style={{
                        fontSize: '0.64rem',
                        padding: '1px 5px',
                        borderRadius: 3,
                        background: 'rgba(196,30,58,0.4)',
                        color: '#fee2e2',
                        fontWeight: 700,
                      }}
                    >
                      {KIND_LABELS[t.kind] || 'PELIGRO'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDelete(t.id)}
                      title="Descartar alerta"
                      style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 2 }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
                {t.note && (
                  <div style={{ fontSize: '0.76rem', color: '#fde8e8', marginTop: 3 }}>
                    “{t.note}”
                  </div>
                )}
                <div
                  className="tabular-nums"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginTop: 5,
                    fontSize: '0.7rem',
                    color: 'var(--text-muted)',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--secondary)' }}>
                    <Server size={10} /> {t.shard || t.system}
                  </span>
                  <span>
                    {t.reported_by} · {minsLeft}m
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
