# FitMe

A personal AI stylist and real-photo fitting room. Photograph your clothes (Photoroom removes the background),
mix and match tops, bottoms, shoes and accessories independently, see fit estimates from your sizes and
measurements, and — only when you press Generate and confirm the credit cost — see the look on a photo of
yourself via FASHN virtual try-on. Plan outfits on a calendar, track what you own, wish for or plan to buy,
and ask the stylist in plain words (“two office outfits with my blue jeans”).

```
FitMe/
├── backend/    Fastify 5 API · Node 26 (runs TypeScript directly) · SQLite · sharp · Photoroom · FASHN (optional)
├── frontend/   Next.js 16 App Router · React 19 · Tailwind v4 · motion · TanStack Query · Zustand · RHF + Zod
├── docs/screenshots/   Desktop (1440 px) and mobile (390 px) captures of the running app
└── archive/    Backups: the old Vite prototype, and pre-migration snapshots of the data
```

## How it fits together

```
Browser ──► Next.js :3400 ──(rewrites /api/*)──► Fastify :4400 ──► SQLite (backend/data/fitme.sqlite)
                                                     │            └► private files (backend/uploads/users/<id>/…)
                                                     ├──► Photoroom  (background removal, server-side key)
                                                     └──► FASHN      (virtual try-on: user-confirmed runs only)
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

### Ubuntu step by step

```bash
# Node 26 (NodeSource) and build tools for sharp's prebuilt binaries
curl -fsSL https://deb.nodesource.com/setup_26.x | sudo -E bash -
sudo apt-get install -y nodejs
sudo useradd --system --create-home --home-dir /opt/fitme fitme
sudo -u fitme git clone <your repo> /opt/fitme/app   # or rsync the project (without backend/data, uploads, .env)
cd /opt/fitme/app/backend && sudo -u fitme npm ci --omit=dev
sudo -u fitme cp .env.example .env && sudo -u fitme chmod 600 .env   # add keys with an editor, set NODE_ENV=production, APP_ORIGIN
cd ../frontend && sudo -u fitme npm ci && sudo -u fitme npm run build
```

`/etc/systemd/system/fitme-api.service` (and the same for the web app with
`WorkingDirectory=/opt/fitme/app/frontend` and `ExecStart=/usr/bin/npm start`):

```ini
[Unit]
Description=FitMe API
After=network.target
[Service]
User=fitme
WorkingDirectory=/opt/fitme/app/backend
Environment=NODE_ENV=production
ExecStart=/usr/bin/node --env-file=.env src/server.ts
Restart=on-failure
MemoryMax=400M
[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now fitme-api fitme-web
# Caddy: fitme.example.com { reverse_proxy 127.0.0.1:3400 }
```

Migrations run automatically on start (append-only, recorded in `schema_migrations`). Back up
`backend/data/` before upgrading.

## External services and consent

| Service   | Used for              | When it runs                                             | Without a key                                    |
|-----------|-----------------------|----------------------------------------------------------|--------------------------------------------------|
| Photoroom | Background removal    | Only after the user enables "external processing" consent | Upload still works; cutouts are unavailable       |
| FASHN     | Virtual try-on        | Only when the user presses Generate, confirms the credit cost, and has given try-on consent | Clear "not configured" state; nothing is generated |

Cutouts are verified (a real alpha channel is required) before they are marked COMPLETED; try-on results are
downloaded and decoded before they are shown. Failures are shown with a reason. Nothing is ever faked.

### Try-on credit protection

* One run = one image: `tryon-max`, `balanced`, `1k` = **1 credit** (configurable, see `backend/.env.example`).
* Never automatic: selecting, changing or removing garments, sizes or photos never starts a run.
* The confirmation dialog shows the exact cost, credits left today and in the server budget; the server
  rejects any request whose `confirmCredits` doesn’t match the real cost.
* Server-side limits: `FASHN_DAILY_CREDITS_PER_USER` (default 10) and `FASHN_TOTAL_CREDIT_BUDGET` (default 100).
* The same look already generating is returned instead of paid for twice; at most two runs per user at once.
* A request is resubmitted only when FASHN explicitly rejected it as busy before creating a job (never charged).
  Network errors are never resent automatically.
* Timeouts and download failures keep the FASHN job id: “Check again” fetches the finished result for free.
  After a server restart, accepted jobs resume polling instead of starting again.
* Failed runs are free at FASHN and are not counted against the budgets.

### Fit estimates

Fit is estimated from your body profile and the garment: from garment vs body measurements when both exist,
otherwise from labelled size vs your usual size, adjusted for the cut (slim … oversized). Results are Likely
tight / Close fit / Regular / Relaxed / Oversized, with a short explanation, and are always labelled
approximate — sizes differ between brands. FASHN has no size parameter: with “Show the chosen fit” on, the fit
is described to tryon-max in words (e.g. “worn oversized: dropped shoulders, roomy body”). That is a visual
approximation, not a size simulation.

## Known limitations

* The 3D avatar was removed in favour of real-photo try-on.
* Try-on quality depends on FASHN and on the photo. Multi-garment looks are sent to tryon-max as one composed
  outfit image (as FASHN recommends); exact garment proportions are not guaranteed.
* Password reset: no email provider is configured. In development the reset link is printed to the API log;
  in production the request is accepted but no email is sent until SMTP (or similar) is added.
* No body measurements are estimated from photos (`profiles.body_estimates` is reserved for a future provider
  and is never mixed with user-entered values). No weather integration.
* Storage is local disk behind a `StorageDriver` interface; an S3-compatible driver can be added there.
* The shopping catalog is a 19-item sample with illustrative prices. FitMe is not connected to any retailer.
* The AI Stylist is a transparent rules engine (colour harmony, formality, occasion, season, preferences and
  wear history). It is not a paid LLM.
* FASHN: the integration follows FASHN's documented `/v1/run` and `/v1/status/{id}` flow and is covered by
  mocked tests, but no live generation has been run yet (deliberately, to save credits). Run one test look
  first and check the result before wider use.
* Data from the old browser-only Vite prototype (localStorage and IndexedDB) is not migrated.
