# RePlate Campus — Bug Report & Remediation Log

## Summary
- **Total Bugs Identified**: 10 (`9 Resolved in Codebase`, `1 Open Pending Manual Remote Database Migration`)

---

## Resolved Bugs (`BUG-001` to `BUG-009`)

### `BUG-001` — Password Reset Endpoint Exposed Preview Reset Token (`Critical`)
- **Location**: `server.ts` (`/api/auth/forgot-password`), `src/pages/AuthPages.tsx`
- **Symptom**: Forgot-password flow previously returned a usable `previewResetToken` directly in the HTTP JSON response, allowing anyone knowing an account email to reset that account's password without mailbox access.
- **Root Cause**: Development shortcut returned reset tokens in the API response payload instead of masking delivery and hashing stored tokens.
- **Fix Applied**: Removed `previewResetToken` from `/api/auth/forgot-password` responses, routed recovery through Supabase `resetPasswordForEmail`, hashed stored reset tokens with SHA-256 on `/api/auth/reset-password`, and enforced strong password validation.
- **Verification**: Verified via `tests/api-integration.test.ts` (`forgot.json.previewResetToken === undefined`).

### `BUG-002` — Duplicate Cart Line Oversell Bypass (`Critical`)
- **Location**: `server.ts` (`POST /api/orders`), `supabase/migrations/002_functions_triggers.sql`
- **Symptom**: Submitting two cart entries with the same `food_listing_id` validated each entry individually against `quantity_available`, enabling orders totaling more than remaining stock.
- **Root Cause**: Order creation iterated raw `items` array without first summing quantities by `food_listing_id`.
- **Fix Applied**: Aggregated quantities in `aggregatedByListing` map in `server.ts` and updated SQL `create_replate_order` logic before stock checks and deduction.
- **Verification**: Verified via `tests/api-integration.test.ts` (duplicate listing lines totaling 3 against stock of 2 return `409`; concurrent `Promise.all` requests yield `[201, 409]`).

### `BUG-003` — Session Lost on Reload & Auth Token Stored Only in Client Memory/Fallback (`High`)
- **Location**: `server.ts`, `src/services/replateService.ts`, `src/App.tsx`
- **Symptom**: Reloading protected routes flashed the Login page or dropped local Express session authentication because no `HttpOnly` cookie session restore existed.
- **Root Cause**: Login relied only on client state / `Authorization` headers without issuing an `HttpOnly` session cookie or waiting for session restore on initial mount.
- **Fix Applied**: Added `HttpOnly` `replate_session` cookie (`SameSite=None; Secure; Partitioned` on HTTPS, `SameSite=Lax` on localhost HTTP), `POST /api/auth/logout`, `GET /api/auth/session` restore check, and CSRF protection (`X-Replate-Client: 1` or matching `Origin`/`Host`).
- **Verification**: Verified via Playwright `page.reload()` on `/student` and API integration CSRF test (`403` without header/origin).

### `BUG-004` — Missing Input Validation & Duplicate Student ID Enforcement (`High`)
- **Location**: `src/lib/replateRules.ts`, `server.ts`, `src/pages/AuthPages.tsx`, `src/pages/StudentPages.tsx`, `src/pages/VendorPages.tsx`, `supabase/migrations/004_security_hardening.sql`
- **Symptom**: Weak passwords, invalid phone formats, invalid campus references, and case-variant duplicate `student_id` registrations were insufficiently constrained across backend/UI.
- **Root Cause**: Registration and profile routes lacked shared validation helpers and unique index protection on `UPPER(student_id)`.
- **Fix Applied**: Added `validateEmailFormat`, `validatePhoneNumber`, and `validateStrongPassword` in `replateRules.ts`, enforced them on Express auth/profile/password endpoints and React forms, synced default `campusId` when campuses load asynchronously, and added `idx_profiles_student_id_unique`.
- **Verification**: Verified via `replateRules.test.ts` and `tests/api-integration.test.ts`.

