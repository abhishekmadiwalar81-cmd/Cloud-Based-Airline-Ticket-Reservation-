import { useState } from 'react';
import { Menu, X, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';

export type AppView = 'landing' | 'results' | 'booking' | 'trips' | 'staff' | 'admin' | 'audio';

interface NavbarProps {
  currentView: AppView;
  onNavigate: (view: AppView) => void;
}

export function Navbar({ currentView, onNavigate }: NavbarProps) {
  const { user, openAuthModal, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: Array<{ label: string; view: AppView }> = [
    { label: 'Flights', view: 'results' },
    { label: 'My Trips', view: 'trips' },
    { label: 'Staff', view: 'staff' },
    { label: 'Admin', view: 'admin' },
    { label: 'Audio Guide', view: 'audio' },
  ];

  const handleNav = (view: AppView) => {
    setMobileOpen(false);
    onNavigate(view);
  };

  return (
    <header className="no-print sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => handleNav('landing')}
          className="font-display cursor-pointer whitespace-nowrap shrink-0 text-lg font-bold tracking-tight text-[#0B1B2E] transition-opacity hover:opacity-80"
        >
          Meridian Air
        </button>

        {/* Zone 2: Clean single-line text nav links */}
        <nav className="hidden items-center gap-7 md:flex" aria-label="Primary navigation">
          {navItems.map((item) => {
            const active = currentView === item.view || (item.view === 'results' && currentView === 'booking');
            return (
              <button
                key={item.view}
                type="button"
                onClick={() => handleNav(item.view)}
                className={`cursor-pointer whitespace-nowrap shrink-0 border-b-2 py-5 text-sm font-medium transition-colors ${
                  active
                    ? 'border-[#1D4ED8] text-[#0B1B2E]'
                    : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-[#0B1B2E]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex shrink-0 items-center gap-3">
          {user ? (
            <button
              type="button"
              onClick={() => void logout()}
              className="hidden cursor-pointer items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 md:inline-flex"
              title={`Signed in as ${user.email} (${user.role})`}
            >
              <span className="max-w-[140px] truncate">{user.fullName}</span>
              <span className="text-slate-400">·</span>
              <span className="capitalize text-slate-500">{user.role}</span>
              <LogOut className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="hidden cursor-pointer whitespace-nowrap shrink-0 rounded-lg bg-[#0B1B2E] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#152B46] md:inline-flex"
            >
              Sign in
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-700 md:hidden"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-4 md:hidden">
          <div className="flex flex-col gap-1">
            {navItems.map((item) => (
              <button
                key={item.view}
                type="button"
                onClick={() => handleNav(item.view)}
                className={`min-h-[44px] cursor-pointer rounded-lg px-3 text-left text-sm font-medium ${
                  currentView === item.view ? 'bg-slate-100 text-[#0B1B2E]' : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                {item.label}
              </button>
            ))}
            <a
              href="/api/docs"
              target="_blank"
              rel="noreferrer"
              className="flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              API Docs
            </a>
          </div>
          <div className="mt-4 border-t border-slate-200 pt-4">
            {user ? (
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-900">{user.fullName}</div>
                  <div className="truncate text-xs text-slate-500">
                    {user.email} · <span className="capitalize">{user.role}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    void logout();
                  }}
                  className="shrink-0 cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700"
                >
                  Sign out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  openAuthModal('login');
                }}
                className="min-h-[44px] w-full cursor-pointer rounded-lg bg-[#0B1B2E] px-4 py-2 text-sm font-medium text-white"
              >
                Sign in or register
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
