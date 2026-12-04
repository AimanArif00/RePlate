import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  calculateDiscountPercent,
  calculateEnvironmentalImpact,
  canTransitionOrderStatus,
  getEffectiveListingStatus,
  isSafeImageUrl,
  MAX_DONATION_PORTIONS_PER_STUDENT,
  validateEmailFormat,
  validateListingInput,
  validatePhoneNumber,
  validateStrongPassword,
} from './src/lib/replateRules';
import { inferLocationZone, UTHM_CAMPUS_LOCATIONS } from './src/lib/uthmLocations';
import type {
  EnrichedFoodListing,
  EnrichedOrder,
  ListingSourceType,
  ListingStatus,
  OrderStatus,
  UserRole,
} from './src/types/replate';
import {
  createAuthToken,
  expireOverdueRecords,
  generatePickupCode,
  hashPassword,
  hashPickupCode,
  loadDb,
  sanitizeProfile,
  saveDb,
  verifyAuthToken,
  verifyPassword,
  type RePlateDatabase,
  type StoredUser,
} from './server/store';

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_COOKIE_NAME = 'replate_session';
const UPLOADS_DIR = path.resolve(process.cwd(), 'public', 'uploads');

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
  return req.secure || proto === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${7 * 24 * 3600}`,
  ];
  if (isHttpsRequest(req)) {
    attrs.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) {
    attrs.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function hasValidCsrfCheck(req: Request): boolean {
  if (req.headers['x-replate-client'] === '1') return true;
  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function isValidImageBuffer(buffer: Buffer, mime: string): boolean {
  if (mime === 'image/jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === 'image/png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mime === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

let cachedSupabaseServerClient: SupabaseClient | null | undefined;
function getSupabaseServerClient(): SupabaseClient | null {
  if (cachedSupabaseServerClient !== undefined) return cachedSupabaseServerClient;
  const url = (process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  if (!url || !key || url.includes('YOUR_PROJECT_ID') || key.includes('YOUR_SUPABASE_')) {
    cachedSupabaseServerClient = null;
    return null;
  }
  cachedSupabaseServerClient = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  return cachedSupabaseServerClient;
}

interface AuthenticatedRequest extends Request {
  authUser?: StoredUser;
}

function getListingSource(listing: RePlateDatabase['food_listings'][number]): ListingSourceType {
  if (listing.listing_source) return listing.listing_source;
  return listing.vendor_id ? 'vendor' : 'student_sale';
}

function isListingPubliclyVisible(db: RePlateDatabase, listing: RePlateDatabase['food_listings'][number]): boolean {
  if (listing.status === 'draft' || listing.status === 'removed') return false;
  const source = getListingSource(listing);
  if (source === 'vendor') {
    const vendor = db.vendors.find((v) => v.id === listing.vendor_id);
    return Boolean(vendor && vendor.approval_status === 'approved');
  }
  const seller = db.profiles.find((p) => p.id === listing.seller_id);
  return Boolean(seller && seller.account_status === 'active');
}

function enrichListing(db: RePlateDatabase, listing: RePlateDatabase['food_listings'][number]): EnrichedFoodListing {
  const source = getListingSource(listing);
  const vendor = listing.vendor_id ? db.vendors.find((v) => v.id === listing.vendor_id) : undefined;
  const seller = listing.seller_id ? db.profiles.find((p) => p.id === listing.seller_id) : undefined;
  const campusId = listing.campus_id ?? vendor?.campus_id ?? seller?.campus_id ?? null;
  const campus = campusId ? db.campuses.find((c) => c.id === campusId) : undefined;
  const category = db.food_categories.find((c) => c.id === listing.category_id);
  const effectiveStatus = getEffectiveListingStatus(listing);
  const pickupLoc =
    source === 'vendor'
      ? vendor?.location ?? 'Campus Cafeteria'
      : listing.pickup_location?.trim() || campus?.campus_name || 'Campus Meet-up';

  return {
    ...listing,
    listing_source: source,
    seller_id: listing.seller_id ?? null,
    campus_id: campusId,
    campus_name: campus?.campus_name ?? 'Campus',
    pickup_location: pickupLoc,
    location_zone: inferLocationZone(pickupLoc, campusId, UTHM_CAMPUS_LOCATIONS),
    dietary_notes: listing.dietary_notes ?? '',
    max_portions_per_student:
      source === 'student_donation' ? MAX_DONATION_PORTIONS_PER_STUDENT : null,
    vendor_name:
      source === 'vendor'
        ? vendor?.business_name ?? 'Campus Vendor'
        : seller?.full_name ?? 'Campus Student',
    vendor_location: pickupLoc,
    vendor_approval_status:
      source === 'vendor'
        ? vendor?.approval_status ?? 'pending'
        : seller?.account_status === 'active'
          ? 'approved'
          : 'rejected',
    category_name: category?.category_name ?? 'Other',
    discount_percentage: calculateDiscountPercent(listing.original_price, listing.discounted_price),
    effective_status: effectiveStatus,
  };
}

function enrichOrder(
  db: RePlateDatabase,
  order: RePlateDatabase['orders'][number],
  includePlainCode: boolean,
): EnrichedOrder {
  const vendor = order.vendor_id ? db.vendors.find((v) => v.id === order.vendor_id) : undefined;
  const seller = order.seller_id ? db.profiles.find((p) => p.id === order.seller_id) : undefined;
  const student = db.profiles.find((p) => p.id === order.student_id);
  const items = db.order_items.filter((i) => i.order_id === order.id);
  const firstListing = items[0]
    ? db.food_listings.find((l) => l.id === items[0].food_listing_id)
    : undefined;
  const listingSource: ListingSourceType =
    order.listing_source ??
    (order.seller_id ? (firstListing ? getListingSource(firstListing) : 'student_sale') : 'vendor');
  const verification = db.pickup_verifications.find((pv) => pv.order_id === order.id) ?? null;
  const review = db.reviews.find((r) => r.order_id === order.id) ?? null;
  const { pickup_code_hash: _hash, active_pickup_code_plain, ...safeOrder } = order;

  return {
    ...safeOrder,
    listing_source: listingSource,
    seller_id: order.seller_id ?? null,
    pickup_code: includePlainCode ? active_pickup_code_plain : undefined,
    vendor_name:
      listingSource === 'vendor'
        ? vendor?.business_name ?? 'Campus Vendor'
        : seller?.full_name ?? 'Campus Student',
    vendor_location:
      listingSource === 'vendor'
        ? vendor?.location ?? 'Campus Cafeteria'
        : firstListing?.pickup_location || 'Campus Meet-up',
    seller_phone: includePlainCode ? seller?.phone_number ?? vendor?.contact_phone ?? '' : undefined,
    student_name: student?.full_name ?? 'Campus Student',
    student_number: student?.student_id ?? null,
    student_phone: student?.phone_number ?? '',
    items,
    verification,
    review,
  };
}

function requireAuth(allowedRoles?: UserRole[]) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME] || '';
    const token = bearerToken || cookieToken;
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }

    const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
    if (!bearerToken && cookieToken && isMutating && !hasValidCsrfCheck(req)) {
      res.status(403).json({ error: 'Cross-site request rejected.' });
      return;
    }

    const db = loadDb();
    let user: StoredUser | undefined;

    const verified = verifyAuthToken(token, SESSION_SECRET);
    if (verified) {
      user = db.profiles.find((p) => p.id === verified.sub);
    } else {
      const sb = getSupabaseServerClient();
      if (sb) {
        const { data, error } = await sb.auth.getUser(token);
        if (!error && data.user) {
          const sbUser = data.user;
          const emailLower = (sbUser.email ?? '').toLowerCase();
          user = db.profiles.find(
            (p) => p.id === sbUser.id || (emailLower && p.email.toLowerCase() === emailLower),
          );
          if (!user && emailLower) {
            const meta = (sbUser.user_metadata ?? {}) as Record<string, string | undefined>;
            const requestedRole = meta.role === 'vendor' ? 'vendor' : 'student';
            const now = new Date().toISOString();
            const newUser: StoredUser = {
              id: sbUser.id,
              full_name: meta.full_name?.trim() || emailLower.split('@')[0],
              email: emailLower,
              student_id: requestedRole === 'student' ? (meta.student_id?.trim() || null) : null,
              phone_number: meta.phone_number?.trim() || '',
              role: requestedRole,
              campus_id: meta.campus_id || db.campuses[0]?.id || null,
              account_status: requestedRole === 'vendor' ? 'pending' : 'active',
              password_hash: '',
              created_at: now,
              updated_at: now,
            };
            db.profiles.push(newUser);
            if (requestedRole === 'vendor') {
              db.vendors.push({
                id: crypto.randomUUID(),
                owner_id: sbUser.id,
                campus_id: newUser.campus_id,
                business_name: meta.business_name?.trim() || 'Campus Vendor',
                description: meta.description?.trim() || '',
                location: meta.location?.trim() || 'Campus Cafeteria',
                contact_phone: newUser.phone_number,
                approval_status: 'pending',
                created_at: now,
                updated_at: now,
              });
            }
            saveDb(db);
            user = newUser;
          }
        }
      }
    }

    if (!user) {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }

    if (user.account_status === 'suspended') {
      res.status(403).json({ error: 'This account has been suspended by an administrator.' });
      return;
    }

    if (allowedRoles && !allowedRoles.includes(user.role)) {
      res.status(403).json({ error: 'You do not have permission to access this resource.' });
      return;
    }

    req.authUser = user;
    next();
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  app.use('/uploads', express.static(UPLOADS_DIR));

  // ---------- AUTHENTICATION ROUTES ----------

  app.post('/api/auth/register/student', (req, res) => {
    const { full_name, student_id, email, phone_number, campus_id, password } = req.body ?? {};
    if (!full_name?.trim() || String(full_name).trim().length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    if (!student_id?.trim() || String(student_id).trim().length < 3) {
      res.status(400).json({ error: 'Valid student ID is required.' });
      return;
    }
    const emailErr = validateEmailFormat(String(email ?? ''));
    if (emailErr) {
      res.status(400).json({ error: emailErr });
      return;
    }
    const phoneErr = validatePhoneNumber(String(phone_number ?? ''));
    if (phoneErr) {
      res.status(400).json({ error: phoneErr });
      return;
    }
    const passErr = validateStrongPassword(String(password ?? ''));
    if (passErr) {
      res.status(400).json({ error: passErr });
      return;
    }

    const db = loadDb();
    const normalizedEmail = String(email).trim().toLowerCase();
    const normalizedStudentId = String(student_id).trim().toUpperCase();
    if (db.profiles.some((p) => p.email.toLowerCase() === normalizedEmail)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    if (db.profiles.some((p) => (p.student_id ?? '').trim().toUpperCase() === normalizedStudentId)) {
      res.status(409).json({ error: 'An account with this student ID is already registered.' });
      return;
    }

    const validCampus = campus_id ? db.campuses.find((c) => c.id === String(campus_id)) : db.campuses[0];
    if (campus_id && !validCampus) {
      res.status(400).json({ error: 'Selected campus is invalid.' });
      return;
    }

    const now = new Date().toISOString();
    const newUser: StoredUser = {
      id: crypto.randomUUID(),
      full_name: String(full_name).trim(),
      email: normalizedEmail,
      student_id: String(student_id).trim(),
      phone_number: String(phone_number).trim(),
      role: 'student',
      campus_id: validCampus?.id || db.campuses[0]?.id || null,
      account_status: 'active',
      password_hash: hashPassword(String(password)),
      created_at: now,
      updated_at: now,
    };

    db.profiles.push(newUser);
    saveDb(db);

    const token = createAuthToken(newUser.id, newUser.role, SESSION_SECRET);
    setSessionCookie(req, res, token);
    res.status(201).json({
      token,
      user: sanitizeProfile(newUser),
      vendor: null,
    });
  });

  app.post('/api/auth/register/vendor', (req, res) => {
    const {
      business_name,
      full_name,
      email,
      phone_number,
      location,
      description,
      campus_id,
      password,
    } = req.body ?? {};

    if (!business_name?.trim() || String(business_name).trim().length < 2) {
      res.status(400).json({ error: 'Business name must be at least 2 characters.' });
      return;
    }
    if (!full_name?.trim() || String(full_name).trim().length < 2) {
      res.status(400).json({ error: 'Owner full name must be at least 2 characters.' });
      return;
    }
    if (!location?.trim() || String(location).trim().length < 3) {
      res.status(400).json({ error: 'Cafeteria location must be at least 3 characters.' });
      return;
    }
    const emailErr = validateEmailFormat(String(email ?? ''));
    if (emailErr) {
      res.status(400).json({ error: emailErr });
      return;
    }
    const phoneErr = validatePhoneNumber(String(phone_number ?? ''));
    if (phoneErr) {
      res.status(400).json({ error: phoneErr });
      return;
    }
    const passErr = validateStrongPassword(String(password ?? ''));
    if (passErr) {
      res.status(400).json({ error: passErr });
      return;
    }

    const db = loadDb();
    const normalizedEmail = String(email).trim().toLowerCase();
    if (db.profiles.some((p) => p.email.toLowerCase() === normalizedEmail)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const validCampus = campus_id ? db.campuses.find((c) => c.id === String(campus_id)) : db.campuses[0];
    if (campus_id && !validCampus) {
      res.status(400).json({ error: 'Selected campus is invalid.' });
      return;
    }

    const now = new Date().toISOString();
    const ownerId = crypto.randomUUID();
    const selectedCampusId = validCampus?.id || db.campuses[0]?.id || null;

    const newOwner: StoredUser = {
      id: ownerId,
      full_name: String(full_name).trim(),
      email: normalizedEmail,
      student_id: null,
      phone_number: String(phone_number).trim(),
      role: 'vendor',
      campus_id: selectedCampusId,
      account_status: 'pending',
      password_hash: hashPassword(String(password)),
      created_at: now,
      updated_at: now,
    };

    const newVendor = {
      id: crypto.randomUUID(),
      owner_id: ownerId,
      campus_id: selectedCampusId,
      business_name: String(business_name).trim(),
      description: String(description ?? '').trim(),
      location: String(location).trim(),
      contact_phone: String(phone_number).trim(),
      approval_status: 'pending' as const,
      created_at: now,
      updated_at: now,
    };

    db.profiles.push(newOwner);
    db.vendors.push(newVendor);
    saveDb(db);

    const token = createAuthToken(newOwner.id, newOwner.role, SESSION_SECRET);
    setSessionCookie(req, res, token);
    res.status(201).json({
      token,
      user: sanitizeProfile(newOwner),
      vendor: newVendor,
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body ?? {};
    if (!email?.trim() || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const db = loadDb();
    const user = db.profiles.find((p) => p.email.toLowerCase() === String(email).trim().toLowerCase());
    if (!user || !verifyPassword(String(password), user.password_hash)) {
      res.status(401).json({ error: 'Invalid university email or password.' });
      return;
    }

    if (user.account_status === 'suspended') {
      res.status(403).json({ error: 'Your account has been suspended. Please contact the campus administrator.' });
      return;
    }

    const vendor = user.role === 'vendor' ? db.vendors.find((v) => v.owner_id === user.id) ?? null : null;
    const token = createAuthToken(user.id, user.role, SESSION_SECRET);
    setSessionCookie(req, res, token);

    res.json({
      token,
      user: sanitizeProfile(user),
      vendor,
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ message: 'Signed out.' });
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    const { email } = req.body ?? {};
    const emailErr = validateEmailFormat(String(email ?? ''));
    if (emailErr) {
      res.status(400).json({ error: emailErr });
      return;
    }
    const normalized = String(email).trim().toLowerCase();
    const sb = getSupabaseServerClient();

    if (sb) {
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000').split(',')[0].trim();
      const proto = isHttpsRequest(req) ? 'https' : 'http';
      const redirectTo = `${proto}://${host}/reset-password`;
      await sb.auth.resetPasswordForEmail(normalized, { redirectTo }).catch(() => undefined);
    }

    res.json({
      message:
        'If an account matches that email, password reset instructions have been sent. Check your university inbox or contact your campus administrator if email delivery is disabled.',
      emailConfigured: Boolean(sb),
    });
  });

  app.post('/api/auth/reset-password', (req, res) => {
    const { token, new_password } = req.body ?? {};
    if (!token || !String(token).trim()) {
      res.status(400).json({ error: 'A valid password reset token is required.' });
      return;
    }
    const passErr = validateStrongPassword(String(new_password ?? ''));
    if (passErr) {
      res.status(400).json({ error: passErr });
      return;
    }
    const db = loadDb();
    const tokenHash = crypto.createHash('sha256').update(String(token).trim()).digest('hex');
    const entry = db.reset_tokens.find(
      (t) => t.token === tokenHash && Date.parse(t.expires_at) > Date.now(),
    );
    if (!entry) {
      res.status(400).json({ error: 'Reset token is invalid or has expired.' });
      return;
    }
    const user = db.profiles.find((p) => p.email.toLowerCase() === entry.email);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    user.password_hash = hashPassword(String(new_password));
    user.updated_at = new Date().toISOString();
    db.reset_tokens = db.reset_tokens.filter((t) => t.token !== entry.token);
    saveDb(db);
    res.json({ message: 'Password updated successfully. You can now sign in.' });
  });

  app.get('/api/auth/session', async (req, res) => {
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cookies = parseCookies(req.headers.cookie);
    const token = bearerToken || cookies[SESSION_COOKIE_NAME] || '';
    if (!token) {
      res.json({ authenticated: false, user: null, vendor: null });
      return;
    }

    const db = loadDb();
    let user: StoredUser | undefined;
    const verified = verifyAuthToken(token, SESSION_SECRET);
    if (verified) {
      user = db.profiles.find((p) => p.id === verified.sub);
    } else {
      const sb = getSupabaseServerClient();
      if (sb) {
        const { data, error } = await sb.auth.getUser(token);
        if (!error && data.user) {
          const emailLower = (data.user.email ?? '').toLowerCase();
          user = db.profiles.find(
            (p) => p.id === data.user.id || (emailLower && p.email.toLowerCase() === emailLower),
          );
        }
      }
    }

    if (!user || user.account_status === 'suspended') {
      clearSessionCookie(req, res);
      res.json({ authenticated: false, user: null, vendor: null });
      return;
    }

    const vendor = user.role === 'vendor' ? db.vendors.find((v) => v.owner_id === user.id) ?? null : null;
    res.json({ authenticated: true, user: sanitizeProfile(user), vendor });
  });

  app.get('/api/auth/me', requireAuth(), (req: AuthenticatedRequest, res) => {
    const db = loadDb();
    const user = req.authUser!;
    const vendor = user.role === 'vendor' ? db.vendors.find((v) => v.owner_id === user.id) ?? null : null;
    res.json({ user: sanitizeProfile(user), vendor });
  });

  app.patch('/api/auth/profile', requireAuth(), (req: AuthenticatedRequest, res) => {
    const { full_name, phone_number, campus_id, student_id } = req.body ?? {};
    const db = loadDb();
    const user = db.profiles.find((p) => p.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    if (!full_name?.trim() || String(full_name).trim().length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    const phoneErr = validatePhoneNumber(String(phone_number ?? ''));
    if (phoneErr) {
      res.status(400).json({ error: phoneErr });
      return;
    }
    if (campus_id && !db.campuses.some((c) => c.id === String(campus_id))) {
      res.status(400).json({ error: 'Selected campus is invalid.' });
      return;
    }
    if (user.role === 'student' && student_id !== undefined) {
      const trimmedSid = String(student_id).trim();
      if (!trimmedSid || trimmedSid.length < 3) {
        res.status(400).json({ error: 'Valid student ID is required.' });
        return;
      }
      const duplicate = db.profiles.some(
        (p) => p.id !== user.id && (p.student_id ?? '').trim().toUpperCase() === trimmedSid.toUpperCase(),
      );
      if (duplicate) {
        res.status(409).json({ error: 'That student ID is already assigned to another account.' });
        return;
      }
      user.student_id = trimmedSid;
    }
    user.full_name = String(full_name).trim();
    user.phone_number = String(phone_number).trim();
    if (campus_id) user.campus_id = String(campus_id);
    user.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ user: sanitizeProfile(user) });
  });

  app.patch('/api/auth/password', requireAuth(), (req: AuthenticatedRequest, res) => {
    const { current_password, new_password } = req.body ?? {};
    if (!current_password) {
      res.status(400).json({ error: 'Current password is required.' });
      return;
    }
    const passErr = validateStrongPassword(String(new_password ?? ''));
    if (passErr) {
      res.status(400).json({ error: passErr });
      return;
    }
    const db = loadDb();
    const user = db.profiles.find((p) => p.id === req.authUser!.id);
    if (!user || !verifyPassword(String(current_password), user.password_hash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    user.password_hash = hashPassword(String(new_password));
    user.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ message: 'Password updated successfully.' });
  });

  // ---------- PUBLIC MARKETPLACE ROUTES ----------

  app.get('/api/public/marketplace', (_req, res) => {
    const db = loadDb();
    expireOverdueRecords(db);

    const approvedVendors = db.vendors.filter((v) => v.approval_status === 'approved');

    const listings = db.food_listings
      .filter((l) => isListingPubliclyVisible(db, l))
      .map((l) => enrichListing(db, l));

    const enrichedOrdersForImpact = db.orders.map((o) => ({
      order_status: o.order_status,
      items: db.order_items.filter((i) => i.order_id === o.id),
    }));
    const impact = calculateEnvironmentalImpact(enrichedOrdersForImpact, db.system_settings);

    res.json({
      campuses: db.campuses,
      campusLocations: UTHM_CAMPUS_LOCATIONS,
      categories: db.food_categories.filter((c) => c.is_active),
      vendors: approvedVendors,
      listings,
      impact,
      settings: db.system_settings,
    });
  });

  app.get('/api/listings/:id', (req, res) => {
    const db = loadDb();
    expireOverdueRecords(db);
    const listing = db.food_listings.find((l) => l.id === req.params.id);
    if (!listing || !isListingPubliclyVisible(db, listing)) {
      res.status(404).json({ error: 'Food listing not found.' });
      return;
    }
    const enriched = enrichListing(db, listing);
    const vendorReviews = listing.vendor_id
      ? db.reviews
          .filter((r) => r.vendor_id === listing.vendor_id)
          .map((r) => ({
            ...r,
            student_name: db.profiles.find((p) => p.id === r.student_id)?.full_name ?? 'Campus Student',
          }))
      : [];

    res.json({ listing: enriched, reviews: vendorReviews });
  });

  // ---------- IMAGE UPLOAD ROUTE ----------

  app.post('/api/upload', requireAuth(['student', 'vendor', 'admin']), (req: AuthenticatedRequest, res) => {
    const { dataUrl, fileName } = req.body ?? {};
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      res.status(400).json({ error: 'Invalid image payload.' });
      return;
    }
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) {
      res.status(400).json({ error: 'Only JPEG, PNG, or WebP images are supported.' });
      return;
    }
    const mime = match[1];
    const buffer = Buffer.from(match[2], 'base64');
    if (!isValidImageBuffer(buffer, mime)) {
      res.status(400).json({ error: 'Uploaded file signature does not match JPEG, PNG, or WebP format.' });
      return;
    }
    if (buffer.length > 5 * 1024 * 1024) {
      res.status(400).json({ error: 'Image size must be 5MB or smaller.' });
      return;
    }
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const safeSlug = String(fileName ?? 'food')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 24) || 'food';
    const targetName = `${safeSlug}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const resolved = path.resolve(UPLOADS_DIR, targetName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid file path.' });
      return;
    }
    fs.writeFileSync(resolved, buffer);
    res.status(201).json({ url: `/uploads/${targetName}` });
  });

  // ---------- OPTIONAL SERVER-SIDE GEMINI LISTING ASSISTANT ----------

  app.post('/api/ai/suggest-listing', requireAuth(['vendor', 'admin']), async (req: AuthenticatedRequest, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'Gemini AI assistant requires GEMINI_API_KEY in server environment secrets.',
      });
      return;
    }
    const { food_name, notes } = req.body ?? {};
    if (!food_name?.trim()) {
      res.status(400).json({ error: 'Enter a food name first so Gemini can suggest details.' });
      return;
    }
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Write a concise, appetizing 1-2 sentence campus cafeteria food rescue description and suggest a reasonable discounted price in Malaysian Ringgit (RM) for "${String(food_name).trim()}". Vendor notes: ${String(notes ?? 'none').trim()}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              description: { type: Type.STRING },
              suggestedOriginalPriceRM: { type: Type.NUMBER },
              suggestedDiscountedPriceRM: { type: Type.NUMBER },
              suggestedCategory: { type: Type.STRING },
            },
          },
        },
      });
      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to generate listing suggestion right now.',
      });
    }
  });

  // ---------- STUDENT ORDER & REVIEW ROUTES ----------

  app.post('/api/orders', requireAuth(['student']), (req: AuthenticatedRequest, res) => {
    const { items } = req.body ?? {};
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Your cart is empty.' });
      return;
    }

    const db = loadDb();
    expireOverdueRecords(db);

    const aggregatedByListing = new Map<string, number>();
    for (const raw of items) {
      const qty = Number(raw?.quantity);
      const listingId = String(raw?.food_listing_id ?? '').trim();
      if (!listingId || !Number.isInteger(qty) || qty <= 0) {
        res.status(400).json({ error: 'Invalid item or quantity in cart.' });
        return;
      }
      aggregatedByListing.set(listingId, (aggregatedByListing.get(listingId) ?? 0) + qty);
    }

    // Validate all aggregated items exist, belong to active vendors/student sharers, are published, not own listing, within donation cap, and have enough stock
    const providerGroups = new Map<
      string,
      Array<{ listing: RePlateDatabase['food_listings'][number]; quantity: number }>
    >();
    for (const [listingId, totalQty] of aggregatedByListing.entries()) {
      const listing = db.food_listings.find((l) => l.id === listingId);
      if (!listing) {
        res.status(404).json({ error: 'One of the selected food items no longer exists.' });
        return;
      }
      const source = getListingSource(listing);
      if (source === 'vendor') {
        const vendor = db.vendors.find((v) => v.id === listing.vendor_id && v.approval_status === 'approved');
        if (!vendor) {
          res.status(400).json({ error: `Vendor for "${listing.food_name}" is not currently active.` });
          return;
        }
      } else {
        const seller = db.profiles.find((p) => p.id === listing.seller_id && p.account_status === 'active');
        if (!seller) {
          res.status(400).json({ error: `Student sharer for "${listing.food_name}" is not currently active.` });
          return;
        }
        if (listing.seller_id === req.authUser!.id) {
          res.status(403).json({ error: 'You cannot reserve or claim your own food listing.' });
          return;
        }
      }

      const effective = getEffectiveListingStatus(listing);
      if (effective !== 'published') {
        res.status(409).json({ error: `"${listing.food_name}" is ${effective.replace('_', ' ')} and cannot be ordered.` });
        return;
      }

      if (source === 'student_donation') {
        const existingClaimedQty = db.orders
          .filter(
            (o) =>
              o.student_id === req.authUser!.id &&
              o.order_status !== 'cancelled' &&
              o.order_status !== 'expired',
          )
          .reduce((sum, o) => {
            const matching = db.order_items
              .filter((i) => i.order_id === o.id && i.food_listing_id === listing.id)
              .reduce((itemSum, i) => itemSum + i.quantity, 0);
            return sum + matching;
          }, 0);

        if (existingClaimedQty + totalQty > MAX_DONATION_PORTIONS_PER_STUDENT) {
          res.status(409).json({
            error: `Free donations are limited to ${MAX_DONATION_PORTIONS_PER_STUDENT} portions per student for "${listing.food_name}".`,
          });
          return;
        }
      }

      if (listing.quantity_available < totalQty) {
        res.status(409).json({
          error: `Only ${listing.quantity_available} portion(s) of "${listing.food_name}" remain in stock.`,
        });
        return;
      }

      const providerKey =
        source === 'vendor'
          ? `vendor:${listing.vendor_id}`
          : `student:${listing.seller_id}:${source}`;
      const group = providerGroups.get(providerKey) ?? [];
      group.push({ listing, quantity: totalQty });
      providerGroups.set(providerKey, group);
    }

    const now = new Date().toISOString();
    const createdOrders: EnrichedOrder[] = [];

    // Atomic deduction & order creation per provider group (vendor or student sharer)
    for (const [, group] of providerGroups.entries()) {
      const firstSource = getListingSource(group[0].listing);
      const orderId = crypto.randomUUID();
      const dateStr = now.slice(0, 10).replace(/-/g, '');
      const orderNumber = `RP-${dateStr}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const plainCode = generatePickupCode();
      const codeHash = hashPickupCode(plainCode);

      let subtotal = 0;
      let earliestDeadline = group[0].listing.pickup_end_at;

      for (const { listing, quantity } of group) {
        const lineSubtotal = Math.round(listing.discounted_price * quantity * 100) / 100;
        subtotal = Math.round((subtotal + lineSubtotal) * 100) / 100;
        if (Date.parse(listing.pickup_end_at) < Date.parse(earliestDeadline)) {
          earliestDeadline = listing.pickup_end_at;
        }

        listing.quantity_available -= quantity;
        if (listing.quantity_available === 0) {
          listing.status = 'sold_out';
        }
        listing.updated_at = now;

        db.order_items.push({
          id: crypto.randomUUID(),
          order_id: orderId,
          food_listing_id: listing.id,
          food_name_snapshot: listing.food_name,
          unit_price: listing.discounted_price,
          quantity,
          subtotal: lineSubtotal,
          created_at: now,
        });
      }

      const newOrder = {
        id: orderId,
        order_number: orderNumber,
        student_id: req.authUser!.id,
        vendor_id: firstSource === 'vendor' ? group[0].listing.vendor_id : null,
        seller_id: firstSource === 'vendor' ? null : group[0].listing.seller_id ?? null,
        listing_source: firstSource,
        subtotal,
        total_amount: subtotal,
        order_status: 'pending' as OrderStatus,
        payment_method: 'pay_at_pickup' as const,
        payment_status: 'pending' as const,
        pickup_code_hash: codeHash,
        active_pickup_code_plain: plainCode,
        pickup_deadline: earliestDeadline,
        created_at: now,
        updated_at: now,
      };
      db.orders.unshift(newOrder);
      createdOrders.push(enrichOrder(db, newOrder, true));
    }

    saveDb(db);
    res.status(201).json({ orders: createdOrders });
  });

  app.get('/api/orders/mine', requireAuth(['student']), (req: AuthenticatedRequest, res) => {
    const db = loadDb();
    expireOverdueRecords(db);
    const mine = db.orders
      .filter((o) => o.student_id === req.authUser!.id)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .map((o) => enrichOrder(db, o, true));
    const impact = calculateEnvironmentalImpact(mine, db.system_settings);
    res.json({ orders: mine, impact, settings: db.system_settings });
  });

  app.get('/api/orders/:id', requireAuth(), (req: AuthenticatedRequest, res) => {
    const db = loadDb();
    expireOverdueRecords(db);
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const user = req.authUser!;
    const vendor = user.role === 'vendor' ? db.vendors.find((v) => v.owner_id === user.id) : null;
    const isOwnerStudent = user.role === 'student' && order.student_id === user.id;
    const isOwnerSeller = user.role === 'student' && order.seller_id === user.id;
    const isOwnerVendor = user.role === 'vendor' && Boolean(vendor && vendor.id === order.vendor_id);

    if (!isOwnerStudent && !isOwnerSeller && !isOwnerVendor && user.role !== 'admin') {
      res.status(403).json({ error: 'Unauthorized to view this order.' });
      return;
    }

    res.json({ order: enrichOrder(db, order, isOwnerStudent) });
  });

  app.post('/api/orders/:id/cancel', requireAuth(['student']), (req: AuthenticatedRequest, res) => {
    const db = loadDb();
    expireOverdueRecords(db);
    const order = db.orders.find((o) => o.id === req.params.id && o.student_id === req.authUser!.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (!canTransitionOrderStatus(order.order_status, 'cancelled', 'student')) {
      res.status(409).json({
        error: `Orders with status "${order.order_status.replace('_', ' ')}" can no longer be cancelled.`,
      });
      return;
    }

    const now = new Date().toISOString();
    order.order_status = 'cancelled';
    order.active_pickup_code_plain = undefined;
    order.updated_at = now;

    // Restore stock for cancelled items if listing is still active/before deadline
    const items = db.order_items.filter((i) => i.order_id === order.id);
    for (const item of items) {
      const listing = db.food_listings.find((l) => l.id === item.food_listing_id);
      if (listing && listing.status !== 'removed') {
        listing.quantity_available += item.quantity;
        if (listing.status === 'sold_out' && Date.parse(listing.pickup_end_at) > Date.now()) {
          listing.status = 'published';
        }
        listing.updated_at = now;
      }
    }

    saveDb(db);
    res.json({ order: enrichOrder(db, order, false) });
  });

  app.post('/api/orders/:id/review', requireAuth(['student']), (req: AuthenticatedRequest, res) => {
    const { rating, comment } = req.body ?? {};
    const numRating = Number(rating);
    if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
      res.status(400).json({ error: 'Rating must be between 1 and 5.' });
      return;
    }

    const db = loadDb();
    const order = db.orders.find((o) => o.id === req.params.id && o.student_id === req.authUser!.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (order.order_status !== 'picked_up') {
      res.status(409).json({ error: 'You can only review an order after collecting your food.' });
      return;
    }
    if (db.reviews.some((r) => r.order_id === order.id)) {
      res.status(409).json({ error: 'You have already reviewed this order.' });
      return;
    }

    const trimmedComment = String(comment ?? '').trim();
    if (trimmedComment.length > 500) {
      res.status(400).json({ error: 'Review comment must be 500 characters or fewer.' });
      return;
    }

    const review = {
      id: crypto.randomUUID(),
      student_id: req.authUser!.id,
      vendor_id: order.vendor_id,
      order_id: order.id,
      rating: numRating,
      comment: trimmedComment,
      created_at: new Date().toISOString(),
    };
    db.reviews.unshift(review);
    saveDb(db);
    res.status(201).json({ review });
  });

  // ---------- STUDENT-TO-STUDENT FOOD SHARING (SELL OR DONATE) ----------

  app.get('/api/student/sharing', requireAuth(['student']), (req: AuthenticatedRequest, res) => {
    const db = loadDb();
    expireOverdueRecords(db);
    const myListings = db.food_listings
      .filter((l) => l.seller_id === req.authUser!.id && l.status !== 'removed')
      .map((l) => enrichListing(db, l))
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

    const incomingOrders = db.orders
      .filter((o) => o.seller_id === req.authUser!.id)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .map((o) => enrichOrder(db, o, false));

    const impact = calculateEnvironmentalImpact(incomingOrders, db.system_settings);
    const earnedRM =
      Math.round(
        incomingOrders
          .filter((o) => o.order_status === 'picked_up')
          .reduce((sum, o) => sum + o.total_amount, 0) * 100,
      ) / 100;

    res.json({
      listings: myListings,
      incomingOrders,
      categories: db.food_categories.filter((c) => c.is_active),
      campuses: db.campuses,
      campusLocations: UTHM_CAMPUS_LOCATIONS,
      stats: {
        activeShared: myListings.filter((l) => l.effective_status === 'published').length,
        pendingClaims: incomingOrders.filter(
          (o) =>
            o.order_status === 'pending' ||
            o.order_status === 'confirmed' ||
            o.order_status === 'ready_for_pickup',
        ).length,
        completedHandovers: impact.completedPickupsCount,
        mealsShared: impact.totalMealsRescued,
        earnedRM,
      },
      impact,
    });
  });

  app.post('/api/student/listings', requireAuth(['student']), (req: AuthenticatedRequest, res) => {
    const db = loadDb();
    const body = req.body ?? {};
    const requestedSource: ListingSourceType =
      body.listing_source === 'student_donation' ? 'student_donation' : 'student_sale';
    const campusId = String(body.campus_id ?? req.authUser!.campus_id ?? db.campuses[0]?.id ?? '');
    if (!db.campuses.some((c) => c.id === campusId)) {
      res.status(400).json({ error: 'Please select a valid campus.' });
      return;
    }

    const input = {
      food_name: String(body.food_name ?? '').trim(),
      description: String(body.description ?? '').trim(),
      category_id: String(body.category_id ?? ''),
      original_price: Number(body.original_price ?? 0),
      discounted_price:
        requestedSource === 'student_donation' ? 0 : Number(body.discounted_price),
      quantity_available: Number(body.quantity_available),
      pickup_start_at: String(body.pickup_start_at ?? ''),
      pickup_end_at: String(body.pickup_end_at ?? ''),
      listing_source: requestedSource,
      pickup_location: String(body.pickup_location ?? '').trim(),
    };

    const validationError = validateListingInput(input);
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    if (!db.food_categories.some((c) => c.id === input.category_id && c.is_active)) {
      res.status(400).json({ error: 'Please select an active food category.' });
      return;
    }

    const rawImg = String(
      body.image_url ?? '/src/assets/images/food_nasi_lemak_1795588200390.jpg',
    ).trim();
    if (!isSafeImageUrl(rawImg)) {
      res.status(400).json({ error: 'Invalid or unsafe food image URL.' });
      return;
    }

    const requestedStatus: ListingStatus = body.status === 'draft' ? 'draft' : 'published';
    const finalStatus: ListingStatus =
      input.quantity_available === 0 && requestedStatus === 'published' ? 'sold_out' : requestedStatus;
    const now = new Date().toISOString();

    const newListing = {
      id: crypto.randomUUID(),
      vendor_id: null,
      seller_id: req.authUser!.id,
      listing_source: requestedSource,
      campus_id: campusId,
      pickup_location: input.pickup_location,
      dietary_notes: String(body.dietary_notes ?? '').trim().slice(0, 180),
      category_id: input.category_id,
      food_name: input.food_name,
      description: input.description,
      image_url: rawImg,
      original_price: Math.round(input.original_price * 100) / 100,
      discounted_price: Math.round(input.discounted_price * 100) / 100,
      quantity_available: input.quantity_available,
      pickup_start_at: new Date(input.pickup_start_at).toISOString(),
      pickup_end_at: new Date(input.pickup_end_at).toISOString(),
      status: finalStatus,
      created_at: now,
      updated_at: now,
    };

    db.food_listings.unshift(newListing);
    saveDb(db);
    res.status(201).json({ listing: enrichListing(db, newListing) });
  });

  app.patch('/api/student/listings/:id', requireAuth(['student']), (req: AuthenticatedRequest, res) => {
    const db = loadDb();
    const listing = db.food_listings.find(
      (l) => l.id === req.params.id && l.seller_id === req.authUser!.id && l.status !== 'removed',
    );
    if (!listing) {
      res.status(404).json({ error: 'Shared food listing not found for your account.' });
      return;
    }

    const body = req.body ?? {};
    const nextSource: ListingSourceType =
      body.listing_source === 'student_donation'
        ? 'student_donation'
        : body.listing_source === 'student_sale'
          ? 'student_sale'
          : getListingSource(listing);

    const campusId = String(body.campus_id ?? listing.campus_id ?? req.authUser!.campus_id ?? '');
    if (campusId && !db.campuses.some((c) => c.id === campusId)) {
      res.status(400).json({ error: 'Please select a valid campus.' });
      return;
    }

    const input = {
      food_name: String(body.food_name ?? listing.food_name).trim(),
      description: String(body.description ?? listing.description).trim(),
      category_id: String(body.category_id ?? listing.category_id),
      original_price:
        body.original_price !== undefined ? Number(body.original_price) : listing.original_price,
      discounted_price:
        nextSource === 'student_donation'
          ? 0
          : body.discounted_price !== undefined
            ? Number(body.discounted_price)
            : listing.discounted_price,
      quantity_available:
        body.quantity_available !== undefined
          ? Number(body.quantity_available)
          : listing.quantity_available,
      pickup_start_at: String(body.pickup_start_at ?? listing.pickup_start_at),
      pickup_end_at: String(body.pickup_end_at ?? listing.pickup_end_at),
      listing_source: nextSource,
      pickup_location: String(body.pickup_location ?? listing.pickup_location ?? '').trim(),
    };

    const validationError = validateListingInput(input);
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }
    if (!db.food_categories.some((c) => c.id === input.category_id && c.is_active)) {
      res.status(400).json({ error: 'Please select an active food category.' });
      return;
    }
    if (body.image_url !== undefined) {
      const nextImg = String(body.image_url).trim();
      if (!isSafeImageUrl(nextImg)) {
        res.status(400).json({ error: 'Invalid or unsafe food image URL.' });
        return;
      }
      listing.image_url = nextImg;
    }

    listing.listing_source = nextSource;
    listing.campus_id = campusId || listing.campus_id;
    listing.pickup_location = input.pickup_location;
    if (body.dietary_notes !== undefined) {
      listing.dietary_notes = String(body.dietary_notes).trim().slice(0, 180);
    }
    listing.food_name = input.food_name;
    listing.description = input.description;
    listing.category_id = input.category_id;
    listing.original_price = Math.round(input.original_price * 100) / 100;
    listing.discounted_price = Math.round(input.discounted_price * 100) / 100;
    listing.quantity_available = input.quantity_available;
    listing.pickup_start_at = new Date(input.pickup_start_at).toISOString();
    listing.pickup_end_at = new Date(input.pickup_end_at).toISOString();
    if (body.status && ['draft', 'published', 'removed'].includes(body.status)) {
      listing.status = body.status;
    }
    if (listing.status === 'published' && listing.quantity_available === 0) {
      listing.status = 'sold_out';
    } else if (
      listing.status === 'sold_out' &&
      listing.quantity_available > 0 &&
      Date.parse(listing.pickup_end_at) > Date.now()
    ) {
      listing.status = 'published';
    }
    listing.updated_at = new Date().toISOString();

    saveDb(db);
    res.json({ listing: enrichListing(db, listing) });
  });

  app.delete('/api/student/listings/:id', requireAuth(['student']), (req: AuthenticatedRequest, res) => {
    const db = loadDb();
    const listing = db.food_listings.find(
      (l) => l.id === req.params.id && l.seller_id === req.authUser!.id,
    );
    if (!listing) {
      res.status(404).json({ error: 'Shared food listing not found.' });
      return;
    }
    listing.status = 'removed';
    listing.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ message: 'Shared food listing removed.' });
  });

  app.patch('/api/student/orders/:id/status', requireAuth(['student']), (req: AuthenticatedRequest, res) => {
    const { next_status } = req.body ?? {};
    const db = loadDb();
    const order = db.orders.find(
      (o) => o.id === req.params.id && o.seller_id === req.authUser!.id,
    );
    if (!order) {
      res.status(404).json({ error: 'Incoming sharing order not found for your account.' });
      return;
    }
    if (next_status === 'picked_up') {
      res.status(400).json({ error: 'Orders can only be marked Picked Up through Pickup Code verification.' });
      return;
    }
    if (!canTransitionOrderStatus(order.order_status, next_status, 'seller')) {
      res.status(409).json({
        error: `Cannot move order from "${order.order_status}" to "${String(next_status)}".`,
      });
      return;
    }

    const now = new Date().toISOString();
    order.order_status = next_status;
    order.updated_at = now;
    if (next_status === 'cancelled') {
      order.active_pickup_code_plain = undefined;
      const items = db.order_items.filter((i) => i.order_id === order.id);
      for (const item of items) {
        const listing = db.food_listings.find((l) => l.id === item.food_listing_id);
        if (listing && listing.status !== 'removed') {
          listing.quantity_available += item.quantity;
          if (listing.status === 'sold_out' && Date.parse(listing.pickup_end_at) > Date.now()) {
            listing.status = 'published';
          }
          listing.updated_at = now;
        }
      }
    }

    saveDb(db);
    res.json({ order: enrichOrder(db, order, false) });
  });

  app.post('/api/student/verify-pickup', requireAuth(['student']), (req: AuthenticatedRequest, res) => {
    const { pickup_code, order_number, method = 'code', confirm = false } = req.body ?? {};
    const db = loadDb();
    expireOverdueRecords(db);

    let rawCode = String(pickup_code ?? '').trim().toUpperCase();
    let targetOrderNumber = String(order_number ?? '').trim().toUpperCase();

    if (rawCode.startsWith('{')) {
      try {
        const qrPayload = JSON.parse(rawCode) as { orderNumber?: string; pickupCode?: string };
        rawCode = String(qrPayload.pickupCode ?? '').trim().toUpperCase();
        targetOrderNumber = String(qrPayload.orderNumber ?? targetOrderNumber).trim().toUpperCase();
      } catch {
        res.status(400).json({ error: 'Unrecognized QR code format.' });
        return;
      }
    }

    if (!rawCode) {
      res.status(400).json({ error: 'Please enter or scan a pickup verification code.' });
      return;
    }

    const codeHash = hashPickupCode(rawCode);
    const matchingOrder = db.orders.find((o) => {
      if (targetOrderNumber && o.order_number.toUpperCase() !== targetOrderNumber) return false;
      return o.pickup_code_hash === codeHash;
    });

    if (!matchingOrder) {
      res.status(404).json({ error: 'No matching order found for that pickup code.' });
      return;
    }

    if (matchingOrder.seller_id !== req.authUser!.id) {
      res.status(403).json({ error: 'This pickup code does not belong to your shared food listings.' });
      return;
    }

    if (matchingOrder.order_status === 'picked_up') {
      res.status(409).json({ error: 'Duplicate collection blocked: this food handover is already completed.' });
      return;
    }

    if (matchingOrder.order_status === 'cancelled' || matchingOrder.order_status === 'expired') {
      res.status(409).json({
        error: `This order is ${matchingOrder.order_status} and can no longer be collected.`,
      });
      return;
    }

    if (!confirm) {
      res.json({
        verifiedPreview: true,
        order: enrichOrder(db, matchingOrder, false),
      });
      return;
    }

    const now = new Date().toISOString();
    matchingOrder.order_status = 'picked_up';
    matchingOrder.payment_status = 'paid';
    matchingOrder.active_pickup_code_plain = undefined;
    matchingOrder.updated_at = now;

    db.pickup_verifications.push({
      id: crypto.randomUUID(),
      order_id: matchingOrder.id,
      verified_by: req.authUser!.id,
      verification_method: method === 'qr' ? 'qr' : 'code',
      verified_at: now,
    });

    saveDb(db);
    res.json({
      verified: true,
      order: enrichOrder(db, matchingOrder, false),
    });
  });

  // ---------- VENDOR ROUTES ----------

  app.get('/api/vendor/dashboard', requireAuth(['vendor']), (req: AuthenticatedRequest, res) => {
    const db = loadDb();
    expireOverdueRecords(db);
    const vendor = db.vendors.find((v) => v.owner_id === req.authUser!.id);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor profile not found.' });
      return;
    }

    const listings = db.food_listings
      .filter((l) => l.vendor_id === vendor.id && l.status !== 'removed')
      .map((l) => enrichListing(db, l))
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

    const orders = db.orders
      .filter((o) => o.vendor_id === vendor.id)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .map((o) => enrichOrder(db, o, false));

    const impact = calculateEnvironmentalImpact(orders, db.system_settings);
    const totalSales = Math.round(
      orders
        .filter((o) => o.order_status === 'picked_up')
        .reduce((sum, o) => sum + o.total_amount, 0) * 100,
    ) / 100;

    res.json({
      vendor,
      listings,
      orders,
      categories: db.food_categories.filter((c) => c.is_active),
      campuses: db.campuses,
      campusLocations: UTHM_CAMPUS_LOCATIONS,
      stats: {
        activeListings: listings.filter((l) => l.effective_status === 'published').length,
        soldOutListings: listings.filter((l) => l.effective_status === 'sold_out').length,
        totalOrders: orders.length,
        pendingOrders: orders.filter((o) => o.order_status === 'pending' || o.order_status === 'confirmed').length,
        readyOrders: orders.filter((o) => o.order_status === 'ready_for_pickup').length,
        completedPickups: impact.completedPickupsCount,
        mealsRescued: impact.totalMealsRescued,
        totalSales,
        availableUnits: listings
          .filter((l) => l.effective_status === 'published')
          .reduce((sum, l) => sum + l.quantity_available, 0),
      },
      impact,
      settings: db.system_settings,
    });
  });

  app.post('/api/vendor/listings', requireAuth(['vendor']), (req: AuthenticatedRequest, res) => {
    const db = loadDb();
    const vendor = db.vendors.find((v) => v.owner_id === req.authUser!.id);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor profile not found.' });
      return;
    }
    if (vendor.approval_status !== 'approved') {
      res.status(403).json({ error: 'Your vendor account must be approved by an administrator before publishing food.' });
      return;
    }

    const body = req.body ?? {};
    const input = {
      food_name: String(body.food_name ?? '').trim(),
      description: String(body.description ?? '').trim(),
      category_id: String(body.category_id ?? ''),
      original_price: Number(body.original_price),
      discounted_price: Number(body.discounted_price),
      quantity_available: Number(body.quantity_available),
      pickup_start_at: String(body.pickup_start_at ?? ''),
      pickup_end_at: String(body.pickup_end_at ?? ''),
    };

    const validationError = validateListingInput(input);
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    const category = db.food_categories.find((c) => c.id === input.category_id && c.is_active);
    if (!category) {
      res.status(400).json({ error: 'Please select an active food category.' });
      return;
    }

    const rawImg = String(body.image_url ?? '/src/assets/images/hero_campus_cafeteria_1795588201868.jpg').trim();
    if (!isSafeImageUrl(rawImg)) {
      res.status(400).json({ error: 'Invalid or unsafe food image URL.' });
      return;
    }

    const requestedStatus: ListingStatus = body.status === 'draft' ? 'draft' : 'published';
    const finalStatus: ListingStatus =
      input.quantity_available === 0 && requestedStatus === 'published' ? 'sold_out' : requestedStatus;
    const now = new Date().toISOString();
    const newListing = {
      id: crypto.randomUUID(),
      vendor_id: vendor.id,
      category_id: input.category_id,
      food_name: input.food_name,
      description: input.description,
      image_url: rawImg,
      original_price: Math.round(input.original_price * 100) / 100,
      discounted_price: Math.round(input.discounted_price * 100) / 100,
      quantity_available: input.quantity_available,
      pickup_start_at: new Date(input.pickup_start_at).toISOString(),
      pickup_end_at: new Date(input.pickup_end_at).toISOString(),
      status: finalStatus,
      created_at: now,
      updated_at: now,
    };

    db.food_listings.unshift(newListing);
    saveDb(db);
    res.status(201).json({ listing: enrichListing(db, newListing) });
  });

  app.patch('/api/vendor/listings/:id', requireAuth(['vendor']), (req: AuthenticatedRequest, res) => {
    const db = loadDb();
    const vendor = db.vendors.find((v) => v.owner_id === req.authUser!.id);
    const listing = db.food_listings.find((l) => l.id === req.params.id && l.vendor_id === vendor?.id);
    if (!vendor || !listing) {
      res.status(404).json({ error: 'Food listing not found for your vendor account.' });
      return;
    }
    if (vendor.approval_status !== 'approved') {
      res.status(403).json({ error: 'Your vendor account must be approved by an administrator before managing food listings.' });
      return;
    }

    const body = req.body ?? {};
    const input = {
      food_name: String(body.food_name ?? listing.food_name).trim(),
      description: String(body.description ?? listing.description).trim(),
      category_id: String(body.category_id ?? listing.category_id),
      original_price: body.original_price !== undefined ? Number(body.original_price) : listing.original_price,
      discounted_price: body.discounted_price !== undefined ? Number(body.discounted_price) : listing.discounted_price,
      quantity_available: body.quantity_available !== undefined ? Number(body.quantity_available) : listing.quantity_available,
      pickup_start_at: String(body.pickup_start_at ?? listing.pickup_start_at),
      pickup_end_at: String(body.pickup_end_at ?? listing.pickup_end_at),
    };

    const validationError = validateListingInput(input);
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }
    if (!db.food_categories.some((c) => c.id === input.category_id && c.is_active)) {
      res.status(400).json({ error: 'Please select an active food category.' });
      return;
    }
    if (body.image_url !== undefined) {
      const nextImg = String(body.image_url).trim();
      if (!isSafeImageUrl(nextImg)) {
        res.status(400).json({ error: 'Invalid or unsafe food image URL.' });
        return;
      }
      listing.image_url = nextImg;
    }

    listing.food_name = input.food_name;
    listing.description = input.description;
    listing.category_id = input.category_id;
    listing.original_price = Math.round(input.original_price * 100) / 100;
    listing.discounted_price = Math.round(input.discounted_price * 100) / 100;
    listing.quantity_available = input.quantity_available;
    listing.pickup_start_at = new Date(input.pickup_start_at).toISOString();
    listing.pickup_end_at = new Date(input.pickup_end_at).toISOString();
    if (body.status && ['draft', 'published', 'removed'].includes(body.status)) {
      listing.status = body.status;
    }
    if (listing.status === 'published' && listing.quantity_available === 0) {
      listing.status = 'sold_out';
    } else if (listing.status === 'sold_out' && listing.quantity_available > 0 && Date.parse(listing.pickup_end_at) > Date.now()) {
      listing.status = 'published';
    }
    listing.updated_at = new Date().toISOString();

    saveDb(db);
    res.json({ listing: enrichListing(db, listing) });
  });

  app.delete('/api/vendor/listings/:id', requireAuth(['vendor']), (req: AuthenticatedRequest, res) => {
    const db = loadDb();
    const vendor = db.vendors.find((v) => v.owner_id === req.authUser!.id);
    const listing = db.food_listings.find((l) => l.id === req.params.id && l.vendor_id === vendor?.id);
    if (!vendor || !listing) {
      res.status(404).json({ error: 'Food listing not found.' });
      return;
    }
    listing.status = 'removed';
    listing.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ message: 'Food listing removed.' });
  });

  app.patch('/api/vendor/profile', requireAuth(['vendor']), (req: AuthenticatedRequest, res) => {
    const db = loadDb();
    const vendor = db.vendors.find((v) => v.owner_id === req.authUser!.id);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor profile not found.' });
      return;
    }
    const { business_name, description, location, contact_phone, campus_id } = req.body ?? {};
    if (!business_name?.trim() || String(business_name).trim().length < 2) {
      res.status(400).json({ error: 'Business name must be at least 2 characters.' });
      return;
    }
    if (!location?.trim() || String(location).trim().length < 3) {
      res.status(400).json({ error: 'Location must be at least 3 characters.' });
      return;
    }
    if (campus_id && !db.campuses.some((c) => c.id === String(campus_id))) {
      res.status(400).json({ error: 'Selected campus is invalid.' });
      return;
    }
    const phoneErr = validatePhoneNumber(String(contact_phone ?? ''));
    if (phoneErr) {
      res.status(400).json({ error: phoneErr });
      return;
    }
    vendor.business_name = String(business_name).trim();
    vendor.description = String(description ?? '').trim();
    vendor.location = String(location).trim();
    vendor.contact_phone = String(contact_phone).trim();
    if (campus_id) {
      vendor.campus_id = String(campus_id);
      req.authUser!.campus_id = String(campus_id);
      req.authUser!.updated_at = new Date().toISOString();
    }
    vendor.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ vendor });
  });

  app.patch('/api/vendor/orders/:id/status', requireAuth(['vendor']), (req: AuthenticatedRequest, res) => {
    const { next_status } = req.body ?? {};
    const db = loadDb();
    const vendor = db.vendors.find((v) => v.owner_id === req.authUser!.id);
    const order = db.orders.find((o) => o.id === req.params.id && o.vendor_id === vendor?.id);
    if (!vendor || !order) {
      res.status(404).json({ error: 'Order not found for your vendor account.' });
      return;
    }
    if (next_status === 'picked_up') {
      res.status(400).json({ error: 'Orders can only be marked Picked Up through Pickup Code verification.' });
      return;
    }
    if (!canTransitionOrderStatus(order.order_status, next_status, 'vendor')) {
      res.status(409).json({
        error: `Cannot move order from "${order.order_status}" to "${String(next_status)}".`,
      });
      return;
    }

    const now = new Date().toISOString();
    order.order_status = next_status;
    order.updated_at = now;
    if (next_status === 'cancelled') {
      order.active_pickup_code_plain = undefined;
      const items = db.order_items.filter((i) => i.order_id === order.id);
      for (const item of items) {
        const listing = db.food_listings.find((l) => l.id === item.food_listing_id);
        if (listing && listing.status !== 'removed') {
          listing.quantity_available += item.quantity;
          if (listing.status === 'sold_out' && Date.parse(listing.pickup_end_at) > Date.now()) {
            listing.status = 'published';
          }
          listing.updated_at = now;
        }
      }
    }

    saveDb(db);
    res.json({ order: enrichOrder(db, order, false) });
  });

  // Lookup or verify pickup code (two-step: preview order details, then confirm collection)
  app.post('/api/vendor/verify-pickup', requireAuth(['vendor']), (req: AuthenticatedRequest, res) => {
    const { pickup_code, order_number, method = 'code', confirm = false } = req.body ?? {};
    const db = loadDb();
    expireOverdueRecords(db);

    const vendor = db.vendors.find((v) => v.owner_id === req.authUser!.id);
    if (!vendor || vendor.approval_status !== 'approved') {
      res.status(403).json({ error: 'Approved vendor account required.' });
      return;
    }

    let rawCode = String(pickup_code ?? '').trim().toUpperCase();
    let targetOrderNumber = String(order_number ?? '').trim().toUpperCase();

    // Support scanning QR JSON payload: {"orderNumber":"...","pickupCode":"..."}
    if (rawCode.startsWith('{')) {
      try {
        const qrPayload = JSON.parse(rawCode) as { orderNumber?: string; pickupCode?: string };
        rawCode = String(qrPayload.pickupCode ?? '').trim().toUpperCase();
        targetOrderNumber = String(qrPayload.orderNumber ?? targetOrderNumber).trim().toUpperCase();
      } catch {
        res.status(400).json({ error: 'Unrecognized QR code format.' });
        return;
      }
    }

    if (!rawCode) {
      res.status(400).json({ error: 'Please enter or scan a pickup verification code.' });
      return;
    }

    const codeHash = hashPickupCode(rawCode);
    const matchingOrder = db.orders.find((o) => {
      if (targetOrderNumber && o.order_number.toUpperCase() !== targetOrderNumber) return false;
      return o.pickup_code_hash === codeHash;
    });

    if (!matchingOrder) {
      res.status(404).json({ error: 'No matching order found for that pickup code.' });
      return;
    }

    if (matchingOrder.vendor_id !== vendor.id) {
      res.status(403).json({ error: 'This pickup code belongs to a different campus vendor.' });
      return;
    }

    if (matchingOrder.order_status === 'picked_up') {
      res.status(409).json({ error: 'Duplicate collection blocked: this order has already been collected.' });
      return;
    }

    if (matchingOrder.order_status === 'cancelled' || matchingOrder.order_status === 'expired') {
      res.status(409).json({
        error: `This order is ${matchingOrder.order_status} and can no longer be collected.`,
      });
      return;
    }

    if (!confirm) {
      res.json({
        verifiedPreview: true,
        order: enrichOrder(db, matchingOrder, false),
      });
      return;
    }

    const now = new Date().toISOString();
    matchingOrder.order_status = 'picked_up';
    matchingOrder.payment_status = 'paid';
    matchingOrder.active_pickup_code_plain = undefined;
    matchingOrder.updated_at = now;

    db.pickup_verifications.push({
      id: crypto.randomUUID(),
      order_id: matchingOrder.id,
      verified_by: req.authUser!.id,
      verification_method: method === 'qr' ? 'qr' : 'code',
      verified_at: now,
    });

    saveDb(db);
    res.json({
      verified: true,
      order: enrichOrder(db, matchingOrder, false),
    });
  });

  // ---------- ADMINISTRATOR ROUTES ----------

  app.get('/api/admin/dashboard', requireAuth(['admin']), (_req, res) => {
    const db = loadDb();
    expireOverdueRecords(db);

    const students = db.profiles.filter((p) => p.role === 'student').map(sanitizeProfile);
    const vendors = db.vendors.map((v) => ({
      ...v,
      owner_name: db.profiles.find((p) => p.id === v.owner_id)?.full_name ?? '',
      owner_email: db.profiles.find((p) => p.id === v.owner_id)?.email ?? '',
      owner_status: db.profiles.find((p) => p.id === v.owner_id)?.account_status ?? 'pending',
    }));
    const listings = db.food_listings
      .filter((l) => l.status !== 'removed')
      .map((l) => enrichListing(db, l))
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    const orders = db.orders
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .map((o) => enrichOrder(db, o, false));

    const impact = calculateEnvironmentalImpact(orders, db.system_settings);
    const totalRevenue = Math.round(
      orders
        .filter((o) => o.order_status === 'picked_up')
        .reduce((sum, o) => sum + o.total_amount, 0) * 100,
    ) / 100;

    res.json({
      students,
      vendors,
      categories: db.food_categories,
      campuses: db.campuses,
      listings,
      orders,
      impact,
      settings: db.system_settings,
      stats: {
        totalStudents: students.length,
        totalVendors: vendors.length,
        pendingVendorApprovals: vendors.filter((v) => v.approval_status === 'pending').length,
        totalListings: listings.length,
        activeListings: listings.filter((l) => l.effective_status === 'published').length,
        totalOrders: orders.length,
        completedPickups: impact.completedPickupsCount,
        totalMealsRescued: impact.totalMealsRescued,
        estimatedFoodSavedKg: impact.estimatedFoodSavedKg,
        totalRevenue,
      },
    });
  });

  app.patch('/api/admin/vendors/:id/approval', requireAuth(['admin']), (req, res) => {
    const { approval_status } = req.body ?? {};
    if (!['approved', 'rejected', 'pending'].includes(approval_status)) {
      res.status(400).json({ error: 'Invalid approval status.' });
      return;
    }
    const db = loadDb();
    const vendor = db.vendors.find((v) => v.id === req.params.id);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor not found.' });
      return;
    }
    vendor.approval_status = approval_status;
    vendor.updated_at = new Date().toISOString();

    const owner = db.profiles.find((p) => p.id === vendor.owner_id);
    if (owner) {
      owner.account_status = approval_status === 'approved' ? 'active' : approval_status === 'rejected' ? 'suspended' : 'pending';
      owner.updated_at = new Date().toISOString();
    }
    saveDb(db);
    res.json({ vendor });
  });

  app.patch('/api/admin/users/:id/status', requireAuth(['admin']), (req: AuthenticatedRequest, res) => {
    const { account_status } = req.body ?? {};
    if (!['active', 'suspended', 'pending'].includes(account_status)) {
      res.status(400).json({ error: 'Invalid account status.' });
      return;
    }
    if (req.params.id === req.authUser!.id) {
      res.status(400).json({ error: 'You cannot suspend your own administrator account.' });
      return;
    }
    const db = loadDb();
    const user = db.profiles.find((p) => p.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    user.account_status = account_status;
    user.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ user: sanitizeProfile(user) });
  });

  app.post('/api/admin/categories', requireAuth(['admin']), (req, res) => {
    const { category_name, description } = req.body ?? {};
    if (!category_name?.trim()) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const db = loadDb();
    if (db.food_categories.some((c) => c.category_name.toLowerCase() === String(category_name).trim().toLowerCase())) {
      res.status(409).json({ error: 'A category with that name already exists.' });
      return;
    }
    const category = {
      id: crypto.randomUUID(),
      category_name: String(category_name).trim(),
      description: String(description ?? '').trim(),
      is_active: true,
      created_at: new Date().toISOString(),
    };
    db.food_categories.push(category);
    saveDb(db);
    res.status(201).json({ category });
  });

  app.patch('/api/admin/categories/:id', requireAuth(['admin']), (req, res) => {
    const db = loadDb();
    const category = db.food_categories.find((c) => c.id === req.params.id);
    if (!category) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    const { category_name, description, is_active } = req.body ?? {};
    if (category_name !== undefined && String(category_name).trim()) {
      category.category_name = String(category_name).trim();
    }
    if (description !== undefined) {
      category.description = String(description).trim();
    }
    if (typeof is_active === 'boolean') {
      category.is_active = is_active;
    }
    saveDb(db);
    res.json({ category });
  });

  app.delete('/api/admin/listings/:id', requireAuth(['admin']), (req, res) => {
    const db = loadDb();
    const listing = db.food_listings.find((l) => l.id === req.params.id);
    if (!listing) {
      res.status(404).json({ error: 'Food listing not found.' });
      return;
    }
    listing.status = 'removed';
    listing.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ message: 'Food listing removed by administrator.' });
  });

  app.patch('/api/admin/settings', requireAuth(['admin']), (req, res) => {
    const { estimated_kg_per_meal, estimated_co2_per_kg, platform_contact_email } = req.body ?? {};
    const kg = Number(estimated_kg_per_meal);
    const co2 = Number(estimated_co2_per_kg);
    if (!Number.isFinite(kg) || kg <= 0 || kg > 5) {
      res.status(400).json({ error: 'Estimated kg per meal must be between 0.05 and 5.0 kg.' });
      return;
    }
    if (!Number.isFinite(co2) || co2 <= 0 || co2 > 20) {
      res.status(400).json({ error: 'Estimated CO2 factor must be between 0.1 and 20.0 kg/kg.' });
      return;
    }
    const db = loadDb();
    db.system_settings = {
      estimated_kg_per_meal: Math.round(kg * 1000) / 1000,
      estimated_co2_per_kg: Math.round(co2 * 1000) / 1000,
      platform_contact_email: String(platform_contact_email ?? db.system_settings.platform_contact_email).trim(),
      updated_at: new Date().toISOString(),
    };
    saveDb(db);
    res.json({ settings: db.system_settings });
  });

  // ---------- VITE / STATIC ASSET SERVING ----------

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`RePlate Campus server listening on http://localhost:${PORT}`);
  });
}

startServer();
