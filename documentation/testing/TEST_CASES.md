# RePlate Campus — Executed Test Cases

Status Legend:
- **PASS**: Verified directly via automated tests, Playwright browser execution, or live Supabase probe.
- **FAIL**: Reproducible defect discovered during execution (logged with remediation status in `BUG_REPORT.md`).
- **BLOCKED**: Cannot be verified in the current environment due to external dependency or un-applied remote migration.

## A. Authentication, Registration & Session Security (`TC-AUTH`)
| ID | Scenario | Verification Method | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|
| `TC-AUTH-01` | Student registration validates email, phone, password strength, and unique case-insensitive `student_id` | API Integration (`tests/api-integration.test.ts`) + Unit (`replateRules.test.ts`) | Invalid email/phone/weak password return `400`; duplicate `student_id` returns `409`; valid signup returns `201` + `HttpOnly` cookie | All assertions passed (`400`, `400`, `400`, `201`, `409`) | **PASS** |
| `TC-AUTH-02` | Vendor registration creates `pending` vendor account requiring admin approval | API Logic & Registration Route (`server.ts`) | Registered vendor has `approval_status = 'pending'` and `account_status = 'pending'` | Verified `pending` creation and approval gate enforcement | **PASS** |
| `TC-AUTH-03` | Student login persists session across full page reload (`page.reload()`) | Playwright E2E (`http://127.0.0.1:3000/student`) | Login sets `HttpOnly` `replate_session` cookie; `/api/auth/session` restores authenticated student state after reload | Student dashboard remained signed in across `page.reload()` | **PASS** |
| `TC-AUTH-04` | Invalid login credentials rejected without revealing internal state | API Auth Guard (`server.ts`) | Wrong email/password returns `401` with generic error | Returns `401` invalid credentials message | **PASS** |
| `TC-AUTH-05` | Suspended user blocked from logging in and accessing protected routes | API Integration (`tests/api-integration.test.ts`) | Suspended account login returns `403` | `suspendedLogin.status === 403` | **PASS** |
| `TC-AUTH-06` | Logout clears `replate_session` cookie | API Integration (`tests/api-integration.test.ts`) | `POST /api/auth/logout` responds `200` with `Max-Age=0` | Cookie cleared (`Max-Age=0`) | **PASS** |
| `TC-AUTH-07` | Forgot-password masks account existence and never discloses `previewResetToken` | API Integration (`tests/api-integration.test.ts`) | `POST /api/auth/forgot-password` returns `200` with no token preview | `forgot.json.previewResetToken === undefined` | **PASS** |
| `TC-AUTH-08` | End-to-end password reset email delivery and inbox click-through | Manual / External SMTP | Reset link arrives in user email inbox and completes `/reset-password` flow | External SMTP email inbox cannot be inspected or verified inside this runtime | **BLOCKED** |
| `TC-AUTH-09` | Unauthenticated mount session restore produces zero console `401` errors | Playwright E2E Round 2 (`http://127.0.0.1:3000/browse`) | Public pages check `/api/auth/session` quietly with `200 { authenticated: false }` | 0 browser console errors observed | **PASS** |

## B. Role-Based Access Control & CSRF (`TC-RBAC`)
| ID | Scenario | Verification Method | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|
| `TC-RBAC-01` | Student blocked from Vendor and Admin endpoints/routes | Playwright E2E + API Integration | UI renders `"Administrator Access Required"`; API returns `403` | Blocked with `403` and RBAC UI gate | **PASS** |
| `TC-RBAC-02` | Vendor blocked from Admin dashboard and Student `/api/orders/mine` | API Integration (`tests/api-integration.test.ts`) | Both endpoints return `403` | Both returned `403` | **PASS** |
| `TC-RBAC-03` | Pending vendor blocked from creating or publishing food listings | API Integration (`tests/api-integration.test.ts`) | `POST /api/vendor/listings` returns `403` | Returned `403` | **PASS** |
| `TC-RBAC-04` | Cross-vendor listing edit and cross-vendor pickup verification blocked | API Integration (`tests/api-integration.test.ts`) | Cross-vendor `PATCH` returns `404`; cross-vendor verify returns `403` | Returned `404` and `403` respectively | **PASS** |
| `TC-RBAC-05` | Cookie-authenticated mutation without `X-Replate-Client` or same-origin `Origin` blocked | API Integration (`tests/api-integration.test.ts`) | `POST /api/orders` with cookie only returns `403` | Returned `403` | **PASS** |

