import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

let BASE_URL = '';
let tempDataDir = '';
let serverProc: ChildProcess | null = null;

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to get ephemeral port')));
        return;
      }
      const port = addr.port;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForServer(url: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/public/marketplace`);
      if (res.ok) return;
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Test server failed to start on ${url} within ${timeoutMs}ms`);
}

async function api(
  route: string,
  opts: {
    method?: string;
    token?: string;
    cookie?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = {
    'X-Replate-Client': '1',
    ...(opts.headers ?? {}),
  };
  if (opts.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (opts.token) {
    headers.Authorization = `Bearer ${opts.token}`;
  }
  if (opts.cookie) {
    headers.Cookie = opts.cookie;
  }

  const res = await fetch(`${BASE_URL}${route}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, any>;
  const setCookie = res.headers.get('set-cookie') ?? '';
  return { status: res.status, ok: res.ok, json, setCookie };
}

before(async () => {
  const port = await getFreePort();
  BASE_URL = `http://127.0.0.1:${port}`;
  tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'replate-qa-'));
  serverProc = spawn('./node_modules/.bin/tsx', ['server.ts'], {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      REPLATE_DATA_DIR: tempDataDir,
      SESSION_SECRET: 'qa-test-secret-key-2026',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await waitForServer(BASE_URL);
});

after(() => {
  if (serverProc?.pid) {
    try {
      process.kill(-serverProc.pid, 'SIGTERM');
    } catch {
      serverProc.kill('SIGTERM');
    }
  }
  if (tempDataDir && fs.existsSync(tempDataDir)) {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  }
});

test('Public marketplace returns 2 UTHM campuses, 12 official locations, and approved non-draft listings', async () => {
  const res = await api('/api/public/marketplace');
  assert.equal(res.status, 200);
  assert.equal(res.json.campuses.length, 2);
  const campusNames = res.json.campuses.map((c: any) => c.campus_name);
  assert.deepEqual(campusNames, ['UTHM Main Campus (Parit Raja)', 'UTHM Pagoh Branch Campus']);
  assert.equal(res.json.campusLocations.length, 12);
  assert.ok(
    res.json.campusLocations.some((loc: any) =>
      String(loc.name).includes('KK Bestari, KK Perwira, KKTU'),
    ),
  );
  assert.ok(res.json.listings.length >= 16);
  const vendorIds = new Set(
    res.json.listings
      .filter((l: any) => l.vendor_id)
      .map((l: any) => l.vendor_id),
  );
  assert.ok(vendorIds.size >= 5);
  const categories = new Set(res.json.listings.map((l: any) => l.category_name));
  assert.ok(categories.has('Beverages'));
  assert.ok(categories.has('Desserts'));
  assert.ok(res.json.listings.some((l: any) => l.listing_source === 'student_sale'));
  assert.ok(res.json.listings.some((l: any) => l.listing_source === 'student_donation'));
  for (const l of res.json.listings) {
    assert.equal(l.vendor_approval_status, 'approved');
    assert.notEqual(l.status, 'draft');
    assert.ok(String(l.image_url).startsWith('/images/'));
  }
});

test('Registration validation enforces email, phone, password strength, and unique student_id', async () => {
  const badEmail = await api('/api/auth/register/student', {
    method: 'POST',
    body: {
      full_name: 'Test Student',
      student_id: 'S999001',
      email: 'invalid-email',
      phone_number: '012-3456789',
      password: 'RePlate2026!',
    },
  });
  assert.equal(badEmail.status, 400);

  const weakPass = await api('/api/auth/register/student', {
    method: 'POST',
    body: {
      full_name: 'Test Student',
      student_id: 'S999001',
      email: 'qa.student1@campus.edu.my',
      phone_number: '012-3456789',
      password: 'onlyletters',
    },
  });
  assert.equal(weakPass.status, 400);

  const badPhone = await api('/api/auth/register/student', {
    method: 'POST',
    body: {
      full_name: 'Test Student',
      student_id: 'S999001',
      email: 'qa.student1@campus.edu.my',
      phone_number: '123',
      password: 'RePlate2026!',
    },
  });
  assert.equal(badPhone.status, 400);

  const okReg = await api('/api/auth/register/student', {
    method: 'POST',
    body: {
      full_name: 'QA Student One',
      student_id: 'S999001',
      email: 'qa.student1@campus.edu.my',
      phone_number: '012-9988776',
      password: 'RePlate2026!',
    },
  });
  assert.equal(okReg.status, 201);
  assert.ok(okReg.setCookie.includes('replate_session='));
  assert.ok(okReg.setCookie.includes('HttpOnly'));

  const dupSid = await api('/api/auth/register/student', {
    method: 'POST',
    body: {
      full_name: 'QA Student Two',
      student_id: 's999001',
      email: 'qa.student2@campus.edu.my',
      phone_number: '012-9988777',
      password: 'RePlate2026!',
    },
  });
  assert.equal(dupSid.status, 409);
});

test('Cookie session persistence, CSRF check, and forgot-password token secrecy', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'student@campus.edu.my', password: 'RePlate2026!' },
  });
  assert.equal(login.status, 200);
  const cookiePair = login.setCookie.split(';')[0];
  assert.ok(cookiePair.startsWith('replate_session='));

  const me = await api('/api/auth/me', { cookie: cookiePair });
  assert.equal(me.status, 200);
  assert.equal(me.json.user.email, 'student@campus.edu.my');

  // Mutating cookie request WITHOUT X-Replate-Client or same-origin Origin must be blocked (403)
  const csrfBlockedRes = await fetch(`${BASE_URL}/api/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookiePair,
    },
    body: JSON.stringify({ items: [{ food_listing_id: 'eeee1111-1111-1111-1111-111111111101', quantity: 1 }] }),
  });
  assert.equal(csrfBlockedRes.status, 403);

  // Forgot password must NEVER return previewResetToken
  const forgot = await api('/api/auth/forgot-password', {
    method: 'POST',
    body: { email: 'admin@campus.edu.my' },
  });
  assert.equal(forgot.status, 200);
  assert.equal(forgot.json.previewResetToken, undefined);

  // Logout clears cookie
  const logout = await api('/api/auth/logout', { method: 'POST', cookie: cookiePair });
  assert.equal(logout.status, 200);
  assert.ok(logout.setCookie.includes('Max-Age=0'));
});

test('RBAC prevents cross-role and cross-vendor access', async () => {
  const studentLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'student@campus.edu.my', password: 'RePlate2026!' },
  });
  const vendor1Login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'vendor@campus.edu.my', password: 'RePlate2026!' },
  });
  const vendor2Login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'westerngrill@campus.edu.my', password: 'RePlate2026!' },
  });
  const pendingVendorLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'kopikampus@campus.edu.my', password: 'RePlate2026!' },
  });

  const sToken = studentLogin.json.token;
  const v1Token = vendor1Login.json.token;
  const v2Token = vendor2Login.json.token;
  const pvToken = pendingVendorLogin.json.token;

  // Student blocked from vendor/admin
  assert.equal((await api('/api/admin/dashboard', { token: sToken })).status, 403);
  assert.equal((await api('/api/vendor/dashboard', { token: sToken })).status, 403);

  // Vendor blocked from admin & student orders
  assert.equal((await api('/api/admin/dashboard', { token: v1Token })).status, 403);
  assert.equal((await api('/api/orders/mine', { token: v1Token })).status, 403);

  // Pending vendor blocked from creating food listing
  const pendingCreate = await api('/api/vendor/listings', {
    method: 'POST',
    token: pvToken,
    body: {
      food_name: 'Unapproved Latte',
      description: 'Should not be allowed before admin approval',
      category_id: '22222222-2222-2222-2222-222222222205',
      original_price: 8,
      discounted_price: 4,
      quantity_available: 3,
      pickup_start_at: new Date().toISOString(),
      pickup_end_at: new Date(Date.now() + 3600_000).toISOString(),
    },
  });
  assert.equal(pendingCreate.status, 403);

  // Cross-vendor listing edit & pickup verify blocked
  const crossEdit = await api('/api/vendor/listings/eeee1111-1111-1111-1111-111111111101', {
    method: 'PATCH',
    token: v2Token,
    body: { food_name: 'Hijacked Listing' },
  });
  assert.equal(crossEdit.status, 404);

  const crossVerify = await api('/api/vendor/verify-pickup', {
    method: 'POST',
    token: v2Token,
    body: { pickup_code: 'RPL842', confirm: false },
  });
  assert.equal(crossVerify.status, 403);

  // Draft listing cannot be viewed via public /api/listings/:id
  const draftCreate = await api('/api/vendor/listings', {
    method: 'POST',
    token: v1Token,
    body: {
      food_name: 'Secret Draft Meal',
      description: 'Hidden until published to students',
      category_id: '22222222-2222-2222-2222-222222222201',
      original_price: 10,
      discounted_price: 5,
      quantity_available: 2,
      pickup_start_at: new Date().toISOString(),
      pickup_end_at: new Date(Date.now() + 3600_000).toISOString(),
      status: 'draft',
    },
  });
  assert.equal(draftCreate.status, 201);
  const draftDetail = await api(`/api/listings/${draftCreate.json.listing.id}`);
  assert.equal(draftDetail.status, 404);
});

test('Upload magic-byte validation, URL XSS guard, and duplicate listing oversell prevention', async () => {
  const vendorLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'vendor@campus.edu.my', password: 'RePlate2026!' },
  });
  const studentLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'student@campus.edu.my', password: 'RePlate2026!' },
  });
  const vToken = vendorLogin.json.token;
  const sToken = studentLogin.json.token;

  // Reject spoofed PNG containing HTML payload
  const fakePng = Buffer.from('<script>alert(1)</script>').toString('base64');
  const badUpload = await api('/api/upload', {
    method: 'POST',
    token: vToken,
    body: { dataUrl: `data:image/png;base64,${fakePng}`, fileName: 'spoof.png' },
  });
  assert.equal(badUpload.status, 400);

  // Reject javascript: image URL
  const badUrlListing = await api('/api/vendor/listings', {
    method: 'POST',
    token: vToken,
    body: {
      food_name: 'Unsafe Image Meal',
      description: 'Testing image URL sanitization on backend',
      category_id: '22222222-2222-2222-2222-222222222201',
      image_url: 'javascript:alert(1)',
      original_price: 8,
      discounted_price: 4,
      quantity_available: 2,
      pickup_start_at: new Date().toISOString(),
      pickup_end_at: new Date(Date.now() + 3600_000).toISOString(),
    },
  });
  assert.equal(badUrlListing.status, 400);

  // Create listing with 2 portions and test duplicate food_listing_id oversell attack + concurrency race
  const created = await api('/api/vendor/listings', {
    method: 'POST',
    token: vToken,
    body: {
      food_name: 'QA Limited Bento',
      description: 'Freshly packed evening bento for stock race check',
      category_id: '22222222-2222-2222-2222-222222222201',
      original_price: 10,
      discounted_price: 5,
      quantity_available: 2,
      pickup_start_at: new Date().toISOString(),
      pickup_end_at: new Date(Date.now() + 3600_000).toISOString(),
    },
  });
  assert.equal(created.status, 201);
  const listingId = created.json.listing.id;

  // Duplicate food_listing_id totaling 3 (> 2 stock) must be rejected (409)
  const dupOversell = await api('/api/orders', {
    method: 'POST',
    token: sToken,
    body: {
      items: [
        { food_listing_id: listingId, quantity: 2 },
        { food_listing_id: listingId, quantity: 1 },
      ],
    },
  });
  assert.equal(dupOversell.status, 409);

  // Concurrent requests each trying to buy 2 portions -> 1 succeeds, 1 rejected (never negative stock)
  const [r1, r2] = await Promise.all([
    api('/api/orders', { method: 'POST', token: sToken, body: { items: [{ food_listing_id: listingId, quantity: 2 }] } }),
    api('/api/orders', { method: 'POST', token: sToken, body: { items: [{ food_listing_id: listingId, quantity: 2 }] } }),
  ]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [201, 409]);

  // Cancel the successful order and confirm stock returns to 2
  const okOrder = r1.ok ? r1.json.orders[0] : r2.json.orders[0];
  const cancel = await api(`/api/orders/${okOrder.id}/cancel`, { method: 'POST', token: sToken });
  assert.equal(cancel.status, 200);
  const afterCancel = await api(`/api/listings/${listingId}`);
  assert.equal(afterCancel.status, 200);
  assert.equal(afterCancel.json.listing.quantity_available, 2);
});

test('Full pickup verification, duplicate collection prevention, review, and admin approval flow', async () => {
  const vendor1Login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'vendor@campus.edu.my', password: 'RePlate2026!' },
  });
  const studentLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'student@campus.edu.my', password: 'RePlate2026!' },
  });
  const adminLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@campus.edu.my', password: 'RePlate2026!' },
  });

  const vToken = vendor1Login.json.token;
  const sToken = studentLogin.json.token;
  const aToken = adminLogin.json.token;

  // Verify order3 (pickup code RPL842)
  const preview = await api('/api/vendor/verify-pickup', {
    method: 'POST',
    token: vToken,
    body: { pickup_code: 'RPL842', confirm: false },
  });
  assert.equal(preview.status, 200);
  assert.equal(preview.json.verifiedPreview, true);

  // Vendor cannot bypass pickup code via PATCH status
  const bypass = await api(`/api/vendor/orders/${preview.json.order.id}/status`, {
    method: 'PATCH',
    token: vToken,
    body: { next_status: 'picked_up' },
  });
  assert.equal(bypass.status, 400);

  // Confirm pickup
  const confirm = await api('/api/vendor/verify-pickup', {
    method: 'POST',
    token: vToken,
    body: { pickup_code: 'RPL842', confirm: true },
  });
  assert.equal(confirm.status, 200);
  assert.equal(confirm.json.order.order_status, 'picked_up');
  assert.equal(confirm.json.order.payment_status, 'paid');

  // Duplicate pickup blocked
  const dupPickup = await api('/api/vendor/verify-pickup', {
    method: 'POST',
    token: vToken,
    body: { pickup_code: 'RPL842', confirm: true },
  });
  assert.equal(dupPickup.status, 409);

  // Student submits review on collected order (and duplicate review blocked)
  const revOk = await api(`/api/orders/${preview.json.order.id}/review`, {
    method: 'POST',
    token: sToken,
    body: { rating: 5, comment: 'Warm food and smooth counter verification!' },
  });
  assert.equal(revOk.status, 201);
  const revDup = await api(`/api/orders/${preview.json.order.id}/review`, {
    method: 'POST',
    token: sToken,
    body: { rating: 4, comment: 'Second attempt' },
  });
  assert.equal(revDup.status, 409);

  // Admin approves pending vendor Kopi Kampus Roastery
  const approve = await api('/api/admin/vendors/dddd1111-1111-1111-1111-111111111104/approval', {
    method: 'PATCH',
    token: aToken,
    body: { approval_status: 'approved' },
  });
  assert.equal(approve.status, 200);
  assert.equal(approve.json.vendor.approval_status, 'approved');

  // Admin suspends QA Student One and confirms login is blocked
  const adminDash = await api('/api/admin/dashboard', { token: aToken });
  const qaStudent = adminDash.json.students.find((s: any) => s.email === 'qa.student1@campus.edu.my');
  assert.ok(qaStudent);
  const suspend = await api(`/api/admin/users/${qaStudent.id}/status`, {
    method: 'PATCH',
    token: aToken,
    body: { account_status: 'suspended' },
  });
  assert.equal(suspend.status, 200);
  const suspendedLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'qa.student1@campus.edu.my', password: 'RePlate2026!' },
  });
  assert.equal(suspendedLogin.status, 403);
});

test('Student-to-student sharing: immediate publish, self-order block, max-2 donation cap, pickup verify, and admin moderation', async () => {
  const sharerLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'student@campus.edu.my', password: 'RePlate2026!' },
  });
  const peerReg = await api('/api/auth/register/student', {
    method: 'POST',
    body: {
      full_name: 'Peer Buyer Student',
      student_id: 'S999777',
      email: 'peer.buyer@campus.edu.my',
      phone_number: '013-5544332',
      password: 'RePlate2026!',
    },
  });
  const adminLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@campus.edu.my', password: 'RePlate2026!' },
  });

  const sharerToken = sharerLogin.json.token;
  const peerToken = peerReg.json.token;
  const adminToken = adminLogin.json.token;

  // 1. Active student can upload a valid PNG photo
  const tinyPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
    'base64',
  ).toString('base64');
  const uploadRes = await api('/api/upload', {
    method: 'POST',
    token: sharerToken,
    body: { dataUrl: `data:image/png;base64,${tinyPng}`, fileName: 'student-meal.png' },
  });
  assert.equal(uploadRes.status, 201);
  assert.ok(uploadRes.json.url.startsWith('/uploads/'));

  // 2. Student publishes a Free Donation (4 portions) and a Student Sale (3 portions) immediately
  const startIso = new Date().toISOString();
  const endIso = new Date(Date.now() + 3 * 3600_000).toISOString();
  const freeCreate = await api('/api/student/listings', {
    method: 'POST',
    token: sharerToken,
    body: {
      listing_source: 'student_donation',
      food_name: 'QA Free Club Bento',
      description: 'Extra packed vegetarian rice boxes from club workshop.',
      dietary_notes: 'Halal, sealed today',
      category_id: '22222222-2222-2222-2222-222222222201',
      campus_id: '11111111-1111-1111-1111-111111111101',
      pickup_location: 'Main Campus Block F Lobby',
      image_url: uploadRes.json.url,
      original_price: 0,
      discounted_price: 0,
      quantity_available: 4,
      pickup_start_at: startIso,
      pickup_end_at: endIso,
      status: 'published',
    },
  });
  assert.equal(freeCreate.status, 201);
  assert.equal(freeCreate.json.listing.listing_source, 'student_donation');
  assert.equal(freeCreate.json.listing.discounted_price, 0);
  const freeId = freeCreate.json.listing.id;

  const saleCreate = await api('/api/student/listings', {
    method: 'POST',
    token: sharerToken,
    body: {
      listing_source: 'student_sale',
      food_name: 'QA Homemade Brownies',
      description: 'Freshly baked walnut chocolate brownie box of 4.',
      category_id: '22222222-2222-2222-2222-222222222204',
      campus_id: '11111111-1111-1111-1111-111111111101',
      pickup_location: 'KTDI Block A Guardhouse',
      image_url: uploadRes.json.url,
      original_price: 10,
      discounted_price: 5,
      quantity_available: 3,
      pickup_start_at: startIso,
      pickup_end_at: endIso,
      status: 'published',
    },
  });
  assert.equal(saleCreate.status, 201);
  assert.equal(saleCreate.json.listing.listing_source, 'student_sale');
  const saleId = saleCreate.json.listing.id;

  // 3. Public marketplace exposes both new student listings immediately
  const mkt = await api('/api/public/marketplace');
  assert.equal(mkt.status, 200);
  assert.ok(mkt.json.listings.some((l: any) => l.id === freeId && l.listing_source === 'student_donation'));
  assert.ok(mkt.json.listings.some((l: any) => l.id === saleId && l.listing_source === 'student_sale'));

  // 4. Sharer cannot claim or buy their own listing (403)
  const selfOrder = await api('/api/orders', {
    method: 'POST',
    token: sharerToken,
    body: { items: [{ food_listing_id: freeId, quantity: 1 }] },
  });
  assert.equal(selfOrder.status, 403);

  // 5. Peer student cannot claim 3 portions in one order (409)
  const overCapSingle = await api('/api/orders', {
    method: 'POST',
    token: peerToken,
    body: { items: [{ food_listing_id: freeId, quantity: 3 }] },
  });
  assert.equal(overCapSingle.status, 409);

  // 6. Peer claims 1 free portion + 1 paid student-sale item -> splits cleanly into 2 orders
  const firstClaim = await api('/api/orders', {
    method: 'POST',
    token: peerToken,
    body: {
      items: [
        { food_listing_id: freeId, quantity: 1 },
        { food_listing_id: saleId, quantity: 1 },
      ],
    },
  });
  assert.equal(firstClaim.status, 201);
  assert.equal(firstClaim.json.orders.length, 2);
  const freeOrder1 = firstClaim.json.orders.find((o: any) => o.listing_source === 'student_donation');
  assert.ok(freeOrder1);
  assert.equal(freeOrder1.total_amount, 0);

  // 7. Peer tries claiming 2 more of same free donation (cumulative 3 > 2) -> rejected 409
  const overCapSplit = await api('/api/orders', {
    method: 'POST',
    token: peerToken,
    body: { items: [{ food_listing_id: freeId, quantity: 2 }] },
  });
  assert.equal(overCapSplit.status, 409);

  // 8. Peer claims 1 more (cumulative 2 == cap) -> succeeds
  const secondClaim = await api('/api/orders', {
    method: 'POST',
    token: peerToken,
    body: { items: [{ food_listing_id: freeId, quantity: 1 }] },
  });
  assert.equal(secondClaim.status, 201);

  // 9. Sharer confirms order readiness and verifies pickup code in 2 steps
  const markReady = await api(`/api/student/orders/${freeOrder1.id}/status`, {
    method: 'PATCH',
    token: sharerToken,
    body: { next_status: 'ready_for_pickup' },
  });
  assert.equal(markReady.status, 200);

  const preview = await api('/api/student/verify-pickup', {
    method: 'POST',
    token: sharerToken,
    body: { pickup_code: freeOrder1.pickup_code, order_number: freeOrder1.order_number, confirm: false },
  });
  assert.equal(preview.status, 200);
  assert.equal(preview.json.verifiedPreview, true);

  const confirm = await api('/api/student/verify-pickup', {
    method: 'POST',
    token: sharerToken,
    body: { pickup_code: freeOrder1.pickup_code, order_number: freeOrder1.order_number, confirm: true },
  });
  assert.equal(confirm.status, 200);
  assert.equal(confirm.json.order.order_status, 'picked_up');

  // Duplicate verification blocked (409)
  const dupVerify = await api('/api/student/verify-pickup', {
    method: 'POST',
    token: sharerToken,
    body: { pickup_code: freeOrder1.pickup_code, order_number: freeOrder1.order_number, confirm: true },
  });
  assert.equal(dupVerify.status, 409);

  // 10. Admin moderates and removes student sale listing
  const modRemove = await api(`/api/admin/listings/${saleId}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(modRemove.status, 200);
  const removedCheck = await api(`/api/listings/${saleId}`);
  assert.equal(removedCheck.status, 404);
});

