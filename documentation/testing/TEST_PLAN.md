# RePlate Campus — System Test Plan

## 1. Purpose & Scope
This test plan defines the end-to-end quality assurance strategy executed for **RePlate Campus**, a campus food waste reduction and discounted meal rescue marketplace supporting Students, Campus Vendors, and Administrators across two official campuses:
- **Main Campus (Parit Raja)**
- **Campus Pagoh**

## 2. Application Architecture Under Test
Inspection of the repository verified the actual runtime architecture:
- **Frontend**: React 19 + Vite 8 + TypeScript + Tailwind CSS v4 (`src/`)
- **Backend API & SSR/Static Host**: Express (`server.ts`) running on port `3000`, storing operational records in JSON persistence (`server/store.ts`, configurable via `REPLATE_DATA_DIR`)
- **Shared Validation & Business Rules**: `src/lib/replateRules.ts`
- **External Auth & Database Schema**: Supabase Auth (`@supabase/supabase-js`) and PostgreSQL schema/trigger/RLS migrations (`supabase/migrations/001`–`004`)

## 3. Test Levels & Coverage
| Test Level | Tooling / Framework | Target Scope |
|---|---|---|
| **Static Type & Build Verification** | `tsc --noEmit`, `vite build` | Type safety, unused/invalid symbols, production asset bundling |
| **Unit Testing** | `node:test` (`src/lib/replateRules.test.ts`) | Discount math, price/window rules, cart limits, status machines, impact weights, input/URL validators |
| **API Integration & Security Testing** | `node:test` + isolated Express instance (`tests/api-integration.test.ts`) | Registration validation, cookies, CSRF, RBAC, upload magic bytes, duplicate-ID oversell, concurrent stock race, pickup verification, reviews, admin approvals |
| **Live Supabase RLS Probe** | `@supabase/supabase-js` read/write verification | Campus seed count, `anon` read/write restrictions, role escalation blocks, vendor self-approval trigger probe |
| **End-to-End Browser Verification** | Playwright (`playwright-cli` headless Chromium) | Landing, marketplace filtering, student login + reload persistence, multi-vendor cart/checkout + QR pass, vendor listing creation, pickup verification + duplicate block, admin approvals, RBAC UI blocks |
| **Responsive UI Audits** | Playwright viewport checks | Desktop (`1440x900`), Tablet (`768x1024`), Mobile (`390x844`) horizontal overflow and control clipping checks |
| **Dependency Vulnerability Audit** | `bun audit` | Direct and transitive package CVE scan against `bun.lock` |

## 4. Test Environment & Isolation
- Isolated API tests spawn `tsx server.ts` on an ephemeral `127.0.0.1` port backed by an isolated `os.tmpdir()` `REPLATE_DATA_DIR` directory so seeded development state is never mutated.
- Playwright browser E2E runs target `http://127.0.0.1:3000` with pre-backup/restore of `.data/replate-db.json` after test completion.
- Live Supabase probes inspect only non-destructive reads or immediately reverted test updates on the configured Supabase project.

## 5. Entry & Exit Criteria
- **Entry Criteria**: Clean workspace dependencies installed, TypeScript build passes, test accounts and two campus records seeded.
- **Exit Criteria**:
  1. `tsc --noEmit` and `vite build` pass with zero errors.
  2. All unit tests (`11/11`) and isolated API integration tests (`6/6`) pass cleanly.
  3. Zero browser console runtime errors on public and authenticated E2E paths.
  4. All critical security/business-logic findings remediated in code or flagged explicitly with actionable deployment steps (`BUG_REPORT.md` & `DEPLOYMENT_READINESS.md`).
