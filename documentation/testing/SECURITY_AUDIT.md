# RePlate Campus — Security Audit Report

## 1. Audit Scope & Methodology
A code-level, runtime API, dependency, and live Supabase Row-Level Security (RLS) audit was conducted across:
- **Express Backend (`server.ts`, `server/store.ts`)**
- **Shared Validation & Business Rules (`src/lib/replateRules.ts`)**
- **React Client & Auth Service (`src/App.tsx`, `src/services/replateService.ts`, `src/pages/*`)**
- **Supabase SQL Schema, Triggers & RLS (`supabase/migrations/001`–`004`)**
- **Dependencies (`package.json`, `bun.lock`) & Environment Template (`.env.example`)**

## 2. Dependency & Secret Boundary Audit
- **Dependency Scan (`bun audit`)**: **0 known vulnerabilities** across **298 packages**.
- **Environment & Key Hygiene**:
  - `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, and `SESSION_SECRET` are read strictly server-side from `process.env` in `server.ts`.
  - Browser code uses only public/publishable Supabase configuration (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` / `VITE_SUPABASE_ANON_KEY`).
  - No private secrets, tokens, or credentials are logged or returned in HTTP error payloads.

## 3. Application Security Controls Verified
| Security Domain | Control Implemented | Verification Outcome |
|---|---|---|
| **Password & Verification Hashing** | Salted `scrypt` password hashing (`timingSafeEqual`), SHA-256 pickup code hashing, SHA-256 password reset token storage (`server/store.ts`, `server.ts`) | **PASS** |
| **Session & Cookie Security** | HMAC-SHA256 signed tokens issued inside `HttpOnly` `replate_session` cookies (`SameSite=None; Secure; Partitioned` over HTTPS; `SameSite=Lax` on HTTP localhost) with `POST /api/auth/logout` revocation | **PASS** |
| **Cross-Site Request Protection** | Cookie-authenticated mutating routes require `X-Replate-Client: 1` or matching `Origin`/`Host` (`hasValidCsrfCheck` in `server.ts`) | **PASS** (`403` confirmed in `api-integration.test.ts`) |
| **Authentication & Account Status** | `requireAuth` validates signatures or Supabase JWTs, checks `account_status === 'suspended'` (`403`), and enforces strong 8+ character alphanumeric passwords | **PASS** |
| **Role & Tenant Isolation (RBAC)** | Admin, Vendor, and Student roles enforced on every private API route; vendor operations check `vendor.owner_id === req.authUser.id` and `approval_status === 'approved'` | **PASS** (`api-integration.test.ts` + Playwright) |
| **Order Concurrency & Stock Integrity** | Duplicate `food_listing_id` cart entries aggregated before stock check; concurrent stock claims checked atomically | **PASS** (`[201, 409]` under `Promise.all`) |
| **Upload & URL Sanitization** | Base64 uploads restricted to JPEG/PNG/WebP with binary magic-byte inspection (`isValidImageBuffer`), 5 MB size cap, path confinement inside `public/uploads`, and `isSafeImageUrl` scheme allowlist | **PASS** (`api-integration.test.ts` rejected spoofed `<script>` PNG and `javascript:` URLs) |
| **Listing Visibility** | `GET /api/listings/:id` filters out `draft`, `removed`, and unapproved-vendor records (`404`) | **PASS** |

## 4. Live Supabase Database RLS Audit Findings
| Supabase Check | Live Result | Status |
|---|---|---|
| `campuses` seed verification | Exactly 2 campuses (`Main Campus (Parit Raja)`, `Campus Pagoh`) | **PASS** |
| `anon` reads on `orders` & `profiles` | Returned 0 rows | **PASS** |
| `anon` insert on `food_listings` | Blocked by RLS policy (`new row violates row-level security policy`) | **PASS** |
| Authenticated student `profiles.role = 'admin'` escalation | Blocked by database guard (`Unauthorized: role cannot be modified by user`) | **PASS** |
| Authenticated pending vendor `vendors.approval_status = 'approved'` self-update | **Allowed directly against remote PostgREST** *(immediately restored to `pending` after test)* | **FAIL — Action Required** |

## 5. Required Remediation Before Production
1. **Execute `supabase/migrations/004_security_hardening.sql` on Remote Supabase**:
   Run the full contents of `supabase/migrations/004_security_hardening.sql` (and confirm `002_functions_triggers.sql` & `003_rls_policies.sql` are up to date) in the Supabase Dashboard SQL Editor. This activates:
   - `guard_vendor_approval_update()` trigger blocking non-admin updates to `vendors.approval_status` and `owner_id`.
   - `guard_order_update()` trigger enforcing order pricing/hash immutability and valid role status transitions.
   - `idx_profiles_student_id_unique` case-insensitive unique student ID constraint.
   - Approved-vendor-only RLS update policy on `food_listings` and upload policy on `storage.objects`.
2. **Verify Production `SESSION_SECRET`**: Ensure `SESSION_SECRET` is configured as a persistent secret in hosting environment variables so issued `replate_session` cookies survive server restarts.
