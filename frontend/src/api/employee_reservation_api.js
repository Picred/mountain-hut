const BASE_URL = `${import.meta.env.VITE_API_URL ?? "http://localhost:3001"}/api`;

const readResponse = async (response, fallbackMessage) => {
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        const messages = {
            INVALID_INPUT: "Some reservation details are invalid. Review them and try again.",
            SLOT_NOT_FOUND: "The selected time slot could not be found.",
            RESERVATION_NOT_FOUND: "The reservation could not be found.",
            RESERVATION_NOT_IN_SLOT: "A reservation does not belong to this time slot.",
            RESERVATION_NOT_EDITABLE: "Only confirmed reservations can be changed.",
            SLOT_ALREADY_ENDED: "Reservations for this time slot can no longer be changed.",
            ALLOCATION_MISMATCH: "The number of allocated seats must match the party size.",
            ALLOCATION_REQUIRED: "Choose a new seating allocation for this party size change.",
            TABLE_NOT_IN_SLOT: "A selected table does not belong to this time slot.",
            REQUIREMENT_NOT_FOUND: "A dietary requirement could not be found. Reload and try again.",
            NO_AVAILABILITY: "There are not enough available seats for the additional guests.",
            TABLE_OVERBOOKED: "The changes would exceed the available table capacity.",
        };
        throw new Error(messages[data.error] || data.message || fallbackMessage);
    }

    return data;
};

const getSlotsForDate = async (date) => {
    const response = await fetch(`${BASE_URL}/slots?date=${encodeURIComponent(date)}`, {
        credentials: "include",
    });

    return readResponse(response, "Could not load time slots. Please try again.");
};

const getSlotFloor = async (slotId) => {
    const response = await fetch(`${BASE_URL}/slots/${Number(slotId)}/floor`, {
        credentials: "include",
    });

    return readResponse(response, "Could not load the floor plan. Please try again.");
};

const rearrangeAllocations = async (slotId, reservations) => {
    const response = await fetch(`${BASE_URL}/slots/${Number(slotId)}/allocations`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ reservations }),
    });

    return readResponse(response, "Could not save the seating changes. Please try again.");
};

const updateReservation = async (reservationId, changes) => {
    const response = await fetch(`${BASE_URL}/reservations/${Number(reservationId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(changes),
    });

    return readResponse(response, "Could not update the reservation. Please try again.");
};

const employeeReservationAPI = {
    getSlotsForDate,
    getSlotFloor,
    rearrangeAllocations,
    updateReservation,
};

export default employeeReservationAPI;
