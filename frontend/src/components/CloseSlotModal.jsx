import { useEffect, useState } from "react";
import capacityAPI from "../api/capacity_api";

const ERROR_MESSAGES = {
    SLOT_ALREADY_CLOSED: "This slot is already closed.",
    SLOT_NOT_FOUND: "This slot no longer exists.",
    FORBIDDEN: "Only wardens can close a slot.",
    UNAUTHORIZED: "Please log in again.",
};

const getErrorMessage = (error) => ERROR_MESSAGES[error.message] || error.message;

const STATUS_BADGES = {
    confirmed: { label: "Confirmed", className: "bg-emerald-400/10 text-emerald-200" },
    waiting: { label: "Waiting list", className: "bg-white/10 text-slate-300" },
    offered: { label: "Pending offer", className: "bg-amber-300/10 text-amber-200" },
};

// The backend emails only the confirmed reservations of registered hikers.
const getsAutomaticEmail = (reservation) =>
    reservation.status === "confirmed" && reservation.userId !== null;

// Affected reservations of the slot, each with the contacts of its hiker or guest.
const loadAffectedReservations = async (slotId) => {
    const reservations = await capacityAPI.getAffectedReservations(slotId);

    return Promise.all(reservations.map(async (reservation) => {
        try {
            const { hiker } = await capacityAPI.getReservation(reservation.reservationId);
            return { ...reservation, hiker };
        } catch {
            // The reservation is still listed, only its contacts are missing.
            return { ...reservation, hiker: null };
        }
    }));
};

// Changes if a reservation is added, removed or modified.
const listSignature = (reservations) => reservations
    .map(({ reservationId, status, partySize }) => `${reservationId}:${status}:${partySize}`)
    .sort()
    .join("|");

const formatTime = (value) =>
    new Date(value).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
    });

const AffectedReservation = ({ reservation }) => {
    const { reservationId, partySize, status, userId, hiker } = reservation;
    const badge = STATUS_BADGES[status];
    const automaticEmail = getsAutomaticEmail(reservation);

    return (
        <li className="rounded-xl border border-white/10 bg-white/5 p-4">
            <div className="flex items-start justify-between gap-3">
                <p className="min-w-0 break-words font-semibold text-white">
                    {hiker?.name || "Name not available"}
                </p>
                <span className="shrink-0 text-xs text-slate-400">#{reservationId}</span>
            </div>

            <p className="mt-1 text-sm text-slate-300">
                {partySize} {partySize === 1 ? "guest" : "guests"}
            </p>

            <div className="mt-2 flex flex-wrap gap-2 text-xs">
                <span className={`rounded-full px-2 py-1 ${badge?.className}`}>
                    {badge?.label ?? status}
                </span>
                {userId === null && (
                    <span className="rounded-full bg-sky-300/10 px-2 py-1 text-sky-200">
                        Unregistered guest
                    </span>
                )}
                <span className={`rounded-full px-2 py-1 font-semibold ${automaticEmail
                    ? "bg-white/10 text-slate-300"
                    : "bg-rose-500/20 text-rose-200"
                    }`}>
                    {automaticEmail ? "Automatic email" : "Contact manually"}
                </span>
            </div>

            {hiker ? (
                <dl className="mt-3 space-y-1 border-t border-white/10 pt-3 text-sm">
                    <div className="flex gap-2">
                        <dt className="w-12 shrink-0 text-slate-400">Phone</dt>
                        <dd className="min-w-0 break-all">
                            {hiker.phone ? (
                                <a href={`tel:${hiker.phone}`} className="text-sky-300 hover:underline">{hiker.phone}</a>
                            ) : (
                                <span className="text-amber-200">Not provided</span>
                            )}
                        </dd>
                    </div>
                    <div className="flex gap-2">
                        <dt className="w-12 shrink-0 text-slate-400">Email</dt>
                        <dd className="min-w-0 break-all">
                            {hiker.email ? (
                                <a href={`mailto:${hiker.email}`} className="text-sky-300 hover:underline">{hiker.email}</a>
                            ) : (
                                <span className="text-slate-400">Not available</span>
                            )}
                        </dd>
                    </div>
                </dl>
            ) : (
                <p className="mt-3 border-t border-white/10 pt-3 text-sm text-amber-200">
                    Contacts not available.
                </p>
            )}
        </li>
    );
};

/**
 * Shows the reservations affected by the closure, asks for confirmation
 * and then keeps the same list as a summary, to contact the customers.
 */
