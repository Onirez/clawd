import { config } from '../config.js';
import { runSummarize } from './summarize.js';
import { runRetention } from './retention.js';

export function startScheduler() {
  function schedule(name: string, run: () => Promise<void>, hours: number, delay: number) {
    async function tick() {
      try { await run(); }
      catch (error) { console.error(name, error); }
      setTimeout(tick, hours * 3_600_000).unref();
    }
    setTimeout(tick, delay).unref();
  }
  schedule('Résumé', runSummarize, config.summarizeEveryHours, 60_000);
  schedule('Rétention', runRetention, config.retentionEveryHours, 120_000);
  console.log('Résumés et purge planifiés.');
}
