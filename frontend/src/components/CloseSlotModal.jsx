export const CloseSlotModal = ({
    slot,
    isSubmitting = false,
    error = "",
    onClose,
    onConfirm,
}) => {
    if (!slot) {
        return null;
    }

    const dateLabel = new Date(slot.startAt).toLocaleDateString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
    });

    const formatTime = (value) =>
        new Date(value).toLocaleTimeString("en-GB", {
            hour: "2-digit",
            minute: "2-digit",
        });

    const handleBackdropClick = (event) => {
        if (event.target === event.currentTarget && !isSubmitting) {
            onClose();
        }
    };

    const handleSubmit = (event) => {
        event.preventDefault();

        if (!isSubmitting) {
            onConfirm();
        }
    };

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="close-slot-title"
            onClick={handleBackdropClick}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
        >
            <div className="w-full max-w-md rounded-2xl border border-white/15 bg-slate-900 p-6 shadow-2xl shadow-black/40">
                <div className="flex items-start justify-between gap-4">
                    <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-rose-300">
                            Close meal slot
                        </p>
                        <h2
                            id="close-slot-title"
                            className="mt-1 text-xl font-semibold text-white"
                        >
                            Close this slot?
                        </h2>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isSubmitting}
                        className="btn btn-sm btn-ghost text-slate-400 hover:text-white"
                        aria-label="Close modal"
                    >
                        ✕
                    </button>
                </div>

                <p className="mt-2 text-sm text-slate-300">
                    Are you sure you want to close this meal slot?
                </p>

                <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-4">
                    <p className="text-sm font-semibold text-white">
                        {dateLabel}
                    </p>
                    <p className="mt-1 text-sm text-slate-300">
                        {formatTime(slot.startAt)} – {formatTime(slot.endAt)}
                    </p>
                </div>

                <div className="mt-4 rounded-xl border border-rose-400/30 bg-rose-500/10 p-4">
                    <p className="text-sm font-semibold text-rose-200">
                        All existing reservations will be cancelled.
                    </p>
                    <p className="mt-2 text-sm text-rose-200/80">
                        This includes confirmed reservations, waiting list
                        entries and pending offers. No new reservations
                        will be allowed.
                    </p>
                </div>

                <p className="mt-3 text-xs text-slate-400">
                    This action cannot be undone.
                </p>

                <form onSubmit={handleSubmit} className="mt-4 space-y-4">
                    {error && (
                        <div
                            role="alert"
                            className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200"
                        >
                            {error}
                        </div>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-2">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isSubmitting}
                            className="btn btn-sm border-white/15 bg-white/5 text-white hover:bg-white/10"
                        >
                            Cancel
                        </button>

                        <button
                            type="submit"
                            disabled={isSubmitting}
                            className="btn btn-sm border-rose-400/40 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30 disabled:opacity-50"
                        >
                            {isSubmitting ? "Closing..." : "Close slot"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};