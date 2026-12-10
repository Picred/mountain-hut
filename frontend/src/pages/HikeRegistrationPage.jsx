import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import hikeAPI from "../api/hike_api";

const initialForm = {
    destination: "",
    route: "",
    scheduledDeparture: "",
    expectedArrival: "",
    partySize: "1",
    passages: [],
    members: [],
};

// value of the list when the hike is entered manually
const CUSTOM_HIKE = "";

const toISOString = (value) => new Date(value).toISOString();

// the party size is optional: if not given, the hiker alone
const partySizeOf = (value) => (value === "" ? 1 : Number(value));

const toLocalDateTimeInputValue = (date) => {
    const pad = (value) => String(value).padStart(2, "0");

    return [
        date.getFullYear(),
        pad(date.getMonth() + 1),
        pad(date.getDate()),
    ].join("-") + `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const formatDateTime = (value) =>
    new Date(value).toLocaleString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });

export const HikeRegistrationPage = () => {
    const navigate = useNavigate();
    const minimumDeparture = toLocalDateTimeInputValue(new Date());
    const [formData, setFormData] = useState(initialForm);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState("");
    const [registeredHike, setRegisteredHike] = useState(null);
    const [templates, setTemplates] = useState([]);
    const [templatesError, setTemplatesError] = useState("");
    const [selectedTemplate, setSelectedTemplate] = useState(CUSTOM_HIKE);

    // The predefined hikes are optional: if they cannot be loaded, the hike can still be entered manually.
    useEffect(() => {
        let cancelled = false;

        hikeAPI.getHikeTemplates()
            .then((data) => {
                if (!cancelled) setTemplates(Array.isArray(data) ? data : []);
            })
            .catch((loadError) => {
                if (!cancelled) {
                    setTemplatesError(loadError.message || "Unable to load the predefined hikes.");
                }
            });

        return () => {
            cancelled = true;
        };
    }, []);

    // A predefined hike fills in destination, route and passages (still editable);
    // departure and arrival are always entered by the hiker. The manual option clears those fields.
    const selectTemplate = (value) => {
        setSelectedTemplate(value);

        const template = templates.find((item) => String(item.templateId) === value);

        setFormData((current) => ({
            ...current,
            destination: template ? template.destination : "",
            route: template ? template.route : "",
            passages: template ? [...template.passages] : [],
        }));
    };

    const updateField = (field, value) => {
        setFormData((current) => ({ ...current, [field]: value }));
    };

    const updatePassage = (index, value) => {
        setFormData((current) => ({
            ...current,
            passages: current.passages.map((passage, passageIndex) =>
                passageIndex === index ? value : passage
            ),
        }));
    };

    const addPassage = () => {
        setFormData((current) => ({
            ...current,
            passages: [...current.passages, ""],
        }));
    };

    const removePassage = (index) => {
        setFormData((current) => ({
            ...current,
            passages: current.passages.filter((_, passageIndex) => passageIndex !== index),
        }));
    };

    const maxMembers = Math.max(0, partySizeOf(formData.partySize) - 1);

    const updateMember = (index, field, value) => {
        setFormData((current) => ({
            ...current,
            members: current.members.map((member, memberIndex) =>
                memberIndex === index
                    ? { ...member, [field]: value }
                    : member
            ),
        }));
    };

    const addMember = () => {
        setFormData((current) => {
            const partySize = partySizeOf(current.partySize);

            if (
                !Number.isInteger(partySize) ||
                current.members.length >= partySize - 1
            ) {
                return current;
            }

            return {
                ...current,
                members: [...current.members, { name: "", phone: "" }],
            };
        });
    };

    const removeMember = (index) => {
        setFormData((current) => ({
            ...current,
            members: current.members.filter(
                (_, memberIndex) => memberIndex !== index
            ),
        }));
    };

    const validate = () => {
        if (
            !formData.destination.trim() ||
            !formData.route.trim() ||
            !formData.scheduledDeparture ||
            !formData.expectedArrival
        ) {
            return "Complete all required fields.";
        }

        const departure = new Date(formData.scheduledDeparture);
        const arrival = new Date(formData.expectedArrival);
        const partySize = partySizeOf(formData.partySize);

        if (Number.isNaN(departure.getTime()) || Number.isNaN(arrival.getTime())) {
            return "Enter valid departure and arrival dates.";
        }

        if (departure.getTime() < Date.now()) {
            return "Departure must be in the future.";
        }

        if (arrival <= departure) {
            return "Expected arrival must be after departure.";
        }

        if (!Number.isInteger(partySize) || partySize <= 0) {
            return "Party size must be a positive whole number.";
        }

        if (formData.passages.some((passage) => !passage.trim())) {
            return "Remove empty passage fields or enter a passage name.";
        }

        if (formData.members.length > partySize - 1) {
            return "The number of party members cannot exceed the party size minus one.";
        }

        if (formData.members.some((member) => !member.name.trim())) {
            return "Remove empty party member fields or enter a member name.";
        }

        return "";
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        setError("");

        const validationError = validate();
        if (validationError) {
            setError(validationError);
            return;
        }

        setIsSubmitting(true);

        try {
            const hike = await hikeAPI.registerHike({
                destination: formData.destination.trim(),
                route: formData.route.trim(),
                scheduledDeparture: toISOString(formData.scheduledDeparture),
                expectedArrival: toISOString(formData.expectedArrival),
                ...(formData.partySize !== "" && { partySize: Number(formData.partySize) }),
                passages: formData.passages
                    .map((passage) => passage.trim())
                    .filter(Boolean),
                members: formData.members.map((member) => ({
                    name: member.name.trim(),
                    phone: member.phone.trim() || null,
                })),
            });
            setFormData(initialForm);
            setRegisteredHike(hike);
        } catch (submitError) {
            setError(
                submitError.message ||
                "The hike could not be registered. Please try again."
            );
        } finally {
            setIsSubmitting(false);
        }
    };

    if (registeredHike) {
        return (
            <div className="mx-auto w-full max-w-6xl self-start px-4 py-10 text-slate-100 sm:px-6 sm:py-12">
                <div className="mx-auto w-full max-w-xl rounded-2xl border border-emerald-400/30 bg-[#0e1622]/90 p-8 shadow-xl">
                    <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-400/10 text-emerald-400">
                        <svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
                    </div>

                    <h1 className="text-2xl font-bold text-white">
                        Hike registered!
                    </h1>
                    <p className="mt-2 text-sm text-slate-400">
                        Your planned hike has been registered successfully.
                    </p>

                    <div className="mt-6 space-y-3 rounded-xl border border-white/10 bg-[#090f19] p-5 text-sm">
                        <div className="flex justify-between gap-4">
                            <span className="text-slate-400">Hike reference</span>
                            <strong className="text-sky-300">
                                #{registeredHike.hikeId}
                            </strong>
                        </div>
                        <div className="flex justify-between gap-4">
                            <span className="text-slate-400">Destination</span>
                            <strong className="break-words text-right text-white">
                                {registeredHike.destination}
                            </strong>
                        </div>
                        <div className="flex justify-between gap-4">
                            <span className="text-slate-400">Route</span>
                            <strong className="break-words text-right text-white">
                                {registeredHike.route}
                            </strong>
                        </div>
                        <div className="flex justify-between gap-4">
                            <span className="text-slate-400">Departure</span>
                            <strong className="text-right text-white">
                                {formatDateTime(registeredHike.scheduledDeparture)}
                            </strong>
                        </div>
                        <div className="flex justify-between gap-4">
                            <span className="text-slate-400">Expected arrival</span>
                            <strong className="text-right text-white">
                                {formatDateTime(registeredHike.expectedArrival)}
                            </strong>
                        </div>
                        <div className="flex justify-between gap-4">
                            <span className="text-slate-400">Party size</span>
                            <strong className="text-white">
                                {registeredHike.partySize}
                            </strong>
                        </div>

                        {registeredHike.members?.length > 0 && (
                            <div className="border-t border-white/10 pt-3">
                                <p className="mb-2 text-slate-400">Party members</p>
                                <ul className="list-inside list-disc space-y-1 text-slate-200">
                                    {registeredHike.members.map((member, index) => (
                                        <li key={index}>
                                            {member.name}
                                            {member.phone && (
                                                <span className="text-slate-400">
                                                    {" — "}{member.phone}
                                                </span>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}

                        {registeredHike.passages?.length > 0 && (
                            <div className="border-t border-white/10 pt-3">
                                <p className="mb-2 text-slate-400">Passages</p>
                                <ul className="list-inside list-disc space-y-1 text-slate-200">
                                    {registeredHike.passages.map((passage, index) => (
                                        <li key={`${passage}-${index}`}>{passage}</li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={() => navigate("/")}
                        className="mt-6 w-full cursor-pointer rounded-xl bg-sky-300 px-5 py-3 font-semibold text-slate-950 transition-colors hover:bg-sky-200"
                    >
                        Return to homepage
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="mx-auto w-full max-w-6xl self-start px-4 py-10 text-slate-100 sm:px-6 sm:py-12">
            <header className="mb-8">
                <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-sky-300/25 bg-sky-300/10 text-sky-300">
                            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m8 3 4 8 5-5 5 15H2L8 3z" /><path d="m7 13 2 2 3-4" /></svg>
                        </span>
                        <h1 className="text-3xl font-bold text-white sm:text-4xl">Register a hike</h1>
                    </div>
                    <button type="button" onClick={() => navigate("/")} aria-label="Back to homepage" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 text-slate-300 transition-colors hover:bg-white/10 hover:text-sky-300">
                        <span aria-hidden="true">←</span>
                    </button>
                </div>
                <p className="mt-3 text-sm text-slate-400">Tell us about your planned mountain hike before you leave.</p>
            </header>

            <form onSubmit={handleSubmit} className="w-full space-y-6">
                <section className="space-y-5 rounded-2xl border border-white/10 bg-[#0e1622]/90 p-5 shadow-xl sm:p-6">
                    <div className="flex items-center gap-3">
                        <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-300 font-bold text-slate-950">1</span>
                        <h2 className="text-lg font-semibold text-white">Hike details</h2>
                    </div>
                    <label className="block">
                        <span className="mb-2 block text-sm font-medium text-slate-200">
                            Hike
                        </span>
                        <select
                            value={selectedTemplate}
                            onChange={(event) => selectTemplate(event.target.value)}
                            className="scheme-dark w-full rounded-xl border border-white/10 bg-[#090f19] px-4 py-3 text-sm text-white outline-none transition-colors focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30"
                        >
                            <option value={CUSTOM_HIKE}>Other hike (enter the details manually)</option>
                            {templates.map((template) => (
                                <option key={template.templateId} value={String(template.templateId)}>
                                    {template.name}
                                </option>
                            ))}
                        </select>
                        <span className="mt-2 block text-xs text-slate-400">
                            {templatesError
                                ? `${templatesError} You can enter the hike manually.`
                                : "Choose a predefined hike to fill in destination, route and passages, or enter your own."}
                        </span>
                    </label>

                    <div className="grid gap-5 sm:grid-cols-2">
                        <label className="block">
                            <span className="mb-2 block text-sm font-medium text-slate-200">
                                Destination
                            </span>
                            <input
                                type="text"
                                value={formData.destination}
                                onChange={(event) => updateField("destination", event.target.value)}
                                className="w-full rounded-xl border border-white/10 bg-[#090f19] px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-slate-400 focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30"
                                placeholder="Monte Rosa"
                                required
                            />
                        </label>

                        <label className="block">
                            <span className="mb-2 block text-sm font-medium text-slate-200">
                                Route
                            </span>
                            <input
                                type="text"
                                value={formData.route}
                                onChange={(event) => updateField("route", event.target.value)}
                                className="w-full rounded-xl border border-white/10 bg-[#090f19] px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-slate-400 focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30"
                                placeholder="Normal route"
                                required
                            />
                        </label>
                    </div>

                    <div className="grid gap-5 sm:grid-cols-2">
                        <label className="block">
                            <span className="mb-2 block text-sm font-medium text-slate-200">
                                Scheduled departure
                            </span>
                            <input
                                type="datetime-local"
                                min={minimumDeparture}
                                value={formData.scheduledDeparture}
                                onChange={(event) => updateField("scheduledDeparture", event.target.value)}
                                className="scheme-dark w-full rounded-xl border border-white/10 bg-[#090f19] px-4 py-3 text-sm text-white outline-none transition-colors focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30"
                                required
                            />
                        </label>

                        <label className="block">
                            <span className="mb-2 block text-sm font-medium text-slate-200">
                                Expected arrival
                            </span>
                            <input
                                type="datetime-local"
                                min={formData.scheduledDeparture || minimumDeparture}
                                value={formData.expectedArrival}
                                onChange={(event) => updateField("expectedArrival", event.target.value)}
                                className="scheme-dark w-full rounded-xl border border-white/10 bg-[#090f19] px-4 py-3 text-sm text-white outline-none transition-colors focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30"
                                required
                            />
                        </label>
                    </div>

                </section>
                <section className="space-y-5 rounded-2xl border border-white/10 bg-[#0e1622]/90 p-5 shadow-xl sm:p-6">
                    <div className="flex items-center gap-3">
                        <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-300 font-bold text-slate-950">2</span>
                        <h2 className="text-lg font-semibold text-white">Party details</h2>
                    </div>
                    <label className="block max-w-xs">
                        <span className="mb-2 block text-sm font-medium text-slate-200">
                            Party size <span className="font-normal text-slate-400">(optional)</span>
                        </span>
                        <input
                            type="number"
                            min="1"
                            step="1"
                            value={formData.partySize}
                            onChange={(event) => updateField("partySize", event.target.value)}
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
                                {formData.members.length} / {maxMembers}
                            </span>
                        </div>

                        {formData.members.map((member, index) => (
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
                                            onChange={(event) =>
                                                updateMember(index, "name", event.target.value)
                                            }
                                            className="w-full rounded-xl border border-white/10 bg-[#090f19] px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-slate-400 focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30"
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
                                            onChange={(event) =>
                                                updateMember(index, "phone", event.target.value)
                                            }
                                            className="w-full rounded-xl border border-white/10 bg-[#090f19] px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-slate-400 focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30"
                                            placeholder="Phone number"
                                        />
                                    </label>
                                </div>
                            </div>
                        ))}

                        <button
                            type="button"
                            onClick={addMember}
                            disabled={
                                !Number.isInteger(partySizeOf(formData.partySize)) ||
                                formData.members.length >= maxMembers
                            }
                            className="rounded-xl border border-sky-300/40 bg-sky-300/10 px-4 py-2.5 text-sm font-semibold text-sky-300 transition-colors hover:bg-sky-300/20 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                            + Add member
                        </button>

                        {formData.members.length > maxMembers && (
                            <p className="text-sm text-red-300">
                                Remove extra party members or increase the party size.
                            </p>
                        )}
                    </fieldset>

                </section>
                <section className="rounded-2xl border border-white/10 bg-[#0e1622]/90 p-5 shadow-xl sm:p-6">
                    <fieldset className="space-y-3">
                        <legend className="mb-4 text-lg font-semibold text-white">
                            <span aria-hidden="true" className="mr-3 inline-flex h-8 w-8 items-center justify-center rounded-full bg-sky-300 font-bold text-slate-950">3</span>Passages <span className="font-normal text-slate-400">(optional)</span>
                        </legend>
                        {formData.passages.map((passage, index) => (
                            <div key={index} className="flex gap-2">
                                <input
                                    type="text"
                                    value={passage}
                                    onChange={(event) => updatePassage(index, event.target.value)}
                                    className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#090f19] px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-slate-400 focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30"
                                    placeholder={`Passage ${index + 1}`}
                                />
                                <button
                                    type="button"
                                    onClick={() => removePassage(index)}
                                    className="rounded-xl border border-white/10 px-3 text-slate-400 transition-colors hover:border-red-400/40 hover:text-red-300"
                                    aria-label={`Remove passage ${index + 1}`}
                                >
                                    ×
                                </button>
                            </div>
                        ))}
                        <button
                            type="button"
                            onClick={addPassage}
                            className="rounded-xl border border-sky-300/40 bg-sky-300/10 px-4 py-2.5 text-sm font-semibold text-sky-300 transition-colors hover:bg-sky-300/20"
                        >
                            + Add passage
                        </button>
                    </fieldset>

                </section>

                {error && (
                    <div role="alert" className="rounded-xl border-2 border-red-400 bg-[#090f19] px-4 py-3 text-sm font-semibold text-red-300 shadow-xl">
                        {error}
                    </div>
                )}
                <button
                    type="submit"
                    disabled={isSubmitting}
                    className="ml-auto flex w-full items-center justify-center rounded-xl bg-sky-300 sm:w-auto px-5 py-3 font-semibold text-slate-950 transition-colors hover:bg-sky-200 disabled:cursor-not-allowed disabled:opacity-60"
                >
                    {isSubmitting ? "Registering..." : "Register hike"}
                </button>
            </form>
        </div>
    );
};