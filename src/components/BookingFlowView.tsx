import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  AlertCircle,
  Printer,
  Download,
  Lock,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  formatDateLong,
  formatDateShort,
  formatDuration,
  formatMoney,
  formatTime,
  type BookingRecord,
  type Fare,
  type FlightSummary,
  type PassengerItem,
  type SeatItem,
  type SeatMapResponse,
} from '../types.ts';

interface BookingFlowViewProps {
  flight: FlightSummary;
  initialPassengers: number;
  onBackToResults: () => void;
  onGoToTrips: () => void;
}

type BookingStep = 'fare' | 'seats' | 'passengers' | 'payment' | 'confirmed';

export function BookingFlowView({
  flight: initialFlight,
  initialPassengers,
  onBackToResults,
  onGoToTrips,
}: BookingFlowViewProps) {
  const { user, openAuthModal } = useAuth();
  const [step, setStep] = useState<BookingStep>('fare');
  const [flight, setFlight] = useState<FlightSummary>(initialFlight);
  const [selectedFare, setSelectedFare] = useState<Fare | null>(
    initialFlight.fares.find((f) => f.tier === 'standard') ?? initialFlight.fares[0] ?? null,
  );
  const [passengerCount] = useState(Math.max(1, Math.min(6, initialPassengers)));

  const [seatMap, setSeatMap] = useState<SeatMapResponse | null>(null);
  const [selectedSeatIds, setSelectedSeatIds] = useState<number[]>([]);
  const [holdToken, setHoldToken] = useState<string | null>(null);
  const [holdExpiresAt, setHoldExpiresAt] = useState<string | null>(null);
  const [countdownText, setCountdownText] = useState<string>('');

  const [contactEmail, setContactEmail] = useState(user?.email || '');
  const [contactPhone, setContactPhone] = useState(user?.phone || '');
  const [passengers, setPassengers] = useState<PassengerItem[]>(() =>
    Array.from({ length: Math.max(1, Math.min(6, initialPassengers)) }, (_, idx) => ({
      firstName: idx === 0 && user?.fullName ? user.fullName.split(' ')[0] || '' : '',
      lastName: idx === 0 && user?.fullName ? user.fullName.split(' ').slice(1).join(' ') || '' : '',
      dateOfBirth: '1992-05-15',
      passportLast4: '',
      nationality: 'US',
      specialRequest: '',
    })),
  );
  const [reviewConfirmed, setReviewConfirmed] = useState(false);

  const [activeBooking, setActiveBooking] = useState<BookingRecord | null>(null);
  const [bookingIdempotencyKey] = useState(() => `bk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  const [paymentIdempotencyKey, setPaymentIdempotencyKey] = useState(() => `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

  const [cardBrand, setCardBrand] = useState('Visa');
  const [cardLast4, setCardLast4] = useState('4242');
  const [simulateOutcome, setSimulateOutcome] = useState<'succeed' | 'fail'>('succeed');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.email && !contactEmail) setContactEmail(user.email);
  }, [user, contactEmail]);

  // Refresh flight details
  useEffect(() => {
    void apiRequest<{ data: FlightSummary }>(`/flights/${initialFlight.id}`)
      .then((res) => {
        setFlight(res.data);
        setSelectedFare((prev) => prev || res.data.fares[1] || res.data.fares[0] || null);
      })
      .catch(() => {});
  }, [initialFlight.id]);

  const loadSeatMap = useCallback(async () => {
    try {
      const res = await apiRequest<SeatMapResponse>(`/flights/${flight.id}/seats`);
      setSeatMap(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load seat map.');
    }
  }, [flight.id]);

  useEffect(() => {
    if (step === 'seats') void loadSeatMap();
  }, [step, loadSeatMap]);

  // Hold expiration countdown timer
  useEffect(() => {
    if (!holdExpiresAt || step === 'confirmed') {
      setCountdownText('');
      return;
    }
    const tick = () => {
      const remainingMs = new Date(holdExpiresAt).getTime() - Date.now();
      if (remainingMs <= 0) {
        setCountdownText('Expired');
        return;
      }
      const mins = Math.floor(remainingMs / 60000);
      const secs = Math.floor((remainingMs % 60000) / 1000);
      setCountdownText(`${mins}:${secs.toString().padStart(2, '0')}`);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [holdExpiresAt, step]);

  const seatsById = useMemo(() => {
    const map = new Map<number, SeatItem>();
    for (const s of seatMap?.seats ?? []) map.set(s.id, s);
    return map;
  }, [seatMap]);

  const effectiveSeatPrice = useCallback(
    (seat: SeatItem) => {
      if (!selectedFare) return seat.priceCents;
      if (
        selectedFare.seatSelectionIncluded &&
        (seat.seatType === 'window' || seat.seatType === 'aisle' || seat.seatType === 'standard' || seat.seatType === 'middle')
      ) {
        return 0;
      }
      return seat.priceCents;
    },
    [selectedFare],
  );

  const selectedSeatsTotalCents = useMemo(
    () =>
      selectedSeatIds.reduce((sum, id) => {
        const s = seatsById.get(id);
        return sum + (s ? effectiveSeatPrice(s) : 0);
      }, 0),
    [selectedSeatIds, seatsById, effectiveSeatPrice],
  );

  const fareTotalCents = (selectedFare?.priceCents ?? 0) * passengerCount;
  const taxEstimateCents = Math.round((fareTotalCents + selectedSeatsTotalCents) * 0.12);
  const grandTotalCents = fareTotalCents + selectedSeatsTotalCents + taxEstimateCents;

  const toggleSeat = (seat: SeatItem) => {
    if (seat.effectiveStatus === 'occupied' || seat.effectiveStatus === 'restricted' || seat.effectiveStatus === 'held_by_other') {
      return;
    }
    setError(null);
    setSelectedSeatIds((prev) => {
      if (prev.includes(seat.id)) return prev.filter((id) => id !== seat.id);
      if (prev.length >= passengerCount) {
        return [...prev.slice(1), seat.id];
      }
      return [...prev, seat.id];
    });
  };

  const handleHoldAndContinue = async () => {
    if (!user) {
      openAuthModal('login', 'Sign in to hold seats and continue your reservation.');
      return;
    }
    if (selectedSeatIds.length !== passengerCount) {
      setError(`Please select ${passengerCount} seat${passengerCount > 1 ? 's' : ''} to continue.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ holdToken: string; expiresAt: string }>(`/flights/${flight.id}/holds`, {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({ seatIds: selectedSeatIds }),
      });
      setHoldToken(res.holdToken);
      setHoldExpiresAt(res.expiresAt);
      setStep('passengers');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to hold selected seats.');
      await loadSeatMap();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateBookingAndGoToPayment = async () => {
    if (!user || !selectedFare) {
      openAuthModal('login', 'Please sign in before creating your booking.');
      return;
    }
    const missingName = passengers.some((p) => !p.firstName.trim() || !p.lastName.trim() || !p.dateOfBirth);
    if (missingName || !contactEmail.trim()) {
      setError('Complete all required passenger details and contact email before continuing.');
      return;
    }
    if (!reviewConfirmed) {
      setError('Please confirm that you reviewed the itinerary and passenger details.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const payload = {
        flightId: flight.id,
        fareId: selectedFare.id,
        holdToken: holdToken || undefined,
        idempotencyKey: bookingIdempotencyKey,
        contactEmail: contactEmail.trim(),
        contactPhone: contactPhone.trim() || null,
        passengers: passengers.map((p, idx) => ({
          ...p,
          firstName: p.firstName.trim(),
          lastName: p.lastName.trim(),
          passportLast4: p.passportLast4?.trim() || null,
          seatId: selectedSeatIds[idx] ?? null,
        })),
      };
      const res = await apiRequest<{ data: BookingRecord }>('/bookings', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify(payload),
      });
      setActiveBooking(res.data);
      if (res.data.holdExpiresAt) setHoldExpiresAt(res.data.holdExpiresAt);
      setStep('payment');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save booking details.');
    } finally {
      setBusy(false);
    }
  };

  const handlePay = async () => {
    if (!activeBooking) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ data: BookingRecord }>(`/bookings/${activeBooking.id}/pay`, {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          idempotencyKey: paymentIdempotencyKey,
          cardBrand,
          cardLast4,
          simulateOutcome,
        }),
      });
      setActiveBooking(res.data);
      setStep('confirmed');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment could not be completed.');
      // Prepare fresh idempotency key for a retry after a declined attempt
      if (simulateOutcome === 'fail') {
        setPaymentIdempotencyKey(`pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadTicket = () => {
    if (!activeBooking) return;
    const f = activeBooking.flight;
    const lines = [
      'MERIDIAN AIR — ELECTRONIC TICKET',
      '================================',
      `Booking Reference: ${activeBooking.reference}`,
      `Status: ${activeBooking.status.toUpperCase()}`,
      `Issued: ${new Date(activeBooking.updatedAt).toUTCString()}`,
      '',
      'ITINERARY',
      `Flight: ${f?.flightNumber ?? ''} (${f?.aircraft?.model ?? ''})`,
      `Route: ${f?.origin?.code} (${f?.origin?.city}) -> ${f?.destination?.code} (${f?.destination?.city})`,
      `Departure: ${f ? new Date(f.departureTime).toUTCString() : ''}`,
      `Arrival: ${f ? new Date(f.arrivalTime).toUTCString() : ''}`,
      `Gate: ${f?.gate ?? 'TBD'}`,
      `Fare: ${activeBooking.fare?.name ?? ''}`,
      '',
      'PASSENGERS & SEATS',
      ...activeBooking.passengers.map(
        (p, i) => `${i + 1}. ${p.firstName} ${p.lastName} | Seat ${p.seatNumber ?? 'Unassigned'} | Nationality ${p.nationality}`,
      ),
      '',
      'FARE SUMMARY',
      `Base Fare: ${formatMoney(activeBooking.baseAmountCents)}`,
      `Seat Selection: ${formatMoney(activeBooking.seatAmountCents)}`,
      `Taxes & Fees: ${formatMoney(activeBooking.taxAmountCents)}`,
      `Total Paid: ${formatMoney(activeBooking.totalAmountCents)}`,
      '',
      'Note: Payments in this environment run on the labeled sandbox mock provider.',
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `MeridianAir-${activeBooking.reference}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const steps: Array<{ id: BookingStep; label: string }> = [
    { id: 'fare', label: '1. Fare' },
    { id: 'seats', label: '2. Seats' },
    { id: 'passengers', label: '3. Travelers' },
    { id: 'payment', label: '4. Payment' },
    { id: 'confirmed', label: '5. E-Ticket' },
  ];

  const currentIdx = steps.findIndex((s) => s.id === step);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBackToResults}
          className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#0B1B2E]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to results
        </button>

        <ol className="flex flex-wrap items-center gap-2 text-xs font-medium">
          {steps.map((s, idx) => (
            <li key={s.id} className="flex items-center gap-2">
              <span
                className={
                  idx === currentIdx
                    ? 'font-semibold text-[#1D4ED8]'
                    : idx < currentIdx
                      ? 'text-slate-700'
                      : 'text-slate-400'
                }
              >
                {s.label}
              </span>
              {idx < steps.length - 1 && <span className="text-slate-300">/</span>}
            </li>
          ))}
        </ol>
      </div>

      {holdExpiresAt && step !== 'confirmed' && (
        <div className="no-print mb-6 flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 shrink-0" />
            <span>
              Your selected seats are temporarily held. Complete payment before the timer expires.
            </span>
          </div>
          <span className="font-mono text-sm font-semibold tabular-nums">{countdownText}</span>
        </div>
      )}

      {error && (
        <div className="no-print mb-6 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className={step === 'confirmed' ? 'lg:col-span-12' : 'lg:col-span-8'}>
          {/* STEP 1: Flight details & Fare options */}
          {step === 'fare' && (
            <div className="space-y-6">
              <section className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-[#0B1B2E]">{flight.flightNumber}</span>
                  <span>
                    {flight.aircraft?.model} · Gate {flight.gate || 'TBD'} ·{' '}
                    {flight.distanceKm.toLocaleString()} km
                  </span>
                </div>
                <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div>
                    <div className="font-mono text-3xl font-bold text-[#0B1B2E] tabular-nums">
                      {formatTime(flight.departureTime)}
                    </div>
                    <div className="text-sm font-medium text-slate-800">
                      {flight.origin?.city} ({flight.origin?.code})
                    </div>
                    <div className="text-xs text-slate-500">{formatDateShort(flight.departureTime)}</div>
                  </div>
                  <div className="text-center text-xs text-slate-500">
                    <div className="font-mono font-medium">{formatDuration(flight.durationMinutes)}</div>
                    <div className="mx-auto my-1.5 h-px w-28 bg-slate-300" />
                    <div>{flight.stops === 0 ? 'Nonstop' : `${flight.stops} stop`}</div>
                  </div>
                  <div className="sm:text-right">
                    <div className="font-mono text-3xl font-bold text-[#0B1B2E] tabular-nums">
                      {formatTime(flight.arrivalTime)}
                    </div>
                    <div className="text-sm font-medium text-slate-800">
                      {flight.destination?.city} ({flight.destination?.code})
                    </div>
                    <div className="text-xs text-slate-500">{formatDateShort(flight.arrivalTime)}</div>
                  </div>
                </div>
              </section>

              <section>
                <h2 className="font-display text-xl font-semibold text-[#0B1B2E]">
                  Choose your fare option
                </h2>
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {flight.fares.map((fare) => {
                    const active = selectedFare?.id === fare.id;
                    return (
                      <button
                        key={fare.id}
                        type="button"
                        onClick={() => setSelectedFare(fare)}
                        className={`flex cursor-pointer flex-col rounded-xl border p-5 text-left transition-colors ${
                          active
                            ? 'border-[#1D4ED8] bg-blue-50/40 ring-1 ring-[#1D4ED8]'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-display text-base font-semibold text-[#0B1B2E]">
                            {fare.name}
                          </span>
                          <span className="font-mono text-lg font-bold text-[#0B1B2E] tabular-nums">
                            {formatMoney(fare.priceCents)}
                          </span>
                        </div>
                        <p className="mt-2 text-xs leading-relaxed text-slate-600">
                          {fare.description}
                        </p>
                        <ul className="mt-4 space-y-1.5 border-t border-slate-200/80 pt-3 text-xs text-slate-700">
                          <li>Carry-on: {fare.carryOnKg} kg included</li>
                          <li>
                            Checked bag:{' '}
                            {fare.checkedBagCount > 0
                              ? `${fare.checkedBagCount} × ${fare.checkedBagKg} kg`
                              : 'Not included'}
                          </li>
                          <li>
                            Changes:{' '}
                            {fare.changeFeeCents === 0
                              ? 'Free'
                              : `${formatMoney(fare.changeFeeCents)} fee`}
                          </li>
                          <li>
                            Refundability:{' '}
                            {fare.refundPercent === 0
                              ? 'Non-refundable (credit eligibility >24h)'
                              : `${fare.refundPercent}% refundable`}
                          </li>
                          <li>
                            Standard seat selection:{' '}
                            {fare.seatSelectionIncluded ? 'Included' : 'Paid per seat'}
                          </li>
                        </ul>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-6 flex justify-end">
                  <button
                    type="button"
                    disabled={!selectedFare}
                    onClick={() => {
                      setError(null);
                      setStep('seats');
                    }}
                    className="min-h-[44px] cursor-pointer rounded-lg bg-[#1D4ED8] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:bg-slate-300"
                  >
                    Continue to seat selection
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* STEP 2: Interactive Seat Map */}
          {step === 'seats' && (
            <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#0B1B2E]">
                    Select {passengerCount} seat{passengerCount > 1 ? 's' : ''}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    {seatMap?.layout?.model || 'Aircraft'} · Holds last {seatMap?.holdMinutes ?? 10} minutes once reserved.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3.5 w-3.5 rounded border border-slate-300 bg-white" /> Available
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3.5 w-3.5 rounded bg-[#1D4ED8]" /> Selected
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3.5 w-3.5 rounded bg-amber-200 border border-amber-400" /> Held
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3.5 w-3.5 rounded bg-slate-300" /> Occupied
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3.5 w-3.5 rounded border border-red-300 bg-red-50 text-[8px] font-bold text-red-700 flex items-center justify-center">×</span> Restricted
                  </span>
                </div>
              </div>

              {!seatMap ? (
                <div className="mt-8 h-64 animate-pulse rounded-lg bg-slate-100" />
              ) : (
                <div className="mt-6 overflow-x-auto pb-2">
                  <div className="mx-auto min-w-[340px] max-w-[460px] rounded-2xl border border-slate-200 bg-[#F6F8FB] p-4 sm:p-6">
                    {/* Cockpit curve label */}
                    <div className="mb-4 text-center text-xs font-medium text-slate-500">
                      Front of aircraft · Business Suite
                    </div>

                    {/* Business Rows */}
                    <div className="space-y-2.5">
                      {Array.from({ length: seatMap.layout?.businessRows ?? 0 }, (_, idx) => {
                        const rowNum = idx + 1;
                        const rowSeats = seatMap.seats.filter((s) => s.rowNum === rowNum);
                        const left = rowSeats.slice(0, 2);
                        const right = rowSeats.slice(2);
                        return (
                          <div key={rowNum} className="flex items-center justify-center gap-2">
                            <div className="flex gap-2">
                              {left.map((s) => (
                                <SeatButton
                                  key={s.id}
                                  seat={s}
                                  selected={selectedSeatIds.includes(s.id)}
                                  displayPrice={effectiveSeatPrice(s)}
                                  onClick={() => toggleSeat(s)}
                                  wide
                                />
                              ))}
                            </div>
                            <span className="w-8 text-center font-mono text-xs text-slate-400 tabular-nums">
                              {rowNum}
                            </span>
                            <div className="flex gap-2">
                              {right.map((s) => (
                                <SeatButton
                                  key={s.id}
                                  seat={s}
                                  selected={selectedSeatIds.includes(s.id)}
                                  displayPrice={effectiveSeatPrice(s)}
                                  onClick={() => toggleSeat(s)}
                                  wide
                                />
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="my-5 border-t border-dashed border-slate-300 pt-4 text-center text-xs font-medium text-slate-500">
                      Economy Cabin
                    </div>

                    {/* Economy Rows */}
                    <div className="space-y-2">
                      {Array.from({ length: seatMap.layout?.economyRows ?? 0 }, (_, idx) => {
                        const rowNum = (seatMap.layout?.businessRows ?? 0) + idx + 1;
                        const rowSeats = seatMap.seats.filter((s) => s.rowNum === rowNum);
                        const left = rowSeats.slice(0, 3);
                        const right = rowSeats.slice(3);
                        const isExit = seatMap.layout?.exitRows.includes(rowNum);
                        return (
                          <div key={rowNum}>
                            {isExit && (
                              <div className="my-2 text-center text-[11px] font-medium text-slate-500">
                                Emergency Exit Row — Extra Legroom
                              </div>
                            )}
                            <div className="flex items-center justify-center gap-1.5">
                              <div className="flex gap-1.5">
                                {left.map((s) => (
                                  <SeatButton
                                    key={s.id}
                                    seat={s}
                                    selected={selectedSeatIds.includes(s.id)}
                                    displayPrice={effectiveSeatPrice(s)}
                                    onClick={() => toggleSeat(s)}
                                  />
                                ))}
                              </div>
                              <span className="w-7 text-center font-mono text-xs text-slate-400 tabular-nums">
                                {rowNum}
                              </span>
                              <div className="flex gap-1.5">
                                {right.map((s) => (
                                  <SeatButton
                                    key={s.id}
                                    seat={s}
                                    selected={selectedSeatIds.includes(s.id)}
                                    displayPrice={effectiveSeatPrice(s)}
                                    onClick={() => toggleSeat(s)}
                                  />
                                ))}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-5">
                <button
                  type="button"
                  onClick={() => setStep('fare')}
                  className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Back to fares
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleHoldAndContinue()}
                  className="min-h-[44px] cursor-pointer rounded-lg bg-[#1D4ED8] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-60"
                >
                  {busy
                    ? 'Holding seats...'
                    : user
                      ? `Hold ${selectedSeatIds.length}/${passengerCount} & continue`
                      : 'Sign in to hold seats'}
                </button>
              </div>
            </section>
          )}

          {/* STEP 3: Passenger details & review */}
          {step === 'passengers' && (
            <section className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="font-display text-xl font-semibold text-[#0B1B2E]">
                Passenger details & review
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Names should match government travel documents. For privacy, only the last 4 passport characters are collected.
              </p>

              <div className="mt-6 space-y-6">
                <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-[#F6F8FB] p-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Contact email</label>
                    <input
                      type="email"
                      required
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Contact phone (optional)</label>
                    <input
                      type="tel"
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                      placeholder="+1 415 555 0100"
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                    />
                  </div>
                </div>

                {passengers.map((pax, idx) => {
                  const seat = selectedSeatIds[idx] ? seatsById.get(selectedSeatIds[idx]!) : undefined;
                  return (
                    <div key={idx} className="rounded-lg border border-slate-200 p-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-[#0B1B2E]">
                          Traveler {idx + 1}
                        </h3>
                        <span className="font-mono text-xs text-slate-600">
                          Seat {seat?.seatNumber || 'TBD'}
                        </span>
                      </div>

                      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="block text-xs font-medium text-slate-700">First name</label>
                          <input
                            type="text"
                            required
                            value={pax.firstName}
                            onChange={(e) =>
                              setPassengers((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, firstName: e.target.value } : item)),
                              )
                            }
                            className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700">Last name</label>
                          <input
                            type="text"
                            required
                            value={pax.lastName}
                            onChange={(e) =>
                              setPassengers((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, lastName: e.target.value } : item)),
                              )
                            }
                            className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700">Date of birth</label>
                          <input
                            type="date"
                            required
                            value={pax.dateOfBirth}
                            onChange={(e) =>
                              setPassengers((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, dateOfBirth: e.target.value } : item)),
                              )
                            }
                            className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-slate-700">Nationality</label>
                            <input
                              type="text"
                              value={pax.nationality}
                              onChange={(e) =>
                                setPassengers((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, nationality: e.target.value } : item)),
                                )
                              }
                              className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700">Passport last 4</label>
                            <input
                              type="text"
                              maxLength={4}
                              placeholder="8421"
                              value={pax.passportLast4 || ''}
                              onChange={(e) =>
                                setPassengers((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, passportLast4: e.target.value.slice(0, 4) } : item,
                                  ),
                                )
                              }
                              className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}

                <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={reviewConfirmed}
                    onChange={(e) => setReviewConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                  />
                  <span>
                    I reviewed the flight dates, passenger names, selected seats, and{' '}
                    <strong>{selectedFare?.name}</strong> fare rules (
                    {selectedFare?.refundPercent === 0
                      ? 'non-refundable'
                      : `${selectedFare?.refundPercent}% refundable`}
                    ).
                  </span>
                </label>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-5">
                <button
                  type="button"
                  onClick={() => setStep('seats')}
                  className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Back to seat map
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCreateBookingAndGoToPayment()}
                  className="min-h-[44px] cursor-pointer rounded-lg bg-[#1D4ED8] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-60"
                >
                  {busy ? 'Saving reservation...' : 'Continue to payment'}
                </button>
              </div>
            </section>
          )}

          {/* STEP 4: Sandbox Payment */}
          {step === 'payment' && activeBooking && (
            <section className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#0B1B2E]">
                    Sandbox payment checkout
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Booking reference{' '}
                    <span className="font-mono font-semibold text-[#0B1B2E]">
                      {activeBooking.reference}
                    </span>{' '}
                    · No real card is charged and raw card numbers are never collected or stored.
                  </p>
                </div>
                <Lock className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
              </div>

              <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-900">
                <strong>Sandbox provider mode:</strong> Configure <code className="font-mono">STRIPE_SECRET_KEY</code>{' '}
                and <code className="font-mono">STRIPE_WEBHOOK_SECRET</code> to enable live payment processing.
                Use the test controls below to verify both successful confirmation and declined payment retry handling.
              </div>

              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Card network</label>
                  <select
                    value={cardBrand}
                    onChange={(e) => setCardBrand(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="Visa">Visa</option>
                    <option value="Mastercard">Mastercard</option>
                    <option value="American Express">American Express</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Tokenized card last 4 digits
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    pattern="\d{4}"
                    value={cardLast4}
                    onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="mt-4">
                <span className="block text-xs font-medium text-slate-700">Simulate payment outcome</span>
                <div className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setSimulateOutcome('succeed')}
                    className={`cursor-pointer rounded-md py-2 text-xs font-medium transition-colors ${
                      simulateOutcome === 'succeed' ? 'bg-white text-[#0B1B2E] shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Approve & confirm booking
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimulateOutcome('fail')}
                    className={`cursor-pointer rounded-md py-2 text-xs font-medium transition-colors ${
                      simulateOutcome === 'fail' ? 'bg-white text-red-700 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Simulate card decline
                  </button>
                </div>
              </div>

              <div className="mt-5 flex items-center gap-2 text-xs text-slate-500">
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
                <span>
                  Protected with server-side seat availability verification & idempotency key{' '}
                  <span className="font-mono">{paymentIdempotencyKey.slice(0, 16)}</span>
                </span>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-5">
                <button
                  type="button"
                  onClick={() => setStep('passengers')}
                  className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Back to review
                </button>
                <button
                  type="button"
                  disabled={busy || cardLast4.length !== 4}
                  onClick={() => void handlePay()}
                  className="min-h-[44px] cursor-pointer rounded-lg bg-[#0B1B2E] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#152B46] disabled:opacity-60"
                >
                  {busy
                    ? 'Processing sandbox payment...'
                    : `Pay ${formatMoney(activeBooking.totalAmountCents)} & confirm`}
                </button>
              </div>
            </section>
          )}

          {/* STEP 5: Confirmed E-Ticket */}
          {step === 'confirmed' && activeBooking && (
            <div className="print-only-card mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-6">
                <div>
                  <div className="flex items-center gap-2 text-sm font-medium text-emerald-700">
                    <Check className="h-4 w-4" />
                    <span>Reservation confirmed · E-ticket issued</span>
                  </div>
                  <h2 className="mt-2 font-display text-2xl font-bold text-[#0B1B2E]">
                    Meridian Air Boarding Record
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Confirmation prepared for {activeBooking.contactEmail}
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <div className="text-xs text-slate-500">Booking reference</div>
                  <div className="font-mono text-3xl font-bold tracking-wider text-[#0B1B2E]">
                    {activeBooking.reference}
                  </div>
                </div>
              </div>

              {activeBooking.flight && (
                <div className="grid grid-cols-1 gap-6 border-b border-slate-200 py-6 sm:grid-cols-3">
                  <div>
                    <div className="text-xs text-slate-500">Departure</div>
                    <div className="mt-1 font-mono text-2xl font-semibold text-[#0B1B2E] tabular-nums">
                      {formatTime(activeBooking.flight.departureTime)}
                    </div>
                    <div className="text-sm font-medium text-slate-800">
                      {activeBooking.flight.origin?.code} · {activeBooking.flight.origin?.city}
                    </div>
                    <div className="text-xs text-slate-500">
                      {formatDateLong(activeBooking.flight.departureTime)}
                    </div>
                  </div>
                  <div className="flex flex-col justify-center text-xs text-slate-600 sm:text-center">
                    <span className="font-mono font-semibold text-[#0B1B2E]">
                      {activeBooking.flight.flightNumber}
                    </span>
                    <span className="mt-1">{activeBooking.flight.aircraft?.model}</span>
                    <span className="mt-1">
                      Duration {formatDuration(activeBooking.flight.durationMinutes)} · Gate{' '}
                      {activeBooking.flight.gate || 'TBD'}
                    </span>
                  </div>
                  <div className="sm:text-right">
                    <div className="text-xs text-slate-500">Arrival</div>
                    <div className="mt-1 font-mono text-2xl font-semibold text-[#0B1B2E] tabular-nums">
                      {formatTime(activeBooking.flight.arrivalTime)}
                    </div>
                    <div className="text-sm font-medium text-slate-800">
                      {activeBooking.flight.destination?.code} · {activeBooking.flight.destination?.city}
                    </div>
                    <div className="text-xs text-slate-500">
                      {formatDateLong(activeBooking.flight.arrivalTime)}
                    </div>
                  </div>
                </div>
              )}

              <div className="border-b border-slate-200 py-6">
                <h3 className="text-sm font-semibold text-[#0B1B2E]">Passengers & assigned seats</h3>
                <div className="mt-3 divide-y divide-slate-100">
                  {activeBooking.passengers.map((p, idx) => (
                    <div key={idx} className="flex items-center justify-between py-2.5 text-sm">
                      <div>
                        <span className="font-medium text-slate-900">
                          {p.firstName} {p.lastName}
                        </span>
                        <span className="ml-2 text-xs text-slate-500">
                          {p.nationality}
                          {p.passportLast4 ? ` · Passport ····${p.passportLast4}` : ''}
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-[#0B1B2E]">
                        Seat {p.seatNumber || 'TBD'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="py-6">
                <h3 className="text-sm font-semibold text-[#0B1B2E]">Fare summary</h3>
                <dl className="mt-3 space-y-2 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <dt>{activeBooking.fare?.name} ({activeBooking.passengers.length}×)</dt>
                    <dd className="font-mono tabular-nums">{formatMoney(activeBooking.baseAmountCents)}</dd>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <dt>Seat selection</dt>
                    <dd className="font-mono tabular-nums">{formatMoney(activeBooking.seatAmountCents)}</dd>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <dt>Taxes & airport fees</dt>
                    <dd className="font-mono tabular-nums">{formatMoney(activeBooking.taxAmountCents)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2.5 text-base font-semibold text-[#0B1B2E]">
                    <dt>Total paid (sandbox)</dt>
                    <dd className="font-mono tabular-nums">{formatMoney(activeBooking.totalAmountCents)}</dd>
                  </div>
                </dl>
              </div>

              <div className="no-print flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-6">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Printer className="h-4 w-4" />
                    Print e-ticket
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadTicket}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-4 w-4" />
                    Download copy
                  </button>
                </div>
                <button
                  type="button"
                  onClick={onGoToTrips}
                  className="cursor-pointer rounded-lg bg-[#0B1B2E] px-5 py-2 text-sm font-medium text-white hover:bg-[#152B46]"
                >
                  View My Trips
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Order Summary Sidebar */}
        {step !== 'confirmed' && (
          <aside className="lg:col-span-4">
            <div className="sticky top-24 rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-semibold text-[#0B1B2E]">Trip summary</h3>
              <div className="mt-3 border-b border-slate-100 pb-4 text-sm">
                <div className="font-medium text-slate-900">
                  {flight.origin?.code} → {flight.destination?.code}
                </div>
                <div className="mt-0.5 text-xs text-slate-500">
                  <span className="font-mono">{flight.flightNumber}</span> ·{' '}
                  {formatDateShort(flight.departureTime)} · {formatTime(flight.departureTime)} UTC
                </div>
                <div className="mt-1 text-xs text-slate-600">
                  {selectedFare?.name || 'Select fare'} · {passengerCount} traveler
                  {passengerCount > 1 ? 's' : ''}
                </div>
              </div>

              {selectedSeatIds.length > 0 && (
                <div className="border-b border-slate-100 py-3">
                  <div className="text-xs font-medium text-slate-600">Selected seats</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selectedSeatIds.map((id) => {
                      const s = seatsById.get(id);
                      if (!s) return null;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => step === 'seats' && toggleSeat(s)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded bg-slate-100 px-2 py-1 font-mono text-xs text-slate-800"
                        >
                          {s.seatNumber}
                          <span className="text-slate-500">
                            {effectiveSeatPrice(s) === 0 ? 'Incl.' : formatMoney(effectiveSeatPrice(s))}
                          </span>
                          {step === 'seats' && <X className="h-3 w-3 text-slate-400" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <dl className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between text-slate-600">
                  <dt>Fare ({passengerCount}×)</dt>
                  <dd className="font-mono tabular-nums">
                    {formatMoney(activeBooking?.baseAmountCents ?? fareTotalCents)}
                  </dd>
                </div>
                <div className="flex justify-between text-slate-600">
                  <dt>Seats</dt>
                  <dd className="font-mono tabular-nums">
                    {formatMoney(activeBooking?.seatAmountCents ?? selectedSeatsTotalCents)}
                  </dd>
                </div>
                <div className="flex justify-between text-slate-600">
                  <dt>Taxes & fees (12%)</dt>
                  <dd className="font-mono tabular-nums">
                    {formatMoney(activeBooking?.taxAmountCents ?? taxEstimateCents)}
                  </dd>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-bold text-[#0B1B2E]">
                  <dt>Total</dt>
                  <dd className="font-mono tabular-nums">
                    {formatMoney(activeBooking?.totalAmountCents ?? grandTotalCents)}
                  </dd>
                </div>
              </dl>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

function SeatButton({
  seat,
  selected,
  displayPrice,
  onClick,
  wide = false,
}: {
  seat: SeatItem;
  selected: boolean;
  displayPrice: number;
  onClick: () => void;
  wide?: boolean;
}) {
  const unavailable =
    seat.effectiveStatus === 'occupied' ||
    seat.effectiveStatus === 'restricted' ||
    seat.effectiveStatus === 'held_by_other';

  let cls = 'border-slate-300 bg-white text-slate-800 hover:border-[#1D4ED8] hover:bg-blue-50';
  if (selected || seat.effectiveStatus === 'held_by_me') {
    cls = 'border-[#1D4ED8] bg-[#1D4ED8] text-white';
  } else if (seat.effectiveStatus === 'occupied') {
    cls = 'border-slate-300 bg-slate-300 text-slate-500 cursor-not-allowed';
  } else if (seat.effectiveStatus === 'restricted') {
    cls = 'border-red-300 bg-red-50 text-red-700 cursor-not-allowed';
  } else if (seat.effectiveStatus === 'held_by_other') {
    cls = 'border-amber-400 bg-amber-100 text-amber-800 cursor-not-allowed';
  }

  const label = `${seat.seatNumber} (${seat.cabin}, ${seat.seatType.replace('_', ' ')})${
    unavailable
      ? ` - ${seat.effectiveStatus.replace(/_/g, ' ')}`
      : displayPrice > 0
        ? ` - ${formatMoney(displayPrice)}`
        : ' - included'
  }`;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={unavailable}
      title={label}
      aria-label={label}
      className={`flex flex-col items-center justify-center rounded-md border font-mono text-[11px] font-medium transition-colors ${
        wide ? 'h-12 w-14 sm:w-16' : 'h-11 w-10 sm:w-11'
      } ${cls}`}
    >
      <span>{seat.effectiveStatus === 'restricted' ? '×' : seat.colLetter}</span>
      {!unavailable && displayPrice > 0 && (
        <span className={`text-[9px] leading-none ${selected ? 'text-blue-100' : 'text-slate-500'}`}>
          +${Math.round(displayPrice / 100)}
        </span>
      )}
    </button>
  );
}
