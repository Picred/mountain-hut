import { useEffect, useState } from "react"
import hikeAPI from "../api/hike_api";

// How long ago the expected arrival was, e.g. "45 min" or "1 h 20 min"
const formatDelay = (expectedArrival) => {
    const minutes = Math.max(0, Math.floor((Date.now() - new Date(expectedArrival).getTime()) / 60_000));
    const hours = Math.floor(minutes / 60);
    return hours > 0 ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
};

export const HikerAlert = ({
    lateHikes = [],
    refreshNotifications,
    notifyHikesChanged
}) => {
    const [dismissedHikeIds, setDismissedHikeIds] = useState([]);
    const [confirming, setConfirming] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        if (lateHikes.length === 0) {
            setError("");
            setDismissedHikeIds([]);
        }
    }, [lateHikes.length]);

    // Hide the pop-up until the next successful polling.
    // Pending late hikes remain visible in the Navbar.
    const dismiss = () => {
        setError("");
        setDismissedHikeIds((current) => [
            ...new Set([
                ...current,
                ...lateHikes.map((hike) => hike.hikeId)
            ])
        ]);
    };

    const confirmAll = async () => {
        if (confirming) return;

        setConfirming(true);
        setError("");

        try {
            const results = await Promise.allSettled(
                lateHikes.map((h) =>
                    hikeAPI.confirmHikeArrival(h.hikeId)
                )
            );

            if (results.some((result) => result.status === "fulfilled")) {
                notifyHikesChanged();
            }

            await refreshNotifications();

            const failed = results.find(
                (result) => result.status === "rejected"
            );

            if (failed) {
                setError(
                    failed.reason?.message ||
                    "Unable to confirm your safe arrival. Please try again."
                );
            }
        } catch (err) {
            setError(err.message);
        } finally {
            setConfirming(false);
        }
    };

    const hasNewLateHikes = lateHikes.some(
        (hike) => !dismissedHikeIds.includes(hike.hikeId)
    );

    if (!hasNewLateHikes) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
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
                        <p role="alert" className="text-sm text-red-300">{error}</p>
                    )}

                    <button
                        type="button"
                        onClick={confirmAll}
                        disabled={confirming}
                        autoFocus
                        className="flex w-full cursor-pointer items-center justify-center rounded-xl bg-red-600 px-5 py-3 font-semibold text-white transition-colors hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-300 active:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        {confirming ? "Confirming..." : "Confirm safe arrival"}
                    </button>

                    <button
                        type="button"
                        onClick={dismiss}
                        disabled={confirming}
                        className="flex w-full cursor-pointer items-center justify-center rounded-xl border border-slate-600 px-5 py-3 font-semibold text-slate-200 transition-colors hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        Close
                    </button>
                </div>
            </div>
        </div>
    )
}
