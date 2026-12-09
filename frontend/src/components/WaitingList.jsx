import { useEffect, useState } from "react";
import { joinWaitingList, acceptOffer } from "../api/waiting_list_api";
import { getHikerReservations, cancelHikerReservation as withdrawReservation } from "../api/booking_api";

const dateKey = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
};

const formatDateTime = (timestamp) => {
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return "Date unavailable";
    return date.toLocaleString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
};

const statusClass = {
    confirmed: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
    waiting: "border-amber-400/30 bg-amber-400/10 text-amber-300",
    offered: "border-sky-300/30 bg-sky-300/10 text-sky-300",
    cancelled: "border-red-400/40 bg-red-400/15 text-red-300",
};

/**
 * Component shown when a slot is full, allowing hikers to join the waiting list.
 * Displays slot info and a form to join the waiting list with party size and optional requirements.
 */
export const WaitingListJoinForm = ({ slot, onClose }) => {
    const [partySize, setPartySize] = useState(1);
    const [requirements, setRequirements] = useState([]);
    const [requirementDraft, setRequirementDraft] = useState({
        peopleCount: 1,
        description: "",
        isAllergy: false,
    });
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    const requirementPeople = requirements.reduce(
        (total, requirement) => total + Number(requirement.peopleCount),
        0
    );

    const addRequirement = () => {
        const peopleCount = Number(requirementDraft.peopleCount);
        const description = requirementDraft.description.trim();
        if (!Number.isInteger(peopleCount) || peopleCount <= 0 || !description) {
            setError("Enter a positive number of people and a description.");
            return;
        }
        if (requirementPeople + peopleCount > partySize) {
            setError("The total number of people with requirements cannot exceed the party size.");
            return;
        }

        setRequirements((current) => [
            ...current,
            { peopleCount, description, isAllergy: requirementDraft.isAllergy },
        ]);
        setRequirementDraft({ peopleCount: 1, description: "", isAllergy: false });
        setError("");
    };

    const updateRequirement = (index, field, value) => {
        setRequirements((current) =>
            current.map((requirement, itemIndex) =>
                itemIndex === index
                    ? { ...requirement, [field]: field === "peopleCount" ? Number(value) : value }
                    : requirement
            )
        );
        setError("");
    };

    const removeRequirement = (index) => {
        setRequirements((current) => current.filter((_, itemIndex) => itemIndex !== index));
    };

    const handleJoinWaitingList = async (event) => {
        event.preventDefault();
        if (!Number.isInteger(Number(partySize)) || Number(partySize) <= 0) {
            setError("Enter a valid party size.");
            return;
        }
        if (requirements.some((requirement) =>
            !Number.isInteger(Number(requirement.peopleCount)) ||
            Number(requirement.peopleCount) <= 0 ||
            !requirement.description.trim()
        )) {
            setError("Each requirement needs a positive people count and a description.");
            return;
        }

        setIsLoading(true);
        setError("");

        try {
            const result = await joinWaitingList(slot.slotId, partySize, requirements);
            setNotice(`You have been added to the waiting list for slot ${formatDateTime(
                slot.startAt
            )}. You will be notified if a table becomes available.`);
            setPartySize(1);
            setRequirements([]);
            setRequirementDraft({ peopleCount: 1, description: "", isAllergy: false });
            if (onClose) onClose();
        } catch (err) {
            setError(err.message || "Could not join the waiting list. Please try again.");
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="rounded-2xl border border-white/10 bg-[#0e1622]/90 p-6 shadow-xl sm:p-8">
            <div className="flex flex-col sm:flex-row items-start gap-4 sm:items-center sm:justify-between">
                <div>
                    <h2 className="text-lg font-semibold text-white">
                        Join waiting list for
                    </h2>
                    <p className="mt-1 text-slate-300">
                        {formatDateTime(slot.startAt)} – {formatDateTime(slot.endAt)}
                    </p>
                </div>
                <button
                    type="button"
                    className="btn btn-sm border border-white/20 bg-white/10 text-white hover:border-white/40 hover:bg-white/20"
                    onClick={onClose}
                >
                    Close
                </button>
            </div>

            {error && (
                <p
                    role="alert"
                    className="mb-4 rounded-lg border-2 border-red-400 bg-[#172333] p-3 text-sm font-semibold text-red-200 shadow-xl"
                >
                    {error}
                </p>
            )}

            {notice && (
                <p
                    role="status"
                    className="mb-4 rounded-lg border-2 border-emerald-400 bg-[#172333] p-3 font-semibold text-emerald-200 shadow-xl"
                >
                    {notice}
                </p>
            )}

            <form onSubmit={handleJoinWaitingList} className="space-y-6">
                <div>
                    <label htmlFor="waiting-party-size" className="block text-sm font-medium text-slate-300">
                        Party size
                    </label>
                    <input
                        id="waiting-party-size"
                        type="number"
                        min="1"
                        step="1"
                        value={partySize}
                        onChange={(event) =>
                            setPartySize(event.target.value)
                        }
                        className="h-12 w-full rounded-xl border border-white/15 bg-[#0e1622] px-4 text-sm text-white outline-none focus:border-sky-300"
                        required
                    />
                    <p className="mt-2 text-sm text-slate-400">
                        Number of people in your party
                    </p>
                </div>

                <div className="border-t border-white/10 pt-5">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h3 className="font-semibold text-white">Party requirements</h3>
                            <p className="text-xs text-slate-400">
                                Allergy flag and description can be changed for each entry.
                            </p>
                        </div>
                        <span className="text-xs text-slate-400">
                            {requirementPeople} of {partySize || 0} guests covered
                        </span>
                    </div>

                    <div className="space-y-3">
                        {requirements.map((requirement, index) => (
                            <div
                                key={requirement.id ?? `new-${index}`}
                                className="space-y-4 rounded-xl border border-white/10 bg-[#090f19] p-4"
                            >
                                <div className="grid items-start gap-5 sm:grid-cols-2">
                                    <div className="space-y-2">
                                        <label
                                            htmlFor={`requirement-${requirement.id ?? index}-people`}
                                            className="block text-sm font-medium text-slate-300"
                                        >
                                            Number of people
                                        </label>
                                        <input
                                            id={`requirement-${requirement.id ?? index}-people`}
                                            type="number"
                                            min="1"
                                            step="1"
                                            value={requirement.peopleCount}
                                            onChange={(event) =>
                                                updateRequirement(index, "peopleCount", event.target.value)
                                            }
                                            className="h-12 w-full rounded-xl border border-white/15 bg-[#0e1622] px-4 text-sm text-white outline-none focus:border-sky-300"
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <label
                                            htmlFor={`requirement-${requirement.id ?? index}-description`}
                                            className="block text-sm font-medium text-slate-300"
                                        >
                                            Description
                                        </label>
                                        <textarea
                                            id={`requirement-${requirement.id ?? index}-description`}
                                            rows="2"
                                            value={requirement.description}
                                            onChange={(event) =>
                                                updateRequirement(index, "description", event.target.value)
                                            }
                                            className="min-h-12 w-full resize-y rounded-xl border border-white/15 bg-[#0e1622] px-4 py-3 text-sm leading-6 text-white outline-none focus:border-sky-300"
                                            required
                                        />
                                    </div>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
                                    <label className="flex cursor-pointer items-start gap-3 text-sm text-slate-300">
                                        <input
                                            aria-label={`Requirement ${index + 1} is allergy`}
                                            type="checkbox"
                                            checked={requirement.isAllergy}
                                            onChange={(event) =>
                                                updateRequirement(index, "isAllergy", event.target.checked)
                                            }
                                            className="mt-0.5 h-4 w-4 accent-sky-300"
                                        />
                                        <span>Contains allergies</span>
                                    </label>
                                    <button
                                        type="button"
                                        className="rounded-lg border border-red-400/30 px-4 py-2 text-sm font-semibold text-red-300 transition-colors hover:bg-red-400/10"
                                        onClick={() => removeRequirement(index)}
                                    >
                                        Remove
                                    </button>
                                </div>
                            </div>
                        ))}

                        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                            <label className="flex cursor-pointer items-start gap-3 text-sm text-slate-300">
                                <input
                                    aria-label="New requirement is allergy"
                                    type="checkbox"
                                    checked={requirementDraft.isAllergy}
                                    onChange={(event) =>
                                        setRequirementDraft((current) => ({
                                            ...current,
                                            isAllergy: event.target.checked,
                                        }))
                                    }
                                    className="mt-0.5 h-4 w-4 accent-sky-300"
                                />
                                <span>Contains allergies</span>
                            </label>
                            <button
                                type="button"
                                className="w-full cursor-pointer rounded-xl bg-sky-300 px-5 py-3 font-semibold text-slate-950 transition-colors hover:bg-sky-200 sm:w-auto"
                                onClick={addRequirement}
                            >
                                + Add requirement
                            </button>
                        </div>
                    </div>
                </div>

                <div>
                    <button
                        type="submit"
                        className="w-full rounded-xl bg-sky-300 px-6 py-3 font-semibold text-slate-950 transition-colors hover:bg-sky-200 disabled:opacity-50 disabled:cursor-not-allowed"
                        disabled={
                            isLoading ||
                            !Number.isInteger(Number(partySize)) ||
                            Number(partySize) <= 0
                        }
                    >
                        {isLoading
                            ? "Adding to waiting list…"
                            : "Join waiting list"}
                    </button>
                </div>
            </form>
        </div>
    );
};

/**
 * Component that shows a hiker's waiting list reservations and pending offers.
 * Displays status, deadline information, and actions to accept or withdraw.
 */
export const WaitingListStatus = ({ reservation }) => {
    const [offer, setOffer] = useState(null);
    const [isAccepting, setIsAccepting] = useState(false);
    const [isWithdrawing, setIsWithdrawing] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    // Fetch offer details if reservation is offered
    useEffect(() => {
        if (reservation.status === "offered" && reservation.offer) {
            setOffer(reservation.offer);
        }
    }, [reservation.status, reservation.offer]);

    const handleAccept = async () => {
        if (!reservation.reservationId || isAccepting) return;

        setIsAccepting(true);
        setError("");
        setNotice("");

        try {
            const result = await acceptOffer(reservation.reservationId);
            setNotice(
                `Congratulations! Your reservation has been confirmed for slot ${formatDateTime(
                    reservation.startAt
                )}.`
            );
            if (onAcceptComplete) onAcceptComplete(result);
        } catch (err) {
            setError(err.message || "Could not accept the offer. Please try again.");
        } finally {
            setIsAccepting(false);
        }
    };

    const handleWithdraw = async () => {
        if (!reservation.reservationId || isWithdrawing) return;

        setIsWithdrawing(true);
        setError("");
        setNotice("");

        try {
            await withdrawReservation(reservation.reservationId);
            setNotice("Your waiting list reservation has been withdrawn.");
            if (onWithdrawComplete) onWithdrawComplete(reservation.reservationId);
        } catch (err) {
            setError(err.message || "Could not withdraw the reservation. Please try again.");
        } finally {
            setIsWithdrawing(false);
        }
    };

    // Calculate time remaining until offer expires
    const timeRemaining = offer?.expiresAt
        ? new Date(offer.expiresAt).getTime() - Date.now()
        : null;

    const minutesRemaining = timeRemaining
        ? Math.max(0, Math.ceil((timeRemaining - 300000) / 60000)) // 5 min buffer
        : null;

    const expiresSoon = minutesRemaining !== null && minutesRemaining <= 30;

    return (
        <div className="rounded-2xl border border-white/10 bg-[#0e1622]/90 p-6 shadow-xl sm:p-8">
            <div className="flex flex-col sm:flex-row items-start gap-4 sm:items-center sm:justify-between">
                <div>
                    <h2 className="text-lg font-semibold text-white">
                        Reservation #{reservation.reservationId}
                    </h2>
                    <p className="mt-1 text-slate-300">
                        {formatDateTime(reservation.startAt)} – {formatDateTime(
                            reservation.endAt
                        )}
                    </p>
                </div>
                <span className={`rounded-full border px-3 py-1 text-xs font-semibold capitalize ${statusClass[reservation.status] || statusClass.cancelled}`}>
                    {reservation.status}
                </span>
            </div>

            {reservation.status === "waiting" && (
                <p className="mt-3 text-sm text-slate-400">
                    You have joined the waiting list. You will be notified if a table becomes available.
                </p>
            )}

            {reservation.status === "offered" && (
                <>
                    {partySize > 0 && reservation.status === "offered" && offer && (
                        <div className="mt-4 p-4 rounded-xl border border-sky-300/30 bg-sky-300/05">
                            <p className="text-sm text-sky-300">
                                <strong>Offer details:</strong> Party of {offer.partySize || reservation.partySize}
                                {offer.partySize !== reservation.partySize && (
                                    ` (your requested party size: ${reservation.partySize})`
                                )}
                            </p>
                            <p className="mt-2 text-slate-400">
                                Accept by {new Date(offer.expiresAt).toLocaleTimeString(
                                    "en-GB",
                                    { hour: "2-digit", minute: "2-digit" }
                                )} or the offer will expire.
                            </p>
                        </div>
                    )}

                    {/* Accept button - primary action */}
                    <button
                        onClick={handleAccept}
                        className="w-full rounded-xl bg-sky-300 px-6 py-3 font-semibold text-slate-950 transition-colors hover:bg-sky-200 disabled:opacity-50 disabled:cursor-not-allowed"
                        disabled={isAccepting}
                    >
                        {isAccepting ? "Accepting…" : "Accept offer"}
                    </button>

                    {/* Withdraw button - secondary action for waiting list */}
                    {reservation.status === "waiting" && (
                        <button
                            onClick={handleWithdraw}
                            className="mt-3 w-full rounded-xl border border-amber-400/30 bg-amber-400/10 px-6 py-3 font-semibold text-amber-300 transition-colors hover:bg-amber-400/15 disabled:opacity-50 disabled:cursor-not-allowed"
                            disabled={isWithdrawing}
                        >
                            Withdraw from waiting list
                        </button>
                    )}
                </>
            )}

            {reservation.status === "confirmed" && (
                <p className="mt-3 text-sm text-slate-400">
                    Your reservation is confirmed. Seats are allocated.
                </p>
            )}

            {error && (
                <p
                    role="alert"
                    className="mb-4 rounded-lg border-2 border-red-400 bg-[#172333] p-3 text-sm font-semibold text-red-200 shadow-xl"
                >
                    {error}
                </p>
            )}

            {notice && (
                <p
                    role="status"
                    className="mb-4 rounded-lg border-2 border-emerald-400 bg-[#172333] p-3 font-semibold text-emerald-200 shadow-xl"
                >
                    {notice}
                </p>
            )}
        </div>
    );
};

/**
 * Main Waiting List page component for hikers.
 * Shows available slots and allows joining the waiting list when slots are full.
 */
export const WaitingListPage = () => {
    const [reservations, setReservations] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    useEffect(() => {
        let cancelled = false;

        getHikerReservations()
            .then((data) => {
                if (!cancelled) {
                    // Only show reservations that are on the waiting list or have a pending offer
                    const waitingListReservations = (data || []).filter((r) =>
                        ["waiting", "offered"].includes(r.status)
                    );
                    setReservations(waitingListReservations);
                }
            })
            .catch((err) => {
                if (!cancelled) setError(err.message);
            })
            .finally(() => {
                if (!cancelled) setIsLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, []);

    const today = dateKey(new Date());

    if (isLoading) {
        return (
            <div className="min-h-screen px-4 py-10 text-slate-100 sm:px-6 lg:px-8">
                <div className="mx-auto max-w-6xl">
                    <div className="flex items-center justify-center py-10">
                        <span className="loading loading-spinner loading-sm text-sky-300" />
                        <span className="ml-2 text-slate-400">Loading your reservations…</span>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen px-4 py-10 text-slate-100 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-6xl">
                <header className="mb-8">
                    <div className="flex items-center gap-3">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-sky-300/25 bg-sky-300/10 text-sky-300">
                            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 3v7a3 3 0 0 0 6 0V3" /><path d="M7 3v19" /><path d="M20 22V3a5 5 0 0 0-5 5v6h5" /></svg>
                        </span>
                        <h1 className="text-3xl font-bold text-white sm:text-4xl">Waiting list</h1>
                    </div>
                    <p className="mt-3 text-sm text-slate-400">
                        Join the waiting list for slots that are currently full. You'll be notified if a table becomes available.
                    </p>
                </header>

                {error && (
                    <div
                        role="alert"
                        className="mb-5 rounded-xl border-2 border-red-400 bg-[#172333] p-4 text-sm font-semibold text-red-200 shadow-xl"
                    >
                        {error}
                    </div>
                )}

                {notice && (
                    <div
                        role="status"
                        className="mb-5 rounded-xl border-2 border-emerald-400 bg-[#172333] p-4 font-semibold text-emerald-200 shadow-xl"
                    >
                        {notice}
                    </div>
                )}

                {!reservations.length ? (
                    <div className="rounded-2xl border border-dashed border-white/15 bg-[#0e1622]/65 p-9 text-center">
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            width="32"
                            height="32"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                            className="mx-auto mb-4 text-slate-400"
                        >
                            <path d="M4 3v7a3 3 0 0 0 6 0V3" />
                            <path d="M7 3v19" />
                            <path d="M20 22V3a5 5 0 0 0-5 5v6h5" />
                        </svg>
                        <h2 className="text-xl font-semibold text-white">No reservations yet</h2>
                        <p className="mt-2 text-sm text-slate-400">
                            Your waiting list reservations will appear here after you join a waiting list.
                        </p>
                    </div>
                ) : (
                    <div className="space-y-4">
                        {reservations.map((reservation) => {
                            const isOffer = reservation.status === "offered";

                            return (
                                <article
                                    key={reservation.reservationId}
                                    className="rounded-2xl border border-white/10 bg-[#0e1622]/95 p-5 shadow-lg sm:p-6"
                                >
                                    <div className="flex flex-col gap-4 sm:flex-row items-start sm:items-start sm:justify-between">
                                        <div>
                                            <div className="flex flex-wrap items-center gap-3">
                                                <h2 className="text-lg font-semibold text-white">
                                                    Reservation #{reservation.reservationId}
                                                </h2>
                                                <span
                                                    className={`rounded-full border px-3 py-1 text-xs font-semibold capitalize ${statusClass[reservation.status] || statusClass.cancelled}`}
                                                >
                                                    {reservation.status}
                                                </span>
                                            </div>
                                            <p className="mt-3 text-slate-200">
                                                {formatDateTime(reservation.startAt)}
                                            </p>
                                            <p className="mt-1 text-sm text-slate-400">
                                                {reservation.partySize} {reservation.partySize === 1 ? "guest" : "guests"}
                                                {reservation.tableAllocation?.length > 0 && (
                                                    <>&nbsp;· Tables{" "}
                                                    {reservation.tableAllocation.map(
                                                        (table) => table.tableCode
                                                    ).join(", ")}</>
                                                )}
                                            </p>
                                        </div>

                                        <div className="flex flex-wrap items-center justify-end gap-3">
                                            {isOffer && (
                                                <WaitingListStatus
                                                                    reservation={reservation}
                                                                />
                                            )}

                                            {/* Waiting list specific actions */}
                                            {reservation.status === "waiting" && (
                                                <button
                                                    type="button"
                                                    className="btn btn-sm gap-2 border-amber-400/30 bg-amber-400/10 text-amber-300 hover:border-amber-200 hover:bg-amber-400/15"
                                                    onClick={() => withdrawReservation(reservation.reservationId)}
                                                >
                                                    <svg
                                                        xmlns="http://www.w3.org/2000/svg"
                                                        width="16"
                                                        height="16"
                                                        viewBox="0 0 24 24"
                                                        fill="none"
                                                        stroke="currentColor"
                                                        strokeWidth="2"
                                                        strokeLinecap="round"
                                                        strokeLinejoin="round"
                                                        aria-hidden="true"
                                                    >
                                                        <path d="M3 6h18" />
                                                        <path d="M8 6V4h8v2" />
                                                        <path d="M19 6l-1 14H6L5 6" />
                                                        <path d="M10 11v5" />
                                                        <path d="M14 11v5" />
                                                    </svg>
                                                    Withdraw
                                                </button>
                                            )}

                                            {/* Offer acceptance is handled inside WaitingListStatus */}
                                        </div>
                                    </div>

                                    {reservation.requirements?.length > 0 && (
                                        <div
                                            className={`mt-5 border-t border-white/10 pt-4 ${reservation.status === "cancelled" ? "opacity-60" : ""}`}
                                        >
                                            <h3 className="mb-2 text-sm font-semibold text-slate-300">Party requirements</h3>
                                            <ul className="space-y-1 text-sm text-slate-400">
                                                {reservation.requirements.map((requirement) => (
                                                    <li key={requirement.id}>
                                                        {requirement.peopleCount} {
                                                            requirement.peopleCount === 1
                                                                ? "person"
                                                                : "people"
                                                        }: {requirement.description}
                                                        {requirement.isAllergy && (
                                                            <span className="ml-2 text-amber-300">(allergy)</span>
                                                        )}
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    )}
                                </article>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
};