### `BUG-005` — Spoofed Image Uploads & Unsafe Listing Image URLs (`Medium`)
- **Location**: `server.ts` (`/api/upload`, `/api/vendor/listings`), `src/lib/replateRules.ts` (`isSafeImageUrl`)
- **Symptom**: File upload checked only the data-URL MIME header string without verifying actual binary magic bytes, and listing `image_url` accepted non-HTTP(S) schemes such as `javascript:`.
- **Root Cause**: Missing binary signature verification and URL scheme allowlist.
- **Fix Applied**: Added `isValidImageBuffer` magic-byte checks for JPEG (`FF D8 FF`), PNG (`89 50 4E 47`), and WebP (`RIFF...WEBP`) plus `isSafeImageUrl` allowlisting across UI and backend.
- **Verification**: Verified via `tests/api-integration.test.ts` (spoofed `<script>` PNG returns `400`; `javascript:alert(1)` listing returns `400`).

### `BUG-006` — Draft & Unapproved-Vendor Listing Exposure on Single-Item Endpoint (`Medium`)
- **Location**: `server.ts` (`GET /api/listings/:id`)
- **Symptom**: Fetching `/api/listings/:id` directly could return `draft` listings or listings belonging to `pending`/`rejected` vendors.
- **Root Cause**: Marketplace list endpoint filtered draft/unapproved listings, but detail lookup only excluded `'removed'`.
- **Fix Applied**: Added `status !== 'draft'` and `vendor.approval_status === 'approved'` guards to `GET /api/listings/:id` (returns `404`).
- **Verification**: Verified via `tests/api-integration.test.ts`.

### `BUG-007` — Missing Marketplace Min Price & Highest Price Filter Options (`Low`)
- **Location**: `src/pages/PublicPages.tsx` (`BrowseFoodPage`)
- **Symptom**: Students could filter by Max Price and sort by Lowest Price / Highest Discount / Expiring Soon, but lacked Min Price and Highest Price sorting.
- **Root Cause**: Filter bar omitted `minPrice` state and `highest_price` sort branch.
- **Fix Applied**: Added Min Price selector (`Any`, `RM3.00+`, `RM5.00+`, `RM8.00+`) and `Highest Price` sort option.
- **Verification**: Verified in Playwright Round 1 & Round 2 on `/browse`.

### `BUG-008` — Desktop Browse Filter Dropdown Label Clipping (`Low`)
- **Location**: `src/pages/PublicPages.tsx` (`BrowseFoodPage`)
- **Symptom**: Under `1440px` desktop viewport, the Min/Max RM dropdown pair inside `lg:col-span-2` clipped `"RM5.00+"` and `"Max RM"` text.
- **Root Cause**: Insufficient horizontal column width allocated to the dual price `<select>` container.
- **Fix Applied**: Widened the price filter grid container from `lg:col-span-2` to `lg:col-span-3` and adjusted search/sort spans accordingly.
- **Verification**: Verified visually in Playwright Round 2 (`qa-browse-fixed.png`) with zero clipping.

### `BUG-009` — Unauthenticated `/api/auth/me` Console `401` Noise on Public Pages (`Low`)
- **Location**: `server.ts` (`GET /api/auth/session`), `src/services/replateService.ts` (`restoreSession`)
- **Symptom**: Public visitors landing on `/` or `/browse` triggered `GET /api/auth/me` returning HTTP `401`, logging browser console network errors.
- **Root Cause**: Client startup session check called strict `401`-throwing `/api/auth/me` even when no user was logged in.
- **Fix Applied**: Added `GET /api/auth/session` returning `200 { authenticated: false, user: null }` when unauthenticated and switched `restoreSession()` to call it.
- **Verification**: Verified in Playwright Round 2 (`/browse`) with `0` browser console errors.

---

## Open Issue Requiring Manual Action (`BUG-010`)

### `BUG-010` — Remote Supabase Project Missing `004_security_hardening.sql` Triggers & Policies (`High` — Open)
- **Location**: Remote Supabase PostgreSQL instance (migration script ready at `supabase/migrations/004_security_hardening.sql`)
- **Symptom**: A live PostgREST probe using an authenticated pending vendor session was able to update `vendors.approval_status` to `'approved'` directly against the remote Supabase API (immediately reverted back to `'pending'` during testing).
- **Root Cause**: `supabase/migrations/004_security_hardening.sql` (`guard_vendor_approval_update`, `guard_order_update`, `idx_profiles_student_id_unique`, and tightened RLS policies) exists in the repository but has not yet been executed against the live remote Supabase database.
- **Required Remediation**: Execute the full SQL contents of `supabase/migrations/004_security_hardening.sql` (and verify `002_functions_triggers.sql` / `003_rls_policies.sql` are current) inside the Supabase Dashboard SQL Editor before production launch.
