import { useEffect, useState } from "react"
import hikeAPI from "../api/hike_api";

const POLL_MS = Number(import.meta.env.VITE_ALERT_POLL_MS) || 30_000;
const SEEN_KEY = "seenHikeAlerts";
const keyOf = (h) => `${h.hikeId}-${h.alertNumber}-${h.lastAlertAt}`;
const returnedKeyOf = (h) => `${h.hikeId}-returned`;

export const Alert = () => {
    const [newAlerts, setNewAlerts] = useState([]);
    // missing hikers who confirmed the safe arrival: the emergency is solved
    const [newReturns, setNewReturns] = useState([]);

    useEffect(() => {
        const check = async () => {
            // independent requests: a failure of the returns must not hide the missing hikers
            const [missing, returned] = await Promise.allSettled([hikeAPI.getOverdueHikes(), hikeAPI.getReturnedHikes()]);
            try {
                const seen = new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]"));
                // a failed request (server non raggiungibile) is tried again at the next polling
                if (missing.status === "fulfilled") {
                    setNewAlerts(missing.value.filter((h) => !seen.has(keyOf(h))));
                }
                if (returned.status === "fulfilled") {
                    setNewReturns(returned.value.filter((h) => !seen.has(returnedKeyOf(h))));
                }
            } catch {
                // unreadable list of the alerts already seen: tried again at the next polling
            }
        };
        void check(); // check handles its own errors
        const id = setInterval(check, POLL_MS);
        return () => clearInterval(id);
    }, []);

    const dismiss = () => {
        const seen = new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]"));
        newAlerts.forEach((h) => seen.add(keyOf(h)));
        newReturns.forEach((h) => seen.add(returnedKeyOf(h)));
        localStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
        setNewAlerts([]);
        setNewReturns([]);
    };

    if (newAlerts.length === 0 && newReturns.length === 0) return null;

    // red while someone is missing, green when there are only returns
    const isEmergency = newAlerts.length > 0;

    return (
        <>
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
                <div
                    role="alertdialog"
                    aria-labelledby="missing-hikers-title"
                    className={`w-full max-w-md overflow-hidden rounded-xl border bg-slate-900 text-white shadow-2xl ${isEmergency ? "border-red-500/60 shadow-red-900/40" : "border-emerald-500/60 shadow-emerald-900/40"}`}
                >
                    {/* Intestazione */}
                    <div className={`flex items-center gap-3 px-5 py-4 ${isEmergency ? "bg-red-600" : "bg-emerald-600"}`}>
                        <span className="relative flex h-3 w-3">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
                            <span className="relative inline-flex h-3 w-3 rounded-full bg-white" />
                        </span>
                        <h2 id="missing-hikers-title" className="text-lg font-bold tracking-wide">
                            {isEmergency
                                ? `Missing hiker${newAlerts.length > 1 ? "s" : ""}`
                                : `Hiker${newReturns.length > 1 ? "s" : ""} returned`}
                        </h2>
                    </div>

                    {/* Elenco */}
                    <ul className="max-h-80 divide-y divide-slate-700 overflow-y-auto px-5">
                        {newAlerts.map((h) => (
                            <li key={keyOf(h)} className="py-3">
                                <div className="flex items-center justify-between gap-3">
                                    <span className="font-semibold">{h.hiker.name}</span>
                                    <span className="rounded-full bg-red-500/20 px-2.5 py-0.5 text-xs font-semibold text-red-300">
                                        Alert {h.alertNumber}/{h.totalAlerts}
                                    </span>
                                </div>
                                <p className="mt-1 text-sm text-slate-300">
                                    {h.destination} · expected back{" "}
                                    {new Date(h.expectedArrival).toLocaleString()}
                                </p>
                                {h.hiker.phone && (
                                    <p className="text-sm text-slate-400">Phone: {h.hiker.phone}</p>
                                )}
                            </li>
                        ))}
                        {newReturns.map((h) => (
                            <li key={returnedKeyOf(h)} className="py-3">
                                <div className="flex items-center justify-between gap-3">
                                    <span className="font-semibold">{h.hiker.name}</span>
                                    <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                                        Returned
                                    </span>
                                </div>
                                <p className="mt-1 text-sm text-slate-300">
                                    {h.destination} · safe arrival confirmed{" "}
                                    {new Date(h.returnedAt).toLocaleString()}
                                </p>
                                <p className="text-sm text-slate-400">The emergency is solved.</p>
                            </li>
                        ))}
                    </ul>

                    {/* Pulsante */}
                    <div className="border-t border-slate-700 px-5 py-4">
                        <button
                            type="button"
                            onClick={dismiss}
                            autoFocus
                            className={`flex w-full cursor-pointer items-center justify-center rounded-xl px-5 py-3 font-semibold text-white transition-colors focus:outline-none focus-visible:ring-2 ${isEmergency ? "bg-red-600 hover:bg-red-500 focus-visible:ring-red-300 active:bg-red-700" : "bg-emerald-600 hover:bg-emerald-500 focus-visible:ring-emerald-300 active:bg-emerald-700"}`}
                        >
                            I've seen it
                        </button>
                    </div>
                </div>
            </div>
        </>
    )
}