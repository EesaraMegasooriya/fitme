import { buildApp } from './app.ts';
import { config } from './config.ts';
import { openDb } from './db.ts';
import { photoroomConfigured } from './lib/photoroom.ts';
import { tryOnProvider } from './lib/tryon.ts';

const db = openDb();
const app = await buildApp(db, { logger: true });
app.ctx.bgQueue.resume();
app.ctx.tryOnQueue.resume();

await app.listen({ port: config.port, host: config.host });
// Report configuration state only — never key values.
app.log.info({
  backgroundRemoval: photoroomConfigured() ? 'configured' : 'missing PHOTOROOM_API_KEY',
  tryOn: tryOnProvider().configured() ? `configured (${tryOnProvider().model}, ${tryOnProvider().creditsPerRun()} credit/run, user-triggered only)` : 'not configured',
}, 'FitMe API ready');

const shutdown = async () => {
  await app.close();
  await Promise.race([app.ctx.bgQueue.idle(), new Promise((r) => setTimeout(r, 10_000))]);
  db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
