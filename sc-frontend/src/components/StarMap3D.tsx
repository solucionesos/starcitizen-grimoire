import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Compass, Crosshair, Globe, PanelRightClose, PanelRightOpen, RotateCcw, Search, Send, X } from 'lucide-react';
import SCUNPACKED_POIS from '../data/scunpacked_pois.json';
import { detectStarCitizenBiome, getPlanetTextureBundle } from '../utils/planetRenderer';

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

function createStarCoronaTexture(hexColor: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 8, size / 2, size / 2, size / 2);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.22, hexColor || '#ffd54f');
  grad.addColorStop(0.55, 'rgba(212, 175, 55, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAtmosphereMesh(radius: number, colorHex: string, intensity = 0.72): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: intensity },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float rim = pow(1.0 - max(0.0, dot(vNormal, vViewDir)), 2.5);
        gl_FragColor = vec4(uColor, rim * uIntensity);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 48), mat);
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
  const [drawerOpen, setDrawerOpen] = useState(false);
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
    if (!q) return base.slice(0, 50);
    return base
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.body_name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q),
      )
      .slice(0, 50);
  }, [focusedBody, systemPois, poiQuery]);

  const focusOnBody = (bodyName: string) => {
    const info = bodyPosMapRef.current.get(cleanBodyName(bodyName));
    if (!info) return;
    setFocusedBody(bodyName);
    setSelectedPoi(null);
    setSentMsg(null);
    cameraTargetRef.current.copy(info.pos);
    const offsetDist = Math.max(4.8, info.radius * 3.4);
    cameraGoalPosRef.current = info.pos
      .clone()
      .add(new THREE.Vector3(offsetDist * 0.72, offsetDist * 0.45, offsetDist * 0.85));
    if (info.planetId && onSelectPlanet) {
      onSelectPlanet(info.planetId);
    }
  };

  const resetCamera = () => {
    setFocusedBody(null);
    setSelectedPoi(null);
    setSentMsg(null);
    cameraTargetRef.current.set(0, 0, 0);
    cameraGoalPosRef.current = new THREE.Vector3(0, 54, 84);
  };

  const handleSendPoiToOverlay = async (poi: PoiEntry) => {
    setSending(true);
    setSentMsg(null);
    try {
      const roomCode = (defaultRoom || 'OBLIVION-ALPHA').trim().toUpperCase();
      const res = await fetch('/api/party/waypoint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room: roomCode,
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
        setSentMsg(`✓ ${poi.name} fijado en Overlay (${roomCode})`);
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
    cameraGoalPosRef.current = new THREE.Vector3(0, 54, 84);
  }, [systemId]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 1100;
    const height = container.clientHeight || 640;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#050102');

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1400);
    camera.position.set(0, 54, 84);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.8;
    controls.maxDistance = 260;

    // Iluminación realista (estrella central + relleno sutil de nebulosa)
    scene.add(new THREE.AmbientLight('#7a6872', 0.45));
    const starLight = new THREE.PointLight(starColor || '#ffd54f', 3.4, 500, 0.4);
    scene.add(starLight);
    const rimFill = new THREE.DirectionalLight('#4a6fa5', 0.35);
    rimFill.position.set(-80, 60, -60);
    scene.add(rimFill);

    // Campo estelar denso (2,400 estrellas con variación de brillo)
    const starGeo = new THREE.BufferGeometry();
    const starPos = new Float32Array(2400 * 3);
    for (let i = 0; i < 2400; i += 1) {
      const r = 190 + Math.random() * 320;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      starPos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      starPos[i * 3 + 1] = r * Math.cos(ph);
      starPos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    scene.add(
      new THREE.Points(
        starGeo,
        new THREE.PointsMaterial({ color: '#f3e5ab', size: 0.72, transparent: true, opacity: 0.62 }),
      ),
    );

    // Estrella central con textura + corona volumétrica
    const sunMesh = new THREE.Mesh(
      new THREE.SphereGeometry(3.2, 36, 36),
      new THREE.MeshBasicMaterial({ color: starColor || '#ffd54f' }),
    );
    scene.add(sunMesh);
    const coronaTex = createStarCoronaTexture(starColor || '#ffd54f');
    const coronaSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: coronaTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    coronaSprite.scale.set(18, 18, 1);
    scene.add(coronaSprite);

    const pickables: THREE.Object3D[] = [];
    const cloudMeshes: THREE.Mesh[] = [];
    const bodyMap = new Map<string, { pos: THREE.Vector3; radius: number; planetId?: string }>();

    const addPoiPin = (parent: THREE.Group, poi: PoiEntry, radius: number, pinScale: number) => {
      const pinColor =
        poi.category === 'city'
          ? '#38bdf8'
          : poi.category === 'wreck' || poi.category === 'cave'
            ? '#ef4444'
            : '#f3c64f';
      const normal = latLonToVec3(poi.lat_deg, poi.lon_deg, 1).normalize();
      const basePos = normal.clone().multiplyScalar(radius * 1.005);
      const tipPos = normal.clone().multiplyScalar(radius * (1.005 + 0.085 * pinScale));

      const stemGeo = new THREE.BufferGeometry().setFromPoints([basePos, tipPos]);
      parent.add(
        new THREE.Line(
          stemGeo,
          new THREE.LineBasicMaterial({ color: pinColor, transparent: true, opacity: 0.75 }),
        ),
      );

      const head = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.075 * pinScale, 0),
        new THREE.MeshBasicMaterial({ color: pinColor }),
      );
      head.position.copy(tipPos);
      head.userData = { kind: 'poi', poi };
      parent.add(head);
      pickables.push(head);
    };

    planets.forEach((planet, pIdx) => {
      const orbitR = Math.max(11, (planet.orbitRadius || (pIdx + 1) * 55) * 0.22);
      const angleRad = ((planet.orbitAngle || pIdx * 72) * Math.PI) / 180;

      // Cinturón de asteroides 3D real (miles de rocas en órbita)
      if (planet.nodeType === 'belt') {
        const count = 900;
        const beltGeo = new THREE.BufferGeometry();
        const beltPos = new Float32Array(count * 3);
        for (let i = 0; i < count; i += 1) {
          const a = Math.random() * Math.PI * 2;
          const rSpread = orbitR + (Math.random() - 0.5) * 3.8;
          const ySpread = (Math.random() - 0.5) * 1.2;
          beltPos[i * 3] = Math.cos(a) * rSpread;
          beltPos[i * 3 + 1] = ySpread;
          beltPos[i * 3 + 2] = Math.sin(a) * rSpread;
        }
        beltGeo.setAttribute('position', new THREE.BufferAttribute(beltPos, 3));
        scene.add(
          new THREE.Points(
            beltGeo,
            new THREE.PointsMaterial({ color: '#a89278', size: 0.28, transparent: true, opacity: 0.65 }),
          ),
        );
        return;
      }

      // Anillo orbital fino
      const ringGeo = new THREE.RingGeometry(orbitR - 0.06, orbitR + 0.06, 128);
      ringGeo.rotateX(-Math.PI / 2);
      scene.add(
        new THREE.Mesh(
          ringGeo,
          new THREE.MeshBasicMaterial({
            color: '#d4af37',
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.14,
          }),
        ),
      );

      const px = Math.cos(angleRad) * orbitR;
      const pz = Math.sin(angleRad) * orbitR;
      const biome = detectStarCitizenBiome(planet.name, false);
      const isGasGiant = biome === 'crusader' || biome === 'pyro_gas';
      const pRadius = isGasGiant ? 3.2 : 2.35;
      const planetGroup = new THREE.Group();
      planetGroup.position.set(px, 0, pz);
      scene.add(planetGroup);

      const bundle = getPlanetTextureBundle(planet.name, planet.color, false);

      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(pRadius, 64, 48),
        new THREE.MeshStandardMaterial({
          map: bundle.map,
          bumpMap: bundle.bumpMap,
          bumpScale: isGasGiant ? 0.015 : 0.095,
          roughnessMap: bundle.roughnessMap,
          roughness: 1.0,
          metalness: biome === 'arccorp' ? 0.25 : 0.08,
          emissiveMap: bundle.emissiveMap,
          emissive: bundle.emissiveMap ? new THREE.Color('#ffffff') : new THREE.Color('#000000'),
          emissiveIntensity: biome === 'pyro_lava' ? 1.25 : biome === 'arccorp' ? 0.95 : 0.65,
        }),
      );
      sphere.userData = { kind: 'body', bodyName: planet.name, planetId: planet.id };
      planetGroup.add(sphere);
      pickables.push(sphere);

      // Nubes volumétricas semi-transparentes
      if (bundle.cloudsMap) {
        const clouds = new THREE.Mesh(
          new THREE.SphereGeometry(pRadius * 1.019, 48, 36),
          new THREE.MeshStandardMaterial({
            map: bundle.cloudsMap,
            transparent: true,
            opacity: 0.84,
            roughness: 0.9,
            depthWrite: false,
          }),
        );
        planetGroup.add(clouds);
        cloudMeshes.push(clouds);
      }

      // Halo atmosférico Fresnel calibrado por bioma
      planetGroup.add(createAtmosphereMesh(pRadius * 1.09, bundle.atmoColor, bundle.atmoIntensity));

      bodyMap.set(cleanBodyName(planet.name), {
        pos: new THREE.Vector3(px, 0, pz),
        radius: pRadius,
        planetId: planet.id,
      });

      // Pines 3D de POIs sobre la superficie
      const planetPois = systemPois.filter(
        (poi) => cleanBodyName(poi.body_name) === cleanBodyName(planet.name),
      );
      for (const poi of planetPois) {
        addPoiPin(planetGroup, poi, pRadius, 1.0);
      }

      // Lunas orbitando este planeta
      const moons = planet.children.filter((c) => c.type === 'moon');
      moons.forEach((moon, mIdx) => {
        const mOrbit = pRadius + 2.5 + mIdx * 1.65;
        const mAngle = mIdx * 2.1 + angleRad;
        const mx = Math.cos(mAngle) * mOrbit;
        const mz = Math.sin(mAngle) * mOrbit;
        const mRadius = 0.85;

        const mRing = new THREE.RingGeometry(mOrbit - 0.025, mOrbit + 0.025, 64);
        mRing.rotateX(-Math.PI / 2);
        planetGroup.add(
          new THREE.Mesh(
            mRing,
            new THREE.MeshBasicMaterial({
              color: '#a18a8a',
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.16,
            }),
          ),
        );

        const moonGroup = new THREE.Group();
        moonGroup.position.set(mx, 0, mz);
        planetGroup.add(moonGroup);

        const moonBundle = getPlanetTextureBundle(moon.name, '#9c8b8b', true);
        const moonMesh = new THREE.Mesh(
          new THREE.SphereGeometry(mRadius, 40, 32),
          new THREE.MeshStandardMaterial({
            map: moonBundle.map,
            bumpMap: moonBundle.bumpMap,
            bumpScale: 0.085,
            roughnessMap: moonBundle.roughnessMap,
            roughness: 1.0,
            metalness: 0.05,
          }),
        );
        moonMesh.userData = { kind: 'body', bodyName: moon.name, planetId: planet.id };
        moonGroup.add(moonMesh);
        pickables.push(moonMesh);

        // Anillo de hielo de Yela
        if (moon.name.toLowerCase().includes('yela')) {
          const yRingGeo = new THREE.RingGeometry(mRadius * 1.35, mRadius * 1.95, 64);
          yRingGeo.rotateX(-Math.PI / 2.3);
          moonGroup.add(
            new THREE.Mesh(
              yRingGeo,
              new THREE.MeshBasicMaterial({
                color: '#bfe6ff',
                side: THREE.DoubleSide,
                transparent: true,
                opacity: 0.32,
              }),
            ),
          );
        }

        bodyMap.set(cleanBodyName(moon.name), {
          pos: new THREE.Vector3(px + mx, 0, pz + mz),
          radius: mRadius,
          planetId: planet.id,
        });

        const moonPois = systemPois.filter(
          (poi) => cleanBodyName(poi.body_name) === cleanBodyName(moon.name),
        );
        for (const poi of moonPois) {
          addPoiPin(moonGroup, poi, mRadius, 0.72);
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
        setDrawerOpen(true);
        setSentMsg(null);
      } else if (data.kind === 'body') {
        focusOnBody(String(data.bodyName));
      }
    };

    renderer.domElement.addEventListener('mousemove', onPointerMove);
    renderer.domElement.addEventListener('click', onClick);

    const onResize = () => {
      if (!mountRef.current) return;
      const nw = mountRef.current.clientWidth || 1100;
      const nh = mountRef.current.clientHeight || 640;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', onResize);

    let rafId = 0;
    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      for (const cm of cloudMeshes) {
        cm.rotation.y += 0.0005;
      }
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
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      {/* Lienzo 3D a pantalla completa del contenedor */}
      <div ref={mountRef} style={{ width: '100%', height: '100%' }} />

      {/* Barra inferior izquierda: selector rápido de planetas + botón Reset */}
      <div
        style={{
          position: 'absolute',
          bottom: '0.85rem',
          left: '0.85rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.35rem',
          flexWrap: 'wrap',
          maxWidth: drawerOpen ? 'calc(100% - 340px)' : 'calc(100% - 160px)',
          zIndex: 6,
        }}
      >
        <span
          style={{
            padding: '0.3rem 0.6rem',
            background: 'rgba(8, 2, 3, 0.82)',
            border: '1px solid rgba(212, 175, 55, 0.45)',
            borderRadius: 4,
            fontSize: '0.7rem',
            fontFamily: 'var(--cinzel-font)',
            color: 'var(--secondary)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            backdropFilter: 'blur(8px)',
          }}
        >
          <Globe size={12} /> {systemName.toUpperCase()} · {systemPois.length} POIs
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
                background: 'rgba(8, 2, 3, 0.78)',
                color: '#f3e5ab',
                fontSize: '0.7rem',
                cursor: 'pointer',
                backdropFilter: 'blur(8px)',
              }}
            >
              {p.name}
            </button>
          ))}
        <button
          type="button"
          onClick={resetCamera}
          style={{
            padding: '0.28rem 0.58rem',
            borderRadius: 4,
            border: '1px solid rgba(212,175,55,0.45)',
            background: 'rgba(8, 2, 3, 0.84)',
            color: 'var(--secondary)',
            fontSize: '0.7rem',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            backdropFilter: 'blur(8px)',
          }}
        >
          <RotateCcw size={11} /> Sistema
        </button>
      </div>

      {/* Tooltip flotante al pasar el cursor */}
      {hoveredLabel && (
        <div
          style={{
            position: 'absolute',
            bottom: '3.2rem',
            left: '0.85rem',
            padding: '0.32rem 0.65rem',
            borderRadius: 4,
            background: 'rgba(10, 3, 4, 0.9)',
            border: '1px solid rgba(212,175,55,0.45)',
            color: 'var(--secondary)',
            fontSize: '0.76rem',
            pointerEvents: 'none',
            zIndex: 7,
          }}
        >
          {hoveredLabel}
        </div>
      )}

      {/* Botón flotante para desplegar/ocultar el Panel de POIs */}
      {!drawerOpen && (
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          style={{
            position: 'absolute',
            bottom: '0.85rem',
            right: '0.85rem',
            zIndex: 8,
            padding: '0.45rem 0.75rem',
            borderRadius: 5,
            border: '1px solid var(--secondary)',
            background: 'rgba(12, 4, 5, 0.88)',
            color: 'var(--secondary)',
            fontFamily: 'var(--cinzel-font)',
            fontSize: '0.74rem',
            letterSpacing: '1px',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            backdropFilter: 'blur(10px)',
            boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
          }}
        >
          <PanelRightOpen size={14} /> POIs ({focusedPois.length})
        </button>
      )}

      {/* Panel desplegable de POIs flotante sobre el borde derecho */}
      {drawerOpen && (
        <aside
          style={{
            position: 'absolute',
            top: '3.6rem',
            right: '0.75rem',
            bottom: '0.75rem',
            width: '300px',
            maxWidth: 'calc(100% - 1.5rem)',
            zIndex: 10,
            display: 'flex',
            flexDirection: 'column',
            padding: '0.8rem',
            borderRadius: 6,
            background: 'rgba(10, 3, 4, 0.92)',
            border: '1px solid rgba(212, 175, 55, 0.4)',
            borderTop: '3px solid var(--secondary)',
            backdropFilter: 'blur(12px)',
            boxShadow: '0 10px 32px rgba(0,0,0,0.65)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.55rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Compass size={14} style={{ color: 'var(--secondary)' }} />
              <strong style={{ fontFamily: 'var(--cinzel-font)', fontSize: '0.8rem', color: 'var(--secondary)' }}>
                POIs DE SUPERFICIE ({focusedPois.length})
              </strong>
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              title="Ocultar panel de POIs"
              style={{
                background: 'none',
                border: '1px solid rgba(255,255,255,0.16)',
                borderRadius: 4,
                color: 'var(--text-muted)',
                padding: '0.2rem 0.35rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
              }}
            >
              <PanelRightClose size={13} />
            </button>
          </div>

          {selectedPoi && (
            <div
              style={{
                padding: '0.65rem',
                marginBottom: '0.6rem',
                borderRadius: 5,
                background: 'rgba(212, 175, 55, 0.1)',
                border: '1px solid var(--secondary)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontWeight: 700, color: 'var(--secondary)', fontSize: '0.84rem' }}>
                  {selectedPoi.name}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPoi(null)}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={12} />
                </button>
              </div>
              <div className="tabular-nums" style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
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
                  marginTop: '0.45rem',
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
                <div
                  style={{
                    fontSize: '0.7rem',
                    marginTop: 4,
                    color: sentMsg.startsWith('✓') ? 'var(--status-ok)' : '#fca5a5',
                  }}
                >
                  {sentMsg}
                </div>
              )}
            </div>
          )}

          <div style={{ position: 'relative', marginBottom: '0.5rem' }}>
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
                padding: '0.36rem 0.5rem 0.36rem 1.8rem',
                background: '#120607',
                color: '#fff',
                border: '1px solid var(--border)',
                borderRadius: 4,
                fontSize: '0.75rem',
              }}
            />
          </div>

          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.32rem' }}>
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
                  padding: '0.42rem 0.52rem',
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
                <div style={{ fontSize: '0.76rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Crosshair size={11} style={{ color: 'var(--secondary)', flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {poi.name}
                  </span>
                </div>
                <div className="tabular-nums" style={{ fontSize: '0.67rem', color: 'var(--text-muted)' }}>
                  {poi.body_name} · {poi.lat_deg.toFixed(1)}°, {poi.lon_deg.toFixed(1)}°
                </div>
              </button>
            ))}
          </div>
        </aside>
      )}
    </div>
  );
};

export default StarMap3D;
