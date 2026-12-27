import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Compass, Crosshair, Globe, RotateCcw, Search, Send } from 'lucide-react';
import SCUNPACKED_POIS from '../data/scunpacked_pois.json';

export interface StarMap3DPlanet {
  id: string;
  name: string;
  nodeType: 'planet' | 'belt';
  color: string;
  glowColor: string;
  orbitRadius: number;
  orbitAngle: number;
  description: string;
  children: Array<{ name: string; type: string; description: string }>;
}

interface PoiEntry {
  id: string;
  name: string;
  body_name: string;
  system: string;
  category: string;
  lat_deg: number;
  lon_deg: number;
  alt_m?: number;
  source?: string;
}

const NYX_EXTRA_POIS: PoiEntry[] = [
  { id: 'nyx1-nams-hub', name: "Nam's Hub", body_name: 'Nyx I', system: 'NYX', category: 'settlement', lat_deg: 53.949, lon_deg: 111.041 },
  { id: 'nyx1-last-junction', name: 'Last Junction', body_name: 'Nyx I', system: 'NYX', category: 'settlement', lat_deg: 32.35, lon_deg: -3.99 },
  { id: 'nyx1-rocky-hold', name: 'Rocky Hold', body_name: 'Nyx I', system: 'NYX', category: 'settlement', lat_deg: 37.53, lon_deg: 46.15 },
  { id: 'nyx1-liars-ford', name: "Liar's Ford", body_name: 'Nyx I', system: 'NYX', category: 'settlement', lat_deg: 28.4, lon_deg: 62.1 },
  { id: 'nyx1-blackburn-range', name: 'Blackburn Range', body_name: 'Nyx I', system: 'NYX', category: 'outpost', lat_deg: 41.2, lon_deg: -24.5 },
  { id: 'delamar-levski', name: 'Levski', body_name: 'Delamar', system: 'NYX', category: 'city', lat_deg: 12.1, lon_deg: 44.2 },
];

const ALL_POIS: PoiEntry[] = [...(SCUNPACKED_POIS as PoiEntry[]), ...NYX_EXTRA_POIS];

function cleanBodyName(name: string): string {
  return name.split('(')[0].trim().toLowerCase();
}

function latLonToVec3(latDeg: number, lonDeg: number, radius: number): THREE.Vector3 {
  const phi = (90 - latDeg) * (Math.PI / 180);
  const theta = (lonDeg + 180) * (Math.PI / 180);
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  const y = radius * Math.cos(phi);
  return new THREE.Vector3(x, y, z);
}

interface StarMap3DProps {
  systemId: string;
  systemName: string;
  starColor: string;
  planets: StarMap3DPlanet[];
  defaultRoom: string;
  onSelectPlanet?: (planetId: string) => void;
}

