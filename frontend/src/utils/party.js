// Party of a hike (MH-23), as edited in the forms: { partySize: string from the input, members: [{ name, phone }] }

// the party size is optional: if not given, the hiker alone
export const partySizeOf = (value) => (value === "" ? 1 : Number(value));

// Error message for an invalid party, or "" if it is valid
export const partyError = ({ partySize, members }) => {
    const size = partySizeOf(partySize);

    if (!Number.isInteger(size) || size <= 0) {
        return "Party size must be a positive whole number.";
    }

    if (members.length > size - 1) {
        return "The number of party members cannot exceed the party size minus one.";
    }

    if (members.some((member) => !member.name.trim())) {
        return "Remove empty party member fields or enter a member name.";
    }

    return "";
};

// Party in the format of the API
export const partyPayload = ({ partySize, members }) => ({
    ...(partySize !== "" && { partySize: Number(partySize) }),
    members: members.map((member) => ({
        name: member.name.trim(),
        phone: member.phone.trim() || null,
    })),
});
