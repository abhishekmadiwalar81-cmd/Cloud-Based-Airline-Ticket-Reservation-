import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateBookingReference,
  hashPassword,
  sanitizeUser,
  sha256Hex,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from '../src/server/security.ts';
import {
  calculateBookingTotals,
  calculateCancellationOutcome,
  isHoldExpired,
} from '../src/server/domain.ts';
import { getPaymentAdapter } from '../src/server/adapters.ts';
import { buildSeatSpecs } from '../src/server/seat-generator.ts';

test('auth: scrypt password hashing and verification rejects wrong passwords', () => {
  const hash = hashPassword('StrongFlightPass!99');
  assert.ok(hash.includes(':'));
  assert.equal(verifyPassword('StrongFlightPass!99', hash), true);
  assert.equal(verifyPassword('WrongPassword!99', hash), false);
  assert.equal(verifyPassword('anything', null), false);
});

test('auth: HMAC session token round-trip and expiration enforcement', () => {
  const token = signSessionToken({ uid: 'u-123', email: 'pax@example.com', role: 'traveler' }, 60);
  const decoded = verifySessionToken(token);
  assert.ok(decoded);
  assert.equal(decoded.uid, 'u-123');
  assert.equal(decoded.role, 'traveler');

  // Expired token must fail verification
  const expired = signSessionToken({ uid: 'u-123', email: 'pax@example.com', role: 'traveler' }, -10);
  assert.equal(verifySessionToken(expired), null);

  // Tampered token must fail verification
  assert.equal(verifySessionToken(token + 'x'), null);
});

test('auth: sanitizeUser strips password hashes and reset secrets', () => {
  const safe = sanitizeUser({
    id: 1,
    email: 'a@b.com',
    passwordHash: 'secret',
    passwordResetTokenHash: 'reset-secret',
    passwordResetExpiresAt: new Date(),
  });
  assert.equal('passwordHash' in safe, false);
  assert.equal('passwordResetTokenHash' in safe, false);
  assert.equal(safe.email, 'a@b.com');
  assert.equal(sha256Hex('abc').length, 64);
});

test('booking: reference format and server-side total calculation', () => {
  const ref = generateBookingReference();
  assert.match(ref, /^[A-Z2-9]{6}$/);

  const totals = calculateBookingTotals(50000, [2500, 6500]);
  assert.equal(totals.passengerCount, 2);
  assert.equal(totals.baseAmountCents, 100000);
  assert.equal(totals.seatAmountCents, 9000);
  assert.equal(totals.taxAmountCents, 13080);
  assert.equal(totals.totalAmountCents, 122080);
});

test('seat holds: expiration boundary check and seat map generation', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  assert.equal(isHoldExpired('2026-12-24T11:59:59Z', now), true);
  assert.equal(isHoldExpired('2026-12-24T12:00:00Z', now), true);
  assert.equal(isHoldExpired('2026-12-24T12:05:00Z', now), false);

  const specs = buildSeatSpecs(
    2,
    4,
    {
      businessCols: ['A', 'C', 'D', 'F'],
      economyCols: ['A', 'B', 'C', 'D', 'E', 'F'],
      exitRows: [4],
      extraLegroomRows: [3],
      restrictedSeats: ['1F'],
      extraLegroomPriceCents: 6500,
      windowAislePriceCents: 2500,
      businessSeatPriceCents: 0,
    },
    new Set(['3A']),
  );

  assert.equal(specs.length, 2 * 4 + 4 * 6);
  assert.equal(specs.find((s) => s.seatNumber === '1F')?.status, 'restricted');
  assert.equal(specs.find((s) => s.seatNumber === '3A')?.status, 'occupied');
  assert.equal(specs.find((s) => s.seatNumber === '4B')?.seatType, 'exit_row');
  assert.equal(specs.find((s) => s.seatNumber === '4B')?.priceCents, 7500);
});

test('payments: sandbox mock adapter is deterministic on idempotencyKey and handles decline', async () => {
  const adapter = getPaymentAdapter();
  const res1 = await adapter.charge({
    amountCents: 84000,
    currency: 'USD',
    idempotencyKey: 'idem-test-001',
    bookingReference: 'MA1234',
    cardBrand: 'Visa',
    cardLast4: '4242',
    simulateOutcome: 'succeed',
  });
  const res2 = await adapter.charge({
    amountCents: 84000,
    currency: 'USD',
    idempotencyKey: 'idem-test-001',
    bookingReference: 'MA1234',
    cardBrand: 'Visa',
    cardLast4: '4242',
    simulateOutcome: 'succeed',
  });
  assert.equal(res1.status, 'succeeded');
  assert.equal(res1.providerPaymentId, res2.providerPaymentId);
  assert.equal(res1.mode, 'sandbox');

  const declined = await adapter.charge({
    amountCents: 84000,
    currency: 'USD',
    idempotencyKey: 'idem-test-decline',
    bookingReference: 'MA5678',
    cardBrand: 'Visa',
    cardLast4: '0002',
    simulateOutcome: 'fail',
  });
  assert.equal(declined.status, 'failed');
  assert.ok(declined.failureReason);

  const refund = await adapter.refund(res1.providerPaymentId, 42000);
  assert.equal(refund.status, 'refunded');
  assert.match(refund.refundReference, /^mock_re_/);
});

test('cancellations: fare rules enforce refund, credit, and departure cutoffs', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  const futureFar = new Date('2026-12-28T12:00:00Z');
  const futureSoon = new Date('2026-12-24T15:00:00Z');
  const past = new Date('2026-12-23T12:00:00Z');

  // Flex 100% refundable far out
  const flex = calculateCancellationOutcome(100000, 100, 0, futureFar, now);
  assert.equal(flex.eligible, true);
  assert.equal(flex.refundAmountCents, 100000);
  assert.equal(flex.feeCents, 0);

  // Classic 50% refundable far out
  const classic = calculateCancellationOutcome(100000, 50, 7500, futureFar, now);
  assert.equal(classic.refundAmountCents, 50000);
  assert.equal(classic.feeCents, 50000);

  // Non-refundable >24h issues credit minus change fee
  const light = calculateCancellationOutcome(100000, 0, 15000, futureFar, now);
  assert.equal(light.outcome, 'credit_issued');
  assert.equal(light.creditAmountCents, 85000);
  assert.equal(light.refundAmountCents, 0);

  // Flex within 6 hours capped at 50%
  const lateFlex = calculateCancellationOutcome(100000, 100, 0, futureSoon, now);
  assert.equal(lateFlex.refundAmountCents, 50000);

  // Departed flight rejected
  const departed = calculateCancellationOutcome(100000, 100, 0, past, now);
  assert.equal(departed.eligible, false);
  assert.equal(departed.outcome, 'rejected');
});
