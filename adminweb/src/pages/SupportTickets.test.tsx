import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import SupportTickets from '../pages/SupportTickets';
import { api } from '../services/api';

vi.mock('../services/api');

const mockApi = vi.mocked(api);

const ticket = {
  id: 't-1',
  subject: 'Refund not received',
  description: 'Paid via UPI three days ago and still no refund.',
  category: 'payment_issue' as const,
  status: 'open' as const,
  priority: 2,
  createdAt: '2026-12-01T10:00:00Z',
  user: { id: 'u-1', firstName: 'Priya', role: 'customer' },
};

const message = {
  id: 'm-1',
  message: 'We are checking with the gateway.',
  isAdmin: true,
  createdAt: '2026-12-01T11:00:00Z',
  sender: { id: 'admin-1', firstName: 'Support' },
};

function renderPage() {
  return render(
    <MemoryRouter>
      <SupportTickets />
    </MemoryRouter>
  );
}

describe('Support Tickets Page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows heading and loading state', () => {
    mockApi.get.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByText('Support Tickets')).toBeInTheDocument();
    expect(screen.getByText('Loading tickets...')).toBeInTheDocument();
  });

  it('requests open tickets by default and renders them', async () => {
    mockApi.get.mockResolvedValue([ticket]);
    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Refund not received')).toBeInTheDocument();
      expect(screen.getByText(/Priya/)).toBeInTheDocument();
      expect(screen.getByText(/priority 2/)).toBeInTheDocument();
    });
    expect(mockApi.get).toHaveBeenCalledWith('/support/tickets?status=open');
  });

  it('loads messages when a ticket is opened', async () => {
    mockApi.get.mockImplementation((path: string) => {
      if (path.includes('/messages')) return Promise.resolve([message]);
      return Promise.resolve([ticket]);
    });
    renderPage();

    await waitFor(() => expect(screen.getByText('Refund not received')).toBeInTheDocument());
    await userEvent.click(screen.getByText('Refund not received'));

    await waitFor(() => {
      expect(mockApi.get).toHaveBeenCalledWith('/support/tickets/t-1/messages');
      expect(screen.getByText('We are checking with the gateway.')).toBeInTheDocument();
    });
  });

  it('sends a reply and moves an open ticket to in progress', async () => {
    mockApi.get.mockImplementation((path: string) => {
      if (path.includes('/messages')) return Promise.resolve([]);
      return Promise.resolve([ticket]);
    });
    mockApi.post.mockResolvedValue(message);
    mockApi.patch.mockResolvedValue({ ...ticket, status: 'in_progress' });
    renderPage();

    await waitFor(() => expect(screen.getByText('Refund not received')).toBeInTheDocument());
    await userEvent.click(screen.getByText('Refund not received'));

    const dialog = screen.getByRole('dialog', { name: 'Support ticket' });
    await userEvent.type(within(dialog).getByPlaceholderText('Reply to the user...'), 'Checking with Razorpay now');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send reply' }));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith('/support/tickets/t-1/messages', {
        message: 'Checking with Razorpay now',
      });
      expect(mockApi.patch).toHaveBeenCalledWith('/support/tickets/t-1/status', { status: 'in_progress' });
    });
  });

  it('changes ticket status from the dropdown', async () => {
    mockApi.get.mockImplementation((path: string) => {
      if (path.includes('/messages')) return Promise.resolve([]);
      return Promise.resolve([ticket]);
    });
    mockApi.patch.mockResolvedValue({ ...ticket, status: 'closed' });
    renderPage();

    await waitFor(() => expect(screen.getByText('Refund not received')).toBeInTheDocument());
    await userEvent.click(screen.getByText('Refund not received'));

    const dialog = screen.getByRole('dialog', { name: 'Support ticket' });
    await userEvent.selectOptions(within(dialog).getByLabelText('Ticket status'), 'closed');

    await waitFor(() => {
      expect(mockApi.patch).toHaveBeenCalledWith('/support/tickets/t-1/status', { status: 'closed' });
    });
  });

  it('shows the empty state', async () => {
    mockApi.get.mockResolvedValue([]);
    renderPage();
    await waitFor(() => expect(screen.getByText('No tickets in this view.')).toBeInTheDocument());
  });
});
