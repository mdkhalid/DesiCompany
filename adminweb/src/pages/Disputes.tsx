import { useEffect, useState, useCallback } from 'react';
import { api } from '../services/api';

type DisputeStatus = 'open' | 'in_review' | 'resolved' | 'dismissed';

interface DisputePerson {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  role?: string | null;
}

interface Dispute {
  id: string;
  reason: string;
  status: DisputeStatus;
  resolution?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  booking?: { id: string; status?: string; totalAmount?: string | number } | null;
  raisedBy?: DisputePerson | null;
}

const STATUS_LABELS: Record<DisputeStatus, string> = {
  open: 'Open',
  in_review: 'In Review',
  resolved: 'Resolved',
  dismissed: 'Dismissed',
};

const STATUS_CLASSES: Record<DisputeStatus, string> = {
  open: 'bg-red-100 text-red-700',
  in_review: 'bg-yellow-100 text-yellow-800',
  resolved: 'bg-green-100 text-green-700',
  dismissed: 'bg-gray-100 text-gray-600',
};

function personName(person?: DisputePerson | null): string {
  if (!person) return 'Unknown';
  const name = [person.firstName, person.lastName].filter(Boolean).join(' ').trim();
  return name || person.phone || person.id;
}

export default function Disputes() {
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState<DisputeStatus | 'all'>('all');
  const [active, setActive] = useState<Dispute | null>(null);
  const [resolution, setResolution] = useState('');
  const [resolveStatus, setResolveStatus] = useState<'resolved' | 'dismissed' | 'in_review'>('resolved');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.get<Dispute[]>('/disputes');
      setDisputes(Array.isArray(data) ? data : []);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load disputes');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function openResolve(dispute: Dispute) {
    setActive(dispute);
    setResolveStatus('resolved');
    setResolution(dispute.resolution ?? '');
    setNotice('');
  }

  async function submitResolution() {
    if (!active) return;
    if (resolution.trim().length < 10) {
      setNotice('Resolution must be at least 10 characters.');
      return;
    }
    setSaving(true);
    setNotice('');
    try {
      const updated = await api.patch<Dispute>(`/disputes/${active.id}/resolve`, {
        status: resolveStatus,
        resolution: resolution.trim(),
      });
      setDisputes((prev) => prev.map((d) => (d.id === updated.id ? { ...d, ...updated } : d)));
      setActive(null);
      setNotice('');
    } catch (e: unknown) {
      setNotice(e instanceof Error ? e.message : 'Failed to update dispute');
    } finally {
      setSaving(false);
    }
  }

  const visible = statusFilter === 'all' ? disputes : disputes.filter((d) => d.status === statusFilter);
  const openCount = disputes.filter((d) => d.status === 'open' || d.status === 'in_review').length;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Disputes</h1>
          <p className="text-sm text-gray-500 mt-1">
            {openCount} open {openCount === 1 ? 'case' : 'cases'} awaiting resolution
          </p>
        </div>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as DisputeStatus | 'all')}
          className="border rounded-lg px-3 py-2 text-sm bg-white"
        >
          <option value="all">All statuses</option>
          <option value="open">Open</option>
          <option value="in_review">In Review</option>
          <option value="resolved">Resolved</option>
          <option value="dismissed">Dismissed</option>
        </select>
      </div>

      {loading && (
        <div className="bg-white p-8 rounded-xl shadow text-center text-gray-500">Loading disputes...</div>
      )}

      {!loading && error && (
        <div className="bg-white p-6 rounded-xl shadow">
          <div className="bg-red-50 text-red-600 p-3 rounded-lg mb-4 text-sm">{error}</div>
          <button onClick={load} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm">
            Retry
          </button>
        </div>
      )}

      {!loading && !error && visible.length === 0 && (
        <div className="bg-white p-8 rounded-xl shadow text-center text-gray-500">No disputes found.</div>
      )}

      {!loading && !error && visible.length > 0 && (
        <div className="grid gap-4">
          {visible.map((d) => {
            const closed = d.status === 'resolved' || d.status === 'dismissed';
            return (
              <div key={d.id} className="bg-white p-5 rounded-xl shadow">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`px-2 py-0.5 rounded text-xs font-medium ${STATUS_CLASSES[d.status]}`}>
                        {STATUS_LABELS[d.status]}
                      </span>
                      <span className="text-xs text-gray-400">
                        Raised by {personName(d.raisedBy)} ({d.raisedBy?.role ?? 'user'})
                      </span>
                    </div>
                    <p className="text-sm text-gray-700 whitespace-pre-line">{d.reason}</p>
                    <p className="text-xs text-gray-400 mt-2">
                      Booking {d.booking?.id?.slice(0, 8) ?? '—'}
                      {d.booking?.status ? ` · ${d.booking.status}` : ''} ·{' '}
                      {new Date(d.createdAt).toLocaleString()}
                    </p>
                  </div>
                  {!closed && (
                    <button
                      onClick={() => openResolve(d)}
                      className="px-3 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm whitespace-nowrap"
                    >
                      Resolve
                    </button>
                  )}
                </div>

                {d.resolution && (
                  <div className="mt-3 bg-gray-50 border rounded-lg p-3">
                    <p className="text-xs font-medium text-gray-500 mb-1">Resolution</p>
                    <p className="text-sm text-gray-700 whitespace-pre-line">{d.resolution}</p>
                    {d.resolvedAt && (
                      <p className="text-xs text-gray-400 mt-1">
                        Closed {new Date(d.resolvedAt).toLocaleString()}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {active && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Resolve dispute"
          className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50"
        >
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-6">
            <h2 className="text-lg font-bold mb-1">Resolve dispute</h2>
            <p className="text-xs text-gray-500 mb-4">Booking {active.booking?.id ?? '—'}</p>

            <label className="block text-sm font-medium mb-1" htmlFor="dispute-status">
              Outcome
            </label>
            <select
              id="dispute-status"
              value={resolveStatus}
              onChange={(e) => setResolveStatus(e.target.value as 'resolved' | 'dismissed' | 'in_review')}
              className="border rounded-lg px-3 py-2 w-full mb-3 text-sm"
            >
              <option value="resolved">Resolved in favour of the claim</option>
              <option value="dismissed">Dismissed</option>
              <option value="in_review">Keep in review</option>
            </select>

            <label className="block text-sm font-medium mb-1" htmlFor="resolution">
              Resolution notes
            </label>
            <textarea
              id="resolution"
              rows={4}
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
              placeholder="Explain the decision and any refund or action taken (min 10 characters)"
              className="border rounded-lg px-3 py-2 w-full text-sm mb-3"
            />

            {notice && <p className="text-sm text-red-600 mb-3">{notice}</p>}

            <div className="flex justify-end gap-2">
              <button
                onClick={() => setActive(null)}
                className="px-4 py-2 border rounded-lg text-sm hover:bg-gray-50"
                disabled={saving}
              >
                Cancel
              </button>
              <button
                onClick={submitResolution}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm disabled:opacity-50"
                disabled={saving}
              >
                {saving ? 'Saving...' : 'Save resolution'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
