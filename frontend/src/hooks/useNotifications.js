import { useCallback, useEffect, useRef, useState } from "react";
import { getHikerReservations } from "../api/booking_api";
import hikeAPI from "../api/hike_api";
import { isEmployee, isHiker } from "../utils/roles";

const POLL_MS = Number(import.meta.env.VITE_ALERT_POLL_MS) || 15_000;

export const useNotifications = (user, loggedIn) => {
    const [offers, setOffers] = useState([]);
    const [hikerReservations, setHikerReservations] = useState(null);
    const [lateHikes, setLateHikes] = useState([]);
    const [hikesVersion, setHikesVersion] = useState(0);
    const notifyHikesChanged = useCallback(() => {
        setHikesVersion((current) => current + 1);
    }, []);
    const [missingHikes, setMissingHikes] = useState([]);

    const refreshRef = useRef(async () => { });

    const refreshNotifications = useCallback(() => {
        return refreshRef.current();
    }, []);

    const userId = user?.user_id;
    const hiker = loggedIn && isHiker(user) && !user?.passwordToChange;
    const staff = loggedIn && isEmployee(user) && !user?.passwordToChange;

    useEffect(() => {
        let cancelled = false;
        let requestId = 0;

        setOffers([]);
        setLateHikes([]);
        setMissingHikes([]);
        setHikerReservations(null);

        const refresh = async () => {
            if (cancelled) return;

            const currentRequest = ++requestId;
            const isCurrent = () =>
                !cancelled && currentRequest === requestId;

            if (hiker) {
                await Promise.allSettled([
                    getHikerReservations().then((reservations) => {
                        if (!isCurrent() || !Array.isArray(reservations)) return;

                        setHikerReservations(reservations);

                        setOffers(
                            reservations.filter((reservation) =>
                                reservation.status === "offered" &&
                                new Date(reservation.offer?.expiresAt).getTime() > Date.now()
                            )
                        );
                    }),

                    hikeAPI.getLateHikes().then((hikes) => {
                        if (!isCurrent() || !Array.isArray(hikes)) return;

                        setLateHikes(hikes);
                    }),
                ]);
            } else if (staff) {
                try {
                    const hikes = await hikeAPI.getOverdueHikes();

                    if (isCurrent() && Array.isArray(hikes)) {
                        setMissingHikes(hikes);
                    }
                } catch {
                    // Keep the previous notifications and retry at the next polling.
                }
            }
        };

        refreshRef.current = refresh;

        if (!hiker && !staff) {
            return () => {
                cancelled = true;
            };
        }

        void refresh();

        const interval = setInterval(refresh, POLL_MS);

        return () => {
            cancelled = true;
            clearInterval(interval);
        };
    }, [userId, hiker, staff]);

    return {
        offers,
        hikerReservations,
        lateHikes,
        missingHikes,
        hikesVersion,
        notifyHikesChanged,
        offerCount: offers.length,
        lateHikeCount: lateHikes.length,
        missingHikeCount: new Set(
            missingHikes.map((hike) => hike.hikeId)
        ).size,
        refreshNotifications,
    };
};