test('Vendor profile accepts UTHM campus/location and student custom KKTU room pickup resolves zone', async () => {
  const vendorLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'vendor@campus.edu.my', password: 'RePlate2026!' },
  });
  assert.equal(vendorLogin.status, 200);
  const vToken = vendorLogin.json.token;

  const updateVendor = await api('/api/vendor/profile', {
    method: 'PATCH',
    token: vToken,
    body: {
      business_name: 'Serambi Nasi & Wok Cafeteria',
      description: 'Daily cooked Malaysian rice bowls at UTHM Pagoh.',
      campus_id: '11111111-1111-1111-1111-111111111102',
      location: 'Cafeteria Kampus',
      contact_phone: '019-7723410',
    },
  });
  assert.equal(updateVendor.status, 200);
  assert.equal(updateVendor.json.vendor.campus_id, '11111111-1111-1111-1111-111111111102');
  assert.equal(updateVendor.json.vendor.location, 'Cafeteria Kampus');

  const sharerLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'student@campus.edu.my', password: 'RePlate2026!' },
  });
  const sToken = sharerLogin.json.token;
  const startIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const endIso = new Date(Date.now() + 3 * 3600 * 1000).toISOString();

  const kktuRoomPost = await api('/api/student/listings', {
    method: 'POST',
    token: sToken,
    body: {
      listing_source: 'student_donation',
      food_name: 'Extra Kuih Boxes at KKTU Room',
      description: 'Unopened kuih packs available in my hostel room.',
      category_id: '22222222-2222-2222-2222-222222222206',
      campus_id: '11111111-1111-1111-1111-111111111101',
      pickup_location: 'KKTU Block B, Room B-204',
      original_price: 0,
      discounted_price: 0,
      quantity_available: 3,
      pickup_start_at: startIso,
      pickup_end_at: endIso,
      status: 'published',
    },
  });
  assert.equal(kktuRoomPost.status, 201);
  assert.equal(kktuRoomPost.json.listing.pickup_location, 'KKTU Block B, Room B-204');
  assert.equal(kktuRoomPost.json.listing.location_zone, 'Off-Campus Colleges');
});


