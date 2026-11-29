import { IGameDataRepository } from '../../domain/ports/IGameDataRepository.js';
import { ISCDataFetcher } from '../../domain/ports/ISCDataFetcher.js';
import { IWikiDataFetcher } from '../../domain/ports/IWikiDataFetcher.js';
import { UexAPIAdapter } from '../../infrastructure/adapters/UexAPIAdapter.js';

export class SyncGameDataUseCase {
  private isRunning = false;

  constructor(
    private repository: IGameDataRepository,
    private fetcher: ISCDataFetcher,
    private wikiFetcher?: IWikiDataFetcher,
    private uexFetcher?: UexAPIAdapter
  ) {}

  async execute(force = false): Promise<void> {
    if (this.isRunning) {
      console.warn('[SyncGameDataUseCase] Sync already in progress; skipping overlapping run.');
      return;
    }

    this.isRunning = true;
    const startedAt = Date.now();

    try {
      const liveVersion = await this.fetcher.fetchLatestLiveVersion();
      const currentStoredVersion = await this.repository.getLatestVersion();

      if (!force && liveVersion === currentStoredVersion) {
        console.log(`[SyncGameDataUseCase] Version ${liveVersion} is already up to date.`);
        return;
      }

      console.log(`[SyncGameDataUseCase] ${force ? 'Forced sync triggered.' : 'New version detected: ' + liveVersion}. Starting optimized sync...`);

      // Lane 1: SCMDB static JSONs (3 parallel requests to scmdb.net)
      // Lane 2: Wiki API paginated endpoints (sequential, polite 1-at-a-time lane to api.star-citizen.wiki)
      // Lane 3: UEX bulk endpoints (3 requests to api.uexcorp.uk)
      const [gameData, wikiBundle, uexBundle] = await Promise.all([
        this.fetcher.fetchGameData(liveVersion),
        this.fetchWikiSequentially(),
        this.fetchUexBulk()
      ]);

      // Fallback to existing cached catalog if any Wiki call failed or returned empty
      const [cachedShips, cachedWeapons, cachedComponents, cachedMissions, cachedResources, cachedBlueprints] = await Promise.all([
        this.repository.getAllShips(),
        this.repository.getAllVehicleWeapons(),
        this.repository.getAllVehicleComponents(),
        this.repository.getAllMissions(),
        this.repository.getAllResources(),
        this.repository.getAllBlueprints()
      ]);

      gameData.ships = wikiBundle.ships.length > 0 ? wikiBundle.ships : cachedShips;
      gameData.vehicleWeapons = wikiBundle.weapons.length > 0 ? wikiBundle.weapons : cachedWeapons;
      gameData.vehicleComponents = wikiBundle.components.length > 0 ? wikiBundle.components : cachedComponents;

      // Enrich ships, weapons, components, resources, and blueprints in-memory using UEX bulk data
      if (uexBundle) {
        this.enrichShipsWithUex(gameData, uexBundle.vehicles, uexBundle.vehiclePrices);

        const uexPriceIndex = this.buildUexPriceIndex(uexBundle.itemPrices);
        gameData.vehicleWeapons = this.applyUexPrices(gameData.vehicleWeapons || [], uexPriceIndex);
        gameData.vehicleComponents = this.applyUexPrices(gameData.vehicleComponents || [], uexPriceIndex);
        gameData.resources = this.applyUexPrices(gameData.resources || [], uexPriceIndex);
        gameData.blueprints = this.applyUexPrices(gameData.blueprints || [], uexPriceIndex);
      }

      // Preserve previously enriched Wiki metadata (wiki_uuid, description_lore, etc.) in O(1)
      // without firing ~3,290 per-item HTTP requests against api.star-citizen.wiki
      this.preserveCachedMetadata(gameData.missions || [], cachedMissions, [
        'wiki_uuid', 'reward_min', 'reward_max', 'illegal', 'faction_uuid', 'description_lore'
      ]);
      this.preserveCachedMetadata(gameData.resources || [], cachedResources, [
        'wiki_uuid', 'volume', 'manufacturer', 'description_lore'
      ]);
      this.preserveCachedMetadata(gameData.blueprints || [], cachedBlueprints, [
        'wiki_uuid', 'volume', 'manufacturer', 'description_lore'
      ]);

      await this.repository.save(gameData);
      const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(2);
      console.log(
        `[SyncGameDataUseCase] Sync complete for ${liveVersion} in ${elapsedSec}s ` +
        `(ships=${gameData.ships?.length || 0}, weapons=${gameData.vehicleWeapons?.length || 0}, ` +
        `components=${gameData.vehicleComponents?.length || 0}, missions=${gameData.missions?.length || 0}, ` +
        `blueprints=${gameData.blueprints?.length || 0}, resources=${gameData.resources?.length || 0})`
      );
    } finally {
      this.isRunning = false;
    }
  }

  private async fetchWikiSequentially(): Promise<{ ships: any[]; weapons: any[]; components: any[] }> {
    if (!this.wikiFetcher) {
      return { ships: [], weapons: [], components: [] };
    }
    const ships = await this.wikiFetcher.fetchShips();
    const weapons = await this.wikiFetcher.fetchVehicleWeapons();
    const components = await this.wikiFetcher.fetchVehicleComponents();
    return { ships, weapons, components };
  }

  private async fetchUexBulk(): Promise<{ vehicles: any[]; vehiclePrices: any[]; itemPrices: any[] } | null> {
    if (!this.uexFetcher) return null;
    const [vehicles, vehiclePrices, itemPrices] = await Promise.all([
      this.uexFetcher.fetchVehicles(),
      this.uexFetcher.fetchVehiclePurchasePrices(),
      this.uexFetcher.fetchItemPurchasePrices()
    ]);
    return { vehicles, vehiclePrices, itemPrices };
  }

