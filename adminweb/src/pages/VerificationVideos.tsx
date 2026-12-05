import { useEffect, useState, useCallback } from 'react';
import { api } from '../services/api';

type VideoStatus = 'pending' | 'approved' | 'rejected';

interface VideoPerson {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
}

interface VerificationVideo {
  id: string;
  videoUrl: string;
  thumbnailUrl?: string | null;
  durationSeconds: number;
  status: VideoStatus;
  reviewerNotes?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
  provider?: { id: string; user?: VideoPerson | null } | null;
}

function personName(person?: VideoPerson | null): string {
  if (!person) return 'Unknown provider';
  const name = [person.firstName, person.lastName].filter(Boolean).join(' ').trim();
  return name || person.phone || person.id;
}

export default function VerificationVideos() {
  const [videos, setVideos] = useState<VerificationVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [active, setActive] = useState<VerificationVideo | null>(null);
  const [decision, setDecision] = useState<'approved' | 'rejected'>('approved');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.get<VerificationVideo[]>('/verification-videos/pending');
      setVideos(Array.isArray(data) ? data : []);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load verification videos');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function openReview(video: VerificationVideo, initial: 'approved' | 'rejected') {
    setActive(video);
    setDecision(initial);
    setNotes('');
    setNotice('');
  }

  async function submitReview() {
    if (!active) return;
    if (decision === 'rejected' && notes.trim().length < 5) {
      setNotice('Please give the provider a reason (min 5 characters).');
      return;
    }
    setSaving(true);
    setNotice('');
    try {
      await api.post<VerificationVideo>(`/verification-videos/${active.id}/review`, {
        status: decision,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      setVideos((prev) => prev.filter((v) => v.id !== active.id));
      setActive(null);
    } catch (e: unknown) {
      setNotice(e instanceof Error ? e.message : 'Failed to submit review');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Verification Videos</h1>
          <p className="text-sm text-gray-500 mt-1">
            {videos.length} pending {videos.length === 1 ? 'review' : 'reviews'}
          </p>
        </div>
        <button onClick={load} className="px-3 py-2 border rounded-lg text-sm hover:bg-gray-50">
          Refresh
        </button>
      </div>

      {loading && (
        <div className="bg-white p-8 rounded-xl shadow text-center text-gray-500">Loading videos...</div>
      )}

      {!loading && error && (
        <div className="bg-white p-6 rounded-xl shadow">
          <div className="bg-red-50 text-red-600 p-3 rounded-lg mb-4 text-sm">{error}</div>
          <button onClick={load} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm">
            Retry
          </button>
        </div>
      )}

      {!loading && !error && videos.length === 0 && (
        <div className="bg-white p-8 rounded-xl shadow text-center text-gray-500">
          No videos waiting for review.
        </div>
      )}

      {!loading && !error && videos.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {videos.map((v) => (
            <div key={v.id} className="bg-white rounded-xl shadow overflow-hidden">
              <div className="bg-black aspect-video flex items-center justify-center">
                <video
                  src={v.videoUrl}
                  poster={v.thumbnailUrl ?? undefined}
                  controls
                  preload="metadata"
                  className="w-full h-full object-contain"
                >
                  Your browser does not support video playback.
                </video>
              </div>
              <div className="p-4">
                <p className="font-medium">{personName(v.provider?.user)}</p>
                <p className="text-xs text-gray-400 mt-1">
                  {v.durationSeconds}s · uploaded {new Date(v.createdAt).toLocaleString()}
                </p>
                <div className="flex gap-2 mt-3">
                  <button
                    onClick={() => openReview(v, 'approved')}
                    className="flex-1 px-3 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 text-sm"
                  >
                    Approve
                  </button>
                  <button
                    onClick={() => openReview(v, 'rejected')}
                    className="flex-1 px-3 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 text-sm"
                  >
                    Reject
                  </button>
                  <a
                    href={v.videoUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-2 border rounded-lg text-sm hover:bg-gray-50"
                  >
                    Open
                  </a>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {active && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Review verification video"
          className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50"
        >
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6">
            <h2 className="text-lg font-bold mb-1">
              {decision === 'approved' ? 'Approve video' : 'Reject video'}
            </h2>
            <p className="text-xs text-gray-500 mb-4">{personName(active.provider?.user)}</p>

            <label className="block text-sm font-medium mb-1" htmlFor="review-notes">
              {decision === 'approved' ? 'Notes (optional)' : 'Reason for rejection'}
            </label>
            <textarea
              id="review-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                decision === 'approved'
                  ? 'Anything the provider should know'
                  : 'e.g. face not visible, video too short'
              }
              className="border rounded-lg px-3 py-2 w-full text-sm mb-3"
            />

            {notice && <p className="text-sm text-red-600 mb-3">{notice}</p>}

            <div className="flex justify-end gap-2">
              <button
                onClick={() => setActive(null)}
                disabled={saving}
                className="px-4 py-2 border rounded-lg text-sm hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                onClick={submitReview}
                disabled={saving}
                className={`px-4 py-2 text-white rounded-lg text-sm disabled:opacity-50 ${
                  decision === 'approved' ? 'bg-green-600 hover:bg-green-700' : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {saving ? 'Saving...' : decision === 'approved' ? 'Approve' : 'Reject'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
