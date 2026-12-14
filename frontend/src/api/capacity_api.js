const SERVER_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";

// Recupera gli slot in un intervallo di date
async function getSlots(from, to) {
    const params = new URLSearchParams();

    if (from) params.append("from", from);
    if (to) params.append("to", to);

    const response = await fetch(
        `${SERVER_URL}/api/slots/capacity?${params}`,
        {
            method: "GET",
            credentials: "include",
        }
    );

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        throw new Error(
            errorData.message ||
            errorData.error ||
            "Unable to retrieve slots"
        );
    }

    return await response.json();
}

// Crea un nuovo slot
async function createSlot(startAt, endAt) {
    const response = await fetch(`${SERVER_URL}/api/slots`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({ startAt, endAt }),
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        throw new Error(
            errorData.message ||
            errorData.error ||
            "Unable to create slot"
        );
    }

    return await response.json();
}

// Modifies the time and/or the tables of a slot (MH-19)
async function modifySlot(slotId, changes) {
    const response = await fetch(`${SERVER_URL}/api/slots/${slotId}`, {
        method: "PATCH",
        headers: {
            "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify(changes),
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        throw new Error(
            errorData.message ||
            errorData.error ||
            "Unable to modify slot"
        );
    }

    return await response.json();
}

// Recupera i tavoli disponibili
async function getTables() {
    const response = await fetch(`${SERVER_URL}/api/tables`, {
        method: "GET",
        credentials: "include",
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        throw new Error(
            errorData.message ||
            errorData.error ||
            "Unable to retrieve tables"
        );
    }

    return await response.json();
}

// Assegna i tavoli selezionati a uno slot
async function addTablesToSlot(slotId, tableIds) {
    const response = await fetch(
        `${SERVER_URL}/api/slots/${slotId}/tables`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            credentials: "include",
            body: JSON.stringify({ tableIds }),
        }
    );

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        throw new Error(
            errorData.message ||
            errorData.error ||
            "Unable to assign tables to slot"
        );
    }

    return await response.json();
}

// Copia la configurazione dei tavoli da uno slot a un altro
async function copyTablesToSlot(slotId, fromSlotId) {
    const response = await fetch(
        `${SERVER_URL}/api/slots/${slotId}/copy-tables`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            credentials: "include",
            body: JSON.stringify({ fromSlotId }),
        }
    );

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        throw new Error(
            errorData.message ||
            errorData.error ||
            "Unable to copy tables"
        );
    }

    return await response.json();
}

async function createTable(code, seats) {
    const response = await fetch(`${SERVER_URL}/api/tables`, {
        method: "POST",
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({ code, seats }),
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
            errorData.message ||
            errorData.error ||
            "Unable to create table"
        );
    }

    return await response.json();
}

// Copia la programmazione di una settimana in un'altra
async function copyWeeklySchedule(fromDate, toDate) {
    const response = await fetch(`${SERVER_URL}/api/slots/copy-week`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
            fromDate,
            toDate,
            copyTables: true,
            copyMenu: true,
        }),
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        throw new Error(
            errorData.message ||
            errorData.error ||
            "Unable to copy weekly schedule"
        );
    }

    return await response.json();
}

async function getPreviousMenus() {
    const response = await fetch(`${SERVER_URL}/api/slots/menus`, {
        method: "GET",
        credentials: "include",
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        throw new Error(
            errorData.message ||
            errorData.error ||
            "Unable to retrieve previous menus"
        );
    }

    return await response.json();
}

async function saveSlotMenu(slotId, menu) {
    const response = await fetch(
        `${SERVER_URL}/api/slots/${slotId}/menu`,
        {
            method: "PUT",
            headers: {
                "Content-Type": "application/json",
            },
            credentials: "include",
            body: JSON.stringify({ menu }),
        }
    );

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        throw new Error(
            errorData.message ||
            errorData.error ||
            "Unable to save slot menu"
        );
    }

    return await response.json();
}

async function deleteSlotMenu(slotId) {
    const response = await fetch(
        `${SERVER_URL}/api/slots/${slotId}/menu`,
        {
            method: "DELETE",
            credentials: "include",
        }
    );

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        throw new Error(
            errorData.message ||
            errorData.error ||
            "Unable to delete slot menu"
        );
    }
}

async function closeSlot(slotId) {
    const response = await fetch(
        `${SERVER_URL}/api/slots/${slotId}/close`,
        {
            method: "PUT",
            credentials: "include",
        }
    );

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        throw new Error(
            errorData.message ||
            errorData.error ||
            "Unable to close slot"
        );
    }
}

// Reservations that would be cancelled by closing the slot (warden only)
async function getAffectedReservations(slotId) {
    const response = await fetch(
        `${SERVER_URL}/api/slots/${slotId}/affected-reservations`,
        {
            method: "GET",
            credentials: "include",
        }
    );

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        throw new Error(
            errorData.message ||
            errorData.error ||
            "Unable to retrieve the affected reservations"
        );
    }

    const data = await response.json();
    return data.affectedReservations;
}

// Full detail of a reservation, including the contacts of the hiker or guest
async function getReservation(reservationId) {
    const response = await fetch(
        `${SERVER_URL}/api/reservations/${reservationId}`,
        {
            method: "GET",
            credentials: "include",
        }
    );

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        throw new Error(
            errorData.message ||
            errorData.error ||
            "Unable to retrieve the reservation"
        );
    }

    return await response.json();
}

const capacityAPI = { getSlots, createSlot, modifySlot, getTables, addTablesToSlot, copyTablesToSlot, createTable, copyWeeklySchedule, getPreviousMenus, saveSlotMenu, deleteSlotMenu, closeSlot, getAffectedReservations, getReservation };

export default capacityAPI;