## C. Landing Page & Food Marketplace (`TC-MKT`)
| ID | Scenario | Verification Method | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|
| `TC-MKT-01` | Landing page displays 2 campuses (`Main Campus (Parit Raja)`, `Campus Pagoh`) and Hero CTAs | Playwright E2E + API Integration | Exact 2 campus records, Warm Ivory/Olive Green Organic UI, zero overflow | Verified 2 campuses and clean desktop layout | **PASS** |
| `TC-MKT-02` | Marketplace endpoint returns only published non-draft listings from approved vendors | API Integration (`tests/api-integration.test.ts`) | All returned items have `vendor_approval_status === 'approved'` and `status !== 'draft'` | Verified across all returned marketplace records | **PASS** |
| `TC-MKT-03` | Direct access to draft or unapproved vendor listing via `GET /api/listings/:id` blocked | API Integration (`tests/api-integration.test.ts`) | Returns `404` | Returned `404` | **PASS** |
| `TC-MKT-04` | Browse Min Price (`RM5.00+`), Max Price, and `Highest Price` sort filter cleanly without UI clipping | Playwright E2E Round 1 & 2 | Filtered results sorted descending; dropdown labels unclipped (`lg:col-span-3`) | Verified `qa-browse-fixed.png` with unclipped labels | **PASS** |
| `TC-MKT-05` | Discount percentage calculation rounds accurately and rejects invalid inputs | Unit (`src/lib/replateRules.test.ts`) | Valid savings yield 47–50%; invalid inputs return `0` | Passed all assertions | **PASS** |
| `TC-MKT-06` | Listing effective status automatically switches to `sold_out` or `expired` while preserving `draft` | Unit (`src/lib/replateRules.test.ts`) | Zero stock -> `sold_out`; past end -> `expired`; draft stays `draft` | Passed all assertions | **PASS** |

## D. Cart, Multi-Vendor Checkout & Concurrency (`TC-ORD`)
| ID | Scenario | Verification Method | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|
| `TC-ORD-01` | `canAddToCart` blocks zero stock, expired listings, non-positive qty, and exceeding stock | Unit (`src/lib/replateRules.test.ts`) | Returns `{ ok: false }` for invalid conditions, `{ ok: true }` within stock | Passed all assertions | **PASS** |
| `TC-ORD-02` | `calculateCartTotals` calculates subtotal, original total, savings, and item count | Unit (`src/lib/replateRules.test.ts`) | Exact RM totals and quantities computed | Passed (`subtotal=16`, `savings=15`) | **PASS** |
| `TC-ORD-03` | Multi-vendor cart shows split-order notice and creates separate Pay-at-Pickup orders with QR codes | Playwright E2E (`http://127.0.0.1:3000/student/cart`) | Notice shown; checkout creates 2 separate orders (`PR2BX3`, `7BBQLP`) with QR passes | Verified in `qa-student-confirmation.png` | **PASS** |
| `TC-ORD-04` | Duplicate `food_listing_id` cart payload totaling above stock rejected | API Integration (`tests/api-integration.test.ts`) | `POST /api/orders` rejects with `409` without deducting inventory | Returned `409` | **PASS** |
| `TC-ORD-05` | Concurrent orders racing for final stock allow only one winner | API Integration (`tests/api-integration.test.ts`) | `Promise.all` yields `[201, 409]` and never negative stock | Sorted statuses `[201, 409]` | **PASS** |
| `TC-ORD-06` | Student cancelling `pending` order restores listing portion inventory | API Integration (`tests/api-integration.test.ts`) | `POST /api/orders/:id/cancel` returns `200` and stock reverts to `2` | Listing stock restored to `2` | **PASS** |
| `TC-ORD-07` | Order status state machine blocks student cancellation after `ready_for_pickup` and blocks transitions from `picked_up`/`cancelled` | Unit (`src/lib/replateRules.test.ts`) | Unauthorized transitions return `false` | Passed all state transition checks | **PASS** |

