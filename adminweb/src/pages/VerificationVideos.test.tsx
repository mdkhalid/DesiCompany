import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import VerificationVideos from '../pages/VerificationVideos';
import { api } from '../services/api';

vi.mock('../services/api');

const mockApi = vi.mocked(api);

const video = {
  id: 'v-1',
  videoUrl: 'https://cdn.example.com/verify/v-1.mp4',
  durationSeconds: 30,
  status: 'pending' as const,
  createdAt: '2026-12-01T10:00:00Z',
  provider: { id: 'p-1', user: { id: 'u-1', firstName: 'Ravi', lastName: 'Kumar' } },
};

function renderPage() {
  return render(
    <MemoryRouter>
      <VerificationVideos />
    </MemoryRouter>
  );
}

describe('Verification Videos Page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows heading and loading state', () => {
    mockApi.get.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByText('Verification Videos')).toBeInTheDocument();
    expect(screen.getByText('Loading videos...')).toBeInTheDocument();
  });

  it('renders pending videos with provider name', async () => {
    mockApi.get.mockResolvedValue([video]);
    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Ravi Kumar')).toBeInTheDocument();
      expect(screen.getByText('1 pending review')).toBeInTheDocument();
    });
    expect(mockApi.get).toHaveBeenCalledWith('/verification-videos/pending');
  });

  it('approves a video with optional notes', async () => {
    mockApi.get.mockResolvedValue([video]);
    mockApi.post.mockResolvedValue({ ...video, status: 'approved' });
    renderPage();

    await waitFor(() => expect(screen.getByText('Ravi Kumar')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));

    const dialog = screen.getByRole('dialog', { name: 'Review verification video' });
    await userEvent.type(within(dialog).getByLabelText('Notes (optional)'), 'Clear intro');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith('/verification-videos/v-1/review', {
        status: 'approved',
        notes: 'Clear intro',
      });
      expect(screen.getByText('No videos waiting for review.')).toBeInTheDocument();
    });
  });

  it('requires a rejection reason', async () => {
    mockApi.get.mockResolvedValue([video]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Ravi Kumar')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Reject' }));

    const dialog = screen.getByRole('dialog', { name: 'Review verification video' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));

    expect(screen.getByText('Please give the provider a reason (min 5 characters).')).toBeInTheDocument();
    expect(mockApi.post).not.toHaveBeenCalled();
  });

  it('rejects a video with a reason', async () => {
    mockApi.get.mockResolvedValue([video]);
    mockApi.post.mockResolvedValue({ ...video, status: 'rejected' });
    renderPage();

    await waitFor(() => expect(screen.getByText('Ravi Kumar')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Reject' }));

    const dialog = screen.getByRole('dialog', { name: 'Review verification video' });
    await userEvent.type(within(dialog).getByLabelText('Reason for rejection'), 'Face not visible');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith('/verification-videos/v-1/review', {
        status: 'rejected',
        notes: 'Face not visible',
      });
    });
  });

  it('shows the empty state', async () => {
    mockApi.get.mockResolvedValue([]);
    renderPage();
    await waitFor(() =>
      expect(screen.getByText('No videos waiting for review.')).toBeInTheDocument()
    );
  });
});
