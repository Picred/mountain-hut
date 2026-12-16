import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import hikeAPI from '../api/hike_api';

// How long ago the expected arrival was, e.g. "45 min" or "1 h 20 min"
const formatDelay = (expectedArrival) => {
  const minutes = Math.max(
    0,
    Math.floor((Date.now() - new Date(expectedArrival).getTime()) / 60_000),
  );
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
};

export const HikerAlert = ({ lateHikes = [], refreshNotifications, notifyHikesChanged }) => {
  const navigate = useNavigate();
  const [dismissedHikeIds, setDismissedHikeIds] = useState([]);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (lateHikes.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setError('');
      setDismissedHikeIds([]);
    }
  }, [lateHikes.length]);

  // Hide the pop-up until the next successful polling.
  // Pending late hikes remain visible in the Navbar.
  const dismiss = () => {
    setError('');
    setDismissedHikeIds((current) => [
      ...new Set([...current, ...lateHikes.map((hike) => hike.hikeId)]),
    ]);
  };

  // Opens "My hikes" with the form to update the plans (with the form open if only one hike is late)
  const updatePlans = () => {
    dismiss();
    navigate('/my-hikes', {
      state: lateHikes.length === 1 ? { editHikeId: lateHikes[0].hikeId } : undefined,
    });
  };

  const confirmAll = async () => {
    if (confirming) return;

    setConfirming(true);
    setError('');

    try {
      const results = await Promise.allSettled(
        lateHikes.map((h) => hikeAPI.confirmHikeArrival(h.hikeId)),
      );

      if (results.some((result) => result.status === 'fulfilled')) {
        notifyHikesChanged();
      }

      await refreshNotifications();

      const failed = results.find((result) => result.status === 'rejected');

      if (failed) {
        setError(
          failed.reason?.message || 'Unable to confirm your safe arrival. Please try again.',
        );
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setConfirming(false);
    }
  };

  const hasNewLateHikes = lateHikes.some((hike) => !dismissedHikeIds.includes(hike.hikeId));

  if (!hasNewLateHikes) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div
        role="alertdialog"
        aria-labelledby="late-hike-title"
        className="w-full max-w-md overflow-hidden rounded-xl border border-red-500/60 bg-slate-900 text-white shadow-2xl shadow-red-900/40"
      >
        {/* Red header */}
        <div className="flex items-center gap-3 bg-red-600 px-5 py-4">
          <span className="relative flex h-3 w-3">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-white" />
          </span>
          <h2 id="late-hike-title" className="text-lg font-bold tracking-wide">
            Safe arrival not yet confirmed
          </h2>
        </div>

        {/* List */}
        <ul className="max-h-80 divide-y divide-slate-700 overflow-y-auto px-5">
          {lateHikes.map((h) => (
            <li key={h.hikeId} className="py-3">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold">{h.destination}</span>
                <span className="rounded-full bg-red-500/20 px-2.5 py-0.5 text-xs font-semibold text-red-300">
                  {formatDelay(h.expectedArrival)} late
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-300">
                Expected back {new Date(h.expectedArrival).toLocaleString()}
              </p>
            </li>
          ))}
        </ul>

        {/* Buttons */}
        <div className="flex flex-col gap-3 border-t border-slate-700 px-5 py-4">
          {error && (
            <p role="alert" className="text-sm text-red-300">
              {error}
            </p>
          )}

          <button
            type="button"
            onClick={confirmAll}
            disabled={confirming}
            autoFocus
            className="mh-btn mh-btn-danger w-full"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <path d="m8 12 3 3 5-6" />
            </svg>
            {confirming ? 'Confirming...' : 'Confirm safe arrival'}
          </button>

          <button
            type="button"
            onClick={updatePlans}
            disabled={confirming}
            className="mh-btn mh-btn-primary w-full"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
            </svg>
            Update my plans
          </button>

          <button
            type="button"
            onClick={dismiss}
            disabled={confirming}
            className="mh-btn mh-btn-secondary w-full"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
