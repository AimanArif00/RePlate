import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCartTotals,
  calculateDiscountPercent,
  calculateEnvironmentalImpact,
  canAddToCart,
  canTransitionOrderStatus,
  getEffectiveListingStatus,
  isSafeImageUrl,
  validateEmailFormat,
  validateListingInput,
  validatePhoneNumber,
  validateStrongPassword,
} from './replateRules';

test('calculateDiscountPercent computes accurate percentage and guards invalid inputs', () => {
  assert.equal(calculateDiscountPercent(10, 5), 50);
  assert.equal(calculateDiscountPercent(15, 8), 47);
  assert.equal(calculateDiscountPercent(6, 3), 50);
  assert.equal(calculateDiscountPercent(0, 0), 0);
  assert.equal(calculateDiscountPercent(10, 12), 0);
  assert.equal(calculateDiscountPercent(10, -2), 0);
});

test('validateEmailFormat validates university email syntax', () => {
  assert.equal(validateEmailFormat('student@campus.edu.my'), null);
  assert.ok(validateEmailFormat(''));
  assert.ok(validateEmailFormat('not-an-email'));
  assert.ok(validateEmailFormat('student@localhost'));
});

test('validatePhoneNumber enforces 9-15 numeric digits and safe characters', () => {
  assert.equal(validatePhoneNumber('012-3456789'), null);
  assert.equal(validatePhoneNumber('+60 12 345 6789'), null);
  assert.ok(validatePhoneNumber('12345'));
  assert.ok(validatePhoneNumber('abc-123-4567'));
  assert.ok(validatePhoneNumber(''));
});

test('validateStrongPassword requires 8+ chars with both letters and numbers', () => {
  assert.equal(validateStrongPassword('RePlate2026!'), null);
  assert.ok(validateStrongPassword('short1'));
  assert.ok(validateStrongPassword('12345678'));
  assert.ok(validateStrongPassword('abcdefgh'));
});

test('isSafeImageUrl allows safe asset/upload/https paths and blocks XSS schemes', () => {
  assert.equal(isSafeImageUrl('/src/assets/images/food_nasi_lemak_1795588200390.jpg'), true);
  assert.equal(isSafeImageUrl('/uploads/sample-1234.jpg'), true);
  assert.equal(isSafeImageUrl('https://cdn.example.edu.my/food.webp'), true);
  assert.equal(isSafeImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeImageUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeImageUrl('/uploads/../etc/passwd'), false);
});

test('validateListingInput rejects negative prices, discounted >= original, and invalid windows', () => {
  const valid = {
    food_name: 'Nasi Lemak Special',
    description: 'Fragrant coconut rice with sambal and egg',
    category_id: 'cat-1',
    original_price: 8,
    discounted_price: 4,
    quantity_available: 5,
    pickup_start_at: '2026-11-25T16:00:00.000Z',
    pickup_end_at: '2026-11-25T19:00:00.000Z',
  };
  assert.equal(validateListingInput(valid), null);
  assert.ok(validateListingInput({ ...valid, discounted_price: 8 }));
  assert.ok(validateListingInput({ ...valid, discounted_price: -1 }));
  assert.ok(validateListingInput({ ...valid, original_price: 0 }));
  assert.ok(validateListingInput({ ...valid, quantity_available: -2 }));
  assert.ok(validateListingInput({ ...valid, quantity_available: 1.5 }));
  assert.ok(
    validateListingInput({
      ...valid,
      pickup_end_at: '2026-11-25T15:00:00.000Z',
    }),
  );
});

test('getEffectiveListingStatus transitions expired and sold_out automatically', () => {
  const future = '2026-11-25T20:00:00.000Z';
  const past = '2026-11-25T10:00:00.000Z';
  const now = Date.parse('2026-11-25T15:00:00.000Z');

  assert.equal(
    getEffectiveListingStatus({ status: 'published', quantity_available: 3, pickup_end_at: future }, now),
    'published',
  );
  assert.equal(
    getEffectiveListingStatus({ status: 'published', quantity_available: 0, pickup_end_at: future }, now),
    'sold_out',
  );
  assert.equal(
    getEffectiveListingStatus({ status: 'published', quantity_available: 4, pickup_end_at: past }, now),
    'expired',
  );
  assert.equal(
    getEffectiveListingStatus({ status: 'draft', quantity_available: 0, pickup_end_at: past }, now),
    'draft',
  );
});

test('canAddToCart enforces stock limits and pickup deadlines', () => {
  const now = Date.parse('2026-11-25T15:00:00.000Z');
  const listing = {
    status: 'published' as const,
    quantity_available: 3,
    pickup_end_at: '2026-11-25T20:00:00.000Z',
  };
  assert.equal(canAddToCart(listing, 1, 2, now).ok, true);
  assert.equal(canAddToCart(listing, 2, 2, now).ok, false);
  assert.equal(canAddToCart({ ...listing, quantity_available: 0 }, 0, 1, now).ok, false);
  assert.equal(canAddToCart({ ...listing, pickup_end_at: '2026-11-25T12:00:00.000Z' }, 0, 1, now).ok, false);
  assert.equal(canAddToCart(listing, 0, 0, now).ok, false);
});

test('calculateCartTotals computes subtotal and savings accurately', () => {
  const totals = calculateCartTotals(
    [
      { listingId: 'l1', quantity: 2 },
      { listingId: 'l2', quantity: 1 },
    ],
    {
      l1: { id: 'l1', original_price: 8, discounted_price: 4 },
      l2: { id: 'l2', original_price: 15, discounted_price: 8 },
    },
  );
  assert.equal(totals.subtotal, 16);
  assert.equal(totals.originalTotal, 31);
  assert.equal(totals.savings, 15);
  assert.equal(totals.totalQuantity, 3);
});

test('canTransitionOrderStatus prevents duplicate pickup and unauthorized transitions', () => {
  assert.equal(canTransitionOrderStatus('pending', 'confirmed', 'vendor'), true);
  assert.equal(canTransitionOrderStatus('pending', 'cancelled', 'student'), true);
  assert.equal(canTransitionOrderStatus('ready_for_pickup', 'cancelled', 'student'), false);
  assert.equal(canTransitionOrderStatus('picked_up', 'picked_up', 'vendor'), false);
  assert.equal(canTransitionOrderStatus('picked_up', 'cancelled', 'vendor'), false);
  assert.equal(canTransitionOrderStatus('cancelled', 'confirmed', 'vendor'), false);
});

test('calculateEnvironmentalImpact counts only completed picked_up orders with configurable weights', () => {
  const impact = calculateEnvironmentalImpact(
    [
      { order_status: 'picked_up', items: [{ quantity: 2 }, { quantity: 1 }] },
      { order_status: 'pending', items: [{ quantity: 5 }] },
      { order_status: 'cancelled', items: [{ quantity: 3 }] },
    ],
    { estimated_kg_per_meal: 0.5, estimated_co2_per_kg: 2.5 },
  );
  assert.equal(impact.completedPickupsCount, 1);
  assert.equal(impact.totalMealsRescued, 3);
  assert.equal(impact.estimatedFoodSavedKg, 1.5);
  assert.equal(impact.estimatedCo2AvoidedKg, 3.75);
});