## E. Vendor Operations, Uploads & Pickup Verification (`TC-VEN`)
| ID | Scenario | Verification Method | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|
| `TC-VEN-01` | Listing validator rejects invalid prices, fractional quantities, and inverted pickup times | Unit (`src/lib/replateRules.test.ts`) | Valid listing returns `null`; invalid inputs return descriptive errors | Passed all assertions | **PASS** |
| `TC-VEN-02` | Approved vendor creates new food listing (`QA Grilled Salmon Bowl` / `QA Limited Bento`) | Playwright E2E + API Integration | Listing created (`201`) and appears in vendor inventory table | Verified in `/vendor/listings` and API response | **PASS** |
| `TC-VEN-03` | Spoofed PNG upload containing HTML/script bytes rejected via magic-byte check | API Integration (`tests/api-integration.test.ts`) | `POST /api/upload` returns `400` | Returned `400` | **PASS** |
| `TC-VEN-04` | `isSafeImageUrl` and server listing endpoints block `javascript:`, `data:text/html`, and `../` URLs | Unit + API Integration | Returns `false` / `400` | Rejected cleanly (`400` & `false`) | **PASS** |
| `TC-VEN-05` | Vendor verifies pickup code (`RPL842`) and confirms collection | Playwright E2E + API Integration | Preview returns order details; confirmation sets `picked_up` & `paid` | Verified in `qa-vendor-verify.png` and API | **PASS** |
| `TC-VEN-06` | Duplicate pickup confirmation and `PATCH` status bypass to `picked_up` blocked | Playwright E2E + API Integration | Duplicate verify returns `409` / `"Duplicate collection blocked"`; `PATCH` bypass returns `400` | Blocked (`409` / UI banner, `400` on `PATCH`) | **PASS** |
| `TC-VEN-07` | Environmental impact calculation counts only `picked_up` orders | Unit (`src/lib/replateRules.test.ts`) | Pending and cancelled orders excluded from kg & CO2 totals | Passed exact impact calculations | **PASS** |

## F. Student Reviews & Admin Management (`TC-ADM`)
| ID | Scenario | Verification Method | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|
| `TC-ADM-01` | Student submits rating/review on collected order; duplicate review blocked | API Integration (`tests/api-integration.test.ts`) | First review `201`; second review `409` | Returned `201` then `409` | **PASS** |
| `TC-ADM-02` | Admin reviews pending vendors on `/admin/approvals` and approves vendor | Playwright E2E + API Integration | Table renders cleanly; `PATCH /api/admin/vendors/:id/approval` sets `approved` | Verified `qa-admin-approvals.png` & API `200` | **PASS** |
| `TC-ADM-03` | Admin suspends student account (`200`) preventing future logins | API Integration (`tests/api-integration.test.ts`) | `account_status` updated to `suspended`; subsequent login `403` | Returned `200` then `403` | **PASS** |
| `TC-ADM-04` | Email, phone, and strong password validators reject malformed/weak inputs | Unit (`src/lib/replateRules.test.ts`) | Malformed email, short/alpha phone, and weak password rejected | Passed all assertions | **PASS** |

## G. Responsive UI & Live Supabase RLS (`TC-RLS`)
| ID | Scenario | Verification Method | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|
| `TC-RLS-01` | Responsive viewports Desktop (`1440x900`), Tablet (`768x1024`), Mobile (`390x844`) have zero horizontal overflow | Playwright E2E | `scrollWidth <= innerWidth` across Landing, Browse, and Admin Approvals | Desktop `overflow: false`, Tablet `sw: 768`, Mobile `sw: 390` | **PASS** |
| `TC-RLS-02` | Live Supabase `campuses` table contains only the 2 requested campuses | Live Supabase Probe | `Main Campus (Parit Raja)` and `Campus Pagoh` only | Confirmed exact 2 rows | **PASS** |
| `TC-RLS-03` | Live Supabase `anon` key cannot read private `orders`/`profiles` or insert into `food_listings` | Live Supabase Probe | `0` rows returned on reads; RLS error on `food_listings` insert | Blocked (`new row violates row-level security policy`) | **PASS** |
| `TC-RLS-04` | Authenticated student on live Supabase cannot self-escalate `profiles.role = 'admin'` | Live Supabase Probe | Trigger rejects privilege escalation | Blocked (`Unauthorized: role cannot be modified by user`) | **PASS** |
| `TC-RLS-05` | Pending vendor owner cannot self-update `vendors.approval_status = 'approved'` directly on remote Supabase PostgREST | Live Supabase Probe | Trigger rejects non-admin `approval_status` modification | **Remote DB allowed self-update** because `supabase/migrations/004_security_hardening.sql` has not yet been executed on the remote Supabase project (status immediately restored to `pending`) | **FAIL** |
| `TC-RLS-06` | Live Supabase triggers `guard_order_update` and updated `create_replate_order` enforcement on remote DB | Live Supabase Probe | Triggers enforce immutability & duplicate item aggregation in Postgres | Cannot pass remotely until `004_security_hardening.sql` is executed in Supabase SQL Editor | **BLOCKED** |
