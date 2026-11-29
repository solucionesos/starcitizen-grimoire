import fs from 'fs-extra';
import path from 'node:path';
import { IGameDataRepository } from '../../domain/ports/IGameDataRepository.js';
import { GameData } from '../../domain/models.js';

export class JSONFileRepository implements IGameDataRepository {
  private readonly filePath: string;
  private cachedData: GameData | null = null;
  private cachedChronicles: any[] | null = null;

  constructor(filePath?: string) {
    this.filePath = filePath || path.join(process.cwd(), 'data/db.json');
    this.syncBundledDataIfNeeded();
  }

  private extractVersionFast(targetPath: string): string | null {
    try {
      if (!fs.pathExistsSync(targetPath)) return null;
      const fd = fs.openSync(targetPath, 'r');
      const buf = Buffer.alloc(512);
      const bytesRead = fs.readSync(fd, buf, 0, 512, 0);
      fs.closeSync(fd);
      const head = buf.subarray(0, bytesRead).toString('utf8');
      const match = head.match(/"version"\s*:\s*"([^"]+)"/);
      if (match && match[1]) return match[1];
      const full = fs.readJSONSync(targetPath);
      return full?.version || null;
    } catch {
      return null;
    }
  }

  private syncBundledDataIfNeeded(): void {
    try {
      const bundledDbPath = path.join(process.cwd(), 'bundled_data/db.json');
      if (fs.pathExistsSync(bundledDbPath)) {
        const bundledVer = this.extractVersionFast(bundledDbPath);
        const currentVer = this.extractVersionFast(this.filePath);

        if (bundledVer && bundledVer !== currentVer) {
          console.log(
            `[JSONFileRepository] Actualizando db.json en volumen persistente: ${currentVer || 'ninguna'} -> ${bundledVer}`
          );
          fs.copyFileSync(bundledDbPath, this.filePath);
          this.cachedData = null;
        } else if (fs.pathExistsSync(this.filePath)) {
          // Reparar o ampliar automáticamente si el volumen persistente perdió ships/vehicleComponents o tiene menos naves que el bundle
          const currentDb = fs.readJSONSync(this.filePath);
          const curShipsCount = Array.isArray(currentDb?.ships) ? currentDb.ships.length : 0;
          const curHasComps = Array.isArray(currentDb?.vehicleComponents) && currentDb.vehicleComponents.length > 0;
          const bundledDb = fs.readJSONSync(bundledDbPath);
          const bundledShipsCount = Array.isArray(bundledDb?.ships) ? bundledDb.ships.length : 0;
          let repaired = false;
          if (bundledShipsCount > curShipsCount) {
            currentDb.ships = bundledDb.ships;
            repaired = true;
          }
          if (!curHasComps && Array.isArray(bundledDb?.vehicleComponents) && bundledDb.vehicleComponents.length > 0) {
            currentDb.vehicleComponents = bundledDb.vehicleComponents;
            repaired = true;
          }
          if (repaired) {
            console.log(`[JSONFileRepository] Actualizando catálogo de naves/componentes desde bundled_data (${curShipsCount} -> ${bundledShipsCount} naves)`);
            fs.writeJSONSync(this.filePath, currentDb, { spaces: 2 });
            this.cachedData = null;
          }
        }
      }

      const cronTarget = path.join(path.dirname(this.filePath), 'chronicles.json');
      const cronBundled = path.join(process.cwd(), 'bundled_data/chronicles.json');
      if (fs.pathExistsSync(cronBundled)) {
        if (!fs.pathExistsSync(cronTarget)) {
          fs.ensureDirSync(path.dirname(cronTarget));
          fs.copyFileSync(cronBundled, cronTarget);
        } else {
          // Sincronizar actors faltantes en crónicas existentes y añadir crónicas nuevas del bundle
          const currentList = fs.readJSONSync(cronTarget);
          const bundledList = fs.readJSONSync(cronBundled);
          if (Array.isArray(currentList) && Array.isArray(bundledList)) {
            const bundledById = new Map<number, any>(bundledList.map((c: any) => [Number(c.id), c]));
            let changed = false;
            const merged = currentList.map((c: any) => {
              const b = bundledById.get(Number(c.id));
              if (b && Array.isArray(b.actors) && (!Array.isArray(c.actors) || c.actors.length === 0)) {
                changed = true;
                return { ...c, actors: b.actors };
              }
              return c;
            });
            const existingIds = new Set(merged.map((c: any) => Number(c.id)));
            for (const b of bundledList) {
              if (!existingIds.has(Number(b.id))) {
                merged.push(b);
                changed = true;
              }
            }
            if (changed) {
              fs.writeJSONSync(cronTarget, merged, { spaces: 2 });
              this.cachedChronicles = null;
            }
          }
        }
      }
    } catch (err) {
      console.error('[JSONFileRepository] Error sincronizando bundled_data:', err);
    }
  }

  private async loadData(): Promise<GameData | null> {
    if (this.cachedData) return this.cachedData;
    if (!(await fs.pathExists(this.filePath))) return null;
    this.cachedData = await fs.readJSON(this.filePath);
    return this.cachedData;
  }

  async save(data: GameData): Promise<void> {
    const existing = await this.loadData();
    const safeData: GameData = {
      ...data,
      ships:
        Array.isArray(data.ships) && data.ships.length > 0
          ? data.ships
          : existing?.ships || [],
      vehicleWeapons:
        Array.isArray(data.vehicleWeapons) && data.vehicleWeapons.length > 0
          ? data.vehicleWeapons
          : existing?.vehicleWeapons || [],
      vehicleComponents:
        Array.isArray(data.vehicleComponents) && data.vehicleComponents.length > 0
          ? data.vehicleComponents
          : existing?.vehicleComponents || [],
    };
    await fs.writeJSON(this.filePath, safeData, { spaces: 2 });
    this.cachedData = safeData; // Invalidate and update cache immediately
  }

  async getLatestVersion(): Promise<string | null> {
    const data = await this.loadData();
    return data?.version || null;
  }

  async getAllMissions(): Promise<any[]> {
    const data = await this.loadData();
    return data?.missions || [];
  }

  async getAllBlueprints(): Promise<any[]> {
    const data = await this.loadData();
    return data?.blueprints || [];
  }

  async getAllResources(): Promise<any[]> {
    const data = await this.loadData();
    return data?.resources || [];
  }

  async getAllChronicles(): Promise<any[]> {
    if (this.cachedChronicles) return this.cachedChronicles;
    const cronPath = path.join(path.dirname(this.filePath), 'chronicles.json');
    if (!(await fs.pathExists(cronPath))) return [];
    this.cachedChronicles = await fs.readJSON(cronPath);
    return this.cachedChronicles || [];
  }

  async saveChronicle(chronicle: any): Promise<any> {
    const cronPath = path.join(path.dirname(this.filePath), 'chronicles.json');
    const current = await this.getAllChronicles();
    const list = Array.isArray(current) ? [...current] : [];

    const existingIdx = chronicle.id ? list.findIndex((c: any) => c.id === Number(chronicle.id)) : -1;
    let savedItem: any;

    if (existingIdx >= 0) {
      savedItem = { ...list[existingIdx], ...chronicle, id: Number(chronicle.id) };
      list[existingIdx] = savedItem;
    } else {
      const maxId = list.reduce((max: number, c: any) => Math.max(max, Number(c.id) || 0), 0);
      const nextId = chronicle.id ? Number(chronicle.id) : maxId + 1;
      savedItem = { id: nextId, ...chronicle };
      list.push(savedItem);
    }

    await fs.writeJSON(cronPath, list, { spaces: 2 });
    this.cachedChronicles = list;
    return savedItem;
  }

  async deleteChronicle(id: number): Promise<boolean> {
    const cronPath = path.join(path.dirname(this.filePath), 'chronicles.json');
    const current = await this.getAllChronicles();
    const list = Array.isArray(current) ? [...current] : [];
    const next = list.filter((c: any) => Number(c.id) !== Number(id));
    if (next.length === list.length) {
      return false;
    }
    await fs.writeJSON(cronPath, next, { spaces: 2 });
    this.cachedChronicles = next;
    return true;
  }

  async getAllShips(): Promise<any[]> {
    const data = await this.loadData();
    return data?.ships || [];
  }

  async getAllVehicleWeapons(): Promise<any[]> {
    const data = await this.loadData();
    return data?.vehicleWeapons || [];
  }

  async getAllVehicleComponents(): Promise<any[]> {
    const data = await this.loadData();
    return data?.vehicleComponents || [];
  }
}
