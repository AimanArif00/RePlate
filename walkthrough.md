# Security Summary

**Reviewed Files**: 14 (`server.ts`, `server/store.ts`, `src/lib/replateRules.ts`, `src/services/replateService.ts`, `src/App.tsx`, `src/pages/AuthPages.tsx`, `src/pages/PublicPages.tsx`, `src/pages/StudentPages.tsx`, `src/pages/VendorPages.tsx`, `supabase/migrations/001_initial_schema.sql`–`004_security_hardening.sql`, `.env.example`)
**Issues Resolved**: 6 fixed in codebase (1 database hardening migration awaiting manual run in remote Supabase SQL Editor)

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Password Reset Token Exposure | `server.ts` | 507 | Forgot-password endpoint could expose a preview reset token in HTTP responses and stored plaintext reset tokens. | High | Fixed | Removed HTTP token preview disclosure, routed resets through `resetPasswordForEmail`, hashed local reset tokens with SHA-256, and enforced strong password validation. |
| Duplicate-Item Order Oversell | `server.ts` | 824 | Submitting multiple lines with the same `food_listing_id` validated each line individually rather than total requested quantity. | High | Fixed | Aggregated quantities per `food_listing_id` before stock checks and atomic deduction. |
| Client Token Storage & Cross-Site Mutations | `server.ts` | 69, 99, 212 | Session state lacked an `HttpOnly` cookie and cross-site request validation on cookie mutations. | High | Fixed | Added `HttpOnly` `replate_session` cookie (`SameSite=None; Secure; Partitioned` over HTTPS) and enforced `X-Replate-Client` / same-origin checks on mutating routes. |
| File Signature & Image URL Validation | `server.ts`, `src/lib/replateRules.ts` | 111, 745, 1127 | Uploads only checked base64 header prefixes and listing image URLs lacked scheme allowlisting. | Medium | Fixed | Verified JPEG/PNG/WebP magic bytes on decoded buffers and enforced `isSafeImageUrl` (allowing only local assets/uploads and `http:`/`https:` URLs). |
| Draft & Unapproved Listing Disclosure | `server.ts` | 707 | Public single-listing lookup did not filter out `draft` listings or listings belonging to unapproved vendors. | Medium | Fixed | Excluded `draft` listings and unapproved vendor records from `GET /api/listings/:id`, returning `404`. |
| Remote Database Approval & Order Triggers | `supabase/migrations/004_security_hardening.sql` | 9, 42 | Live Supabase probe showed pending vendor owners could update `vendors.approval_status` directly via PostgREST until hardening triggers are applied. | High | Needs Follow-Up | Authored incremental migration `004_security_hardening.sql` with approval, order immutability, unique `student_id`, and tightened RLS rules; awaiting execution in Supabase SQL Editor. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server.ts`, `.env.example` | `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, and `SESSION_SECRET` remain strictly server-side in `process.env` with no secret keys prefixed with `VITE_` or `NEXT_PUBLIC_`. |
| Password & Code Hashing | `server/store.ts`, `server.ts` | Passwords use salted `scrypt` hashing (`timingSafeEqual`), pickup codes use SHA-256 hashes, and session tokens use HMAC-SHA256 signatures. |
| Role-Based Access Control | `server.ts`, `src/App.tsx` | All protected endpoints enforce `requireAuth([...roles])`, server-side ownership checks (`vendor_id`, `student_id`), and active `account_status` validation. |
| Dependency Vulnerabilities | `package.json`, `bun.lock` | `bun audit` verified 0 known vulnerabilities across all 298 installed packages. |

---

## PoC Verification

### 1. Password Reset Token Leakage & Weak Reset Rejection

#### Summary
| Field | Value |
|---|---|
| Issue Type | Sensitive Token Disclosure in Password Recovery |
| Impact | High |
| Affected File | `server.ts:507` |
| Test Scenario | `POST /api/auth/forgot-password` with `{ "email": "admin@campus.edu.my" }` |