const StarMap3D: React.FC<StarMap3DProps> = ({
  systemId,
  systemName,
  starColor,
  planets,
  defaultRoom,
  onSelectPlanet,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [focusedBody, setFocusedBody] = useState<string | null>(null);
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);
  const [selectedPoi, setSelectedPoi] = useState<PoiEntry | null>(null);
  const [poiQuery, setPoiQuery] = useState('');
  const [sending, setSending] = useState(false);
  const [sentMsg, setSentMsg] = useState<string | null>(null);

  const cameraTargetRef = useRef<THREE.Vector3>(new THREE.Vector3(0, 0, 0));
  const cameraGoalPosRef = useRef<THREE.Vector3 | null>(null);
  const bodyPosMapRef = useRef<Map<string, { pos: THREE.Vector3; radius: number; planetId?: string }>>(new Map());

  const systemPois = useMemo(() => {
    const sysUpper = systemName.trim().toUpperCase();
    return ALL_POIS.filter((p) => p.system.toUpperCase() === sysUpper);
  }, [systemName]);

  const focusedPois = useMemo(() => {
    const base = focusedBody
      ? systemPois.filter((p) => cleanBodyName(p.body_name) === cleanBodyName(focusedBody))
      : systemPois;
    const q = poiQuery.trim().toLowerCase();
    if (!q) return base.slice(0, 40);
    return base
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.body_name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q),
      )
      .slice(0, 40);
  }, [focusedBody, systemPois, poiQuery]);

  const focusOnBody = (bodyName: string) => {
    const info = bodyPosMapRef.current.get(cleanBodyName(bodyName));
    if (!info) return;
    setFocusedBody(bodyName);
    setSelectedPoi(null);
    setSentMsg(null);
    cameraTargetRef.current.copy(info.pos);
    const offsetDist = Math.max(4.5, info.radius * 3.6);
    cameraGoalPosRef.current = info.pos
      .clone()
      .add(new THREE.Vector3(offsetDist * 0.7, offsetDist * 0.5, offsetDist * 0.85));
    if (info.planetId && onSelectPlanet) {
      onSelectPlanet(info.planetId);
    }
  };

  const resetCamera = () => {
    setFocusedBody(null);
    setSelectedPoi(null);
    setSentMsg(null);
    cameraTargetRef.current.set(0, 0, 0);
    cameraGoalPosRef.current = new THREE.Vector3(0, 56, 86);
  };

  const handleSendPoiToOverlay = async (poi: PoiEntry) => {
    setSending(true);
    setSentMsg(null);
    try {
      const res = await fetch('/api/party/waypoint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room: (defaultRoom || 'OBLIVION-ALPHA').trim().toUpperCase(),
          waypoint: {
            label: poi.name,
            system: poi.system.toUpperCase(),
            body_name: poi.body_name,
            lat_deg: poi.lat_deg,
            lon_deg: poi.lon_deg,
            alt_m: poi.alt_m || 0,
            scar: '3D-POI',
            kind: 'target',
            created_by: 'Nexo Estelar 3D',
            source: 'web',
          },
        }),
      });
      if (res.ok) {
        setSentMsg(`✓ ${poi.name} enviado al Overlay (${defaultRoom || 'OBLIVION-ALPHA'})`);
      } else {
        setSentMsg('Error al enviar waypoint al Overlay.');
      }
    } catch {
      setSentMsg('Sin conexión con el servidor de Escuadra.');
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    setFocusedBody(null);
    setSelectedPoi(null);
    setSentMsg(null);
    cameraTargetRef.current.set(0, 0, 0);
    cameraGoalPosRef.current = new THREE.Vector3(0, 56, 86);
  }, [systemId]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 900;
    const height = container.clientHeight || 540;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070203');

    const camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 1200);
    camera.position.set(0, 56, 86);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.6;
    controls.maxDistance = 240;

    // Luces
    scene.add(new THREE.AmbientLight('#8a6b6b', 0.85));
    const starLight = new THREE.PointLight(starColor || '#ffd54f', 2.8, 400);
    scene.add(starLight);

    // Campo estelar (1,800 partículas)
    const starGeo = new THREE.BufferGeometry();
    const starPos = new Float32Array(1800 * 3);
    for (let i = 0; i < 1800; i += 1) {
      const r = 180 + Math.random() * 280;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      starPos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      starPos[i * 3 + 1] = r * Math.cos(ph);
      starPos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({ color: '#f3e5ab', size: 0.75, transparent: true, opacity: 0.55 });
    scene.add(new THREE.Points(starGeo, starMat));

    // Estrella central + halo
    const sunMesh = new THREE.Mesh(
      new THREE.SphereGeometry(3.4, 32, 32),
      new THREE.MeshBasicMaterial({ color: starColor || '#ffd54f' }),
    );
    scene.add(sunMesh);
    const haloMesh = new THREE.Mesh(
      new THREE.SphereGeometry(4.6, 24, 24),
      new THREE.MeshBasicMaterial({
        color: starColor || '#ffd54f',
        transparent: true,
        opacity: 0.16,
      }),
    );
    scene.add(haloMesh);

    const pickables: THREE.Object3D[] = [];
    const bodyMap = new Map<string, { pos: THREE.Vector3; radius: number; planetId?: string }>();

    // Construir planetas, lunas, órbitas y pines 3D de POIs
    planets.forEach((planet, pIdx) => {
      const orbitR = Math.max(10, (planet.orbitRadius || (pIdx + 1) * 55) * 0.22);
      const angleRad = ((planet.orbitAngle || pIdx * 72) * Math.PI) / 180;

      // Anillo orbital
      const ringGeo = new THREE.RingGeometry(orbitR - 0.08, orbitR + 0.08, 96);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: planet.nodeType === 'belt' ? '#8b7355' : '#d4af37',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: planet.nodeType === 'belt' ? 0.28 : 0.16,
      });
      scene.add(new THREE.Mesh(ringGeo, ringMat));

      if (planet.nodeType === 'belt') {
        return;
      }

      const px = Math.cos(angleRad) * orbitR;
      const pz = Math.sin(angleRad) * orbitR;
      const pRadius = 2.2;
      const planetGroup = new THREE.Group();
      planetGroup.position.set(px, 0, pz);
      scene.add(planetGroup);

      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(pRadius, 32, 32),
        new THREE.MeshStandardMaterial({
          color: planet.color || '#d4af37',
          roughness: 0.65,
          metalness: 0.15,
          emissive: new THREE.Color(planet.color || '#d4af37'),
          emissiveIntensity: 0.14,
        }),
      );
      sphere.userData = { kind: 'body', bodyName: planet.name, planetId: planet.id };
      planetGroup.add(sphere);
      pickables.push(sphere);

      // Rejilla holográfica sutil
      const wire = new THREE.Mesh(
        new THREE.SphereGeometry(pRadius * 1.03, 18, 12),
        new THREE.MeshBasicMaterial({
          color: '#d4af37',
          wireframe: true,
          transparent: true,
          opacity: 0.12,
        }),
      );
      planetGroup.add(wire);

      bodyMap.set(cleanBodyName(planet.name), {
        pos: new THREE.Vector3(px, 0, pz),
        radius: pRadius,
        planetId: planet.id,
      });

      // Pines 3D de POIs en la superficie del planeta
      const planetPois = systemPois.filter(
        (poi) => cleanBodyName(poi.body_name) === cleanBodyName(planet.name),
      );
      const pinGeo = new THREE.SphereGeometry(0.085, 8, 8);
      for (const poi of planetPois) {
        const pinColor =
          poi.category === 'city'
            ? '#38bdf8'
            : poi.category === 'wreck' || poi.category === 'cave'
              ? '#c41e3a'
              : '#d4af37';
        const pin = new THREE.Mesh(
          pinGeo,
          new THREE.MeshBasicMaterial({ color: pinColor }),
        );
        const v = latLonToVec3(poi.lat_deg, poi.lon_deg, pRadius * 1.045);
        pin.position.copy(v);
        pin.userData = { kind: 'poi', poi };
        planetGroup.add(pin);
        pickables.push(pin);
      }

      // Lunas orbitando este planeta
      const moons = planet.children.filter((c) => c.type === 'moon');
      moons.forEach((moon, mIdx) => {
        const mOrbit = pRadius + 2.2 + mIdx * 1.45;
        const mAngle = (mIdx * 2.1) + angleRad;
        const mx = Math.cos(mAngle) * mOrbit;
        const mz = Math.sin(mAngle) * mOrbit;
        const mRadius = 0.85;

        const mRing = new THREE.RingGeometry(mOrbit - 0.03, mOrbit + 0.03, 48);
        mRing.rotateX(-Math.PI / 2);
        planetGroup.add(
          new THREE.Mesh(
            mRing,
            new THREE.MeshBasicMaterial({
              color: '#a18a8a',
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.18,
            }),
          ),
        );

        const moonGroup = new THREE.Group();
        moonGroup.position.set(mx, 0, mz);
        planetGroup.add(moonGroup);

        const moonMesh = new THREE.Mesh(
          new THREE.SphereGeometry(mRadius, 24, 24),
          new THREE.MeshStandardMaterial({
            color: '#9c8b8b',
            roughness: 0.8,
            metalness: 0.1,
            emissive: new THREE.Color('#5a4646'),
            emissiveIntensity: 0.18,
          }),
        );
        moonMesh.userData = { kind: 'body', bodyName: moon.name, planetId: planet.id };
        moonGroup.add(moonMesh);
        pickables.push(moonMesh);

        bodyMap.set(cleanBodyName(moon.name), {
          pos: new THREE.Vector3(px + mx, 0, pz + mz),
          radius: mRadius,
          planetId: planet.id,
        });

        // Pines 3D de POIs en la luna
        const moonPois = systemPois.filter(
          (poi) => cleanBodyName(poi.body_name) === cleanBodyName(moon.name),
        );
        const moonPinGeo = new THREE.SphereGeometry(0.055, 8, 8);
        for (const poi of moonPois) {
          const pin = new THREE.Mesh(
            moonPinGeo,
            new THREE.MeshBasicMaterial({ color: '#d4af37' }),
          );
          pin.position.copy(latLonToVec3(poi.lat_deg, poi.lon_deg, mRadius * 1.06));
          pin.userData = { kind: 'poi', poi };
          moonGroup.add(pin);
          pickables.push(pin);
        }
      });
    });

    bodyPosMapRef.current = bodyMap;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    const updatePointer = (ev: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerMove = (ev: MouseEvent) => {
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length > 0) {
        const data = hits[0].object.userData;
        renderer.domElement.style.cursor = 'pointer';
        if (data.kind === 'poi') {
          setHoveredLabel(`${data.poi.name} (${data.poi.body_name})`);
        } else if (data.kind === 'body') {
          setHoveredLabel(data.bodyName);
        }
      } else {
        renderer.domElement.style.cursor = 'grab';
        setHoveredLabel(null);
      }
    };

    const onClick = (ev: MouseEvent) => {
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length === 0) return;
      const data = hits[0].object.userData;
      if (data.kind === 'poi') {
        setSelectedPoi(data.poi as PoiEntry);
        setSentMsg(null);
      } else if (data.kind === 'body') {
        focusOnBody(String(data.bodyName));
      }
    };

    renderer.domElement.addEventListener('mousemove', onPointerMove);
    renderer.domElement.addEventListener('click', onClick);

    const onResize = () => {
      if (!mountRef.current) return;
      const nw = mountRef.current.clientWidth || 900;
      const nh = mountRef.current.clientHeight || 540;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', onResize);

    let rafId = 0;
    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      controls.target.lerp(cameraTargetRef.current, 0.08);
      if (cameraGoalPosRef.current) {
        camera.position.lerp(cameraGoalPosRef.current, 0.07);
        if (camera.position.distanceTo(cameraGoalPosRef.current) < 0.35) {
          cameraGoalPosRef.current = null;
        }
      }
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('mousemove', onPointerMove);
      renderer.domElement.removeEventListener('click', onClick);
      controls.dispose();
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [systemId, starColor, planets, systemPois]);

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) 300px',
        gap: '0.85rem',
        alignItems: 'stretch',
      }}
    >
      {/* Lienzo 3D Three.js */}
      <div
        className="surface-monolith"
        style={{
          position: 'relative',
          height: '560px',
          overflow: 'hidden',
          border: '1px solid rgba(212, 175, 55, 0.32)',
          borderRadius: '6px',
        }}
      >
        <div ref={mountRef} style={{ width: '100%', height: '100%' }} />

        {/* Barra superior de navegación rápida 3D */}
        <div
          style={{
            position: 'absolute',
            top: '0.7rem',
            left: '0.7rem',
            right: '0.7rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.5rem',
            pointerEvents: 'none',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', pointerEvents: 'auto' }}>
            <span
              style={{
                padding: '0.3rem 0.6rem',
                background: 'rgba(10, 3, 4, 0.82)',
                border: '1px solid rgba(212, 175, 55, 0.45)',
                borderRadius: 4,
                fontSize: '0.72rem',
                fontFamily: 'var(--cinzel-font)',
                color: 'var(--secondary)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <Globe size={12} /> {systemName.toUpperCase()} 3D · {systemPois.length} POIs
              {focusedBody ? ` → ${focusedBody}` : ''}
            </span>
            {planets
              .filter((p) => p.nodeType !== 'belt')
              .map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => focusOnBody(p.name)}
                  style={{
                    padding: '0.28rem 0.55rem',
                    borderRadius: 4,
                    border: `1px solid ${
                      focusedBody && cleanBodyName(focusedBody) === cleanBodyName(p.name)
                        ? 'var(--secondary)'
                        : 'rgba(255,255,255,0.16)'
                    }`,
                    background: 'rgba(10, 3, 4, 0.78)',
                    color: '#f3e5ab',
                    fontSize: '0.7rem',
                    cursor: 'pointer',
                  }}
                >
                  {p.name}
                </button>
              ))}
          </div>
          <button
            type="button"
            onClick={resetCamera}
            style={{
              pointerEvents: 'auto',
              padding: '0.32rem 0.6rem',
              borderRadius: 4,
              border: '1px solid rgba(212,175,55,0.45)',
              background: 'rgba(10, 3, 4, 0.84)',
              color: 'var(--secondary)',
              fontSize: '0.72rem',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <RotateCcw size={12} /> Sistema
          </button>
        </div>

        {/* Tooltip flotante al pasar el cursor */}
        {hoveredLabel && (
          <div
            style={{
              position: 'absolute',
              bottom: '0.75rem',
              left: '0.75rem',
              padding: '0.32rem 0.65rem',
              borderRadius: 4,
              background: 'rgba(10, 3, 4, 0.88)',
              border: '1px solid rgba(212,175,55,0.4)',
              color: 'var(--secondary)',
              fontSize: '0.76rem',
              pointerEvents: 'none',
            }}
          >
            {hoveredLabel}
          </div>
        )}

        <div
          style={{
            position: 'absolute',
            bottom: '0.75rem',
            right: '0.75rem',
            fontSize: '0.68rem',
            color: 'var(--text-muted)',
            background: 'rgba(10, 3, 4, 0.72)',
            padding: '0.25rem 0.55rem',
            borderRadius: 4,
            pointerEvents: 'none',
          }}
        >
          Arrastrar: rotar · Rueda: zoom · Clic en planeta o pin dorado: inspeccionar
        </div>
      </div>

      {/* Panel lateral de POIs 3D + Envío 1-clic al Overlay */}
      <aside
        className="surface-monolith"
        style={{
          height: '560px',
          display: 'flex',
          flexDirection: 'column',
          padding: '0.85rem',
          borderTop: '3px solid var(--secondary)',
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: '0.55rem' }}>
          <Compass size={14} style={{ color: 'var(--secondary)' }} />
          <strong style={{ fontFamily: 'var(--cinzel-font)', fontSize: '0.82rem', color: 'var(--secondary)' }}>
            POIs DE SUPERFICIE ({focusedPois.length})
          </strong>
        </div>

        {selectedPoi && (
          <div
            style={{
              padding: '0.65rem',
              marginBottom: '0.65rem',
              borderRadius: 5,
              background: 'rgba(212, 175, 55, 0.1)',
              border: '1px solid var(--secondary)',
            }}
          >
            <div style={{ fontWeight: 700, color: 'var(--secondary)', fontSize: '0.86rem' }}>
              {selectedPoi.name}
            </div>
            <div className="tabular-nums" style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 2 }}>
              {selectedPoi.body_name} · {selectedPoi.category.toUpperCase()} ·{' '}
              {selectedPoi.lat_deg.toFixed(2)}°, {selectedPoi.lon_deg.toFixed(2)}°
            </div>
            <button
              type="button"
              className="btn-primary"
              disabled={sending}
              onClick={() => void handleSendPoiToOverlay(selectedPoi)}
              style={{
                width: '100%',
                marginTop: '0.5rem',
                padding: '0.42rem',
                fontSize: '0.72rem',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
              }}
            >
              <Send size={12} /> {sending ? 'ENVIANDO…' : 'ENVIAR WAYPOINT AL OVERLAY'}
            </button>
            {sentMsg && (
              <div style={{ fontSize: '0.7rem', marginTop: 4, color: sentMsg.startsWith('✓') ? 'var(--status-ok)' : '#fca5a5' }}>
                {sentMsg}
              </div>
            )}
          </div>
        )}

        <div style={{ position: 'relative', marginBottom: '0.55rem' }}>
          <Search
            size={13}
            style={{
              position: 'absolute',
              left: 8,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-muted)',
            }}
          />
          <input
            type="text"
            placeholder="Buscar outpost, cueva, planeta…"
            value={poiQuery}
            onChange={(e) => setPoiQuery(e.target.value)}
            style={{
              width: '100%',
              padding: '0.38rem 0.5rem 0.38rem 1.8rem',
              background: '#120607',
              color: '#fff',
              border: '1px solid var(--border)',
              borderRadius: 4,
              fontSize: '0.76rem',
            }}
          />
        </div>

        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          {focusedPois.map((poi) => (
            <button
              key={`${poi.id}-${poi.name}`}
              type="button"
              onClick={() => {
                setSelectedPoi(poi);
                setSentMsg(null);
                focusOnBody(poi.body_name);
              }}
              style={{
                textAlign: 'left',
                padding: '0.45rem 0.55rem',
                borderRadius: 4,
                border: `1px solid ${
                  selectedPoi?.id === poi.id ? 'var(--secondary)' : 'rgba(255,255,255,0.08)'
                }`,
                background:
                  selectedPoi?.id === poi.id ? 'rgba(212,175,55,0.12)' : 'rgba(255,255,255,0.02)',
                color: '#fff',
                cursor: 'pointer',
              }}
            >
              <div style={{ fontSize: '0.78rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
                <Crosshair size={11} style={{ color: 'var(--secondary)', flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {poi.name}
                </span>
              </div>
              <div className="tabular-nums" style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                {poi.body_name} · {poi.lat_deg.toFixed(1)}°, {poi.lon_deg.toFixed(1)}°
              </div>
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
};

export default StarMap3D;
