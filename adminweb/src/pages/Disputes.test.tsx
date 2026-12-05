import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Disputes from '../pages/Disputes';
import { api } from '../services/api';

vi.mock('../services/api');

const mockApi = vi.mocked(api);

const openDispute = {
  id: 'd-1',
  reason: 'Provider did not complete the agreed work',
  status: 'open' as const,
  createdAt: '2026-12-01T10:00:00Z',
  booking: { id: 'b-12345678', status: 'completed' },
  raisedBy: { id: 'u-1', firstName: 'Amit', lastName: 'Shah', role: 'customer' },
};

const resolvedDispute = {
  id: 'd-2',
  reason: 'Overcharged for parts',
  status: 'resolved' as const,
  resolution: 'Partial refund issued',
  resolvedAt: '2026-12-02T09:00:00Z',
  createdAt: '2026-11-30T10:00:00Z',
  booking: { id: 'b-87654321', status: 'completed' },
  raisedBy: { id: 'u-2', phone: '9876543210', role: 'provider' },
};

function renderPage() {
  return render(
    <MemoryRouter>
      <Disputes />
    </MemoryRouter>
  );
}

describe('Disputes Page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the heading and loading state', () => {
    mockApi.get.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByText('Disputes')).toBeInTheDocument();
    expect(screen.getByText('Loading disputes...')).toBeInTheDocument();
  });

  it('renders disputes with the raiser and booking', async () => {
    mockApi.get.mockResolvedValue([openDispute, resolvedDispute]);
    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Provider did not complete the agreed work')).toBeInTheDocument();
      expect(screen.getByText(/Amit Shah/)).toBeInTheDocument();
      expect(screen.getByText('Partial refund issued')).toBeInTheDocument();
    });
  });

  it('counts open cases and filters by status', async () => {
    mockApi.get.mockResolvedValue([openDispute, resolvedDispute]);
    renderPage();

    await waitFor(() => expect(screen.getByText('1 open case awaiting resolution')).toBeInTheDocument());

    await userEvent.selectOptions(screen.getByLabelText('Filter by status'), 'resolved');

    expect(screen.queryByText('Provider did not complete the agreed work')).not.toBeInTheDocument();
    expect(screen.getByText('Overcharged for parts')).toBeInTheDocument();
  });

  it('resolves a dispute with status and notes', async () => {
    mockApi.get.mockResolvedValue([openDispute]);
    mockApi.patch.mockResolvedValue({
      ...openDispute,
      status: 'resolved',
      resolution: 'Refund issued to the customer',
    });
    renderPage();

    await waitFor(() => expect(screen.getByText('Provider did not complete the agreed work')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Resolve' }));

    const dialog = screen.getByRole('dialog', { name: 'Resolve dispute' });
    await userEvent.type(
      within(dialog).getByLabelText('Resolution notes'),
      'Refund issued to the customer'
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save resolution' }));

    await waitFor(() => {
      expect(mockApi.patch).toHaveBeenCalledWith('/disputes/d-1/resolve', {
        status: 'resolved',
        resolution: 'Refund issued to the customer',
      });
      expect(screen.getByText('Refund issued to the customer')).toBeInTheDocument();
    });
  });

  it('rejects a too-short resolution without calling the API', async () => {
    mockApi.get.mockResolvedValue([openDispute]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Provider did not complete the agreed work')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Resolve' }));

    const dialog = screen.getByRole('dialog', { name: 'Resolve dispute' });
    await userEvent.type(within(dialog).getByLabelText('Resolution notes'), 'done');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save resolution' }));

    expect(screen.getByText('Resolution must be at least 10 characters.')).toBeInTheDocument();
    expect(mockApi.patch).not.toHaveBeenCalled();
  });

  it('shows the error state with a retry button', async () => {
    mockApi.get.mockRejectedValue(new Error('Failed to load disputes'));
    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Failed to load disputes')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    });
  });
});
