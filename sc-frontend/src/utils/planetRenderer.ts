import * as THREE from 'three';

export type StarCitizenBiome =
  | 'crusader'
  | 'hurston'
  | 'arccorp'
  | 'microtech'
  | 'nyx1'
  | 'bloom'
  | 'pyro_lava'
  | 'pyro_gas'
  | 'desert_moon'
  | 'ice_moon'
  | 'rocky_moon';

export interface PlanetTextureBundle {
  map: THREE.Texture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
  cloudsMap?: THREE.CanvasTexture;
  atmoColor: string;
  atmoIntensity: number;
  biome: StarCitizenBiome;
}

function hash2(x: number, y: number, seed: number): number {
  const h = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return h - Math.floor(h);
}

function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, seed: number, octaves = 5): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i += 1) {
    val += amp * valueNoise(x * freq, y * freq, seed + i * 23);
    freq *= 2.04;
    amp *= 0.5;
  }
  return val;
}

function warpedFbm(u: number, v: number, scaleX: number, scaleY: number, seed: number): number {
  const qx = fbm(u * scaleX, v * scaleY, seed + 11, 3);
  const qy = fbm(u * scaleX + 5.2, v * scaleY + 1.3, seed + 37, 3);
  return fbm(u * scaleX + 1.6 * qx, v * scaleY + 1.6 * qy, seed, 5);
}

function lerpRgb(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number,
): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(c1[0] + (c2[0] - c1[0]) * k),
    Math.round(c1[1] + (c2[1] - c1[1]) * k),
    Math.round(c1[2] + (c2[2] - c1[2]) * k),
  ];
}

export function detectStarCitizenBiome(name: string, isMoon: boolean): StarCitizenBiome {
  const n = name.toLowerCase();
  if (n.includes('crusader')) return 'crusader';
  if (n.includes('pyro v') || n.includes('nyx iii')) return 'pyro_gas';
  if (n.includes('hurston')) return 'hurston';
  if (n.includes('arccorp')) return 'arccorp';
  if (n.includes('microtech')) return 'microtech';
  if (n.includes('nyx i')) return 'nyx1';
  if (n.includes('bloom')) return 'bloom';
  if (n.includes('pyro i') || n.includes('monox') || n.includes('arial') || n.includes('nyx ii')) {
    return 'pyro_lava';
  }
  if (
    n.includes('yela') ||
    n.includes('clio') ||
    n.includes('calliope') ||
    n.includes('euterpe') ||
    n.includes('terminus') ||
    n.includes('lyria')
  ) {
    return 'ice_moon';
  }
  if (n.includes('daymar') || n.includes('aberdeen') || n.includes('pyro iv') || n.includes('magda')) {
    return 'desert_moon';
  }
  return isMoon ? 'rocky_moon' : 'desert_moon';
}

function nameToSeed(name: string): number {
  let s = 17;
  for (let i = 0; i < name.length; i += 1) s = (s * 31 + name.charCodeAt(i)) % 9973;
  return s;
}

