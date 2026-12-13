const SERVER_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";

const HikeRegistrationErrors = {
    INVALID_INPUT: "Check the hike details and try again.",
    INVALID_DATE: "Enter valid departure and arrival dates.",
    INVALID_TIME_RANGE: "Expected arrival must be after departure.",
    DEPARTURE_IN_THE_PAST: "Departure must be in the future.",
    HIKE_TIME_CONFLICT:
        "You already have another scheduled hike during this period. Choose a different time.",
    PARTY_SIZE_MISMATCH:
        "The number of party members cannot exceed the party size minus one.",
};

async function registerHike(hike) {
    const response = await fetch(`${SERVER_URL}/api/hikes`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify(hike),
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        if (response.status === 401) {
            throw new Error("Please log in before registering a hike.");
        }

        if (response.status === 403) {
            throw new Error("Only hikers can register a hike.");
        }

        const errorCode = errorData.error;
        throw new Error(
            HikeRegistrationErrors[errorCode] ||
            (response.status >= 500
                ? "The hike could not be registered because of a server error. Please try again."
                : "The hike could not be registered. Check the details and try again.")
        );
    }

    return await response.json();
}

// Predefined hikes to choose from: [{ templateId, name, destination, route, passages: [name] }]
async function getHikeTemplates() {
    const response = await fetch(`${SERVER_URL}/api/hikes/templates`, {
        method: "GET",
        credentials: "include",
    });

    if (!response.ok) {
        if (response.status === 401) {
            throw new Error("Please log in to see the predefined hikes.");
        }

        if (response.status === 403) {
            throw new Error("Only hikers can see the predefined hikes.");
        }

        throw new Error("Unable to load the predefined hikes.");
    }

    return await response.json();
}

async function getActiveHikes() {
    const response = await fetch(`${SERVER_URL}/api/hikes/active`, {
        method: "GET",
        credentials: "include",
    });

    if (!response.ok) {
        if (response.status === 401) {
            throw new Error("Please log in to view active hikes.");
        }

        if (response.status === 403) {
            throw new Error("Only employees can view active hikes.");
        }

        throw new Error(
            response.status >= 500
                ? "A server error occurred while loading active hikes. Please try again."
                : "Unable to load active hikes. Please try again."
        );
    }

    return await response.json();
}

async function getHikerHikes() {
    const response = await fetch(`${SERVER_URL}/api/hikes`, {
        method: "GET",
        credentials: "include",
    });

    if (!response.ok) {
        if (response.status === 401) {
            throw new Error("Please log in to view your hikes.");
        }
        if (response.status === 403) {
            throw new Error("Only hikers can view their hikes.");
        }
        throw new Error(
            response.status >= 500
                ? "A server error occurred while loading your hikes. Please try again."
                : "Unable to load your hikes. Please try again."
        );
    }

    return await response.json();
}

