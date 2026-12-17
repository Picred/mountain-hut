import { useEffect, useState } from 'react';

export const CancelReservationModal = ({
  reservation,
  isSubmitting = false,
  error = '',
  onClose,
  onConfirm,
}) => {
  const [reason, setReason] = useState('');

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReason('');
  }, [reservation?.reservationId]);

  if (!reservation) {
    return null;
  }

  const handleBackdropClick = (event) => {
    if (event.target === event.currentTarget && !isSubmitting) {
      onClose();
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    onConfirm(reason.trim());
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-reservation-title"
      onClick={handleBackdropClick}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-slate-900 p-6 shadow-2xl shadow-black/40">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-rose-300">
              Cancel reservation #{reservation.reservationId}
            </p>
            <h2 id="cancel-reservation-title" className="mt-1 text-xl font-semibold text-white">
              Cancel {reservation.displayName}&apos;s reservation?
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="mh-btn mh-btn-secondary shrink-0"
            style={{ minHeight: 36, width: 36, height: 36, padding: 0 }}
            aria-label="Close modal"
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
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>

        <p className="mt-2 text-sm text-slate-300">
          This will cancel the reservation for {reservation.partySize}{' '}
          {reservation.partySize === 1 ? 'guest' : 'guests'} and, if possible, notify the hiker by
          email.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="cancel-reservation-reason"
              className="block text-sm font-medium text-slate-200"
            >
              Reason (optional)
            </label>
            <textarea
              id="cancel-reservation-reason"
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={isSubmitting}
              placeholder="Add a message to include in the cancellation email..."
              className="textarea textarea-bordered mt-1.5 w-full border-white/15 bg-slate-950/70 text-sm text-white placeholder:text-slate-400 focus:border-rose-400 focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="mh-btn mh-btn-secondary"
            >
              Keep reservation
            </button>
            <button type="submit" disabled={isSubmitting} className="mh-btn mh-btn-danger">
              {isSubmitting ? (
                'Cancelling...'
              ) : (
                <>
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
                    <path d="m15 9-6 6M9 9l6 6" />
                  </svg>
                  Confirm cancellation
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
