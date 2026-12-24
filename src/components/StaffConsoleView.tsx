import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { Plus, AlertCircle, CheckCircle2, X, Search } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  formatDateShort,
  formatMoney,
  formatTime,
  type Aircraft,
  type Airport,
  type BookingRecord,
  type RouteItem,
  type SeatItem,
  type SeatMapResponse,
} from '../types.ts';

interface StaffFlightRow {
  id: number;
  flightNumber: string;
  routeId: number;
  aircraftId: number;
  departureTime: string;
  arrivalTime: string;
  status: 'scheduled' | 'boarding' | 'delayed' | 'cancelled' | 'completed';
  gate: string | null;
  basePriceCents: number;
  origin: Airport | null;
  destination: Airport | null;
  aircraft: Aircraft | null;
  totalSeats: number;
  occupiedSeats: number;
  restrictedSeats: number;
  availableSeats: number;
  activeBookingsCount: number;
  confirmedBookingsCount: number;
  revenueCents: number;
}

export function StaffConsoleView() {
  const { user, openAuthModal } = useAuth();
  const [tab, setTab] = useState<'flights' | 'inventory' | 'routes' | 'reservations'>('flights');
  const [flights, setFlights] = useState<StaffFlightRow[]>([]);
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [aircraftList, setAircraftList] = useState<Aircraft[]>([]);
  const [airports, setAirports] = useState<Airport[]>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [bookingSearch, setBookingSearch] = useState('');

  const [showCreateFlight, setShowCreateFlight] = useState(false);
  const [editTarget, setEditTarget] = useState<StaffFlightRow | null>(null);
  const [editStatus, setEditStatus] = useState<StaffFlightRow['status']>('scheduled');
  const [editGate, setEditGate] = useState('');
  const [editPriceDollars, setEditPriceDollars] = useState(500);

  // Create Flight form state
  const [newFlightNo, setNewFlightNo] = useState('MA840');
  const [newRouteId, setNewRouteId] = useState<number>(0);
  const [newAircraftId, setNewAircraftId] = useState<number>(0);
  const [newDep, setNewDep] = useState(() => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16));
  const [newArr, setNewArr] = useState(() => new Date(Date.now() + 7 * 86400000 + 8 * 3600000).toISOString().slice(0, 16));
  const [newBaseDollars, setNewBaseDollars] = useState(640);
  const [newGate, setNewGate] = useState('G45');

  // New route state
  const [routeOriginId, setRouteOriginId] = useState<number>(0);
  const [routeDestId, setRouteDestId] = useState<number>(0);
  const [routeDist, setRouteDist] = useState(5200);
  const [routeDur, setRouteDur] = useState(410);

  // Inventory seat map state
  const [inventoryFlightId, setInventoryFlightId] = useState<number>(0);
  const [seatMap, setSeatMap] = useState<SeatMapResponse | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isAuthorized = user?.role === 'staff' || user?.role === 'admin';

  const loadData = useCallback(async () => {
    if (!isAuthorized) return;
    setError(null);
    try {
      const [flRes, rtRes, acRes, apRes, bkRes] = await Promise.all([
        apiRequest<{ data: StaffFlightRow[] }>('/staff/flights', { requireAuth: true }),
        apiRequest<{ data: RouteItem[] }>('/routes'),
        apiRequest<{ data: Aircraft[] }>('/aircraft'),
        apiRequest<{ data: Airport[] }>('/airports'),
        apiRequest<{ data: BookingRecord[] }>(
          `/staff/bookings?q=${encodeURIComponent(bookingSearch)}&limit=30`,
          { requireAuth: true },
        ),
      ]);
      setFlights(flRes.data);
      setRoutes(rtRes.data);
      setAircraftList(acRes.data);
      setAirports(apRes.data);
      setBookings(bkRes.data);

      if (rtRes.data.length > 0 && !newRouteId) setNewRouteId(rtRes.data[0]!.id);
      if (acRes.data.length > 0 && !newAircraftId) setNewAircraftId(acRes.data[0]!.id);
      if (apRes.data.length > 1 && !routeOriginId) {
        setRouteOriginId(apRes.data[0]!.id);
        setRouteDestId(apRes.data[1]!.id);
      }
      if (flRes.data.length > 0 && !inventoryFlightId) {
        setInventoryFlightId(flRes.data[0]!.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load staff console data.');
    }
  }, [isAuthorized, bookingSearch, newRouteId, newAircraftId, routeOriginId, inventoryFlightId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loadSeatMap = useCallback(async () => {
    if (!inventoryFlightId || !isAuthorized) return;
    try {
      const res = await apiRequest<SeatMapResponse>(`/flights/${inventoryFlightId}/seats`);
      setSeatMap(res);
    } catch {
      setSeatMap(null);
    }
  }, [inventoryFlightId, isAuthorized]);

  useEffect(() => {
    if (tab === 'inventory') void loadSeatMap();
  }, [tab, loadSeatMap]);

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-[#0B1B2E]">Airline staff sign-in required</h1>
        <p className="mt-2 text-sm text-slate-600">
          Flight schedules, seat inventory, and reservation management require an authorized staff or administrator account.
        </p>
        <button
          type="button"
          onClick={() => openAuthModal('login', 'Sign in with an authorized staff or admin account.')}
          className="mt-6 cursor-pointer rounded-lg bg-[#0B1B2E] px-5 py-2.5 text-sm font-medium text-white"
        >
          Sign in
        </button>
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-[#0B1B2E]">Staff access restricted</h1>
        <p className="mt-2 text-sm text-slate-600">
          You are signed in as <strong className="capitalize">{user.role}</strong> ({user.email}). Contact an administrator to request staff permissions.
        </p>
      </div>
    );
  }

  const handleCreateFlight = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/staff/flights', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          flightNumber: newFlightNo,
          routeId: Number(newRouteId),
          aircraftId: Number(newAircraftId),
          departureTime: new Date(newDep).toISOString(),
          arrivalTime: new Date(newArr).toISOString(),
          basePriceCents: Math.round(newBaseDollars * 100),
          gate: newGate,
        }),
      });
      setShowCreateFlight(false);
      setNotice(`Flight ${newFlightNo.toUpperCase()} created with 4 fare tiers and full seat inventory.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create flight.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editTarget) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ warning: string | null }>(`/staff/flights/${editTarget.id}`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify({
          status: editStatus,
          gate: editGate,
          basePriceCents: Math.round(editPriceDollars * 100),
        }),
      });
      setNotice(
        res.warning
          ? `Updated ${editTarget.flightNumber}. Warning: ${res.warning}`
          : `Updated ${editTarget.flightNumber} successfully.`,
      );
      setEditTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update flight.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSeatRestriction = async (seat: SeatItem) => {
    if (seat.status === 'occupied') {
      setError(`Seat ${seat.seatNumber} is assigned to a confirmed passenger and cannot be restricted.`);
      return;
    }
    setError(null);
    const nextStatus = seat.status === 'restricted' ? 'available' : 'restricted';
    try {
      await apiRequest(`/staff/seats/${seat.id}`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify({
          status: nextStatus,
          restrictedReason: nextStatus === 'restricted' ? 'Staff operational block' : null,
        }),
      });
      setNotice(`Seat ${seat.seatNumber} marked ${nextStatus}.`);
      await loadSeatMap();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update seat.');
    }
  };

  const handleCreateRoute = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/staff/routes', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          originAirportId: Number(routeOriginId),
          destinationAirportId: Number(routeDestId),
          distanceKm: Number(routeDist),
          defaultDurationMin: Number(routeDur),
        }),
      });
      setNotice('New route added to catalog.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create route.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0B1B2E] sm:text-3xl">
            Staff flight operations
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage schedules, seat inventory, routes, and review passenger reservations. Every action is audit-logged.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateFlight(true)}
          className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 text-sm font-medium text-white hover:bg-[#1E40AF]"
        >
          <Plus className="h-4 w-4" />
          Schedule flight
        </button>
      </div>

      {/* Tabs */}
      <div className="mt-6 flex flex-wrap gap-1 border-b border-slate-200">
        {[
          { id: 'flights', label: `Flights (${flights.length})` },
          { id: 'inventory', label: 'Seat inventory' },
          { id: 'routes', label: `Routes & fleet (${routes.length})` },
          { id: 'reservations', label: `Reservations (${bookings.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`cursor-pointer border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
              tab === t.id
                ? 'border-[#1D4ED8] text-[#0B1B2E]'
                : 'border-transparent text-slate-600 hover:text-[#0B1B2E]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mt-5 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="mt-5 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Flights Tab */}
      {tab === 'flights' && (
        <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-3">Flight</th>
                <th className="px-4 py-3">Route</th>
                <th className="px-4 py-3">Departure (UTC)</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Seats</th>
                <th className="px-4 py-3 text-right">Bookings</th>
                <th className="px-4 py-3 text-right">Revenue</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {flights.map((fl) => (
                <tr key={fl.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono font-medium text-[#0B1B2E]">
                    {fl.flightNumber}
                    <div className="font-sans text-xs font-normal text-slate-500">
                      Gate {fl.gate || 'TBD'} · {fl.aircraft?.code}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900">
                    {fl.origin?.code} → {fl.destination?.code}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums">
                    {formatDateShort(fl.departureTime)} · {formatTime(fl.departureTime)}
                  </td>
                  <td className="px-4 py-3 capitalize">
                    <span
                      className={`text-xs font-medium ${
                        fl.status === 'cancelled'
                          ? 'text-red-700'
                          : fl.status === 'delayed'
                            ? 'text-amber-700'
                            : 'text-slate-700'
                      }`}
                    >
                      {fl.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700">
                    {fl.occupiedSeats}/{fl.totalSeats}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700">
                    {fl.activeBookingsCount}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs font-medium tabular-nums text-[#0B1B2E]">
                    {formatMoney(fl.revenueCents)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setEditTarget(fl);
                        setEditStatus(fl.status);
                        setEditGate(fl.gate || 'TBD');
                        setEditPriceDollars(Math.round(fl.basePriceCents / 100));
                      }}
                      className="cursor-pointer rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Manage
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Seat Inventory Tab */}
      {tab === 'inventory' && (
        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0B1B2E]">Seat inventory control</h2>
              <p className="text-xs text-slate-600">
                Click any available or restricted seat to toggle crew/operational block status. Occupied seats are locked.
              </p>
            </div>
            <select
              value={inventoryFlightId}
              onChange={(e) => setInventoryFlightId(Number(e.target.value))}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              {flights.map((fl) => (
                <option key={fl.id} value={fl.id}>
                  {fl.flightNumber} · {fl.origin?.code} → {fl.destination?.code} ({formatDateShort(fl.departureTime)})
                </option>
              ))}
            </select>
          </div>

          {seatMap ? (
            <div className="mt-6 grid grid-cols-6 gap-2 sm:grid-cols-10 md:grid-cols-12">
              {seatMap.seats.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => void handleToggleSeatRestriction(s)}
                  disabled={s.status === 'occupied'}
                  className={`cursor-pointer rounded-md border py-2 font-mono text-xs font-medium transition-colors ${
                    s.status === 'occupied'
                      ? 'cursor-not-allowed border-slate-300 bg-slate-200 text-slate-500'
                      : s.status === 'restricted'
                        ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100'
                        : 'border-slate-300 bg-white text-slate-800 hover:border-[#1D4ED8] hover:bg-blue-50'
                  }`}
                >
                  <div>{s.seatNumber}</div>
                  <div className="text-[9px] font-sans font-normal capitalize">{s.status}</div>
                </button>
              ))}
            </div>
          ) : (
            <div className="mt-6 text-sm text-slate-500">Select a flight to inspect seats.</div>
          )}
        </div>
      )}

      {/* Routes & Fleet Tab */}
      {tab === 'routes' && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8">
            <h2 className="font-display text-lg font-semibold text-[#0B1B2E]">Active routes</h2>
            <div className="mt-4 divide-y divide-slate-100 text-sm">
              {routes.map((r) => (
                <div key={r.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <span className="font-mono font-semibold text-[#0B1B2E]">
                      {r.origin?.code} → {r.destination?.code}
                    </span>
                    <span className="ml-2 text-xs text-slate-500">
                      {r.origin?.city} to {r.destination?.city}
                    </span>
                  </div>
                  <div className="font-mono text-xs text-slate-600 tabular-nums">
                    {r.distanceKm.toLocaleString()} km · {r.defaultDurationMin} min
                  </div>
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={(e) => void handleCreateRoute(e)} className="h-fit rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4">
            <h2 className="font-display text-lg font-semibold text-[#0B1B2E]">Add new route</h2>
            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Origin airport</label>
                <select
                  value={routeOriginId}
                  onChange={(e) => setRouteOriginId(Number(e.target.value))}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {airports.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.city}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Destination airport</label>
                <select
                  value={routeDestId}
                  onChange={(e) => setRouteDestId(Number(e.target.value))}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  {airports.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.city}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Distance (km)</label>
                  <input
                    type="number"
                    min={100}
                    value={routeDist}
                    onChange={(e) => setRouteDist(Number(e.target.value))}
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Duration (min)</label>
                  <input
                    type="number"
                    min={30}
                    value={routeDur}
                    onChange={(e) => setRouteDur(Number(e.target.value))}
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] w-full cursor-pointer rounded-lg bg-[#0B1B2E] text-sm font-medium text-white hover:bg-[#152B46] disabled:opacity-60"
              >
                Create route
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reservations Tab */}
      {tab === 'reservations' && (
        <div className="mt-6 space-y-4">
          <div className="relative max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search PNR or contact email..."
              value={bookingSearch}
              onChange={(e) => setBookingSearch(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm"
            />
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Flight</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Seats</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bookings.map((bk) => (
                  <tr key={bk.id}>
                    <td className="px-4 py-3 font-mono font-medium text-[#0B1B2E]">{bk.reference}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">{bk.contactEmail}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">
                      {bk.flight?.flightNumber} · {bk.flight?.origin?.code}→{bk.flight?.destination?.code}
                    </td>
                    <td className="px-4 py-3 capitalize text-xs font-medium text-slate-700">
                      {bk.status.replace('_', ' ')}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {bk.passengers.map((p) => p.seatNumber || '—').join(', ')}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-medium tabular-nums text-[#0B1B2E]">
                      {formatMoney(bk.totalAmountCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Flight Modal */}
      {showCreateFlight && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B2E]/60 p-4 backdrop-blur-xs">
          <form onSubmit={(e) => void handleCreateFlight(e)} className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <h2 className="font-display text-xl font-semibold text-[#0B1B2E]">Schedule new flight</h2>
              <button type="button" onClick={() => setShowCreateFlight(false)} className="cursor-pointer rounded p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Flight number</label>
                <input type="text" required value={newFlightNo} onChange={(e) => setNewFlightNo(e.target.value)} className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm uppercase" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Gate</label>
                <input type="text" value={newGate} onChange={(e) => setNewGate(e.target.value)} className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Route</label>
                <select value={newRouteId} onChange={(e) => setNewRouteId(Number(e.target.value))} className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                  {routes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.origin?.code} ({r.origin?.city}) → {r.destination?.code} ({r.destination?.city})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Aircraft</label>
                <select value={newAircraftId} onChange={(e) => setNewAircraftId(Number(e.target.value))} className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                  {aircraftList.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.model}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Base price (USD)</label>
                <input type="number" min={50} value={newBaseDollars} onChange={(e) => setNewBaseDollars(Number(e.target.value))} className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Departure (UTC)</label>
                <input type="datetime-local" required value={newDep} onChange={(e) => setNewDep(e.target.value)} className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-xs" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Arrival (UTC)</label>
                <input type="datetime-local" required value={newArr} onChange={(e) => setNewArr(e.target.value)} className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-xs" />
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setShowCreateFlight(false)} className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="cursor-pointer rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
                Create flight
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manage / Cancel Flight Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B2E]/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="font-display text-xl font-semibold text-[#0B1B2E]">
              Manage flight {editTarget.flightNumber}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {editTarget.origin?.code} → {editTarget.destination?.code} · {formatDateShort(editTarget.departureTime)}
            </p>

            {editTarget.activeBookingsCount > 0 && (
              <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <strong>Impact warning:</strong> This flight currently has{' '}
                <span className="font-mono font-semibold">{editTarget.activeBookingsCount}</span> active reservation(s).
                Cancelling or delaying will be flagged in the audit trail.
              </div>
            )}

            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Status</label>
                <select value={editStatus} onChange={(e) => setEditStatus(e.target.value as StaffFlightRow['status'])} className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                  <option value="scheduled">Scheduled</option>
                  <option value="boarding">Boarding</option>
                  <option value="delayed">Delayed</option>
                  <option value="cancelled">Cancelled</option>
                  <option value="completed">Completed</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Gate</label>
                  <input type="text" value={editGate} onChange={(e) => setEditGate(e.target.value)} className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Base price (USD)</label>
                  <input type="number" min={50} value={editPriceDollars} onChange={(e) => setEditPriceDollars(Number(e.target.value))} className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm" />
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setEditTarget(null)} className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700">
                Close
              </button>
              <button type="button" disabled={busy} onClick={() => void handleSaveEdit()} className="cursor-pointer rounded-lg bg-[#0B1B2E] px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
                Save changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