async function confirmHikeArrival(hikeId) {
    const response = await fetch(`${SERVER_URL}/api/hikes/${hikeId}/confirm-arrival`, {
        method: "PUT",
        credentials: "include",
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        if (response.status === 401) {
            throw new Error("Please log in to confirm your safe arrival.");
        }
        if (response.status === 403) {
            throw new Error("Only hikers can confirm a hike arrival.");
        }
        if (errorData.error === "HIKE_NOT_FOUND") {
            throw new Error("This hike could not be found.");
        }
        if (errorData.error === "HIKE_ALREADY_CONFIRMED") {
            throw new Error("This hike has already been completed or cancelled.");
        }

        throw new Error(
            response.status >= 500
                ? "A server error occurred while confirming your arrival. Please try again."
                : "Unable to confirm your safe arrival. Please try again."
        );
    }

    return await response.json();
}

async function getOverdueHikes() {
    const response = await fetch(`${SERVER_URL}/api/hikes/missing`, {
        method: "GET",
        credentials: "include"
    })

    if (!response.ok) {
        if (response.status === 401) {
            throw new Error("Please log in to see the missing hikers")
        }

        if (response.status === 403) {
            throw new Error("Only employees see overdue hikes.")
        }
        throw new Error(
            response.status >= 500
                ? "A server error occurred while loading missing hikers. Please try again."
                : "Unable to load missing hikers. Please try again."
        );
    }
    return await response.json()
}

// Replaces the party (size and members) of a hike of the hiker, until the hike starts (MH-23)
async function updateHikeParty(hikeId, party) {
    const response = await fetch(`${SERVER_URL}/api/hikes/${hikeId}/party`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(party),
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const messages = {
            HIKE_NOT_FOUND: "This hike could not be found.",
            HIKE_ALREADY_STARTED: "This hike has already started: its party can no longer be changed.",
            HIKE_ALREADY_CONFIRMED: "This hike has already been completed or cancelled.",
            PARTY_SIZE_MISMATCH: "The number of party members cannot exceed the party size minus one.",
        };

        throw new Error(
            messages[errorData.error] ??
            (response.status >= 500
                ? "A server error occurred while saving the party. Please try again."
                : "Unable to save the party. Please try again.")
        );
    }

    return await response.json();
}

// Missing hikers who confirmed the safe arrival in the last 24 hours (pop-up of the staff)
async function getReturnedHikes() {
    const response = await fetch(`${SERVER_URL}/api/hikes/returned`, {
        method: "GET",
        credentials: "include"
    });

    if (!response.ok) {
        throw new Error("Unable to load the returned hikers. Please try again.");
    }
    return await response.json();
}

async function getWardenOverdueHikes() {
    const response = await fetch(`${SERVER_URL}/api/hikes/overdue`, {
        method: "GET",
        credentials: "include",
    });

    if (!response.ok) {
        if (response.status === 401) {
            throw new Error("Please log in to view overdue hikes.");
        }

        if (response.status === 403) {
            throw new Error("Only wardens can access emergency details.");
        }

        throw new Error(
            response.status >= 500
                ? "A server error occurred while loading overdue hikes. Please try again."
                : "Unable to load overdue hikes. Please try again."
        );
    }

    return await response.json();
}

async function getOverdueHikeDetail(hikeId) {
    const response = await fetch(`${SERVER_URL}/api/hikes/${hikeId}`, {
        method: "GET",
        credentials: "include",
    });

    if (!response.ok) {
        if (response.status === 400) {
            throw new Error("Invalid hike identifier.");
        }

        if (response.status === 401) {
            throw new Error("Please log in to view emergency details.");
        }

        if (response.status === 403) {
            throw new Error("Only wardens can access emergency details.");
        }

        if (response.status === 404) {
            throw new Error("This hike could not be found.");
        }

        if (response.status === 409) {
            throw new Error("This hike is no longer overdue. Refresh the list.");
        }

        throw new Error(
            response.status >= 500
                ? "A server error occurred while loading emergency details. Please try again."
                : "Unable to load emergency details. Please try again."
        );
    }

    return await response.json();
}

async function getLateHikes() {
    const res = await fetch(`${SERVER_URL}/api/hikes/late`, {
        method: "GET",
        credentials: "include"
    });

    if (!res.ok) {
        if (res.status === 401) {
            throw new Error("UNAUTHORIZED");
        }

        if (res.status === 403) {
            throw new Error("FORBIDDEN");
        }

        throw new Error(
            res.status >= 500
                ? "A server error occurred while loading your late hikes. Please try again."
                : "Unable to load your late hikes. Please try again."
        );
    }

    return await res.json();
}

const hikeAPI = { registerHike, getHikeTemplates, getActiveHikes, getHikerHikes, confirmHikeArrival, updateHikeParty, getOverdueHikes, getReturnedHikes, getWardenOverdueHikes, getOverdueHikeDetail, getLateHikes };

export default hikeAPI;