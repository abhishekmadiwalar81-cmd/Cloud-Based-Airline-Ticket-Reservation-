import { useEffect, useState } from 'react';
import { AuthProvider } from './context/AuthContext.tsx';
import { Navbar, type AppView } from './components/Navbar.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { LandingView } from './components/LandingView.tsx';
import { SearchResultsView } from './components/SearchResultsView.tsx';
import { BookingFlowView } from './components/BookingFlowView.tsx';
import { MyTripsView } from './components/MyTripsView.tsx';
import { StaffConsoleView } from './components/StaffConsoleView.tsx';
import { AdminDashboardView } from './components/AdminDashboardView.tsx';
import { AudioGuideView } from './components/AudioGuideView.tsx';
import { apiRequest } from './lib/api.ts';
import type { Airport, FlightSummary, SearchQuery } from './types.ts';

function MeridianApp() {
  const [view, setView] = useState<AppView>('landing');
  const [airports, setAirports] = useState<Airport[]>([]);
  const [searchQuery, setSearchQuery] = useState<SearchQuery>({
    origin: '',
    destination: '',
    date: '',
    passengers: 1,
  });
  const [selectedFlight, setSelectedFlight] = useState<FlightSummary | null>(null);
  const [selectedPassengers, setSelectedPassengers] = useState(1);

  useEffect(() => {
    void apiRequest<{ data: Airport[] }>('/airports')
      .then((res) => setAirports(res.data))
      .catch(() => {});
  }, []);

  const handleSearch = (query: SearchQuery) => {
    setSearchQuery(query);
    setView('results');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectFlight = (flight: FlightSummary, passengers: number) => {
    setSelectedFlight(flight);
    setSelectedPassengers(passengers);
    setView('booking');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigate = (next: AppView) => {
    setView(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F8FB] text-[#0F172A]">
      <Navbar currentView={view} onNavigate={handleNavigate} />

      <main className="flex-1">
        {view === 'landing' && (
          <LandingView
            airports={airports}
            onSearch={handleSearch}
            onBrowseAll={() =>
              handleSearch({ origin: '', destination: '', date: '', passengers: 1 })
            }
          />
        )}

        {view === 'results' && (
          <SearchResultsView
            airports={airports}
            initialQuery={searchQuery}
            onSelectFlight={handleSelectFlight}
          />
        )}

        {view === 'booking' && selectedFlight && (
          <BookingFlowView
            flight={selectedFlight}
            initialPassengers={selectedPassengers}
            onBackToResults={() => handleNavigate('results')}
            onGoToTrips={() => handleNavigate('trips')}
          />
        )}

        {view === 'trips' && (
          <MyTripsView
            onSearchFlights={() =>
              handleSearch({ origin: '', destination: '', date: '', passengers: 1 })
            }
          />
        )}

        {view === 'staff' && <StaffConsoleView />}

        {view === 'admin' && <AdminDashboardView />}

        {view === 'audio' && <AudioGuideView />}
      </main>

      <footer className="no-print border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 px-4 py-8 text-xs text-slate-500 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-display text-sm font-semibold text-[#0B1B2E]">Meridian Air</span>
            <span aria-hidden="true">·</span>
            <span>Airline reservation platform</span>
            <span aria-hidden="true">·</span>
            <span>Payments & email currently run in sandbox mode</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => handleNavigate('results')}
              className="cursor-pointer hover:text-[#0B1B2E]"
            >
              Flights
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('trips')}
              className="cursor-pointer hover:text-[#0B1B2E]"
            >
              My Trips
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('audio')}
              className="cursor-pointer hover:text-[#0B1B2E]"
            >
              Audio Guide
            </button>
            <a href="/api/docs" target="_blank" rel="noreferrer" className="hover:text-[#0B1B2E]">
              Swagger API Docs
            </a>
            <a href="/api/openapi.json" target="_blank" rel="noreferrer" className="hover:text-[#0B1B2E]">
              OpenAPI JSON
            </a>
          </div>
        </div>
      </footer>

      <AuthModal />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MeridianApp />
    </AuthProvider>
  );
}
