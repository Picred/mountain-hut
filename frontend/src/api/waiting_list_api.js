import { readResponse } from "./booking_api";

const BASE_URL = `${import.meta.env.VITE_API_URL ?? "http://localhost:3001"}/api`;

// Join the waiting list for a slot when it cannot accommodate the requested party.
// The reservation is saved with status 'waiting', without allocating any seats.
// The party size may exceed the current total capacity of the slot, since the capacity may be increased later.

export const joinWaitingList = async (slotId, partySize, requirements = []) => {
    const response = await fetch(`${BASE_URL}/reservations/waiting-list`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
            slotId: Number(slotId),
            partySize: Number(partySize),
            requirements,
        }),
    });

    return readResponse(response);
};



// Accept a pending waiting list offer.
// The seats are already temporarily allocated to the reservation, so the allocation is not recalculated.
// The status changes from 'offered' to 'confirmed'.
export const acceptOffer = async (reservationId) => {
    const response = await fetch(`${BASE_URL}/reservations/${Number(reservationId)}/accept-offer`, {
        method: "POST",
        credentials: "include",
    });

    return readResponse(response);
};

