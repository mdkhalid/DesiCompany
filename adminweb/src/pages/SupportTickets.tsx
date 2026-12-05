import { useEffect, useState, useCallback } from 'react';
import { api } from '../services/api';

type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
type TicketCategory =
  | 'booking_issue'
  | 'payment_issue'
  | 'account_issue'
  | 'technical_issue'
  | 'other';

interface TicketUser {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  role?: string | null;
}

interface Ticket {
  id: string;
  subject: string;
  description: string;
  category: TicketCategory;
  status: TicketStatus;
  priority: number;
  resolutionNotes?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  user?: TicketUser | null;
}

interface TicketMessage {
  id: string;
  message: string;
  isAdmin: boolean;
  createdAt: string;
  sender?: TicketUser | null;
}

const STATUS_LABELS: Record<TicketStatus, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

const STATUS_CLASSES: Record<TicketStatus, string> = {
  open: 'bg-red-100 text-red-700',
  in_progress: 'bg-yellow-100 text-yellow-800',
  resolved: 'bg-green-100 text-green-700',
  closed: 'bg-gray-100 text-gray-600',
};

const CATEGORY_LABELS: Record<TicketCategory, string> = {
  booking_issue: 'Booking',
  payment_issue: 'Payment',
  account_issue: 'Account',
  technical_issue: 'Technical',
  other: 'Other',
};

function personName(person?: TicketUser | null): string {
  if (!person) return 'Unknown';
  const name = [person.firstName, person.lastName].filter(Boolean).join(' ').trim();
  return name || person.phone || person.id;
}

