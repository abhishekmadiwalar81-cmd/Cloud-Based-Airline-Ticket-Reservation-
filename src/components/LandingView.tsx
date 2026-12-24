import { useState, type FormEvent } from 'react';
import { ArrowLeftRight, Search, ArrowRight } from 'lucide-react';
import type { Airport, SearchQuery } from '../types.ts';

interface LandingViewProps {
  airports: Airport[];
  onSearch: (query: SearchQuery) => void;
  onBrowseAll: () => void;
}

const DESTINATIONS = [
  {
    code: 'HND',
    origin: 'SFO',
    city: 'Tokyo',
    country: 'Japan',
    tagline: 'Nonstop from San Francisco · 11h 00m',
    fromPrice: '$740',
    image: '/src/assets/images/dest_tokyo_1798094039868.jpg',
    alt: 'Tokyo skyline at twilight with Mount Fuji across the bay',
  },
  {
    code: 'ZRH',
    origin: 'SFO',
    city: 'Zurich',
    country: 'Switzerland',
    tagline: 'Alpine gateway · Direct overnight service',
    fromPrice: '$785',
    image: '/src/assets/images/dest_zurich_1798094037321.jpg',
    alt: 'Zurich lakeside promenade in late afternoon sunlight',
  },
  {
    code: 'SIN',
    origin: 'SFO',
    city: 'Singapore',
    country: 'Singapore',
    tagline: 'Daily widebody departure · A350-900',
    fromPrice: '$890',
    image: '/src/assets/images/dest_singapore_1798094039295.jpg',
    alt: 'Singapore harbor skyline reflected in calm water at dusk',
  },
  {
    code: 'LHR',
    origin: 'JFK',
    city: 'London',
    country: 'United Kingdom',
    tagline: 'Multiple weekly departures from SFO & JFK',
    fromPrice: '$520',
    image: '/src/assets/images/dest_london_1798094040075.jpg',
    alt: 'River Thames and stone bridge in London under morning sky',
  },
];

