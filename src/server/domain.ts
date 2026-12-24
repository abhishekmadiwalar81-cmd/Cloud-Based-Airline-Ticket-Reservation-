export function calculateBookingTotals(farePriceCents: number, seatPricesCents: number[]) {
  const passengerCount = Math.max(1, seatPricesCents.length);
  const baseAmountCents = farePriceCents * passengerCount;
  const seatAmountCents = seatPricesCents.reduce((sum, p) => sum + p, 0);
  // 12% government taxes & airport passenger facility fees
  const taxAmountCents = Math.round((baseAmountCents + seatAmountCents) * 0.12);
  const totalAmountCents = baseAmountCents + seatAmountCents + taxAmountCents;
  return {
    passengerCount,
    baseAmountCents,
    seatAmountCents,
    taxAmountCents,
    totalAmountCents,
  };
}

export function calculateCancellationOutcome(
  totalAmountCents: number,
  refundPercent: number,
  changeFeeCents: number,
  departureTime: Date,
  now: Date = new Date(),
) {
  const hoursUntilDeparture = (departureTime.getTime() - now.getTime()) / (1000 * 60 * 60);

  if (hoursUntilDeparture <= 0) {
    return {
      eligible: false,
      reason: 'Flight has already departed; self-service cancellation is unavailable.',
      feeCents: totalAmountCents,
      refundAmountCents: 0,
      creditAmountCents: 0,
      outcome: 'rejected' as const,
    };
  }

  // Within 24 hours of departure, non-refundable tiers forfeit remaining value
  if (refundPercent <= 0) {
    const creditCents = hoursUntilDeparture >= 24 ? Math.max(0, totalAmountCents - changeFeeCents) : 0;
    return {
      eligible: true,
      reason:
        hoursUntilDeparture >= 24
          ? 'Non-refundable fare: airline travel credit issued minus change fee.'
          : 'Non-refundable fare cancelled within 24 hours of departure.',
      feeCents: Math.max(0, totalAmountCents - creditCents),
      refundAmountCents: 0,
      creditAmountCents: creditCents,
      outcome: creditCents > 0 ? ('credit_issued' as const) : ('processed' as const),
    };
  }

  const effectiveRefundPercent = hoursUntilDeparture < 6 ? Math.min(refundPercent, 50) : refundPercent;
  const grossRefund = Math.round((totalAmountCents * effectiveRefundPercent) / 100);
  const feeCents = Math.max(0, totalAmountCents - grossRefund);
  return {
    eligible: true,
    reason:
      hoursUntilDeparture < 6
        ? `Cancelled within 6 hours of departure (${effectiveRefundPercent}% refundable per fare rules).`
        : `Cancelled under ${effectiveRefundPercent}% refundable fare rules.`,
    feeCents,
    refundAmountCents: grossRefund,
    creditAmountCents: 0,
    outcome: 'processed' as const,
  };
}

export function isHoldExpired(expiresAt: Date | string, now: Date = new Date()): boolean {
  const ts = typeof expiresAt === 'string' ? new Date(expiresAt) : expiresAt;
  return ts.getTime() <= now.getTime();
}

export function getSeatHoldMinutes(): number {
  const parsed = Number(process.env['SEAT_HOLD_MINUTES'] || 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 60) return 10;
  return Math.floor(parsed);
}

export function formatCurrency(cents: number, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}
