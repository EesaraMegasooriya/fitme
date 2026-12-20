# FitMe API

Fastify 5 on Node 26, which runs the TypeScript sources directly (no build step), with SQLite (`node:sqlite`)
and sharp.

```bash
cp .env.example .env     # then set PHOTOROOM_API_KEY and, for try-on, FASHN_API_KEY
npm install
npm run dev              # watch mode, http://127.0.0.1:4400
npm start                # production
npm test                 # integration tests: temporary DB and uploads, mocked Photoroom and FASHN (no real calls)
npm run typecheck
```

| Path | Purpose |
|------|---------|
| `src/app.ts` | App factory: auth/origin hooks, error mapping, route registration |
| `src/routes/*` | auth (incl. password reset), profile, photos, wardrobe, products/catalog, outfits, calendar, stylist (incl. variations, free-text requests), fit, try-on, dashboard, media |
| `src/lib/bgQueue.ts` | Background-removal queue: DB-backed states, duplicate protection, retries, resume on boot |
| `src/lib/photoroom.ts` | Photoroom `/v1/segment` client with error classification and timeout |
| `src/lib/images.ts` | Validation, cutout verification (requires real transparency), thumbnails |
| `src/lib/tryon.ts` | `VirtualTryOnProvider` interface, FASHN provider, and the try-on queue (phases, credit-safe retries, resume) |
| `src/fit.ts` | Fit estimation from measurements or sizes |
| `src/lib/storage.ts` | `StorageDriver` interface (local disk today) |
| `src/stylist.ts` | Rules-based outfit scoring and recommendations |
| `catalog/` | Sample shopping catalog photos (Unsplash, see CREDITS.md) |
| `data/`, `uploads/` | Runtime database and private per-user images (git-ignored) |

Background removal states: `PENDING → PROCESSING → COMPLETED | FAILED`. Rate limits (429), 5xx responses and
timeouts are retried automatically (after 4 s, then 15 s). Credit (402) and key (401/403) errors fail
immediately with a clear message. The original photo is always kept.

Try-on phases: `preparing → uploading → generating → processing → completed | failed`, stored per generation
with the FASHN job id, credits estimated/used, the selected garments and sizes. See the root README for the
credit protections.
