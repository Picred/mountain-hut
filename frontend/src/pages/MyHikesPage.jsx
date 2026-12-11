import { useEffect, useState } from "react";
import { useOutletContext } from "react-router";
import hikeAPI from "../api/hike_api";

const formatDateTime = (value) => {
    const date = new Date(value);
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
    scheduled: "border-sky-400/30 bg-sky-400/10 text-sky-300",
    returned: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
    cancelled: "border-red-400/30 bg-red-400/10 text-red-300",
};

export const MyHikesPage = () => {
    const { refreshNotifications, hikesVersion } = useOutletContext();
    const [hikes, setHikes] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [notice, setNotice] = useState("");
    const [confirmingHikeId, setConfirmingHikeId] = useState(null);
    const [confirmError, setConfirmError] = useState("");

    useEffect(() => {
        let cancelled = false;

        hikeAPI.getHikerHikes()
            .then((data) => {
                if (!Array.isArray(data)) {
                    throw new Error("The hikes response was not in the expected format.");
                }
                if (!cancelled) setHikes(data);
            })
            .catch((error) => {
                if (!cancelled) setLoadError(error.message);
            })
            .finally(() => {
                if (!cancelled) setIsLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [hikesVersion]);

    const confirmSafeArrival = async (hikeId) => {
        if (confirmingHikeId !== null) return;

        setConfirmingHikeId(hikeId);
        setConfirmError("");
        setNotice("");

        try {
            const { status } = await hikeAPI.confirmHikeArrival(hikeId);
            setHikes((current) =>
                current.map((hike) =>
                    hike.hikeId === hikeId
                        ? { ...hike, status }
                        : hike
                )
            );
            setNotice(status === "cancelled"
                ? `Hike #${hikeId} has been cancelled.`
                : `Hike #${hikeId} has been marked as safely returned.`);
            void refreshNotifications();
        } catch (error) {
            setConfirmError(error.message);
        } finally {
            setConfirmingHikeId(null);
        }
    };

    return (
        <section className="w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
            <div className="mb-8">
                <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-sky-300/25 bg-sky-300/10 text-sky-300">
                        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m8 3 4 8 5-5 5 15H2L8 3z" /><path d="m7 13 2 2 3-4" /></svg>
                    </span>
                    <h1 className="text-3xl font-bold text-white sm:text-4xl">My hikes</h1>
                </div>
                <p className="mt-3 text-sm text-slate-400">
                    View your registered hikes, confirm when you have arrived safely, or cancel a hike before it starts.
                </p>
            </div>

            {notice && (
                <div role="status" className="mb-6 rounded-xl border-2 border-emerald-400 bg-[#172333] px-4 py-3 text-sm font-semibold text-emerald-300 shadow-xl">
                    {notice}
                </div>
            )}

            {confirmError && (
                <div role="alert" className="mb-6 rounded-xl border-2 border-red-400 bg-[#172333] px-4 py-3 text-sm font-semibold text-red-300 shadow-xl">
                    {confirmError}
                </div>
            )}

            {isLoading ? (
                <p role="status" className="rounded-2xl border border-white/10 bg-[#0e1622]/90 p-6 text-slate-300">
                    Loading your hikes...
                </p>
            ) : loadError ? (
                <div role="alert" className="rounded-2xl border-2 border-red-400 bg-[#172333] p-6 font-semibold text-red-300 shadow-xl">
                    {loadError}
                </div>
            ) : hikes.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/15 bg-[#0e1622]/65 p-9 text-center">
                    <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mx-auto mb-4 text-slate-400"><path d="m8 3 4 8 5-5 5 15H2L8 3z" /><path d="m7 13 2 2 3-4" /></svg>
                    <h2 className="text-xl font-semibold text-white">No hikes yet</h2>
                    <p className="mt-2 text-sm text-slate-400">
                        Your registered hikes will appear here.
                    </p>
                </div>
            ) : (
                <div className="space-y-4">
                    {hikes.map((hike) => {
                        const departureTime = new Date(hike.scheduledDeparture).getTime();
                        const hasStarted = !Number.isNaN(departureTime) && departureTime <= Date.now();
                        const canConfirm = hike.status === "scheduled";

                        return (
                            <article
                                key={hike.hikeId}
                                className="rounded-2xl border border-white/10 bg-[#0e1622]/95 p-5 shadow-lg sm:p-6"
                            >
                                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-3">
                                            <h2 className="text-lg font-semibold text-white">
                                                Hike #{hike.hikeId}
                                            </h2>
                                            <span className={`rounded-full border px-3 py-1 text-xs font-semibold capitalize ${statusClass[hike.status] ?? statusClass.cancelled}`}>
                                                {hike.status}
                                            </span>
                                        </div>
                                        <p className="mt-3 text-slate-200">{hike.destination}</p>
                                        <p className="mt-1 text-sm text-slate-400">{hike.route}</p>
                                    </div>

                                    {canConfirm && (
                                        <button
                                            type="button"
                                            onClick={() => confirmSafeArrival(hike.hikeId)}
                                            disabled={confirmingHikeId === hike.hikeId}
                                            className="btn btn-sm shrink-0 border-emerald-400 bg-emerald-400 text-slate-950 hover:border-emerald-300 hover:bg-emerald-300 disabled:opacity-60"
                                        >
                                            {confirmingHikeId === hike.hikeId
                                                ? "Saving..."
                                                : hasStarted ? "Confirm safe arrival" : "Cancel hike"}
                                        </button>
                                    )}
                                </div>

                                <div className="mt-5 grid gap-3 border-t border-white/10 pt-4 text-sm sm:grid-cols-2">
                                    <div>
                                        <span className="block text-slate-400">Departure</span>
                                        <strong className="mt-1 block text-slate-200">
                                            {formatDateTime(hike.scheduledDeparture)}
                                        </strong>
                                    </div>
                                    <div>
                                        <span className="block text-slate-400">Expected arrival</span>
                                        <strong className="mt-1 block text-slate-200">
                                            {formatDateTime(hike.expectedArrival)}
                                        </strong>
                                    </div>
                                    <div>
                                        <span className="block text-slate-400">Party size</span>
                                        <strong className="mt-1 block text-slate-200">
                                            {hike.partySize} {hike.partySize === 1 ? "hiker" : "hikers"}
                                        </strong>
                                    </div>
                                </div>

                                {hike.members?.length > 0 && (
                                    <div className="mt-4 border-t border-white/10 pt-4">
                                        <h3 className="text-sm font-semibold text-slate-300">
                                            Party members
                                        </h3>
                                        <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-slate-400">
                                            {hike.members.map((member, index) => (
                                                <li key={`${member.name}-${index}`}>
                                                    {member.name}
                                                    {member.phone && (
                                                        <span> — {member.phone}</span>
                                                    )}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}

                                {hike.passages?.length > 0 && (
                                    <div className="mt-4 border-t border-white/10 pt-4">
                                        <h3 className="text-sm font-semibold text-slate-300">Passages</h3>
                                        <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-slate-400">
                                            {hike.passages.map((passage, index) => (
                                                <li key={`${passage}-${index}`}>{passage}</li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                            </article>
                        );
                    })}
                </div>
            )}
        </section>
    );
};