export const CloseSlotModal = ({ slot, onClose, onClosed }) => {
    // null while loading
    const [reservations, setReservations] = useState(null);
    const [loadError, setLoadError] = useState("");
    const [attempt, setAttempt] = useState(0);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isClosed, setIsClosed] = useState(false);
    const [error, setError] = useState("");
    const [listChanged, setListChanged] = useState(false);

    useEffect(() => {
        let ignore = false;

        loadAffectedReservations(slot.slotId)
            .then((data) => {
                if (!ignore) setReservations(data);
            })
            .catch((err) => {
                if (!ignore) setLoadError(getErrorMessage(err));
            });

        return () => {
            ignore = true;
        };
    }, [slot.slotId, attempt]);

    const handleRetry = () => {
        setLoadError("");
        setAttempt((current) => current + 1);
    };

    const handleConfirm = async (event) => {
        event.preventDefault();
        if (isSubmitting || reservations === null) return;

        setIsSubmitting(true);
        setError("");
        setListChanged(false);

        // Reload the list, so the summary matches what is going to be cancelled.
        let latest;
        try {
            latest = await loadAffectedReservations(slot.slotId);
        } catch (err) {
            setError(`The slot has not been closed: the reservations could not be checked. ${getErrorMessage(err)}`);
            setIsSubmitting(false);
            return;
        }

        // Keep the contacts already loaded if they could not be retrieved this time.
        latest = latest.map((item) => ({
            ...item,
            hiker: item.hiker ?? reservations.find((old) => old.reservationId === item.reservationId)?.hiker ?? null,
        }));
        setReservations(latest);

        if (listSignature(latest) !== listSignature(reservations)) {
            setListChanged(true);
            setIsSubmitting(false);
            return;
        }

        try {
            await capacityAPI.closeSlot(slot.slotId);
        } catch (err) {
            setError(getErrorMessage(err));
            setIsSubmitting(false);
            return;
        }

        setIsClosed(true);
        setIsSubmitting(false);
        onClosed();
    };

    // The summary is closed only with its button, so it is not lost by mistake.
    const handleBackdropClick = (event) => {
        if (event.target === event.currentTarget && !isSubmitting && !isClosed) {
            onClose();
        }
    };

    const dateLabel = new Date(slot.startAt).toLocaleDateString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
    });

    const manualCount = reservations?.filter((item) => !getsAutomaticEmail(item)).length ?? 0;

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="close-slot-title"
            onClick={handleBackdropClick}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
        >
            <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-white/15 bg-slate-900 p-6 shadow-2xl shadow-black/40">
                <div className="flex items-start justify-between gap-4">
                    <div>
                        <p className={`text-xs font-semibold uppercase tracking-wide ${isClosed ? "text-emerald-300" : "text-rose-300"}`}>
                            {isClosed ? "Slot closed" : "Close meal slot"}
                        </p>
                        <h2 id="close-slot-title" className="mt-1 text-xl font-semibold text-white">
                            {isClosed ? "Closure summary" : "Close this slot?"}
                        </h2>
                        <p className="mt-1 text-sm text-slate-300">
                            {dateLabel} · {formatTime(slot.startAt)} – {formatTime(slot.endAt)}
                        </p>
                    </div>

                    {!isClosed && (
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isSubmitting}
                            className="btn btn-sm btn-ghost text-slate-400 hover:text-white"
                            aria-label="Close modal"
                        >
                            ✕
                        </button>
                    )}
                </div>

                <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1">
                    {isClosed ? (
                        <p role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-4 text-sm text-emerald-200">
                            The slot has been closed. Contact the customers before leaving this summary:
                            the list cannot be opened again.
                        </p>
                    ) : (
                        <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-4">
                            <p className="text-sm font-semibold text-rose-200">
                                All the reservations below will be cancelled.
                            </p>
                            <p className="mt-2 text-sm text-rose-200/80">
                                No new reservations will be allowed. This action cannot be undone.
                            </p>
                        </div>
                    )}

                    {reservations === null ? (
                        loadError ? (
                            <div role="alert" className="mt-4 rounded-xl border border-rose-400/30 bg-rose-500/10 p-4 text-sm text-rose-200">
                                <p>Could not load the affected reservations: {loadError}</p>
                                <button
                                    type="button"
                                    onClick={handleRetry}
                                    className="btn btn-sm mt-3 border-white/15 bg-white/5 text-white hover:bg-white/10"
                                >
                                    Retry
                                </button>
                            </div>
                        ) : (
                            <p role="status" className="mt-4 text-center text-sm text-slate-300">
                                Loading affected reservations...
                            </p>
                        )
                    ) : reservations.length === 0 ? (
                        <p className="mt-4 rounded-xl border border-dashed border-white/15 p-5 text-center text-sm text-slate-400">
                            No reservations affected.
                        </p>
                    ) : (
                        <>
                            <h3 className="mt-4 font-semibold text-white">
                                Affected reservations ({reservations.length})
                            </h3>
                            <p className="mt-1 text-sm text-slate-400">
                                {manualCount} to contact manually.
                            </p>
                            <ul className="mt-3 space-y-3">
                                {reservations.map((reservation) => (
                                    <AffectedReservation key={reservation.reservationId} reservation={reservation} />
                                ))}
                            </ul>
                        </>
                    )}
                </div>

                <form onSubmit={handleConfirm} className="mt-4 space-y-3">
                    {listChanged && (
                        <div role="alert" className="rounded-xl border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-sm text-amber-100">
                            The reservations have changed. Review the updated list and confirm again.
                        </div>
                    )}
                    {error && (
                        <div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
                            {error}
                        </div>
                    )}

                    <div className="flex items-center justify-end gap-2">
                        {isClosed ? (
                            // type="button" and a key: it must not reuse (and submit with) the confirm button.
                            <button
                                key="done"
                                type="button"
                                onClick={onClose}
                                className="btn btn-sm border-emerald-400 bg-emerald-400 font-semibold text-slate-950 hover:bg-emerald-300"
                            >
                                Done
                            </button>
                        ) : (
                            <>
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
                                    disabled={isSubmitting || reservations === null}
                                    className="btn btn-sm border-rose-400/40 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30 disabled:opacity-50"
                                >
                                    {isSubmitting ? "Closing..." : "Close slot"}
                                </button>
                            </>
                        )}
                    </div>
                </form>
            </div>
        </div>
    );
};