function slugifyPlanet(name: string): string {
  return name
    .split('(')[0]
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const texCache3D = new Map<string, PlanetTextureBundle>();
const thumbCache2D = new Map<string, string>();

/**
 * Genera texturas HD (1024×512 planetas / 384×192 lunas) fieles a cada bioma de Star Citizen:
 * diffuse, bumpMap, roughnessMap (brillo especular en océanos), emissiveMap (luces nocturnas)
 * y cloudsMap (nubes volumétricas), con soporte automático de sobrecarga `/assets/planets/<slug>.webp`.
 */
export function getPlanetTextureBundle(
  name: string,
  baseHex: string,
  isMoon: boolean,
): PlanetTextureBundle {
  const key = `${name.toLowerCase()}::${isMoon ? 'm' : 'p'}`;
  const cached = texCache3D.get(key);
  if (cached) return cached;

  const w = isMoon ? 384 : 1024;
  const h = isMoon ? 192 : 512;
  const seed = nameToSeed(name);
  const biome = detectStarCitizenBiome(name, isMoon);

  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = w;
  diffCanvas.height = h;
  const dCtx = diffCanvas.getContext('2d')!;
  const dImg = dCtx.createImageData(w, h);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(w, h);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(w, h);

  const hasEmissive = biome === 'arccorp' || biome === 'hurston' || biome === 'microtech' || biome === 'pyro_lava';
  let emCanvas: HTMLCanvasElement | undefined;
  let emCtx: CanvasRenderingContext2D | undefined;
  let emImg: ImageData | undefined;
  if (hasEmissive) {
    emCanvas = document.createElement('canvas');
    emCanvas.width = w;
    emCanvas.height = h;
    emCtx = emCanvas.getContext('2d')!;
    emImg = emCtx.createImageData(w, h);
  }

  const baseCol = new THREE.Color(baseHex || '#8b7355');
  const baseRgb: [number, number, number] = [
    Math.round(baseCol.r * 255),
    Math.round(baseCol.g * 255),
    Math.round(baseCol.b * 255),
  ];

  // Cráteres multi-escala para cuerpos rocosos / lunas
  const craters: Array<{ u: number; v: number; r: number }> = [];
  if (biome === 'rocky_moon' || biome === 'desert_moon' || biome === 'ice_moon') {
    const count = isMoon ? 34 : 16;
    for (let i = 0; i < count; i += 1) {
      craters.push({
        u: hash2(i, 1, seed),
        v: 0.12 + hash2(i, 2, seed) * 0.76,
        r: 0.014 + hash2(i, 3, seed) * 0.052,
      });
    }
  }

  for (let y = 0; y < h; y += 1) {
    const v = y / h;
    const polar = Math.abs(v - 0.5) * 2;
    for (let x = 0; x < w; x += 1) {
      const u = x / w;
      const idx = (y * w + x) * 4;

      let rgb: [number, number, number] = baseRgb;
      let elev = 0.5;
      let rough = 0.85; // 0 = espejo oceánico, 1 = roca mate
      let emRgb: [number, number, number] = [0, 0, 0];

      if (biome === 'crusader') {
        // Bandas icónicas salmón-rosado, crema y tormentas arremolinadas de Crusader
        const warp = warpedFbm(u, v, 5, 6, seed) * 0.11;
        const band1 = Math.sin((v + warp) * Math.PI * 14) * 0.5 + 0.5;
        const band2 = Math.cos((v * 0.8 - warp * 0.7) * Math.PI * 7) * 0.5 + 0.5;
        const stormDist = Math.hypot((u - 0.62) * 2.2, (v - 0.58) * 3.4);
        const salmon: [number, number, number] = [218, 146, 134];
        const cream: [number, number, number] = [242, 224, 212];
        const terracotta: [number, number, number] = [156, 86, 78];
        rgb = lerpRgb(terracotta, salmon, band1);
        rgb = lerpRgb(rgb, cream, band2 * 0.62);
        if (stormDist < 0.14) {
          rgb = lerpRgb(rgb, [245, 195, 175], (1 - stormDist / 0.14) * 0.75);
        }
        elev = 0.45 + band1 * 0.15;
        rough = 0.88;
      } else if (biome === 'pyro_gas') {
        // Gigante gaseoso turbulento ocre/carmesí/ámbar (Pyro V / Nyx III)
        const warp = warpedFbm(u, v, 6, 7, seed) * 0.14;
        const band = Math.sin((v + warp) * Math.PI * 16) * 0.5 + 0.5;
        const cDark = lerpRgb(baseRgb, [48, 22, 18], 0.62);
        const cMid = lerpRgb(baseRgb, [196, 118, 62], 0.45);
        const cLight = lerpRgb(baseRgb, [242, 206, 155], 0.48);
        rgb = band < 0.5 ? lerpRgb(cDark, cMid, band * 2) : lerpRgb(cMid, cLight, (band - 0.5) * 2);
        elev = 0.4 + band * 0.18;
        rough = 0.86;
      } else if (biome === 'nyx1') {
        // Nyx I Genesis (Alpha 5.0): océanos azul-turquesa, bosques esmeralda, cordilleras y casquetes polares
        const n = warpedFbm(u, v, 5.5, 3.2, seed);
        elev = n;
        if (polar > 0.82 - n * 0.14) {
          rgb = lerpRgb([212, 228, 238], [244, 250, 255], (polar - 0.68) / 0.32);
          rough = 0.62;
        } else if (n < 0.45) {
          rgb = lerpRgb([10, 38, 68], [26, 112, 138], n / 0.45);
          rough = 0.16; // Reflejo solar en océanos
        } else if (n < 0.50) {
          rgb = [148, 136, 98]; // Costas arenosas
          rough = 0.82;
        } else if (n < 0.70) {
          rgb = lerpRgb([34, 84, 52], [92, 118, 64], (n - 0.50) / 0.20); // Bosques y praderas
          rough = 0.85;
        } else {
          rgb = lerpRgb([104, 98, 92], [228, 234, 240], (n - 0.70) / 0.30); // Picos alpinos nevados
          rough = 0.75;
        }
      } else if (biome === 'bloom') {
        // Bloom (Pyro III): mares turquesa, sabanas doradas y montañas volcánicas rosáceas
        const n = warpedFbm(u, v, 5.2, 3.4, seed);
        elev = n;
        if (n < 0.42) {
          rgb = lerpRgb([14, 58, 76], [42, 142, 146], n / 0.42);
          rough = 0.18;
        } else if (n < 0.66) {
          rgb = lerpRgb([178, 138, 74], [112, 128, 62], (n - 0.42) / 0.24);
          rough = 0.84;
        } else {
          rgb = lerpRgb([138, 86, 72], [218, 186, 152], (n - 0.66) / 0.34);
          rough = 0.8;
        }
      } else if (biome === 'hurston') {
        // Hurston: desiertos ocre/óxido, sabanas secas, mares ácidos oscuros y focos industriales (Lorville)
        const n = warpedFbm(u, v, 6.0, 3.6, seed);
        elev = n;
        if (n < 0.34) {
          rgb = lerpRgb([24, 28, 30], [54, 62, 56], n / 0.34); // Mares contaminados oscuros
          rough = 0.24;
        } else if (n < 0.68) {
          rgb = lerpRgb([142, 88, 52], [186, 132, 78], (n - 0.34) / 0.34); // Sabanas y polvo ocre
          rough = 0.88;
        } else {
          rgb = lerpRgb([96, 54, 38], [138, 96, 72], (n - 0.68) / 0.32); // Mesetas rocosas
          rough = 0.92;
        }
        // Focos industriales nocturnos
        if (n > 0.56 && n < 0.62 && hash2(Math.floor(u * 48), Math.floor(v * 24), seed) > 0.88) {
          emRgb = [255, 160, 60];
        }
      } else if (biome === 'microtech') {
        // microTech: inmensas llanuras glaciares blancas, valles verdes alpinos y mares helados
        const n = warpedFbm(u, v, 5.8, 3.4, seed);
        elev = n;
        if (polar > 0.64 - n * 0.16) {
          rgb = lerpRgb([202, 224, 238], [246, 251, 255], Math.min(1, (polar - 0.45) / 0.4));
          rough = 0.55;
        } else if (n < 0.38) {
          rgb = lerpRgb([24, 58, 84], [64, 118, 146], n / 0.38); // Mares helados
          rough = 0.22;
        } else if (n < 0.58) {
          rgb = lerpRgb([184, 206, 218], [238, 245, 250], (n - 0.38) / 0.20); // Tundra nevada
          rough = 0.72;
        } else if (n < 0.74) {
          rgb = lerpRgb([46, 86, 68], [96, 128, 98], (n - 0.58) / 0.16); // Bosques alpinos (New Babbage)
          rough = 0.86;
        } else {
          rgb = lerpRgb([88, 96, 108], [220, 230, 238], (n - 0.74) / 0.26);
          rough = 0.78;
        }
        if (n > 0.54 && n < 0.60 && hash2(Math.floor(u * 55), Math.floor(v * 28), seed + 3) > 0.90) {
          emRgb = [120, 215, 255];
        }
      } else if (biome === 'arccorp') {
        // ArcCorp: ecumenópolis metálica cubierta por megaciudades y carreteras iluminadas ámbar/oro
        const n = fbm(u * 14, v * 9, seed, 4);
        const gridX = Math.abs(Math.sin(u * Math.PI * 46));
        const gridY = Math.abs(Math.sin(v * Math.PI * 26));
        const road = gridX > 0.92 || gridY > 0.92;
        const block = hash2(Math.floor(u * 92), Math.floor(v * 52), seed);
        elev = 0.4 + n * 0.35 + (block > 0.7 ? 0.2 : 0);
        rgb = lerpRgb([36, 34, 42], [78, 66, 68], n);
        rough = 0.58;
        if (road && n > 0.36) {
          rgb = lerpRgb(rgb, [242, 168, 72], 0.78);
          emRgb = [255, 168, 56];
        } else if (block > 0.82 && n > 0.42) {
          rgb = lerpRgb(rgb, [255, 205, 118], 0.65);
          emRgb = [255, 196, 95];
        }
      } else if (biome === 'pyro_lava') {
        // Pyro I / Monox: corteza basáltica oscura con grietas volcánicas incandescentes
        const n = warpedFbm(u, v, 6.5, 4.2, seed);
        elev = n;
        if (n < 0.27) {
          const glow = 1 - n / 0.27;
          rgb = lerpRgb([215, 58, 18], [255, 192, 54], glow);
          emRgb = lerpRgb([180, 38, 10], [255, 170, 35], glow);
          rough = 0.4;
        } else {
          rgb = lerpRgb([46, 28, 24], [126, 68, 48], (n - 0.27) / 0.73);
          rough = 0.92;
        }
      } else if (biome === 'ice_moon') {
        const n = warpedFbm(u, v, 6.5, 4.0, seed);
        elev = n;
        rgb =
          n < 0.52
            ? lerpRgb([138, 168, 192], [220, 234, 244], n / 0.52)
            : lerpRgb([188, 204, 218], [244, 248, 252], (n - 0.52) / 0.48);
        rough = 0.64;
      } else if (biome === 'desert_moon') {
        const n = warpedFbm(u, v, 6.2, 3.8, seed);
        elev = n;
        const cDark = lerpRgb(baseRgb, [58, 36, 24], 0.55);
        const cLight = lerpRgb(baseRgb, [238, 204, 158], 0.45);
        rgb = lerpRgb(cDark, cLight, n);
        rough = 0.9;
      } else {
        // rocky_moon
        const n = fbm(u * 8, v * 5, seed, 5);
        elev = n;
        const cDark = lerpRgb(baseRgb, [28, 26, 28], 0.62);
        const cLight = lerpRgb(baseRgb, [202, 196, 192], 0.42);
        rgb = lerpRgb(cDark, cLight, n);
        rough = 0.93;
      }

      // Cráteres con borde elevado y fondo sombreado
      for (const c of craters) {
        let du = Math.abs(u - c.u);
        if (du > 0.5) du = 1 - du;
        const dv = (v - c.v) * 0.55;
        const dist = Math.hypot(du, dv);
        if (dist < c.r) {
          const rim = dist / c.r;
          if (rim > 0.80) {
            elev = Math.min(1, elev + 0.2);
            rgb = lerpRgb(rgb, [238, 230, 218], 0.2);
          } else {
            elev = Math.max(0, elev - 0.25 * (1 - rim));
            rgb = lerpRgb(rgb, [18, 16, 18], 0.3);
          }
        }
      }

      dImg.data[idx] = rgb[0];
      dImg.data[idx + 1] = rgb[1];
      dImg.data[idx + 2] = rgb[2];
      dImg.data[idx + 3] = 255;

      const bVal = Math.round(Math.max(0, Math.min(1, elev)) * 255);
      bImg.data[idx] = bVal;
      bImg.data[idx + 1] = bVal;
      bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      const rVal = Math.round(Math.max(0, Math.min(1, rough)) * 255);
      rImg.data[idx] = rVal;
      rImg.data[idx + 1] = rVal;
      rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;

      if (emImg) {
        emImg.data[idx] = emRgb[0];
        emImg.data[idx + 1] = emRgb[1];
        emImg.data[idx + 2] = emRgb[2];
        emImg.data[idx + 3] = 255;
      }
    }
  }

  dCtx.putImageData(dImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  let emissiveMap: THREE.CanvasTexture | undefined;
  if (emCanvas && emCtx && emImg) {
    emCtx.putImageData(emImg, 0, 0);
    emissiveMap = new THREE.CanvasTexture(emCanvas);
    emissiveMap.colorSpace = THREE.SRGBColorSpace;
  }

  // Capa de nubes realista
  let cloudsMap: THREE.CanvasTexture | undefined;
  if (!isMoon && (biome === 'nyx1' || biome === 'bloom' || biome === 'microtech' || biome === 'hurston')) {
    const cCanvas = document.createElement('canvas');
    cCanvas.width = 512;
    cCanvas.height = 256;
    const cCtx = cCanvas.getContext('2d')!;
    const cImg = cCtx.createImageData(512, 256);
    const threshold = biome === 'hurston' ? 0.62 : 0.52;
    const cloudTint: [number, number, number] =
      biome === 'hurston' ? [225, 200, 170] : [242, 248, 255];
    for (let y = 0; y < 256; y += 1) {
      for (let x = 0; x < 512; x += 1) {
        const n = warpedFbm(x / 512, y / 256, 6.2, 3.6, seed + 211);
        const alpha =
          n > threshold ? Math.min(220, Math.round(((n - threshold) / (0.88 - threshold)) * 220)) : 0;
        const i = (y * 512 + x) * 4;
        cImg.data[i] = cloudTint[0];
        cImg.data[i + 1] = cloudTint[1];
        cImg.data[i + 2] = cloudTint[2];
        cImg.data[i + 3] = alpha;
      }
    }
    cCtx.putImageData(cImg, 0, 0);
    cloudsMap = new THREE.CanvasTexture(cCanvas);
  }

  const atmoColor =
    biome === 'nyx1'
      ? '#4cc9f0'
      : biome === 'bloom'
        ? '#56cfe1'
        : biome === 'microtech'
          ? '#a8e6ff'
          : biome === 'crusader'
            ? '#f2a297'
            : biome === 'hurston'
              ? '#d49a5a'
              : biome === 'arccorp'
                ? '#f59e0b'
                : biome === 'pyro_lava' || biome === 'pyro_gas'
                  ? '#ff6b35'
                  : biome === 'ice_moon'
                    ? '#90e0ef'
                    : '#c8a97e';

  const atmoIntensity = isMoon ? 0.38 : 0.78;

  const bundle: PlanetTextureBundle = {
    map,
    bumpMap,
    roughnessMap,
    emissiveMap,
    cloudsMap,
    atmoColor,
    atmoIntensity,
    biome,
  };

  // Soporte híbrido: si existe `/assets/planets/<slug>.webp`, lo carga automáticamente sobre la textura procedural
  const slug = slugifyPlanet(name);
  if (slug && typeof Image !== 'undefined') {
    const customImg = new Image();
    customImg.crossOrigin = 'anonymous';
    customImg.onload = () => {
      dCtx.drawImage(customImg, 0, 0, w, h);
      map.needsUpdate = true;
    };
    customImg.src = `/assets/planets/${slug}.webp`;
  }

  texCache3D.set(key, bundle);
  return bundle;
}

/**
 * Genera una miniatura 2D sombreada esféricamente (con terminador día/noche, nubes y halo atmosférico)
 * reutilizando el mismo motor procedural HD para que la vista Orbital 2D luzca igual de realista que el 3D.
 */
export function getPlanet2DThumbnail(name: string, baseHex: string, isMoon = false): string {
  const key = `${name.toLowerCase()}::${isMoon ? 'm' : 'p'}`;
  const cached = thumbCache2D.get(key);
  if (cached) return cached;

  const size = isMoon ? 64 : 128;
  const r = size * 0.44;
  const cx = size / 2;
  const cy = size / 2;

  const bundle = getPlanetTextureBundle(name, baseHex, isMoon);
  const srcCanvas = bundle.map.image as HTMLCanvasElement;
  const srcCtx = srcCanvas.getContext('2d')!;
  const srcData = srcCtx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = size;
  outCanvas.height = size;
  const ctx = outCanvas.getContext('2d')!;
  const outImg = ctx.createImageData(size, size);

  // Dirección de luz solar (arriba-izquierda para profundidad 3D)
  const lx = -0.58;
  const ly = -0.45;
  const lz = 0.68;

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const dx = (px - cx) / r;
      const dy = (py - cy) / r;
      const dist2 = dx * dx + dy * dy;
      if (dist2 > 1) continue;

      const dz = Math.sqrt(Math.max(0, 1 - dist2));
      // Proyección esférica -> equirectangular (u, v)
      const u = 0.5 + Math.atan2(dx, dz) / (2 * Math.PI);
      const v = 0.5 - Math.asin(Math.max(-1, Math.min(1, dy))) / Math.PI;
      const sx = Math.min(srcCanvas.width - 1, Math.max(0, Math.floor(u * srcCanvas.width)));
      const sy = Math.min(srcCanvas.height - 1, Math.max(0, Math.floor(v * srcCanvas.height)));
      const sIdx = (sy * srcCanvas.width + sx) * 4;

      const ndotl = Math.max(0, dx * lx + dy * ly + dz * lz);
      const shade = 0.16 + Math.pow(ndotl, 0.85) * 0.92;
      const rim = Math.pow(1 - dz, 2.6);
      const atmo = new THREE.Color(bundle.atmoColor);

      const rr = Math.min(255, Math.round(srcData.data[sIdx] * shade + atmo.r * 255 * rim * 0.42));
      const gg = Math.min(255, Math.round(srcData.data[sIdx + 1] * shade + atmo.g * 255 * rim * 0.42));
      const bb = Math.min(255, Math.round(srcData.data[sIdx + 2] * shade + atmo.b * 255 * rim * 0.42));

      const oIdx = (py * size + px) * 4;
      outImg.data[oIdx] = rr;
      outImg.data[oIdx + 1] = gg;
      outImg.data[oIdx + 2] = bb;
      // Borde suavizado (anti-aliasing)
      const edgeAlpha = dist2 > 0.94 ? Math.max(0, (1 - dist2) / 0.06) : 1;
      outImg.data[oIdx + 3] = Math.round(edgeAlpha * 255);
    }
  }

  ctx.putImageData(outImg, 0, 0);

  // Anillo sutil para Yela en vista 2D
  if (name.toLowerCase().includes('yela')) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.35);
    ctx.strokeStyle = 'rgba(191, 230, 255, 0.55)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.12, r * 0.32, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  const url = outCanvas.toDataURL('image/png');
  thumbCache2D.set(key, url);
  return url;
}
