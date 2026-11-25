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

test('Public marketplace returns 2 campuses and only approved non-draft listings', async () => {
  const res = await api('/api/public/marketplace');
  assert.equal(res.status, 200);
  assert.equal(res.json.campuses.length, 2);
  const campusNames = res.json.campuses.map((c: any) => c.campus_name);
  assert.deepEqual(campusNames, ['Main Campus (Parit Raja)', 'Campus Pagoh']);
  assert.ok(res.json.listings.length >= 6);
  for (const l of res.json.listings) {
    assert.equal(l.vendor_approval_status, 'approved');
    assert.notEqual(l.status, 'draft');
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
