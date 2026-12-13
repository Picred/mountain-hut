import { getHikeTemplates } from '../models/dao/hikeTemplateDAO.js';
import { createHike, getActiveHikes, getMissingHikes, confirmSafeArrival, getHikersHikes,
         getOverdueHikes, getOverdueHikeDetail, getLateHikesOfHiker, getReturnedMissingHikes,
         getHikeOfHiker, updateHikeParty } from '../models/dao/hikeDAO.js';
import BadRequestError from '../models/errors/BadRequestError.js';
import { isNonEmptyString, isPositiveInt, isValidIsoDateTime, isId, parseId } from '../utils/validator.js';
import { MAX_ALERTS, lateCutoffIso, overdueCutoffIso, returnedNoticeSinceIso } from '../utils/missingHikeRules.js';
import { sendHikerReturnedEmail } from './missingHikeJob.js';

// A party member: { name, phone? }, with a non-empty name and, if given, a non-empty phone
export const isValidMember = (member) =>
    member !== null &&
    typeof member === 'object' &&
    !Array.isArray(member) &&
    isNonEmptyString(member.name) &&
    (member.phone == null || isNonEmptyString(member.phone));

/**
 * Checks the party of a hike and returns it normalized: partySize people, and the members are
 * the other people of the party, some or all of them (none too), because the hiker who registers
 * the hike is the point of contact.
 */
const parseParty = (partySize, members) => {
    if (!isPositiveInt(partySize) || !Array.isArray(members) || members.some(member => !isValidMember(member))) {
        throw new BadRequestError('INVALID_INPUT');
    }

    if (members.length > partySize - 1) {
        throw new BadRequestError('PARTY_SIZE_MISMATCH');
    }

    return {
        partySize,
        members: members.map(member => ({
            name: member.name.trim(),
            phone: member.phone == null ? null : member.phone.trim()
        }))
    };
};

export const registerHike = async (userId, data) => {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const {
        destination,
        route,
        scheduledDeparture,
        expectedArrival,
        partySize = 1, // optional (MH-20, MH-23): if not given, the hiker alone
        passages = [],
        members = []
    } = data;

    if (
        !isNonEmptyString(destination) ||
        !isNonEmptyString(route) ||
        !isNonEmptyString(scheduledDeparture) ||
        !isNonEmptyString(expectedArrival) ||
        !isPositiveInt(partySize)
    ) {
        throw new BadRequestError('INVALID_INPUT');
    }

    if (
        !isValidIsoDateTime(scheduledDeparture) ||
        !isValidIsoDateTime(expectedArrival)
    ) {
        throw new BadRequestError('INVALID_DATE');
    }

    const departureTime = Date.parse(scheduledDeparture);
    const arrivalTime = Date.parse(expectedArrival);

    if (arrivalTime <= departureTime) {
        throw new BadRequestError('INVALID_TIME_RANGE');
    }

    if (departureTime < Date.now()) {
        throw new BadRequestError('DEPARTURE_IN_THE_PAST');
    }

    if (
        !Array.isArray(passages) ||
        passages.some(passage => !isNonEmptyString(passage))
    ) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const party = parseParty(partySize, members);

    return await createHike(userId, {
        destination: destination.trim(),
        route: route.trim(),
        scheduledDeparture: new Date(departureTime).toISOString(),
        expectedArrival: new Date(arrivalTime).toISOString(),
        passages: passages.map(passage => passage.trim()),
        ...party
    });
};

/**
 * Replaces the party of a hike of the hiker (MH-23): the same rules of the registration,
 * until the hike starts. Returns the updated hike.
 */
export const updateParty = async (userId, hikeId, data) => {
    const id = parseId(hikeId);

    if (!isId(id) || !data || typeof data !== 'object' || Array.isArray(data)) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const { partySize = 1, members = [] } = data;

    await updateHikeParty(userId, id, parseParty(partySize, members));

    return await getHikeOfHiker(userId, id);
};

// Predefined hikes to choose from when registering a hike
export const listHikeTemplates = async () => {
    return await getHikeTemplates();
};

export const listActiveHikes = async () => {
    return await getActiveHikes();
};

// Hikers considered missing, each with the number of its last alert and the total number of alerts
export const listMissingHikes = async () => {
    const hikes = await getMissingHikes();

    return hikes.map(hike => ({ ...hike, totalAlerts: MAX_ALERTS }));
};


export const confirmArrival = async (userId, hikeId) => {
    if (!Number.isInteger(Number(userId)) || Number(userId) < 1 ||
        !Number.isInteger(Number(hikeId)) || Number(hikeId) < 1) {
        throw new BadRequestError("INVALID_INPUT")
    }
    const confirmed = await confirmSafeArrival(Number(userId), Number(hikeId));

    // if the hiker was considered missing, the wardens are told that the emergency is solved
    // (not awaited: the hiker does not wait for the email)
    if (confirmed.status === 'returned') {
        void sendHikerReturnedEmail(confirmed.hikeId);
    }

    return confirmed;
}

// Missing hikers who confirmed the safe arrival recently, for the pop-up of the staff
export const listReturnedMissingHikes = async () =>
    await getReturnedMissingHikes({ sinceIso: returnedNoticeSinceIso() });


// Hikes of the hiker late by more than 30 minutes and not confirmed yet, for the pop-up
export const listLateHikes = async (userId) => {
    if (!isId(userId)) {
        throw new BadRequestError('INVALID_INPUT');
    }
    return await getLateHikesOfHiker(userId, lateCutoffIso());
};

export const listHikersHikes = async (userId) => {
    if (!Number.isInteger(Number(userId)) || Number(userId) < 1) {
        throw new BadRequestError('INVALID_INPUT');
    }
    return await getHikersHikes(Number(userId));
}

// Overdue hikes, as missing in MH-24: 2 hours after the expected return time, also those without alerts yet
export const listOverdueHikes = async () => {
    const hikes = await getOverdueHikes(overdueCutoffIso());

    return hikes.map(hike => ({ ...hike, totalAlerts: MAX_ALERTS }));
};

// Details of an overdue hike (route, party, emergency information, alerts) for the warden
export const getOverdueHike = async (hikeId) => {
    const id = parseId(hikeId);

    if (!isId(id)) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const hike = await getOverdueHikeDetail(id, overdueCutoffIso());

    return { ...hike, totalAlerts: MAX_ALERTS };
};