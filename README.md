# FitMe

A personal digital wardrobe: photograph your clothes, let Photoroom lift them off the background, arrange them
into flat-lay outfits, plan what to wear, and get rules-based styling suggestions built only from pieces you own
(or, if you opt in, pieces on your wishlist, always labelled as not owned).

```
FitMe/
├── backend/    Fastify 5 API · Node 26 (runs TypeScript directly) · SQLite · sharp · Photoroom · FASHN (optional)
├── frontend/   Next.js 16 App Router · React 19 · Tailwind v4 · motion · TanStack Query · Zustand · RHF + Zod · R3F
├── docs/screenshots/   Desktop (1440 px) and mobile (390 px) captures of the running app
└── archive/    The previous Vite prototype, kept as a tarball for reference (not used)
```

## How it fits together

```
Browser ──► Next.js :3400 ──(rewrites /api/*)──► Fastify :4400 ──► SQLite (backend/data/fitme.db)
                                                     │            └► private files (backend/uploads/users/<id>/…)
                                                     ├──► Photoroom  (background removal, server-side key)
                                                     └──► FASHN      (virtual try-on, only if a key is set)
```

* The browser only ever talks to the Next.js origin. API keys stay in `backend/.env` and are never sent to
  the client, embedded in the bundle, or logged.
* Images are private. They are served only through authenticated `/api/media/...` routes that check ownership
  on every request (`Cache-Control: private`). There are no public image URLs.
* Auth uses httpOnly, SameSite=Lax session cookies. Passwords are hashed with scrypt, and session tokens are
  stored as SHA-256 hashes. State-changing requests from other origins are rejected.

## Run locally

Requirements: Node 26+ (the backend uses native TypeScript type stripping and `node:sqlite`).

```bash
# 1. Backend: put PHOTOROOM_API_KEY in backend/.env (see backend/.env.example)
cd backend
npm install
npm run dev            # http://127.0.0.1:4400  (health: /api/health)

# 2. Frontend (second terminal)
cd frontend
npm install
npm run dev            # http://localhost:3400
```

Production build: `cd frontend && npm run build && npm start` (port 3400), with `cd backend && npm start`.

Checks: `cd backend && npm test` (API integration tests) · `cd frontend && npm run typecheck && npm run lint && npm run build`.

## Deploying on a small server (i5 / 8 GB, shared with other projects)

* **Ports.** FitMe uses 3400 (web) and 4400 (API). Both are configurable: `PORT` in `backend/.env`, and
  `--port` in `frontend/package.json`. Check first with `lsof -nP -iTCP -sTCP:LISTEN`.
* **Bind the API to 127.0.0.1** (the default). Only Next.js needs to reach it. Put a reverse proxy
  (Caddy or nginx) with TLS in front of port 3400, set `APP_ORIGIN` to the public URL, and set
  `NODE_ENV=production` so cookies are marked `Secure`.
* **Memory.** Measured after a full test session: API about 65 MB RSS, `next start` about 115 MB RSS.
  sharp runs with concurrency 1 and a limited cache. Background removal runs at most `BG_CONCURRENCY` jobs
  at once (default 2); set it to 1 on a busy box. Avoid `next dev` in production.
* **Process manager.** Run both with systemd or pm2 and restart on failure. The background-removal queue is
  stored in SQLite and resumes after a restart.
* **Backups.** Back up `backend/data/` (database) and `backend/uploads/` (images) together.
* **Never commit `backend/.env`.** It is git-ignored.

## External services and consent

| Service   | Used for              | When it runs                                             | Without a key                                    |
|-----------|-----------------------|----------------------------------------------------------|--------------------------------------------------|
| Photoroom | Background removal    | Only after the user enables "external processing" consent | Upload still works; cutouts are unavailable       |
| FASHN     | Virtual try-on        | Only with a key and the separate try-on consent           | Clear "not activated" state; nothing is generated |

Results are verified (a real alpha channel is required) before they are marked COMPLETED. Failures are shown
with a reason and a retry button. Nothing is ever faked.

## Known limitations

* The 3D avatar is a parametric mannequin generated in code, not a rigged, scanned or photographic body. Garments
  are not draped on it: there are no 3D garment models, and photos are never wrapped onto it.
* The shopping catalog is a 19-item sample with illustrative prices. FitMe is not connected to any retailer.
* The AI Stylist is a transparent rules engine (colour harmony, formality, occasion, season, preferences and
  wear history). It is not a paid LLM.
* FASHN: the integration follows FASHN's documented `/v1/run` and status-polling flow, but it has not been
  exercised against the live service because no key is configured.
* Data from the old browser-only Vite prototype (localStorage and IndexedDB) is not migrated.