#### How It Was Fixed
Removed token preview fields from the JSON response, routed recovery requests through Supabase email recovery when configured, and hashed any local reset token with SHA-256 while requiring 8+ character alphanumeric passwords on `/api/auth/reset-password`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/auth/forgot-password` receives `{ email }` at `server.ts:507` | Validates email format via `validateEmailFormat` |
| 2 | Calls `sb.auth.resetPasswordForEmail` when Supabase is configured (`server.ts:521`) | No token returned to HTTP caller |
| 3 | Responds with generic confirmation message (`server.ts:524`) | `res.json.previewResetToken` is `undefined` (**Handled Safely**) |

#### Conclusion
**Fix Verified** - Attackers requesting password resets for arbitrary accounts no longer receive reset tokens in the HTTP response.

---

### 2. Duplicate Cart Line Oversell Prevention

#### Summary
| Field | Value |
|---|---|
| Issue Type | Business Logic Stock Bypass |
| Impact | High |
| Affected File | `server.ts:824` |
| Test Scenario | `POST /api/orders` submitting `[{ food_listing_id: L, quantity: 2 }, { food_listing_id: L, quantity: 1 }]` against stock of `2` |

#### How It Was Fixed
Before checking stock availability or deducting portions, the server aggregates all incoming items into a `Map<string, number>` keyed by `food_listing_id` and validates the combined quantity against `listing.quantity_available`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/orders` iterates over `req.body.items` (`server.ts:824-833`) | Combines quantities into `aggregatedByListing.get(L) === 3` |
| 2 | Compares `listing.quantity_available < totalQty` (`server.ts:853`) | `2 < 3` evaluates true |
| 3 | Returns HTTP `409` before any order creation or stock update | Inventory remains intact (**Handled Safely**) |

#### Conclusion
**Fix Verified** - Duplicate item entries targeting the same listing cannot exceed available portions or drive inventory negative.

---

### 3. Spoofed Image Upload & Unsafe URL Rejection

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unrestricted File Content & Unsafe Link Handling |
| Impact | Medium |
| Affected File | `server.ts:111`, `server.ts:745`, `server.ts:1127` |
| Test Scenario | `POST /api/upload` with base64 `<script>alert(1)</script>` disguised as `image/png`, and `POST /api/vendor/listings` with `image_url: "javascript:alert(1)"` |

#### How It Was Fixed
Added magic-byte signature validation (`isValidImageBuffer`) for JPEG, PNG, and WebP buffers before writing files under `public/uploads`, plus `isSafeImageUrl` validation on listing creation and edits.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/upload` decodes base64 payload and runs `isValidImageBuffer(buffer, mime)` (`server.ts:745`) | Missing PNG header bytes (`89 50 4E 47`) rejected with HTTP `400` |
| 2 | `POST /api/vendor/listings` evaluates `isSafeImageUrl("javascript:alert(1)")` (`server.ts:1127`) | Non-HTTP(S) / non-local-asset scheme rejected with HTTP `400` |
| 3 | Malicious payload never written to disk or persisted to listings | **Handled Safely** |

#### Conclusion
**Fix Verified** - Spoofed upload payloads and executable URL schemes are rejected cleanly on the server.

---

### 4. Cross-Site Request & Cross-Vendor Authorization Isolation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Cross-Site Guard & Cross-Tenant Checks |
| Impact | High |
| Affected File | `server.ts:99`, `server.ts:213`, `server.ts:1161` |
| Test Scenario | Cookie-authenticated `POST /api/orders` without `X-Replate-Client` header or matching `Origin`; Vendor 2 calling `PATCH /api/vendor/listings/<vendor1_id>` and `POST /api/vendor/verify-pickup` for Vendor 1's pickup code |

#### How It Was Fixed
Mutating requests authenticated via the `replate_session` cookie require either the custom `X-Replate-Client: 1` header or a same-origin `Origin`/`Host` match. Vendor routes also strictly scope listings and orders to `vendor.owner_id === req.authUser.id` and approved vendor status.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Cookie `POST /api/orders` hits `requireAuth` (`server.ts:213`) | `hasValidCsrfCheck(req)` returns `false`, returning HTTP `403` |
| 2 | Vendor 2 calls `PATCH /api/vendor/listings/:id` (`server.ts:1161`) | Lookup filters `l.vendor_id === vendor.id`, returning HTTP `404` |
| 3 | Vendor 2 verifies Vendor 1's pickup code at `/api/vendor/verify-pickup` | Vendor ownership mismatch returns HTTP `403` (**Handled Safely**) |

#### Conclusion
**Fix Verified** - Cross-site cookie mutations and cross-vendor resource tampering are blocked server-side.
