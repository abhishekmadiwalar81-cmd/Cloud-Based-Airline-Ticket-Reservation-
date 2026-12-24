import { useEffect, useState, useCallback } from 'react';
import { SlidersHorizontal, ArrowRight, RotateCcw, AlertCircle } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  formatDateShort,
  formatDuration,
  formatMoney,
  formatTime,
  type Airport,
  type FlightSummary,
  type SearchQuery,
} from '../types.ts';

interface SearchResultsViewProps {
  airports: Airport[];
  initialQuery: SearchQuery;
  onSelectFlight: (flight: FlightSummary, passengers: number) => void;
}

export function SearchResultsView({ airports, initialQuery, onSelectFlight }: SearchResultsViewProps) {
  const [origin, setOrigin] = useState(initialQuery.origin);
  const [destination, setDestination] = useState(initialQuery.destination);
  const [date, setDate] = useState(initialQuery.date);
  const [passengers, setPassengers] = useState(initialQuery.passengers || 1);

  const [maxPriceDollars, setMaxPriceDollars] = useState<number>(2000);
  const [stops, setStops] = useState<string>('');
  const [maxDurationHours, setMaxDurationHours] = useState<number>(20);
  const [timeOfDay, setTimeOfDay] = useState<string>('');
  const [sort, setSort] = useState<string>('departure_asc');
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const [flights, setFlights] = useState<FlightSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(initialQuery.origin);
    setDestination(initialQuery.destination);
    setDate(initialQuery.date);
    setPassengers(initialQuery.passengers || 1);
  }, [initialQuery]);

  const fetchFlights = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (origin) qs.set('origin', origin);
      if (destination) qs.set('destination', destination);
      if (date) qs.set('date', date);
      if (maxPriceDollars < 2000) qs.set('maxPrice', String(maxPriceDollars * 100));
      if (stops !== '') qs.set('stops', stops);
      if (maxDurationHours < 20) qs.set('maxDuration', String(maxDurationHours * 60));
      if (timeOfDay) qs.set('timeOfDay', timeOfDay);
      if (sort) qs.set('sort', sort);
      qs.set('limit', '50');

      const res = await apiRequest<{ data: FlightSummary[]; pagination: { total: number } }>(
        `/flights?${qs.toString()}`,
      );
      setFlights(res.data);
      setTotal(res.pagination.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load flights.');
    } finally {
      setLoading(false);
    }
  }, [origin, destination, date, maxPriceDollars, stops, maxDurationHours, timeOfDay, sort]);

  useEffect(() => {
    void fetchFlights();
  }, [fetchFlights]);

  const resetFilters = () => {
    setOrigin('');
    setDestination('');
    setDate('');
    setMaxPriceDollars(2000);
    setStops('');
    setMaxDurationHours(20);
    setTimeOfDay('');
    setSort('departure_asc');
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      {/* Compact Search Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="block text-xs font-medium text-slate-600">From</label>
            <select
              value={origin}
              onChange={(e) => setOrigin(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
            >
              <option value="">All origins</option>
              {airports.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.city} ({a.code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">To</label>
            <select
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
            >
              <option value="">All destinations</option>
              {airports.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.city} ({a.code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Travelers</label>
            <select
              value={passengers}
              onChange={(e) => setPassengers(Number(e.target.value))}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
            >
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? 'traveler' : 'travelers'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">Sort by</label>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
            >
              <option value="departure_asc">Earliest departure</option>
              <option value="price_asc">Lowest fare</option>
              <option value="price_desc">Highest fare</option>
              <option value="duration_asc">Shortest duration</option>
            </select>
          </div>
        </div>
      </div>

      {/* Results Header */}
      <div className="mt-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0B1B2E]">
            Available flights
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            <span className="font-mono font-medium tabular-nums">{total}</span> matching departures
            {origin ? ` from ${origin}` : ''}
            {destination ? ` to ${destination}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowMobileFilters((v) => !v)}
          className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 lg:hidden"
        >
          <SlidersHorizontal className="h-4 w-4" />
          Filters
        </button>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Sidebar Filters */}
        <aside
          className={`${
            showMobileFilters ? 'block' : 'hidden'
          } h-fit rounded-xl border border-slate-200 bg-white p-5 lg:col-span-3 lg:block`}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#0B1B2E]">Filters</h2>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>

          <div className="mt-5 space-y-5 border-t border-slate-200 pt-5">
            <div>
              <div className="flex items-baseline justify-between text-xs font-medium text-slate-700">
                <label htmlFor="filter-price">Max price</label>
                <span className="font-mono tabular-nums">${maxPriceDollars}</span>
              </div>
              <input
                id="filter-price"
                type="range"
                min={250}
                max={2000}
                step={50}
                value={maxPriceDollars}
                onChange={(e) => setMaxPriceDollars(Number(e.target.value))}
                className="mt-2 w-full accent-[#1D4ED8]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Stops</label>
              <div className="mt-2 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
                {[
                  { label: 'Any', val: '' },
                  { label: 'Nonstop', val: '0' },
                  { label: '≤ 1 stop', val: '1' },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setStops(opt.val)}
                    className={`cursor-pointer rounded-md py-1.5 text-xs font-medium transition-colors ${
                      stops === opt.val ? 'bg-white text-[#0B1B2E] shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-baseline justify-between text-xs font-medium text-slate-700">
                <label htmlFor="filter-duration">Max duration</label>
                <span className="font-mono tabular-nums">{maxDurationHours}h</span>
              </div>
              <input
                id="filter-duration"
                type="range"
                min={5}
                max={20}
                step={1}
                value={maxDurationHours}
                onChange={(e) => setMaxDurationHours(Number(e.target.value))}
                className="mt-2 w-full accent-[#1D4ED8]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Departure time (UTC)</label>
              <div className="mt-2 flex flex-col gap-1.5">
                {[
                  { label: 'Any time', val: '' },
                  { label: 'Morning (05:00 – 11:59)', val: 'morning' },
                  { label: 'Afternoon (12:00 – 16:59)', val: 'afternoon' },
                  { label: 'Evening (17:00 – 20:59)', val: 'evening' },
                  { label: 'Night (21:00 – 04:59)', val: 'night' },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setTimeOfDay(opt.val)}
                    className={`cursor-pointer rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                      timeOfDay === opt.val
                        ? 'bg-[#0B1B2E] text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </aside>

        {/* Flight Results List */}
        <div className="space-y-4 lg:col-span-9">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-32 animate-pulse rounded-xl border border-slate-200 bg-white"
                />
              ))}
            </div>
          ) : flights.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
              <h3 className="font-display text-lg font-semibold text-[#0B1B2E]">
                No flights match these filters
              </h3>
              <p className="mt-1.5 text-sm text-slate-600">
                Try clearing the departure date, widening your price ceiling, or selecting another route.
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="mt-5 cursor-pointer rounded-lg bg-[#0B1B2E] px-4 py-2 text-sm font-medium text-white"
              >
                Clear all filters
              </button>
            </div>
          ) : (
            flights.map((flight) => {
              const basicFare = flight.fares[0];
              const classicFare = flight.fares.find((f) => f.tier === 'standard');
              return (
                <article
                  key={flight.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
                >
                  <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-semibold text-[#0B1B2E]">
                          {flight.flightNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDateShort(flight.departureTime)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{flight.aircraft?.model || 'Widebody Jet'}</span>
                        {flight.status === 'delayed' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-amber-700">Delayed</span>
                          </>
                        )}
                      </div>

                      <div className="mt-3 flex items-center gap-4 sm:gap-8">
                        <div>
                          <div className="font-mono text-2xl font-semibold text-[#0B1B2E] tabular-nums">
                            {formatTime(flight.departureTime)}
                          </div>
                          <div className="text-xs font-medium text-slate-600">
                            {flight.origin?.code} · {flight.origin?.city}
                          </div>
                        </div>

                        <div className="flex min-w-[100px] flex-1 flex-col items-center">
                          <span className="font-mono text-xs text-slate-500 tabular-nums">
                            {formatDuration(flight.durationMinutes)}
                          </span>
                          <div className="my-1.5 flex w-full max-w-[180px] items-center">
                            <div className="h-px flex-1 bg-slate-300" />
                            <div className="mx-1 h-1.5 w-1.5 rounded-full bg-slate-400" />
                            <div className="h-px flex-1 bg-slate-300" />
                          </div>
                          <span className="text-xs text-slate-500">
                            {flight.stops === 0
                              ? 'Nonstop'
                              : `${flight.stops} stop${flight.stopoverAirport ? ` (${flight.stopoverAirport})` : ''}`}
                          </span>
                        </div>

                        <div className="text-right">
                          <div className="font-mono text-2xl font-semibold text-[#0B1B2E] tabular-nums">
                            {formatTime(flight.arrivalTime)}
                          </div>
                          <div className="text-xs font-medium text-slate-600">
                            {flight.destination?.code} · {flight.destination?.city}
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span>
                          Light: {basicFare?.carryOnKg ?? 7} kg carry-on
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Classic: {classicFare?.checkedBagCount ?? 1}×{classicFare?.checkedBagKg ?? 23} kg checked
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {flight.availableSeats} seats left
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-4 md:flex-col md:items-end md:border-l md:border-t-0 md:pl-6 md:pt-0">
                      <div className="md:text-right">
                        <div className="text-xs text-slate-500">From</div>
                        <div className="font-mono text-2xl font-bold text-[#0B1B2E] tabular-nums">
                          {formatMoney(flight.lowestPriceCents)}
                        </div>
                        <div className="text-xs text-slate-500">per traveler</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectFlight(flight, passengers)}
                        disabled={flight.availableSeats < passengers}
                        className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#1D4ED8] px-4 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:bg-slate-300"
                      >
                        Select flight
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