  private enrichShipsWithUex(gameData: any, uexVehicles: any[], uexVehiclePrices: any[]) {
    if (!uexVehicles.length) return;

    const vehiclePricesMap = new Map<number, any[]>();
    for (const p of uexVehiclePrices) {
      let arr = vehiclePricesMap.get(p.id_vehicle);
      if (!arr) {
        arr = [];
        vehiclePricesMap.set(p.id_vehicle, arr);
      }
      arr.push(p);
    }

    const uexByLowerName = new Map<string, any>();
    for (const v of uexVehicles) {
      if (v.name) uexByLowerName.set(String(v.name).toLowerCase(), v);
      if (v.name_full) uexByLowerName.set(String(v.name_full).toLowerCase(), v);
    }

    for (const ship of (gameData.ships || [])) {
      const shipLower = String(ship.name || '').toLowerCase();
      const uexV = uexByLowerName.get(shipLower) ||
        uexVehicles.find(v => v.name_full && shipLower && String(v.name_full).toLowerCase().includes(shipLower));

      if (uexV) {
        const shipImage = this.extractRsiPhoto(uexV.url_photos);
        if (shipImage) ship.image = shipImage;
        if (uexV.company_name) ship.manufacturer = uexV.company_name;

        const prices = vehiclePricesMap.get(uexV.id);
        if (prices && prices.length > 0) {
          ship.uex_prices = prices.map(p => ({
            price_buy: p.price_buy,
            terminal_name: p.terminal_name,
            starmap_location: p.planet_name ? {
              name: p.city_name || p.space_station_name || p.outpost_name || p.planet_name,
              star_system_name: p.star_system_name
            } : undefined
          })) as any;
        } else {
          ship.uex_prices = [];
        }
      }
    }

    // Add UEX-only ships (concepts, latest IAE, variants) not yet indexed by Wiki
    const existingNames = new Set(
      (gameData.ships || []).map((s: any) => String(s.name || '').toLowerCase().trim())
    );
    for (const uexV of uexVehicles) {
      const shortName = String(uexV.name || '').trim();
      const fullName = String(uexV.name_full || shortName).trim();
      if (!shortName) continue;
      if (/PYAM Exec|Best In Show|Showdown Edition|Wikelo/i.test(fullName)) continue;
      if (existingNames.has(shortName.toLowerCase()) || existingNames.has(fullName.toLowerCase())) {
        continue;
      }
      existingNames.add(shortName.toLowerCase());
      const prices = vehiclePricesMap.get(uexV.id) || [];
      const shipImage = this.extractRsiPhoto(uexV.url_photos, true);

      gameData.ships = gameData.ships || [];
      gameData.ships.push({
        id: `uex-vehicle-${uexV.id}`,
        name: shortName,
        className: fullName.replace(/\s+/g, '_'),
        manufacturer: uexV.company_name || 'Desconocido',
        description: `Vehículo registrado en UEX (${fullName}).`,
        ...(shipImage ? { image: shipImage } : {}),
        uex_prices: prices.map(p => ({
          price_buy: p.price_buy,
          terminal_name: p.terminal_name,
        })) as any,
        cargo_capacity: Number(uexV.scu) || 0,
        speed: { scm: 0, max: 0 },
        fuel: { quantum: 0, hydrogen: 0 },
        dimensions: {
          length: Number(uexV.length) || 0,
          width: Number(uexV.width) || 0,
          height: Number(uexV.height) || 0,
        },
      });
    }
  }

  private extractRsiPhoto(urlPhotosRaw: any, fallbackFirst = false): string | undefined {
    if (!urlPhotosRaw) return undefined;
    try {
      const photos = typeof urlPhotosRaw === 'string' ? JSON.parse(urlPhotosRaw) : urlPhotosRaw;
      if (Array.isArray(photos)) {
        const rsi = photos.find((u: string) => typeof u === 'string' && u.includes('robertsspaceindustries.com'));
        return rsi || (fallbackFirst ? photos[0] : undefined);
      }
    } catch {}
    return undefined;
  }

  private buildUexPriceIndex(uexPrices: any[]): Map<string, any[]> {
    const uexMap = new Map<string, any[]>();
    for (const up of uexPrices) {
      const rawName = up.item_name || up.name;
      if (!rawName) continue;
      const lowerName = String(rawName).toLowerCase();
      let list = uexMap.get(lowerName);
      if (!list) {
        list = [];
        uexMap.set(lowerName, list);
      }
      list.push({
        price_buy: up.price_buy,
        terminal_name: up.terminal_name,
        starmap_location: up.starmap_location
      });
    }
    return uexMap;
  }

  private applyUexPrices(items: any[], uexMap: Map<string, any[]>): any[] {
    return items.map(item => {
      const key = item.name ? String(item.name).toLowerCase() : '';
      const matched = key ? uexMap.get(key) : undefined;
      return {
        ...item,
        uex_prices: matched && matched.length > 0 ? matched : (item.uex_prices || [])
      };
    });
  }

  private preserveCachedMetadata(freshItems: any[], cachedItems: any[], fields: string[]) {
    if (!cachedItems.length || !freshItems.length) return;
    const cachedById = new Map<string, any>();
    for (const item of cachedItems) {
      if (item?.id) cachedById.set(String(item.id), item);
    }
    for (const item of freshItems) {
      const prev = cachedById.get(String(item.id));
      if (!prev) continue;
      for (const field of fields) {
        if (item[field] === undefined && prev[field] !== undefined) {
          item[field] = prev[field];
        }
      }
    }
  }
}
