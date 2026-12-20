# FitMe web

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind v4 · motion (`motion/react`) · TanStack Query ·
Zustand · React Hook Form + Zod · Lucide.

```bash
npm install
npm run dev        # http://localhost:3400 (expects the API on 127.0.0.1:4400)
npm run build && npm start
npm run typecheck && npm run lint
```

`BACKEND_URL` (server-side only, default `http://127.0.0.1:4400`) is where `/api/*` is proxied. This app holds
no secrets, and no `NEXT_PUBLIC_*` variables are used.

| Path | Purpose |
|------|---------|
| `src/app/(auth)`, `src/app/(app)` | Routes: sign-in/up, forgot/reset password · dashboard, wardrobe, outfit-studio, saved-outfits, shopping, wishlist, ai-stylist, calendar, try-on (history & compare), profile (photos, body & fit) |
| `src/features/*` | Feature views (one folder per area) |
| `src/components/ui` | Design-system primitives (Button, Field, Modal, Drawer, Tabs, Toaster…) |
| `src/lib/motion.ts` | Shared animation variants. Reduced motion follows the OS setting or the in-app preference |
| `src/stores/studio.ts` | Outfit Studio draft: slots, sizes, chosen photo, linked try-on (persisted locally until saved) |
| `src/features/studio/FittingRoom.tsx` | Real-photo fitting room: independent slots, fit panel, costed Generate |
| `src/lib/taxonomy.ts` | Mirror of `backend/src/taxonomy.ts` (a backend test checks they match) |
| `src/proxy.ts` | Optimistic route guard (real authorisation happens in the API) |

User images are loaded with a plain `<img>` (the `Img` component), not `next/image`, because they are
private and need the session cookie. `next/image` would fetch them server-side without it.
