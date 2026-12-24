import { useEffect, useState, useCallback } from 'react';
import { Printer, AlertCircle, CheckCircle2, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  formatDateShort,
  formatDuration,
  formatMoney,
  formatTime,
  type BookingRecord,
} from '../types.ts';

interface MyTripsViewProps {
  onSearchFlights: () => void;
}

export function MyTripsView({ onSearchFlights }: MyTripsViewProps) {
  const { user, openAuthModal } = useAuth();
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);
  const [cancelTarget, setCancelTarget] = useState<BookingRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('Change in travel plans');
  const [changeType, setChangeType] = useState<'cancellation' | 'flight_change'>('cancellation');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadBookings = useCallback(async () => {
    if (!user) {
      setBookings([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ data: BookingRecord[] }>('/bookings', { requireAuth: true });
      setBookings(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load bookings.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        data: BookingRecord;
        outcome: { reason: string; refundAmountCents: number; creditAmountCents: number };
      }>(`/bookings/${cancelTarget.id}/cancel`, {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({ reason: cancelReason, changeType }),
      });
      setFeedback(
        `${res.outcome.reason} Refund: ${formatMoney(res.outcome.refundAmountCents)} · Credit: ${formatMoney(res.outcome.creditAmountCents)}.`,
      );
      setCancelTarget(null);
      await loadBookings();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancellation failed.');
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-[#0B1B2E]">Sign in to view your trips</h1>
        <p className="mt-2 text-sm text-slate-600">
          Access upcoming itineraries, download e-tickets, and manage cancellations or changes.
        </p>
        <button
          type="button"
          onClick={() => openAuthModal('login', 'Sign in to access your booking history.')}
          className="mt-6 cursor-pointer rounded-lg bg-[#0B1B2E] px-5 py-2.5 text-sm font-medium text-white"
        >
          Sign in
        </button>
      </div>
    );
  }

  const now = Date.now();
  const upcoming = bookings.filter((b) => {
    const dep = b.flight ? new Date(b.flight.departureTime).getTime() : 0;
    return dep >= now && b.status !== 'cancelled' && b.status !== 'refunded';
  });
  const past = bookings.filter((b) => !upcoming.includes(b));
  const list = tab === 'upcoming' ? upcoming : past;

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0B1B2E] sm:text-3xl">
            My trips
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage reservations, view e-tickets, and review cancellation or refund records.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setTab('upcoming')}
            className={`cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
              tab === 'upcoming' ? 'bg-white text-[#0B1B2E] shadow-xs' : 'text-slate-600'
            }`}
          >
            Upcoming ({upcoming.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('past')}
            className={`cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
              tab === 'past' ? 'bg-white text-[#0B1B2E] shadow-xs' : 'text-slate-600'
            }`}
          >
            Past & cancelled ({past.length})
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-6 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="mt-6 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      <div className="mt-6 space-y-4">
        {loading ? (
          <div className="h-40 animate-pulse rounded-xl border border-slate-200 bg-white" />
        ) : list.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
            <h2 className="font-display text-lg font-semibold text-[#0B1B2E]">
              {tab === 'upcoming' ? 'No upcoming reservations' : 'No past or cancelled trips'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Search available routes to book your next journey with Meridian Air.
            </p>
            <button
              type="button"
              onClick={onSearchFlights}
              className="mt-5 cursor-pointer rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white"
            >
              Search flights
            </button>
          </div>
        ) : (
          list.map((bk) => (
            <article key={bk.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono font-semibold text-[#0B1B2E]">{bk.reference}</span>
                    <span>·</span>
                    <span className="capitalize font-medium text-slate-700">
                      {bk.status.replace('_', ' ')}
                    </span>
                    <span>·</span>
                    <span>{bk.fare?.name}</span>
                  </div>
                  {bk.flight && (
                    <div className="mt-2 flex flex-wrap items-baseline gap-3">
                      <span className="font-display text-xl font-bold text-[#0B1B2E]">
                        {bk.flight.origin?.code} → {bk.flight.destination?.code}
                      </span>
                      <span className="font-mono text-sm text-slate-600">
                        {bk.flight.flightNumber} · {formatDateShort(bk.flight.departureTime)} ·{' '}
                        {formatTime(bk.flight.departureTime)}
                      </span>
                    </div>
                  )}
                  <div className="mt-1.5 text-xs text-slate-500">
                    Passengers:{' '}
                    {bk.passengers.map((p) => `${p.firstName} ${p.lastName} (${p.seatNumber || 'TBD'})`).join(', ')}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 sm:flex-col sm:items-end">
                  <div className="font-mono text-lg font-bold text-[#0B1B2E] tabular-nums">
                    {formatMoney(bk.totalAmountCents)}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedBooking(bk)}
                      className="cursor-pointer rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      View e-ticket
                    </button>
                    {bk.status !== 'cancelled' && bk.status !== 'refunded' && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelTarget(bk);
                          setCancelReason('Change in travel plans');
                        }}
                        className="cursor-pointer rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        Cancel / change
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {bk.cancellations.length > 0 && (
                <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-600">
                  Cancellation record: <span className="capitalize">{bk.cancellations[0]!.changeType.replace('_', ' ')}</span> ·
                  Refund <span className="font-mono">{formatMoney(bk.cancellations[0]!.refundAmountCents)}</span> ·
                  Fee <span className="font-mono">{formatMoney(bk.cancellations[0]!.feeCents)}</span> ·
                  Reason: {bk.cancellations[0]!.reason}
                </div>
              )}
            </article>
          ))
        )}
      </div>

      {/* E-Ticket Detail Modal */}
      {selectedBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B2E]/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#0B1B2E]">
                  E-Ticket · {selectedBooking.reference}
                </h2>
                <p className="text-xs text-slate-500 capitalize">
                  Status: {selectedBooking.status.replace('_', ' ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBooking(null)}
                className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {selectedBooking.flight && (
              <div className="mt-4 rounded-lg border border-slate-200 bg-[#F6F8FB] p-4 text-sm">
                <div className="font-medium text-slate-900">
                  {selectedBooking.flight.origin?.city} ({selectedBooking.flight.origin?.code}) →{' '}
                  {selectedBooking.flight.destination?.city} ({selectedBooking.flight.destination?.code})
                </div>
                <div className="mt-1 font-mono text-xs text-slate-600">
                  {selectedBooking.flight.flightNumber} · {formatDateShort(selectedBooking.flight.departureTime)} ·{' '}
                  {formatTime(selectedBooking.flight.departureTime)} → {formatTime(selectedBooking.flight.arrivalTime)} ·{' '}
                  {formatDuration(selectedBooking.flight.durationMinutes)}
                </div>
              </div>
            )}
            <div className="mt-4 space-y-2 text-sm">
              {selectedBooking.passengers.map((p, idx) => (
                <div key={idx} className="flex justify-between border-b border-slate-100 pb-2">
                  <span>
                    {p.firstName} {p.lastName}
                  </span>
                  <span className="font-mono text-slate-700">Seat {p.seatNumber || 'TBD'}</span>
                </div>
              ))}
              <div className="flex justify-between pt-2 font-semibold text-[#0B1B2E]">
                <span>Total</span>
                <span className="font-mono">{formatMoney(selectedBooking.totalAmountCents)}</span>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700"
              >
                <Printer className="h-3.5 w-3.5" />
                Print
              </button>
              <button
                type="button"
                onClick={() => setSelectedBooking(null)}
                className="cursor-pointer rounded-lg bg-[#0B1B2E] px-4 py-2 text-xs font-medium text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancellation / Change Confirmation Dialog */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B2E]/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="font-display text-xl font-semibold text-[#0B1B2E]">
              Cancel or change booking {cancelTarget.reference}
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Fare tier: <strong>{cancelTarget.fare?.name}</strong> (
              {cancelTarget.fare?.refundPercent === 0
                ? 'non-refundable — credit eligible if >24h before departure'
                : `${cancelTarget.fare?.refundPercent}% refundable`}
              ).
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Request type</label>
                <select
                  value={changeType}
                  onChange={(e) => setChangeType(e.target.value as 'cancellation' | 'flight_change')}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="cancellation">Cancel reservation</option>
                  <option value="flight_change">Request flight change & release seats</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Reason</label>
                <textarea
                  rows={3}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                Confirming this action immediately releases your assigned seat(s) back into inventory.
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Keep trip
              </button>
              <button
                type="button"
                disabled={busy || cancelReason.trim().length < 3}
                onClick={() => void handleConfirmCancel()}
                className="cursor-pointer rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60"
              >
                {busy ? 'Processing...' : 'Confirm cancellation'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
