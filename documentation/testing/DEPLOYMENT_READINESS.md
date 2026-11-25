# RePlate Campus — Deployment Readiness Report

## 1. Release Verdict: **CONDITIONAL GO**
The application codebase (`React 19 + Vite 8 + Express server.ts`), automated unit/integration tests, responsive UI, and build pipeline pass cleanly. Production launch is **conditional** on two infrastructure prerequisites detailed below (applying the pending remote Supabase SQL migration and deploying to a Node-capable host or adapting API persistence).

---

## 2. Build, Runtime & Configuration Checklist
| Check | Current State | Verification | Status |
|---|---|---|---|
| **TypeScript Check (`npm run lint`)** | `tsc --noEmit` completes cleanly | Verified | **PASS** |
| **Production Client Bundle (`npm run build`)** | `vite build` outputs optimized bundle to `dist/` | Verified | **PASS** |
| **Unit & API Integration Tests** | `17/17` tests (`11` unit + `6` full-stack isolated API security tests) pass cleanly | Verified | **PASS** |
| **Dependency Security (`bun audit`)** | `0` vulnerabilities across `298` packages | Verified | **PASS** |
| **UI & Console Health** | Zero horizontal overflow (`1440px`, `768px`, `390px`) and `0` browser console errors on E2E flows | Verified | **PASS** |
| **Environment Template (`.env.example`)** | Documents public Supabase URL/key vars and server-only `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `SESSION_SECRET` | Verified | **PASS** |
| **Remote Supabase Migration `004_security_hardening.sql`** | Authored in repo, **not yet run** against remote Supabase project (`TC-RLS-05` failed on live PostgREST probe) | Pending manual SQL run | **ACTION REQUIRED** |
| **Full-Stack Hosting Target (`vercel.json` vs `server.ts`)** | `vercel.json` currently configures a static `dist/` SPA rewrite while `/api/*` routes and `.data/replate-db.json` run inside Express (`server.ts`) | Architectural review | **ACTION REQUIRED** |
| **Production `start` Script & Ephemeral Filesystem** | `package.json` uses `"start": "node server.ts"` (requires Node type-stripping support or running via `tsx server.ts`), and `.data/replate-db.json` + `public/uploads/` require persistent disk storage unless migrated to Supabase Postgres/Storage | Architectural review | **ADVISORY** |

---

## 3. Mandatory Pre-Launch Steps
1. **Run `supabase/migrations/004_security_hardening.sql` in Supabase Dashboard SQL Editor**:
   - Open the Supabase project -> **SQL Editor** -> paste and run `supabase/migrations/004_security_hardening.sql` (and confirm `002_functions_triggers.sql` and `003_rls_policies.sql` match).
   - Re-verify that a non-admin pending vendor receives a permission error when attempting to modify `vendors.approval_status`.
2. **Deploy Full-Stack Express Backend on a Node Host (or Port `/api/*`)**:
   - Do **not** deploy `vercel.json` alone as a static-only site if `/api/*` routes are served by `server.ts`, as static hosting does not run Express middleware or persist `.data/replate-db.json` / `public/uploads/`.
   - Deploy on a Node runtime host (e.g., Railway, Render, Fly.io, or Cloud Run) with:
     - Build command: `npm run build`
     - Start command: `npx tsx server.ts` (or compiled `server.js` / Node 22+ with TypeScript support)
     - Persistent disk volume mounted for `.data/` and `public/uploads/` (or migrate `server/store.ts` operations directly to Supabase Postgres + Supabase Storage for stateless multi-instance scaling).
3. **Set Required Production Environment Secrets**:
   - `NODE_ENV=production`
   - `SESSION_SECRET` (strong random 32+ byte secret)
   - `VITE_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` / `VITE_SUPABASE_ANON_KEY` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-side only)
   - `GEMINI_API_KEY` (optional, for vendor AI listing assistant)
4. **Configure Supabase Auth Email/SMTP & Redirect URLs**:
   - Add the production domain and `/reset-password` to Supabase Auth **Redirect URLs** and configure custom SMTP so password reset emails deliver reliably outside sandbox limits.
