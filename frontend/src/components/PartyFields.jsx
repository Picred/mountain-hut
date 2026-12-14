import { partySizeOf } from "../utils/party";

// The party of a hike (MH-23), used when the hike is registered and when its party is changed.
// party = { partySize: string from the input, members: [{ name, phone }] }

const inputClass = "w-full rounded-xl border border-white/10 bg-[#090f19] px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-slate-400 focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30";

/**
 * Party size and the details of some or all of the other members of the party.
 */
export const PartyFields = ({ party, onChange }) => {
    const { partySize, members } = party;
    const maxMembers = Math.max(0, partySizeOf(partySize) - 1);

    const updateMember = (index, field, value) => {
        onChange({
            ...party,
            members: members.map((member, memberIndex) =>
                memberIndex === index ? { ...member, [field]: value } : member
            ),
        });
    };

    const addMember = () => {
        onChange({ ...party, members: [...members, { name: "", phone: "" }] });
    };

    const removeMember = (index) => {
        onChange({ ...party, members: members.filter((_, memberIndex) => memberIndex !== index) });
    };

    return (
        <>
            <label className="block max-w-xs">
                <span className="mb-2 block text-sm font-medium text-slate-200">
                    Party size <span className="font-normal text-slate-400">(optional)</span>
                </span>
                <input
                    type="number"
                    min="1"
                    step="1"
                    value={partySize}
                    onChange={(event) => onChange({ ...party, partySize: event.target.value })}
                    className="w-full rounded-xl border border-white/10 bg-[#090f19] px-4 py-3 text-sm text-white outline-none transition-colors focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30"
                />
            </label>

            <fieldset className="space-y-3">
                <legend className="text-sm font-medium text-slate-200">
                    Party members <span className="font-normal text-slate-400">(optional)</span>
                </legend>

                <div className="flex items-center justify-between gap-3 text-xs text-slate-400">
                    <p>
                        Provide details for some or all of the other members of your party.
                    </p>
                    <span className="shrink-0">
                        {members.length} / {maxMembers}
                    </span>
                </div>

                {members.map((member, index) => (
                    <div
                        key={index}
                        className="space-y-3 rounded-xl border border-white/10 bg-[#090f19] p-4"
                    >
                        <div className="flex items-center justify-between">
                            <span className="text-sm font-medium text-slate-200">
                                Member {index + 1}
                            </span>

                            <button
                                type="button"
                                onClick={() => removeMember(index)}
                                className="rounded-xl border border-white/10 px-3 py-1 text-slate-400 transition-colors hover:border-red-400/40 hover:text-red-300"
                                aria-label={`Remove member ${index + 1}`}
                            >
                                ×
                            </button>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2">
                            <label className="block">
                                <span className="mb-2 block text-sm font-medium text-slate-200">
                                    Name
                                </span>
                                <input
                                    type="text"
                                    value={member.name}
                                    onChange={(event) => updateMember(index, "name", event.target.value)}
                                    className={inputClass}
                                    placeholder="Full name"
                                    required
                                />
                            </label>

                            <label className="block">
                                <span className="mb-2 block text-sm font-medium text-slate-200">
                                    Phone <span className="font-normal text-slate-400">(optional)</span>
                                </span>
                                <input
                                    type="tel"
                                    value={member.phone}
                                    onChange={(event) => updateMember(index, "phone", event.target.value)}
                                    className={inputClass}
                                    placeholder="Phone number"
                                />
                            </label>
                        </div>
                    </div>
                ))}

                <button
                    type="button"
                    onClick={addMember}
                    disabled={!Number.isInteger(partySizeOf(partySize)) || members.length >= maxMembers}
                    className="rounded-xl border border-sky-300/40 bg-sky-300/10 px-4 py-2.5 text-sm font-semibold text-sky-300 transition-colors hover:bg-sky-300/20 disabled:cursor-not-allowed disabled:opacity-40"
                >
                    + Add member
                </button>

                {members.length > maxMembers && (
                    <p className="text-sm text-red-300">
                        Remove extra party members or increase the party size.
                    </p>
                )}
            </fieldset>
        </>
    );
};

export default PartyFields;
