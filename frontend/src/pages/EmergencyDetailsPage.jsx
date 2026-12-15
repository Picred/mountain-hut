import { useEffect, useState } from "react";
import hikeAPI from "../api/hike_api";

const formatDateTime = (value) =>
    value
        ? new Date(value).toLocaleString("en-GB", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
        })
        : "Not available";

const DetailField = ({ label, value }) => (
    <div>
        <p className="text-xs text-slate-400 mb-1">
            {label}
        </p>
        <p className="text-sm text-white whitespace-pre-wrap break-words">
            {value || "Not provided"}
        </p>
    </div>
);

const EmergencyHikeDetails = ({ hike }) => (
    <div className="mt-5 border-t border-white/10 pt-5 space-y-6">

        {/* Route information */}
        <section>
            <h3 className="flex items-center gap-2 text-base font-semibold text-white mb-3">
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="text-sky-300"
                    aria-hidden="true"
                >
                    <path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6z" />
                    <path d="M9 3v15M15 6v15" />
                </svg>
                Route information
            </h3>

            <div className="rounded-xl border border-white/10 bg-white/5 p-4 space-y-4">
                <DetailField
                    label="Destination"
                    value={hike.destination}
                />

                <DetailField
                    label="Route"
                    value={hike.route}
                />

                <div>
                    <p className="text-xs text-slate-400 mb-2">
                        Intermediate passage points
                    </p>

                    {hike.passages?.length > 0 ? (
                        <ul className="list-disc list-inside space-y-1 text-sm text-white">
                            {hike.passages.map((passage, index) => (
                                <li key={index}>{passage}</li>
                            ))}
                        </ul>
                    ) : (
                        <p className="text-sm text-slate-400">
                            No intermediate passage points.
                        </p>
                    )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <DetailField
                        label="Scheduled departure"
                        value={formatDateTime(hike.scheduledDeparture)}
                    />

                    <DetailField
                        label="Expected return"
                        value={formatDateTime(hike.expectedArrival)}
                    />
                </div>
            </div>
        </section>

        {/* Party information */}
        <section>
            <h3 className="flex items-center gap-2 text-base font-semibold text-white mb-3">
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="text-sky-300"
                    aria-hidden="true"
                >
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
                Party information
            </h3>

            <p className="text-sm text-slate-400 mb-3">
                {hike.partySize}{" "}
                {hike.partySize === 1 ? "hiker" : "hikers"}
            </p>

            <div className="rounded-xl border border-sky-300/20 bg-sky-300/5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <p className="font-semibold text-white">
                        {hike.hiker.name}
                    </p>

                    <span className="rounded-full border border-sky-300/30 bg-sky-300/10 px-3 py-1 text-xs font-semibold text-sky-300">
                        Party leader
                    </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <DetailField
                        label="Phone"
                        value={hike.hiker.phone}
                    />

                    <DetailField
                        label="Email"
                        value={hike.hiker.email}
                    />
                </div>
            </div>

            {hike.partySize > 1 && (
                <div className="mt-4 space-y-3">
                    <h4 className="text-sm font-semibold text-slate-300">
                        Party members
                    </h4>

                    {hike.members?.length > 0 ? (
                        hike.members.map((member, index) => (
                            <div
                                key={index}
                                className="rounded-xl border border-white/10 bg-white/5 p-4"
                            >
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <DetailField
                                        label="Name"
                                        value={member.name}
                                    />

                                    <DetailField
                                        label="Phone"
                                        value={member.phone}
                                    />
                                </div>
                            </div>
                        ))
                    ) : (
                        <p className="text-sm text-slate-400">
                            No party member details provided.
                        </p>
                    )}

                    {hike.members?.length > 0 &&
                        hike.members.length < hike.partySize - 1 && (
                            <p className="text-sm text-slate-400">
                                Details are not available for all party members.
                            </p>
                        )}
                </div>
            )}
        </section>

        {/* Emergency information */}
        <section>
            <h3 className="flex items-center gap-2 text-base font-semibold text-white mb-3">
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="text-red-300"
                    aria-hidden="true"
                >
                    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                    <path d="M12 9v4M12 17h.01" />
                </svg>
                Emergency information
            </h3>

            <div className="rounded-xl border border-red-400/30 bg-red-400/5 p-4 space-y-4">
                <DetailField
                    label="Emergency contact"
                    value={hike.hiker.emergencyContact}
                />

                <DetailField
                    label="Additional notes"
                    value={hike.hiker.notes}
                />
            </div>
        </section>

        {/* Alert history */}
        <section>
            <h3 className="flex items-center gap-2 text-base font-semibold text-white mb-3">
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="text-sky-300"
                    aria-hidden="true"
                >
                    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
                    <path d="M10 21h4" />
                </svg>
                Alert history
            </h3>

            <div className="rounded-xl border border-white/10 bg-white/5 p-4">
                <div className="flex items-center justify-between gap-3 mb-3">
                    <p className="text-sm font-semibold text-white">
                        {hike.alertNumber} of {hike.totalAlerts} alerts
                    </p>

                    <p className="text-xs text-slate-400">
                        {hike.totalAlerts > 0
                            ? Math.round(
                                hike.alertNumber / hike.totalAlerts * 100
                            )
                            : 0}%
                    </p>
                </div>

                <div
                    role="progressbar"
                    aria-label="Alerts raised"
                    aria-valuemin={0}
                    aria-valuemax={hike.totalAlerts}
                    aria-valuenow={hike.alertNumber}
                    className="h-2 rounded-full bg-white/10 overflow-hidden mb-4"
                >
                    <div
                        className="h-full rounded-full bg-red-400"
                        style={{
                            width: `${hike.totalAlerts > 0
                                ? Math.min(
                                    100,
                                    hike.alertNumber / hike.totalAlerts * 100
                                )
                                : 0}%`,
                        }}
                    />
                </div>

                {hike.alerts?.length > 0 ? (
                    <div className="divide-y divide-white/10">
                        {hike.alerts.map((alert) => (
                            <div
                                key={alert.alertNumber}
                                className="py-3 first:pt-0 last:pb-0"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-sm font-semibold text-white">
                                        Alert {alert.alertNumber}
                                    </p>

                                    {alert.emailSentAt ? (
                                        <span className="rounded-full bg-emerald-400/10 border border-emerald-400/20 px-3 py-1 text-xs text-emerald-300">
                                            Email sent
                                        </span>
                                    ) : (
                                        <span className="rounded-full bg-amber-400/10 border border-amber-400/20 px-3 py-1 text-xs text-amber-300">
                                            Email not sent yet
                                        </span>
                                    )}
                                </div>

                                <p className="text-xs text-slate-400 mt-2">
                                    Raised: {formatDateTime(alert.createdAt)}
                                </p>

                                {alert.emailSentAt && (
                                    <p className="text-xs text-slate-400 mt-1">
                                        Email sent: {formatDateTime(alert.emailSentAt)}
                                    </p>
                                )}
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className="text-sm text-slate-400">
                        No alerts have been raised for this hike yet.
                    </p>
                )}
            </div>
        </section>
    </div>
);

const OverdueHikeCard = ({ hike, expanded, onToggle }) => {
    const [details, setDetails] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [retryCount, setRetryCount] = useState(0);

    useEffect(() => {
        if (!expanded) {
            return;
        }

        let cancelled = false;

        const loadDetails = async () => {
            setLoading(true);
            setError(null);
            setDetails(null);

            try {
                const data = await hikeAPI.getOverdueHikeDetail(hike.hikeId);

                if (!cancelled) {
                    setDetails(data);
                }
            } catch (err) {
                if (!cancelled) {
                    setError(err.message);
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        };

        void loadDetails();

        return () => {
            cancelled = true;
        };
    }, [expanded, hike.hikeId, retryCount]);

    return (
        <article className="rounded-2xl border border-red-400/40 bg-[#0e1622]/90 p-5 sm:p-6 shadow-xl">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-3">
                        <h2 className="text-xl font-semibold text-white">
                            {hike.hiker.name}
                        </h2>

                        <span className="rounded-full border border-red-400/30 bg-red-400/10 px-3 py-1 text-xs font-semibold text-red-300">
                            Overdue
                        </span>
                    </div>

                    <p className="mt-2 text-sm text-slate-300">
                        {hike.destination}
                    </p>

                    <p className="mt-1 text-sm text-slate-400">
                        {hike.partySize}{" "}
                        {hike.partySize === 1 ? "hiker" : "hikers"}
                    </p>
                </div>

                <button
                    type="button"
                    onClick={onToggle}
                    aria-expanded={expanded}
                    className="shrink-0 rounded-xl border border-sky-300/30 bg-sky-300/10 px-4 py-2.5 text-sm font-semibold text-sky-300 hover:bg-sky-300/20 transition-colors cursor-pointer"
                >
                    {expanded
                        ? "Hide details"
                        : "View emergency details"}
                </button>
            </div>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-xl border border-white/10 bg-white/5 p-4">
                    <p className="text-xs text-slate-400 mb-1">
                        Scheduled departure
                    </p>

                    <p className="font-semibold text-white">
                        {formatDateTime(hike.scheduledDeparture)}
                    </p>
                </div>

                <div className="rounded-xl border-2 border-red-400 bg-[#172333] p-4">
                    <p className="text-xs text-slate-400 mb-1">
                        Expected return
                    </p>

                    <p className="font-semibold text-red-300">
                        {formatDateTime(hike.expectedArrival)}
                    </p>
                </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm font-semibold text-red-300">
                    {hike.alertNumber === 0
                        ? "No alerts yet"
                        : `${hike.alertNumber} of ${hike.totalAlerts} alerts`}
                </p>

                {hike.lastAlertAt && (
                    <p className="text-xs text-slate-400">
                        Last alert: {formatDateTime(hike.lastAlertAt)}
                    </p>
                )}
            </div>

            {expanded && (
                <>
                    {loading && (
                        <p
                            role="status"
                            className="mt-5 border-t border-white/10 pt-5 text-sm text-slate-300"
                        >
                            Loading emergency details...
                        </p>
                    )}

                    {error && (
                        <div
                            role="alert"
                            className="mt-5 rounded-xl border border-red-400/40 bg-red-400/5 p-4"
                        >
                            <p className="text-sm text-red-300">
                                {error}
                            </p>

                            <button
                                type="button"
                                onClick={() =>
                                    setRetryCount((count) => count + 1)
                                }
                                className="mt-3 rounded-lg border border-sky-300/30 bg-sky-300/10 px-3 py-2 text-sm font-semibold text-sky-300 hover:bg-sky-300/20 cursor-pointer"
                            >
                                Try again
                            </button>
                        </div>
                    )}

                    {!loading && !error && details && (
                        <EmergencyHikeDetails hike={details} />
                    )}
                </>
            )}
        </article>
    );
};

export const EmergencyDetailsPage = () => {
    const [hikes, setHikes] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [expandedHikeId, setExpandedHikeId] = useState(null);
    const [refreshCount, setRefreshCount] = useState(0);

    useEffect(() => {
        let cancelled = false;

        const loadHikes = async () => {
            setLoading(true);
            setError(null);
            setExpandedHikeId(null);

            try {
                const data = await hikeAPI.getWardenOverdueHikes();

                if (!cancelled) {
                    setHikes(data);
                }
            } catch (err) {
                if (!cancelled) {
                    setError(err.message);
                    setHikes([]);
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        };

        void loadHikes();

        return () => {
            cancelled = true;
        };
    }, [refreshCount]);

    return (
        <section className="w-full max-w-6xl mx-auto self-start px-4 sm:px-6 py-10 sm:py-12">
            <header className="mb-8">
                <div className="flex items-center gap-3 mb-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-red-400/25 bg-red-400/10 text-red-300">
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            width="24"
                            height="24"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                            <path d="M12 9v4M12 17h.01" />
                        </svg>
                    </span>

                    <h1 className="text-3xl sm:text-4xl font-bold text-white">
                        Emergency details
                    </h1>
                </div>

                <p className="text-slate-300">
                    Access overdue parties' route, party and emergency
                    information to assist rescue services.
                </p>
            </header>

            <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                <div className="rounded-xl border-2 border-red-400 bg-[#172333] px-5 py-3 shadow-xl">
                    <p className="text-xs font-semibold text-red-300">
                        Overdue hikes
                    </p>

                    <p className="text-2xl font-bold text-red-300">
                        {loading || error ? "—" : hikes.length}
                    </p>
                </div>

                <button
                    type="button"
                    onClick={() =>
                        setRefreshCount((count) => count + 1)
                    }
                    disabled={loading}
                    className="btn bg-sky-300 hover:bg-sky-400 border-sky-300 hover:border-sky-400 text-slate-950 font-semibold disabled:opacity-40"
                >
                    {loading ? "Refreshing..." : "Refresh"}
                </button>
            </div>

            {error && (
                <div
                    role="alert"
                    className="mb-6 rounded-xl border-2 border-red-400 bg-[#172333] p-4 font-semibold text-red-300 shadow-xl"
                >
                    {error}
                </div>
            )}

            {loading ? (
                <p
                    role="status"
                    className="rounded-2xl border border-white/10 bg-[#0e1622]/85 p-6 text-slate-300"
                >
                    Loading overdue hikes...
                </p>
            ) : error ? null : hikes.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/15 bg-[#0e1622]/65 p-9 text-center">
                    <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mx-auto mb-4 text-slate-400"><path d="M20 13c0 5-3.5 7.5-8 9-4.5-1.5-8-4-8-9V5l8-3 8 3z" /><path d="m9 12 2 2 4-4" /></svg>
                    <h2 className="text-xl font-semibold text-white">
                        No overdue hikes
                    </h2>

                    <p className="mt-2 text-sm text-slate-400">
                        There are currently no parties overdue for their
                        expected return.
                    </p>
                </div>
            ) : (
                <div className="space-y-4">
                    {hikes.map((hike) => (
                        <OverdueHikeCard
                            key={hike.hikeId}
                            hike={hike}
                            expanded={expandedHikeId === hike.hikeId}
                            onToggle={() =>
                                setExpandedHikeId((current) =>
                                    current === hike.hikeId
                                        ? null
                                        : hike.hikeId
                                )
                            }
                        />
                    ))}
                </div>
            )}
        </section>
    );
};