export function LandingView({ airports, onSearch, onBrowseAll }: LandingViewProps) {
  const [origin, setOrigin] = useState('SFO');
  const [destination, setDestination] = useState('');
  const [date, setDate] = useState('');
  const [passengers, setPassengers] = useState(1);

  const handleSwap = () => {
    setOrigin(destination);
    setDestination(origin);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSearch({ origin, destination, date, passengers });
  };

  return (
    <div className="bg-[#F6F8FB]">
      {/* Hero Banner */}
      <section className="relative overflow-hidden bg-[#0B1B2E]">
        <img
          src="/src/assets/images/hero_airline_wing_1798094039731.jpg"
          alt="View over an airliner wing gliding above clouds at dusk"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover object-center opacity-85"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B1B2E] via-[#0B1B2E]/65 to-[#0B1B2E]/40" />

        <div className="relative mx-auto max-w-7xl px-4 pb-16 pt-20 sm:px-6 lg:px-8 lg:pb-24 lg:pt-28">
          <div className="max-w-2xl">
            <h1
              className="font-display text-4xl font-bold leading-[1.08] tracking-tight text-white sm:text-5xl lg:text-[3.5rem]"
              style={{ textWrap: 'balance' }}
            >
              Direct long-haul flights built for calm arrival.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-200 sm:text-lg">
              Reserve nonstop routes across North America, Europe, and Asia with live seat selection,
              expiring holds, and transparent fare conditions.
            </p>
          </div>

          {/* Search Form Panel */}
          <form
            onSubmit={handleSubmit}
            className="mt-10 rounded-xl border border-white/15 bg-white p-4 shadow-xl sm:p-5"
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
              <div className="md:col-span-3">
                <label htmlFor="search-origin" className="block text-xs font-medium text-slate-600">
                  From
                </label>
                <select
                  id="search-origin"
                  value={origin}
                  onChange={(e) => setOrigin(e.target.value)}
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                >
                  <option value="">Any departure</option>
                  {airports.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.city} ({a.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="hidden justify-center pb-1 md:col-span-1 md:flex">
                <button
                  type="button"
                  onClick={handleSwap}
                  className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 hover:text-[#0B1B2E]"
                  aria-label="Swap origin and destination"
                >
                  <ArrowLeftRight className="h-4 w-4" />
                </button>
              </div>

              <div className="md:col-span-3">
                <label htmlFor="search-dest" className="block text-xs font-medium text-slate-600">
                  To
                </label>
                <select
                  id="search-dest"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                >
                  <option value="">Anywhere</option>
                  {airports.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.city} ({a.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <label htmlFor="search-date" className="block text-xs font-medium text-slate-600">
                  Departure date
                </label>
                <input
                  id="search-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div className="md:col-span-1">
                <label htmlFor="search-pax" className="block text-xs font-medium text-slate-600">
                  Travelers
                </label>
                <select
                  id="search-pax"
                  value={passengers}
                  onChange={(e) => setPassengers(Number(e.target.value))}
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-medium text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                >
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <button
                  type="submit"
                  className="flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#1D4ED8] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E40AF]"
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                  Search flights
                </button>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>Leave date empty to browse all upcoming departures across our network.</span>
              <button
                type="button"
                onClick={onBrowseAll}
                className="cursor-pointer font-medium text-[#1D4ED8] hover:underline"
              >
                View full schedule
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* Operating Proof Strip */}
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-6 px-4 py-8 sm:px-6 lg:grid-cols-4 lg:px-8">
          <div>
            <div className="font-mono text-2xl font-semibold text-[#0B1B2E] tabular-nums">12</div>
            <div className="mt-1 text-sm text-slate-600">International & transcontinental routes</div>
          </div>
          <div>
            <div className="font-mono text-2xl font-semibold text-[#0B1B2E] tabular-nums">10 min</div>
            <div className="mt-1 text-sm text-slate-600">Protected seat hold window at checkout</div>
          </div>
          <div>
            <div className="font-mono text-2xl font-semibold text-[#0B1B2E] tabular-nums">4</div>
            <div className="mt-1 text-sm text-slate-600">Clear fare tiers with baggage rules</div>
          </div>
          <div>
            <div className="font-mono text-2xl font-semibold text-[#0B1B2E] tabular-nums">100%</div>
            <div className="mt-1 text-sm text-slate-600">Instant digital e-ticket & refund rules</div>
          </div>
        </div>
      </section>

      {/* Destination Highlights */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#0B1B2E] sm:text-3xl">
              Featured destinations
            </h2>
            <p className="mt-2 max-w-xl text-sm text-slate-600 sm:text-base">
              Select a city to view live departures, compare Economy Light through Business Suite, and reserve seats.
            </p>
          </div>
          <button
            type="button"
            onClick={onBrowseAll}
            className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-sm font-medium text-[#1D4ED8] hover:underline"
          >
            Browse all routes
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {DESTINATIONS.map((dest) => (
            <button
              key={dest.code}
              type="button"
              onClick={() =>
                onSearch({ origin: '', destination: dest.code, date: '', passengers: 1 })
              }
              className="group cursor-pointer overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition-transform duration-200 hover:-translate-y-0.5 hover:border-slate-300"
            >
              <div className="aspect-[4/3] w-full overflow-hidden bg-slate-200">
                <img
                  src={dest.image}
                  alt={dest.alt}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
              </div>
              <div className="p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-display text-lg font-semibold text-[#0B1B2E]">{dest.city}</h3>
                  <span className="font-mono text-sm font-semibold text-[#0B1B2E] tabular-nums">
                    {dest.fromPrice}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {dest.country} · <span className="font-mono">{dest.code}</span>
                </p>
                <p className="mt-2.5 text-xs leading-relaxed text-slate-600">{dest.tagline}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Cabin Experience Split */}
      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-stretch gap-0 lg:grid-cols-12">
          <div className="aspect-[16/9] overflow-hidden bg-slate-200 lg:col-span-7 lg:aspect-auto">
            <img
              src="/src/assets/images/cabin_business_class_1798094042464.jpg"
              alt="Minimalist Meridian Air Business Suite interior with charcoal wool seats and oak side table"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="flex flex-col justify-center px-6 py-12 sm:px-10 lg:col-span-5 lg:py-16">
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#0B1B2E] sm:text-3xl">
              Clear fare options before you commit
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-slate-600 sm:text-base">
              Every Meridian Air itinerary displays carry-on limits, checked baggage allowance, change fees,
              and refund eligibility up front. Business Suite includes two 32 kg bags, priority lounge entry,
              and complimentary seat selection.
            </p>
            <dl className="mt-8 space-y-4 border-t border-slate-200 pt-6 text-sm">
              <div className="flex items-baseline justify-between gap-4">
                <dt className="font-medium text-slate-900">01. Live Seat Holds</dt>
                <dd className="text-right text-slate-500">Locked server-side during checkout</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="font-medium text-slate-900">02. Double-Booking Protection</dt>
                <dd className="text-right text-slate-500">Atomic seat claim on confirmation</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="font-medium text-slate-900">03. Idempotent Payments</dt>
                <dd className="text-right text-slate-500">Safe retries with zero duplicates</dd>
              </div>
            </dl>
            <div className="mt-8">
              <button
                type="button"
                onClick={onBrowseAll}
                className="cursor-pointer rounded-lg bg-[#0B1B2E] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#152B46]"
              >
                Explore available flights
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
