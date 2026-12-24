import { useEffect, useState, useCallback } from 'react';
import { Search, AlertCircle, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  formatDateShort,
  formatMoney,
  type CancellationRecord,
  type UserProfile,
  type UserRole,
} from '../types.ts';

interface AdminMetrics {
  usersTotal: number;
  usersByRole: { traveler: number; staff: number; admin: number };
  flightsActive: number;
  flightsCancelled: number;
  routesActive: number;
  bookingsTotal: number;
  bookingsConfirmed: number;
  bookingsCancelledOrRefunded: number;
  grossRevenueCents: number;
  totalRefundedCents: number;
  netRevenueCents: number;
  loadFactorPercent: number;
  integrations: Record<
    string,
    { provider: string; mode?: string; holdMinutes?: number; requiredEnv: string[] }
  >;
}

interface AuditEventRow {
  id: number;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export function AdminDashboardView() {
  const { user, openAuthModal } = useAuth();
  const [tab, setTab] = useState<'users' | 'cancellations' | 'audit' | 'integrations'>('users');
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [userPage, setUserPage] = useState(1);
  const [userTotalPages, setUserTotalPages] = useState(1);

  const [cancellations, setCancellations] = useState<CancellationRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditEventRow[]>([]);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isAdmin = user?.role === 'admin';

  const loadMetrics = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await apiRequest<{ data: AdminMetrics }>('/admin/metrics', { requireAuth: true });
      setMetrics(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load operational metrics.');
    }
  }, [isAdmin]);

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const qs = new URLSearchParams({ page: String(userPage), limit: '15' });
      if (userSearch) qs.set('q', userSearch);
      if (roleFilter) qs.set('role', roleFilter);
      const res = await apiRequest<{
        data: UserProfile[];
        pagination: { totalPages: number };
      }>(`/admin/users?${qs.toString()}`, { requireAuth: true });
      setUsers(res.data);
      setUserTotalPages(res.pagination.totalPages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load user directory.');
    }
  }, [isAdmin, userPage, userSearch, roleFilter]);

  const loadSecondary = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const [cRes, aRes] = await Promise.all([
        apiRequest<{ data: CancellationRecord[] }>('/admin/cancellations?limit=30', { requireAuth: true }),
        apiRequest<{ data: AuditEventRow[] }>('/admin/audit-events?limit=40', { requireAuth: true }),
      ]);
      setCancellations(cRes.data);
      setAuditLogs(aRes.data);
    } catch {
      // non-fatal background load
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadMetrics();
    void loadUsers();
    void loadSecondary();
  }, [loadMetrics, loadUsers, loadSecondary]);

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-[#0B1B2E]">Administrator sign-in required</h1>
        <p className="mt-2 text-sm text-slate-600">
          User role management, refund oversight, operational metrics, and audit logs require administrator access.
        </p>
        <button
          type="button"
          onClick={() => openAuthModal('login', 'Sign in with an administrator account.')}
          className="mt-6 cursor-pointer rounded-lg bg-[#0B1B2E] px-5 py-2.5 text-sm font-medium text-white"
        >
          Sign in
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-[#0B1B2E]">Administrator access restricted</h1>
        <p className="mt-2 text-sm text-slate-600">
          You are signed in as <strong className="capitalize">{user.role}</strong> ({user.email}). This dashboard is restricted to administrators.
        </p>
      </div>
    );
  }

  const handleRoleUpdate = async (target: UserProfile, role: UserRole) => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/admin/users/${target.id}/role`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify({ role }),
      });
      setNotice(`Updated ${target.email} role to ${role}.`);
      await Promise.all([loadUsers(), loadMetrics(), loadSecondary()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role update failed.');
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#0B1B2E] sm:text-3xl">
          Administrator dashboard
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Oversee roles, operational revenue, cancellations, audit events, and external provider modes.
        </p>
      </div>

      {/* KPI Strip */}
      {metrics && (
        <div className="mt-6 grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-3 lg:grid-cols-6">
          <div>
            <div className="text-xs text-slate-500">Net revenue</div>
            <div className="mt-1 font-mono text-xl font-bold text-[#0B1B2E] tabular-nums">
              {formatMoney(metrics.netRevenueCents)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Load factor</div>
            <div className="mt-1 font-mono text-xl font-bold text-[#0B1B2E] tabular-nums">
              {metrics.loadFactorPercent}%
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Confirmed bookings</div>
            <div className="mt-1 font-mono text-xl font-bold text-[#0B1B2E] tabular-nums">
              {metrics.bookingsConfirmed}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Active flights</div>
            <div className="mt-1 font-mono text-xl font-bold text-[#0B1B2E] tabular-nums">
              {metrics.flightsActive}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Refunded total</div>
            <div className="mt-1 font-mono text-xl font-bold text-slate-800 tabular-nums">
              {formatMoney(metrics.totalRefundedCents)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Accounts</div>
            <div className="mt-1 font-mono text-xl font-bold text-[#0B1B2E] tabular-nums">
              {metrics.usersTotal}
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="mt-6 flex flex-wrap gap-1 border-b border-slate-200">
        {[
          { id: 'users', label: 'Users & roles' },
          { id: 'cancellations', label: `Cancellations & refunds (${cancellations.length})` },
          { id: 'audit', label: `Audit log (${auditLogs.length})` },
          { id: 'integrations', label: 'Provider modes' },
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

      {/* Users & Roles */}
      {tab === 'users' && (
        <div className="mt-6 space-y-4">
          <div className="flex flex-wrap gap-3">
            <div className="relative min-w-[240px] flex-1 max-w-sm">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search name or email..."
                value={userSearch}
                onChange={(e) => {
                  setUserSearch(e.target.value);
                  setUserPage(1);
                }}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setUserPage(1);
              }}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="">All roles</option>
              <option value="traveler">Traveler</option>
              <option value="staff">Staff</option>
              <option value="admin">Admin</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Update role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-medium text-[#0B1B2E]">{u.fullName}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{u.email}</td>
                    <td className="px-4 py-3 capitalize text-xs font-medium text-slate-700">{u.role}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{u.isActive ? 'Active' : 'Disabled'}</td>
                    <td className="px-4 py-3 text-right">
                      <select
                        value={u.role}
                        disabled={u.id === user.id}
                        onChange={(e) => void handleRoleUpdate(u, e.target.value as UserRole)}
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs disabled:opacity-50"
                      >
                        <option value="traveler">Traveler</option>
                        <option value="staff">Staff</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-end gap-2 text-xs text-slate-600">
            <button
              type="button"
              disabled={userPage <= 1}
              onClick={() => setUserPage((p) => p - 1)}
              className="cursor-pointer rounded border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-50"
            >
              Previous
            </button>
            <span className="font-mono tabular-nums">
              Page {userPage} / {userTotalPages}
            </span>
            <button
              type="button"
              disabled={userPage >= userTotalPages}
              onClick={() => setUserPage((p) => p + 1)}
              className="cursor-pointer rounded border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Cancellations & Refunds */}
      {tab === 'cancellations' && (
        <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-3">Booking</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3 text-right">Fee</th>
                <th className="px-4 py-3 text-right">Refund</th>
                <th className="px-4 py-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cancellations.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-mono font-medium text-[#0B1B2E]">
                    {c.bookingReference}
                    <div className="font-sans text-xs font-normal text-slate-500">{c.contactEmail}</div>
                  </td>
                  <td className="px-4 py-3 capitalize text-xs text-slate-700">{c.changeType.replace('_', ' ')}</td>
                  <td className="px-4 py-3 text-xs text-slate-600 max-w-xs truncate">{c.reason}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatMoney(c.feeCents)}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs font-medium tabular-nums text-[#0B1B2E]">
                    {formatMoney(c.refundAmountCents)}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-500">{formatDateShort(c.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Audit Log */}
      {tab === 'audit' && (
        <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Entity</th>
                <th className="px-4 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500 tabular-nums">
                    {new Date(a.createdAt).toLocaleString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-700">{a.actorEmail}</td>
                  <td className="px-4 py-2.5 font-mono text-xs font-medium text-[#0B1B2E]">{a.action}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-600">
                    {a.entityType}:{a.entityId}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 max-w-xs truncate">
                    {JSON.stringify(a.details)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Provider Integration Status */}
      {tab === 'integrations' && metrics && (
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
          {Object.entries(metrics.integrations).map(([key, cfg]) => (
            <div key={key} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-baseline justify-between">
                <h3 className="font-display text-base font-semibold capitalize text-[#0B1B2E]">
                  {key.replace(/([A-Z])/g, ' $1')}
                </h3>
                <span className="font-mono text-xs text-amber-800">
                  {cfg.mode || 'active'}
                </span>
              </div>
              <p className="mt-1.5 text-sm text-slate-700">
                Adapter: <code className="font-mono text-xs">{cfg.provider}</code>
              </p>
              <p className="mt-3 text-xs text-slate-500">
                Required environment variables for live provider:
              </p>
              <div className="mt-1.5 font-mono text-xs text-slate-700">
                {cfg.requiredEnv.join(' · ')}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