export default function SupportTickets() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState<TicketStatus | 'all'>('open');
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [reply, setReply] = useState('');
  const [notes, setNotes] = useState('');
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = statusFilter === 'all' ? '' : `?status=${statusFilter}`;
      const data = await api.get<Ticket[]>(`/support/tickets${query}`);
      setTickets(Array.isArray(data) ? data : []);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load support tickets');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const loadMessages = useCallback(async (ticketId: string) => {
    setMessagesLoading(true);
    try {
      const data = await api.get<TicketMessage[]>(`/support/tickets/${ticketId}/messages`);
      setMessages(Array.isArray(data) ? data : []);
    } catch {
      setMessages([]);
    } finally {
      setMessagesLoading(false);
    }
  }, []);

  function openTicket(ticket: Ticket) {
    setSelected(ticket);
    setReply('');
    setNotes(ticket.resolutionNotes ?? '');
    setNotice('');
    setMessages([]);
    loadMessages(ticket.id);
  }

  function applyUpdate(updated: Ticket) {
    setTickets((prev) => prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)));
    setSelected((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
  }

  async function sendReply() {
    if (!selected || reply.trim().length === 0) return;
    setSending(true);
    setNotice('');
    try {
      const created = await api.post<TicketMessage>(`/support/tickets/${selected.id}/messages`, {
        message: reply.trim(),
      });
      setMessages((prev) => [...prev, created]);
      setReply('');
      if (selected.status === 'open') {
        await changeStatus('in_progress', notes);
      }
    } catch (e: unknown) {
      setNotice(e instanceof Error ? e.message : 'Failed to send reply');
    } finally {
      setSending(false);
    }
  }

  async function changeStatus(status: TicketStatus, resolutionNotes?: string) {
    if (!selected) return;
    setSending(true);
    setNotice('');
    try {
      const updated = await api.patch<Ticket>(`/support/tickets/${selected.id}/status`, {
        status,
        ...(resolutionNotes && resolutionNotes.trim() ? { notes: resolutionNotes.trim() } : {}),
      });
      applyUpdate(updated);
    } catch (e: unknown) {
      setNotice(e instanceof Error ? e.message : 'Failed to update ticket');
    } finally {
      setSending(false);
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">Support Tickets</h1>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as TicketStatus | 'all')}
          className="border rounded-lg px-3 py-2 text-sm bg-white"
        >
          <option value="open">Open</option>
          <option value="in_progress">In Progress</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
          <option value="all">All statuses</option>
        </select>
      </div>

      {loading && (
        <div className="bg-white p-8 rounded-xl shadow text-center text-gray-500">Loading tickets...</div>
      )}

      {!loading && error && (
        <div className="bg-white p-6 rounded-xl shadow">
          <div className="bg-red-50 text-red-600 p-3 rounded-lg mb-4 text-sm">{error}</div>
          <button onClick={load} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm">
            Retry
          </button>
        </div>
      )}

      {!loading && !error && tickets.length === 0 && (
        <div className="bg-white p-8 rounded-xl shadow text-center text-gray-500">No tickets in this view.</div>
      )}

      {!loading && !error && tickets.length > 0 && (
        <div className="grid gap-3">
          {tickets.map((t) => (
            <button
              key={t.id}
              onClick={() => openTicket(t)}
              className="text-left bg-white p-4 rounded-xl shadow hover:ring-2 hover:ring-blue-200 transition"
            >
              <div className="flex items-center justify-between gap-3">
                <p className="font-medium">{t.subject}</p>
                <span className={`px-2 py-0.5 rounded text-xs font-medium ${STATUS_CLASSES[t.status]}`}>
                  {STATUS_LABELS[t.status]}
                </span>
              </div>
              <p className="text-sm text-gray-600 mt-1 line-clamp-2">{t.description}</p>
              <p className="text-xs text-gray-400 mt-2">
                {CATEGORY_LABELS[t.category]} · {personName(t.user)}
                {t.user?.role ? ` (${t.user.role})` : ''} · {new Date(t.createdAt).toLocaleString()}
                {t.priority > 0 ? ` · priority ${t.priority}` : ''}
              </p>
            </button>
          ))}
        </div>
      )}

      {selected && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Support ticket"
          className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50"
        >
          <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">
            <div className="p-5 border-b">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold">{selected.subject}</h2>
                  <p className="text-xs text-gray-500 mt-1">
                    {CATEGORY_LABELS[selected.category]} · {personName(selected.user)} ·{' '}
                    {new Date(selected.createdAt).toLocaleString()}
                  </p>
                </div>
                <button onClick={() => setSelected(null)} aria-label="Close ticket" className="text-gray-400 hover:text-gray-600 text-xl leading-none">
                  ×
                </button>
              </div>
              <p className="text-sm text-gray-700 mt-3 whitespace-pre-line">{selected.description}</p>
            </div>

            <div className="flex-1 overflow-auto p-5 space-y-3 bg-gray-50">
              {messagesLoading && <p className="text-sm text-gray-500">Loading messages...</p>}
              {!messagesLoading && messages.length === 0 && (
                <p className="text-sm text-gray-400">No replies yet.</p>
              )}
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`max-w-[80%] rounded-lg p-3 text-sm ${
                    m.isAdmin ? 'ml-auto bg-blue-600 text-white' : 'bg-white border'
                  }`}
                >
                  <p className="whitespace-pre-line">{m.message}</p>
                  <p className={`text-[10px] mt-1 ${m.isAdmin ? 'text-blue-100' : 'text-gray-400'}`}>
                    {m.isAdmin ? 'Support' : personName(m.sender)} · {new Date(m.createdAt).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>

            {notice && <p className="px-5 pt-2 text-sm text-red-600">{notice}</p>}

            <div className="p-5 border-t space-y-3">
              <textarea
                rows={2}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder="Reply to the user..."
                className="border rounded-lg px-3 py-2 w-full text-sm"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={sendReply}
                  disabled={sending || reply.trim().length === 0}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm disabled:opacity-50"
                >
                  {sending ? 'Sending...' : 'Send reply'}
                </button>
                <span className="text-xs text-gray-400 ml-auto">Status</span>
                <select
                  aria-label="Ticket status"
                  value={selected.status}
                  onChange={(e) => changeStatus(e.target.value as TicketStatus, notes)}
                  className="border rounded-lg px-2 py-1.5 text-sm"
                >
                  <option value="open">Open</option>
                  <option value="in_progress">In Progress</option>
                  <option value="resolved">Resolved</option>
                  <option value="closed">Closed</option>
                </select>
              </div>
              {(selected.status === 'resolved' || selected.status === 'closed') && (
                <div>
                  <label htmlFor="resolution-notes" className="block text-xs text-gray-500 mb-1">
                    Resolution notes
                  </label>
                  <input
                    id="resolution-notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="What was done to resolve this?"
                    className="border rounded-lg px-3 py-2 w-full text-sm"
                  />
                  <button
                    onClick={() => changeStatus(selected.status, notes)}
                    disabled={sending}
                    className="mt-2 px-3 py-1.5 border rounded-lg text-sm hover:bg-gray-50 disabled:opacity-50"
                  >
                    Save notes
                  </button>
                </div>
              )}
              {selected.resolvedAt && (
                <p className="text-xs text-gray-400">
                  Resolved {new Date(selected.resolvedAt).toLocaleString()}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
