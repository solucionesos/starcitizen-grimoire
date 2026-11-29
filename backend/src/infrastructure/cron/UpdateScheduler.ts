import cron from 'node-cron';
import { SyncGameDataUseCase } from '../../application/use-cases/SyncGameDataUseCase.js';

export class UpdateScheduler {
  constructor(private syncDataUseCase: SyncGameDataUseCase) {}

  public start(): void {
    if (process.env.DISABLE_AUTO_SYNC === 'true') {
      console.log('[Scheduler] Auto-sync disabled via DISABLE_AUTO_SYNC=true.');
      return;
    }

    // Check for new LIVE patch every 6 hours (only downloads full data if version changed)
    cron.schedule('0 */6 * * *', async () => {
      console.log('[Scheduler] Checking for new game version...');
      try {
        await this.syncDataUseCase.execute();
      } catch (err: any) {
        console.error('[Scheduler] Sync failed (upstream error or offline). Relying on local cache.', err?.message || err);
      }
    });

    // Defer startup version check by 30s so boot stays instant and non-blocking on low-RAM containers
    const startupTimer = setTimeout(() => {
      this.syncDataUseCase.execute().catch((err: any) => {
        console.error('[Startup] Deferred sync check failed. Continuing with existing data cache.', err?.message || err);
      });
    }, 30_000);
    startupTimer.unref?.();
  }
}
