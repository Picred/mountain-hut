import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import employeeReservationAPI from "../api/employee_reservation_api";
import { CancelReservationModal } from "../components/CancelReservationModal";
import { isWarden } from "../utils/roles";

const dateKey = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
};

const formatDateTime = (value) => new Date(value).toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
});

const allocationMap = (allocation = []) =>
    new Map(allocation.map(({ tableId, seats }) => [tableId, seats]));

const allocationsEqual = (left = [], right = []) => {
    const leftMap = allocationMap(left);
    const rightMap = allocationMap(right);
    const tableIds = new Set([...leftMap.keys(), ...rightMap.keys()]);
    return [...tableIds].every((tableId) => (leftMap.get(tableId) ?? 0) === (rightMap.get(tableId) ?? 0));
};

const requirementChanges = (original, current) => {
    const originalById = new Map(original.map((item) => [item.id, item]));
    const currentIds = new Set(current.filter((item) => item.id !== undefined).map((item) => item.id));

    const add = current
        .filter((item) => item.id === undefined)
        .map(({ peopleCount, description, isAllergy }) => ({
            peopleCount: Number(peopleCount),
            description: description.trim(),
            isAllergy,
        }));
    const update = current
        .filter((item) => item.id !== undefined)
        .filter((item) => {
            const previous = originalById.get(item.id);
            return previous && (
                previous.peopleCount !== Number(item.peopleCount) ||
                previous.description !== item.description.trim() ||
                previous.isAllergy !== item.isAllergy
            );
        })
        .map(({ id, peopleCount, description, isAllergy }) => ({
            id,
            peopleCount: Number(peopleCount),
            description: description.trim(),
            isAllergy,
        }));
    const remove = original.filter((item) => !currentIds.has(item.id)).map((item) => item.id);

    return { add, update, remove };
};

export const EmployeeFloorPage = ({ user }) => {
    const [selectedDate, setSelectedDate] = useState(dateKey(new Date()));
    const [slots, setSlots] = useState([]);
    const [selectedSlotId, setSelectedSlotId] = useState("");
    const [floor, setFloor] = useState(null);
    const [selectedReservationId, setSelectedReservationId] = useState(null);
    const [loadingSlots, setLoadingSlots] = useState(true);
    const [loadingFloor, setLoadingFloor] = useState(false);
    const [slotsError, setSlotsError] = useState("");
    const [floorError, setFloorError] = useState("");
    const [isSeatingEditorOpen, setIsSeatingEditorOpen] = useState(false);
    const [seatingDraft, setSeatingDraft] = useState({});
    const [seatingError, setSeatingError] = useState("");
    const [isSavingSeating, setIsSavingSeating] = useState(false);
    const [editingReservationId, setEditingReservationId] = useState(null);
    const [cancellingReservation, setCancellingReservation] = useState(null);
    const [isCancellingReservation, setIsCancellingReservation] = useState(false);
    const [cancelError, setCancelError] = useState("");
    const [partySize, setPartySize] = useState("");
    const [reservationAllocation, setReservationAllocation] = useState({});
    const [targetSlotDate, setTargetSlotDate] = useState("");
    const [targetSlotId, setTargetSlotId] = useState("");
    const [targetSlots, setTargetSlots] = useState([]);
    const [loadingTargetSlots, setLoadingTargetSlots] = useState(false);
    const [targetSlotsError, setTargetSlotsError] = useState("");
    const [requirements, setRequirements] = useState([]);
    const [requirementDraft, setRequirementDraft] = useState({
        peopleCount: "1",
        description: "",
        isAllergy: false,
    });
    const [reservationError, setReservationError] = useState("");
    const [isSavingReservation, setIsSavingReservation] = useState(false);
    const [notice, setNotice] = useState("");
    const [saveError, setSaveError] = useState("");
    const [saveConfirmation, setSaveConfirmation] = useState("");
    // Bumped after a reservation is saved, so the free seats of the slots are reloaded.
    const [slotsVersion, setSlotsVersion] = useState(0);

    const slotsRequest = useRef(0);
    const floorRequest = useRef(0);
    const targetSlotsRequest = useRef(0);

    const canEditSlot = Boolean(floor?.canEdit);
    const selectedReservation = floor?.reservations.find(
        (reservation) => reservation.reservationId === selectedReservationId
    );

    const loadTargetSlots = useCallback(async (date, preferredSlotId = "") => {
        const requestId = ++targetSlotsRequest.current;
        if (!date) {
            setTargetSlots([]);
            setTargetSlotsError("");
            setLoadingTargetSlots(false);
            return;
        }

        setLoadingTargetSlots(true);
        setTargetSlotsError("");
        try {
            const data = await employeeReservationAPI.getSlotsForDate(date);
            if (requestId === targetSlotsRequest.current) {
                setTargetSlots(data);
                setTargetSlotId(data.some((slot) =>
                    String(slot.slotId) === String(preferredSlotId) && slot.bookingAllowed
                ) ? String(preferredSlotId) : "");
            }
        } catch (error) {
            if (requestId === targetSlotsRequest.current) {
                setTargetSlots([]);
                setTargetSlotId("");
                setTargetSlotsError(error.message);
            }
        } finally {
            if (requestId === targetSlotsRequest.current) setLoadingTargetSlots(false);
        }
    }, []);

    const loadFloor = useCallback(async (slotId, { preserveSelection = false } = {}) => {
        if (!slotId) return false;
        const requestId = ++floorRequest.current;
        setLoadingFloor(true);
        setFloorError("");

        try {
            const data = await employeeReservationAPI.getSlotFloor(slotId);
            if (requestId === floorRequest.current) {
                setFloor({
                    ...data,
                    canEdit: data.slot.isOpen && Date.parse(data.slot.startAt) > Date.now(),
                });
                if (!preserveSelection) {
                    setSelectedReservationId(null);
                }
            }
            return requestId === floorRequest.current;
        } catch (error) {
            if (requestId === floorRequest.current) {
                setFloor(null);
                setFloorError(error.message);
            }
            return false;
        } finally {
            if (requestId === floorRequest.current) setLoadingFloor(false);
        }
    }, []);

    useEffect(() => {
        const requestId = ++slotsRequest.current;
        employeeReservationAPI.getSlotsForDate(selectedDate)
            .then((data) => {
                if (requestId === slotsRequest.current) {
                    setSlots(data);
                    setSlotsError("");
                    setLoadingSlots(false);
                }
            })
            .catch((error) => {
                if (requestId === slotsRequest.current) {
                    setSlots([]);
                    setSlotsError(error.message);
                    setLoadingSlots(false);
                }
            });
    }, [selectedDate, slotsVersion]);

    const openSeatingEditor = () => {
        const initial = {};
        for (const reservation of floor?.reservations ?? []) {
            if (reservation.status === "confirmed") {
                initial[reservation.reservationId] = Object.fromEntries(
                    (floor.tables ?? []).map((table) => [
                        table.tableId,
                        allocationMap(reservation.allocation).get(table.tableId) ?? 0,
                    ])
                );
            }
        }
        setSeatingDraft(initial);
        setSeatingError("");
        setSaveError("");
        setNotice("");
        setSaveConfirmation("");
        setIsSeatingEditorOpen(true);
        setEditingReservationId(null);
    };

    const changeSeating = (reservationId, tableId, value) => {
        const seats = value === "" ? "" : Number(value);
        setSeatingDraft((current) => ({
            ...current,
            [reservationId]: {
                ...current[reservationId],
                [tableId]: seats,
            },
        }));
        setSeatingError("");
    };

    const changedSeating = useMemo(() => {
        if (!floor) return [];
        return floor.reservations.filter((reservation) => {
            if (reservation.status !== "confirmed") return false;
            const draft = seatingDraft[reservation.reservationId];
            if (!draft) return false;
            const updated = Object.entries(draft)
                .filter(([, seats]) => Number(seats) > 0)
                .map(([tableId, seats]) => ({ tableId: Number(tableId), seats: Number(seats) }));
            return !allocationsEqual(reservation.allocation, updated);
        });
    }, [floor, seatingDraft]);

    const saveSeating = async (event) => {
        event.preventDefault();
        if (!floor || !selectedSlotId) return;
        setSeatingError("");
        setSaveError("");
        setNotice("");

        const invalid = changedSeating.find((reservation) => {
            const draft = seatingDraft[reservation.reservationId] ?? {};
            const values = Object.values(draft);
            return values.some((seats) => seats === "" || !Number.isInteger(Number(seats)) || Number(seats) < 0) ||
                values.reduce((total, seats) => total + Number(seats), 0) !== reservation.partySize ||
                values.every((seats) => Number(seats) === 0);
        });
        if (invalid) {
            setSeatingError(`The table allocations for ${invalid.displayName} must total ${invalid.partySize} guests.`);
            return;
        }
        if (changedSeating.length === 0) {
            setSeatingError("Change at least one reservation's seating before saving.");
            return;
        }

        const occupiedByTable = new Map(
            floor.tables.map((table) => [
                table.tableId,
                table.bookedSeats + (table.temporarilyReservedSeats ?? 0)
            ])
        );
        for (const reservation of changedSeating) {
            for (const allocation of reservation.allocation) {
                occupiedByTable.set(
                    allocation.tableId,
                    (occupiedByTable.get(allocation.tableId) ?? 0) - allocation.seats
                );
            }
            for (const [tableId, seats] of Object.entries(seatingDraft[reservation.reservationId] ?? {})) {
                occupiedByTable.set(
                    Number(tableId),
                    (occupiedByTable.get(Number(tableId)) ?? 0) + Number(seats)
                );
            }
        }
        const overCapacity = floor.tables.find((table) =>
            (occupiedByTable.get(table.tableId) ?? 0) > table.seats
        );
        if (overCapacity) {
            setSeatingError(
                `${overCapacity.code} would exceed its capacity of ${overCapacity.seats}. Reassign guests before saving.`
            );
            return;
        }

        setIsSavingSeating(true);
        try {
            const result = await employeeReservationAPI.rearrangeAllocations(
                selectedSlotId,
                changedSeating.map((reservation) => ({
                    reservationId: reservation.reservationId,
                    tables: Object.entries(seatingDraft[reservation.reservationId])
                        .filter(([, seats]) => Number(seats) > 0)
                        .map(([tableId, seats]) => ({ tableId: Number(tableId), seats: Number(seats) })),
                }))
            );
            setFloor({
                ...result.floor,
                canEdit: result.floor.slot.isOpen && Date.parse(result.floor.slot.startAt) > Date.now(),
            });
            setIsSeatingEditorOpen(false);
            setSelectedReservationId(null);
            setNotice("");
            setSaveConfirmation("Seating changes saved successfully.");
        } catch (error) {
            setSeatingError(error.message);
            setSaveError(error.message);
        } finally {
            setIsSavingSeating(false);
        }
    };

    const openReservationEditor = (reservation) => {
        setSelectedReservationId(reservation.reservationId);
        setEditingReservationId(reservation.reservationId);
        setPartySize(String(reservation.partySize));
        setTargetSlotDate(dateKey(new Date(floor.slot.startAt)));
        setTargetSlotsError("");
        loadTargetSlots(dateKey(new Date(floor.slot.startAt)), selectedSlotId);
        setReservationAllocation(Object.fromEntries(
            (floor.tables ?? []).map((table) => [
                table.tableId,
                allocationMap(reservation.allocation).get(table.tableId) ?? 0,
            ])
        ));
        setRequirements(reservation.requirements.map((requirement) => ({ ...requirement })));
        setRequirementDraft({ peopleCount: "1", description: "", isAllergy: false });
        setReservationError("");
        setSaveError("");
        setNotice("");
        setSaveConfirmation("");
        setIsSeatingEditorOpen(false);
    };

    const requirementPeople = requirements.reduce(
        (total, requirement) => total + (Number(requirement.peopleCount) || 0),
        0
    );

    const addRequirement = () => {
        const count = Number(requirementDraft.peopleCount);
        const description = requirementDraft.description.trim();
        if (!Number.isInteger(count) || count <= 0 || !description) {
            setReservationError("Enter a positive number of people and a description.");
            return;
        }
        if (requirementPeople + count > Number(partySize)) {
            setReservationError("The total number of people with requirements cannot exceed the party size.");
            return;
        }
        setRequirements((current) => [
            ...current,
            { peopleCount: count, description, isAllergy: requirementDraft.isAllergy },
        ]);
        setRequirementDraft({ peopleCount: "1", description: "", isAllergy: false });
        setReservationError("");
    };

    const saveReservation = async (event) => {
        event.preventDefault();
        if (!selectedReservation) return;
        setReservationError("");
        setSaveError("");
        setNotice("");

        const newPartySize = Number(partySize);
        if (!Number.isInteger(newPartySize) || newPartySize <= 0) {
            setReservationError("Party size must be a positive whole number.");
            return;
        }
        if (requirements.some((requirement) =>
            !Number.isInteger(Number(requirement.peopleCount)) ||
            Number(requirement.peopleCount) <= 0 ||
            !requirement.description.trim()
        )) {
            setReservationError("Each requirement needs a positive people count and a description.");
            return;
        }
        if (requirementPeople > newPartySize) {
            setReservationError("The total number of people with requirements cannot exceed the party size.");
            return;
        }

        const nextSlotId = Number(targetSlotId);
        const targetSlot = targetSlots.find((slot) => String(slot.slotId) === String(targetSlotId));
        if (!Number.isInteger(nextSlotId) || !targetSlot || !targetSlot.bookingAllowed) {
            setReservationError("Choose a future time slot that has not started.");
            return;
        }
        const slotChanged = nextSlotId !== Number(selectedSlotId);

        const allocation = Object.entries(reservationAllocation)
            .filter(([, seats]) => Number(seats) > 0)
            .map(([tableId, seats]) => ({ tableId: Number(tableId), seats: Number(seats) }));
        const allocationTotal = allocation.reduce((total, entry) => total + entry.seats, 0);
        const allocationChanged = !slotChanged &&
            !allocationsEqual(selectedReservation.allocation, allocation);
        const partySizeChanged = newPartySize !== selectedReservation.partySize;

        if (allocationChanged &&
            (Object.values(reservationAllocation).some((seats) =>
                seats === "" || !Number.isInteger(Number(seats)) || Number(seats) < 0
            ) || allocationTotal !== newPartySize || allocation.length === 0)) {
            setReservationError("The seating allocation must contain one or more tables and match the party size.");
            return;
        }

        if (!slotChanged && partySizeChanged && newPartySize < selectedReservation.partySize &&
            selectedReservation.allocation.length > 1 && !allocationChanged) {
            setReservationError("This party is split across tables. Adjust its table allocation to match the reduced party size.");
            return;
        }

        if (allocationChanged) {
            const capacityError = allocation.find((entry) => {
                const table = floor.tables.find((item) => item.tableId === entry.tableId);
                const previouslyAssigned = selectedReservation.allocation
                    .find((item) => item.tableId === entry.tableId)?.seats ?? 0;
                return !table ||
                    table.bookedSeats +
                    (table.temporarilyReservedSeats ?? 0) -
                    previouslyAssigned +
                    entry.seats > table.seats;
            });
            if (capacityError) {
                const table = floor.tables.find((item) => item.tableId === capacityError.tableId);
                setReservationError(
                    `${table?.code ?? "That table"} does not have enough free seats for this allocation.`
                );
                return;
            }
        }

        const changes = {};
        if (slotChanged) changes.slotId = nextSlotId;
        if (partySizeChanged) changes.partySize = newPartySize;
        if (allocationChanged) changes.allocation = allocation;
        const requirementOps = requirementChanges(selectedReservation.requirements, requirements);
        if (requirementOps.add.length || requirementOps.update.length || requirementOps.remove.length) {
            changes.requirements = requirementOps;
        }
        if (Object.keys(changes).length === 0) {
            setReservationError("Make at least one change before saving.");
            return;
        }

        setIsSavingReservation(true);
        try {
            await employeeReservationAPI.updateReservation(selectedReservation.reservationId, changes);
            setEditingReservationId(null);
            // The party size or the slot changed: reload the free seats shown in the slot list.
            setSlotsVersion((version) => version + 1);
            if (slotChanged) {
                // Until the slots of the new date arrive, the list shows "Loading slots..."
                // instead of a selected slot that is not in it yet.
                if (targetSlotDate !== selectedDate) setLoadingSlots(true);
                setSelectedDate(targetSlotDate);
                setSelectedSlotId(String(nextSlotId));
                setSelectedReservationId(null);
            } else {
                setSelectedReservationId(selectedReservation.reservationId);
            }
            const refreshed = await loadFloor(
                slotChanged ? nextSlotId : selectedSlotId,
                { preserveSelection: !slotChanged }
            );
            setNotice("");
            setSaveConfirmation(refreshed
                ? slotChanged
                    ? "Reservation moved to the selected time slot and updated successfully."
                    : "Reservation changes saved successfully."
                : "Reservation changes saved, but the floor could not refresh. Close this message and use Refresh to load the latest details.");
        } catch (error) {
            setReservationError(error.message);
            setSaveError(error.message);
        } finally {
            setIsSavingReservation(false);
        }
    };

    return (
        <section className="mx-auto w-full max-w-6xl self-start px-4 py-10 text-slate-100 sm:px-6 sm:py-12">
            <header className="mb-8">
                <div className="mb-3 flex items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-sky-300/25 bg-sky-300/10 text-sky-300">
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
                            <rect x="3" y="3" width="8" height="8" rx="1" />
                            <rect x="13" y="3" width="8" height="8" rx="1" />
                            <rect x="3" y="13" width="8" height="8" rx="1" />
                            <rect x="13" y="13" width="8" height="8" rx="1" />
                        </svg>
                    </span>
                    <h1 className="text-3xl font-bold text-white sm:text-4xl">Manage seating &amp; reservations</h1>
                </div>
                <p className="text-slate-300">
                    Choose a service time, review the seating, then select a reservation to make changes.
                </p>
            </header>

            {notice && (
                <p role="status" className="mb-5 rounded-xl border-2 border-emerald-400 bg-[#172333] p-4 font-semibold text-emerald-200 shadow-xl">
                    {notice}
                </p>
            )}
            {saveError && (
                <p role="alert" className="mb-5 rounded-xl border-2 border-red-400 bg-[#172333] p-4 font-semibold text-red-200 shadow-xl">
                    Changes were not saved: {saveError}
                </p>
            )}
            {saveConfirmation && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="save-confirmation-title"
                    className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4"
                >
                    <section className="w-full max-w-md rounded-2xl border-2 border-emerald-400 bg-[#172333] p-6 text-center shadow-2xl">
                        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-300" aria-hidden="true">
                            ✓
                        </div>
                        <h2 id="save-confirmation-title" className="mt-4 text-xl font-bold text-emerald-200">
                            Changes saved
                        </h2>
                        <p role="status" className="mt-2 text-sm text-slate-200">{saveConfirmation}</p>
                        <button
                            type="button"
                            onClick={() => {
                                setSaveConfirmation("");
                                setSelectedReservationId(null);
                            }}
                            className="btn mt-6 w-full border-emerald-400 bg-emerald-400 font-semibold text-slate-950 hover:bg-emerald-300"
                        >
                            Done
                        </button>
                    </section>
                </div>
            )}

            <section className="mb-7 rounded-2xl border border-white/10 bg-[#0e1622]/90 p-5 shadow-xl sm:p-6">
                <div className="mb-5 flex items-start gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-300 font-bold text-slate-950">1</span>
                    <div>
                        <h2 className="font-semibold text-white">Choose a service date and time</h2>
                        <p className="mt-1 text-sm text-slate-400">The floor and reservations will appear after you choose a time slot.</p>
                    </div>
                </div>
                <div className="grid gap-5 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
                    <div className="space-y-2">
                        <label htmlFor="floor-date" className="block text-sm font-medium text-slate-300">Service date</label>
                        <input
                            id="floor-date"
                            type="date"
                            value={selectedDate}
                            onChange={(event) => {
                                floorRequest.current += 1;
                                setLoadingSlots(true);
                                setSlotsError("");
                                setSlots([]);
                                setSelectedSlotId("");
                                setFloor(null);
                                setSelectedReservationId(null);
                                setIsSeatingEditorOpen(false);
                                setEditingReservationId(null);
                                setNotice("");
                                setSaveError("");
                                setSaveConfirmation("");
                                setSelectedDate(event.target.value);
                            }}
                            className="scheme-dark h-12 w-full rounded-xl border border-white/15 bg-[#090f19] px-4 text-white outline-none focus:border-sky-300"
                        />
                    </div>
                    <div className="space-y-2">
                        <label htmlFor="floor-slot" className="block text-sm font-medium text-slate-300">Time slot</label>
                        <div className="relative">
                            <select
                                id="floor-slot"
                                value={selectedSlotId}
                                onChange={(event) => {
                                    const slotId = event.target.value;
                                    floorRequest.current += 1;
                                    setSelectedSlotId(slotId);
                                    setFloor(null);
                                    setFloorError("");
                                    setLoadingFloor(Boolean(slotId));
                                    setSelectedReservationId(null);
                                    setIsSeatingEditorOpen(false);
                                    setEditingReservationId(null);
                                    setNotice("");
                                    setSaveError("");
                                    setSaveConfirmation("");
                                    if (slotId) loadFloor(slotId);
                                }}
                                disabled={loadingSlots || slots.length === 0}
                                className="h-12 w-full appearance-none rounded-xl border border-white/15 bg-[#090f19] py-3 pl-4 pr-12 text-white outline-none focus:border-sky-300 disabled:opacity-50"
                            >
                                <option value="">{loadingSlots ? "Loading slots..." : "Select a time slot"}</option>
                                {slots.map((slot) => (
                                    <option
                                        key={slot.slotId}
                                        value={slot.slotId}
                                        disabled={slot.restrictionReason === "Slot closed"}
                                    >
                                        {slot.startTime}–{slot.endTime} · {
                                            slot.restrictionReason === "Slot closed"
                                                ? "Closed"
                                                : `${slot.availableSeats} seats available`
                                        }
                                    </option>
                                ))}
                            </select>
                            <svg
                                aria-hidden="true"
                                viewBox="0 0 20 20"
                                fill="none"
                                className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-300"
                            >
                                <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                        </div>
                    </div>
                </div>
                {slotsError && <p role="alert" className="mt-4 text-sm text-red-300">{slotsError}</p>}
                {!loadingSlots && !slotsError && slots.length === 0 && (
                    <p className="mt-4 text-sm text-slate-400">No time slots with tables are available on this date.</p>
                )}
            </section>

            {floorError && <p role="alert" className="mb-6 rounded-xl border border-red-400/30 bg-red-400/10 p-4 text-red-200">{floorError}</p>}
            {loadingFloor && (
                <div className="rounded-2xl border border-white/10 bg-[#0e1622]/90 p-8 text-center text-slate-300">
                    Loading floor...
                </div>
            )}

            {floor && !loadingFloor && (
                <>
                    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
                        <div>
                            <div className="mb-2 flex items-center gap-3">
                                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-sky-300 font-bold text-slate-950">2</span>
                                <p className="text-sm font-semibold text-sky-200">Review tables and reservations</p>
                            </div>
                            <h2 className="text-2xl font-semibold text-white">
                                {formatDateTime(floor.slot.startAt)} – {new Date(floor.slot.endAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                            </h2>
                            <p className="mt-1 text-sm text-slate-400">
                                {floor.tables.length} {floor.tables.length === 1 ? "table" : "tables"} · {floor.reservations.length} {floor.reservations.length === 1 ? "reservation" : "reservations"}
                            </p>
                        </div>
                        <div className="flex flex-wrap gap-3">
                            <button
                                type="button"
                                onClick={() => {
                                    setNotice("");
                                    setSaveError("");
                                    setSlotsVersion((version) => version + 1);
                                    loadFloor(selectedSlotId);
                                }}
                                disabled={loadingFloor}
                                className="btn border-white/15 bg-white/5 text-white hover:bg-white/10 disabled:opacity-50"
                            >
                                Refresh
                            </button>
                            <button
                                type="button"
                                onClick={openSeatingEditor}
                                disabled={!canEditSlot || floor.reservations.every((reservation) => reservation.status !== "confirmed")}
                                className="btn border-sky-300 bg-sky-300 text-slate-950 hover:bg-sky-200 disabled:opacity-50"
                            >
                                Rearrange seating
                            </button>
                        </div>
                    </div>

                    {floor.slot.isOpen === false ? (
                        <p className="mb-5 rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">
                            This slot is closed. All existing reservations have been cancelled
                            and no further changes are allowed.
                        </p>
                    ) : !canEditSlot && (
                        <p className="mb-5 rounded-xl border border-amber-300/25 bg-amber-300/10 p-4 text-sm text-amber-100">
                            This time slot has started. Its seating and reservation details are read-only.
                        </p>
                    )}

                    {floor.slot.isOpen !== false && (
                        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(20rem,0.85fr)]">
                            <section aria-label="Tables in the selected time slot" className="rounded-2xl border border-white/10 bg-[#0e1622]/90 p-5 shadow-xl sm:p-6">
                                <div className="mb-5 flex items-center justify-between gap-3">
                                    <div>
                                        <h2 className="text-xl font-semibold text-white">Tables</h2>
                                        <p className="mt-1 text-sm text-slate-400">Guest names and party sizes are shown on each table. Select a reservation to highlight its tables.</p>
                                    </div>
                                    <div className="flex flex-wrap justify-end gap-2">
                                        <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-slate-300">
                                            {floor.tables.reduce((total, table) => total + table.bookedSeats, 0)} seats assigned
                                        </span>
                                        {floor.tables.some((table) => table.temporarilyReservedSeats > 0) && (
                                            <span className="rounded-full border border-amber-300/25 bg-amber-300/10 px-3 py-1 text-xs text-amber-200">
                                                {floor.tables.reduce(
                                                    (total, table) => total + (table.temporarilyReservedSeats ?? 0),
                                                    0
                                                )} temporarily reserved
                                            </span>
                                        )}
                                    </div>
                                </div>

                                {floor.tables.length === 0 ? (
                                    <div className="rounded-xl border border-dashed border-white/15 bg-[#090f19] p-6 text-center">
                                        <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mx-auto mb-3 text-slate-400"><rect x="3" y="5" width="18" height="5" rx="1" /><path d="M5 10v10" /><path d="M19 10v10" /><path d="M5 16h14" /></svg>
                                        <p className="text-sm text-slate-400">
                                            No tables are assigned to this time slot.
                                        </p>
                                    </div>
                                ) : (
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        {floor.tables.map((table) => {
                                            const isHighlighted = selectedReservation?.allocation.some((item) => item.tableId === table.tableId);
                                            const temporarilyReserved = table.temporarilyReservedSeats ?? 0;
                                            const bookedPercentage = table.seats > 0
                                                ? Math.min(100, Math.max(0, table.bookedSeats / table.seats * 100))
                                                : 0;
                                            const reservedPercentage = table.seats > 0
                                                ? Math.min(100 - bookedPercentage, Math.max(0, temporarilyReserved / table.seats * 100))
                                                : 0;

                                            return (
                                                <article
                                                    key={table.tableId}
                                                    className={`min-h-44 rounded-2xl border p-4 transition-colors ${isHighlighted
                                                            ? "border-amber-300/60 bg-amber-300/5"
                                                            : "border-white/10 bg-[#090f19]"
                                                        }`}
                                                >
                                                    <div className="flex items-start justify-between gap-3">
                                                        <div>
                                                            <h3 className="font-semibold text-white">{table.code}</h3>
                                                            <p className="mt-1 text-xs text-slate-400">Table {table.tableId} · capacity {table.seats}</p>
                                                        </div>
                                                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${table.overbooked
                                                                ? "bg-red-400/15 text-red-200"
                                                                : "bg-white/10 text-slate-200"
                                                            }`}>
                                                            {table.bookedSeats}/{table.seats}
                                                        </span>
                                                    </div>
                                                    <div className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                                                        <div
                                                            className={`h-full transition-all ${table.overbooked ? "bg-red-400" : "bg-emerald-400"
                                                                }`}
                                                            style={{ width: `${bookedPercentage}%` }}
                                                        />
                                                        <div
                                                            className="h-full bg-amber-400 transition-all"
                                                            style={{ width: `${reservedPercentage}%` }}
                                                        />
                                                    </div>

                                                    {temporarilyReserved > 0 && (
                                                        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                                                            <span className="text-emerald-300">
                                                                {table.bookedSeats} confirmed
                                                            </span>
                                                            <span className="text-amber-200">
                                                                {temporarilyReserved} temporarily reserved
                                                            </span>
                                                            <span className="text-slate-400">
                                                                {table.remainingSeats} free
                                                            </span>
                                                        </div>
                                                    )}
                                                    <div className="mt-4 space-y-2">
                                                        {table.guests.length === 0 ? (
                                                            <p className="text-sm text-slate-500">No reservations</p>
                                                        ) : table.guests.map((guest) => (
                                                            <p key={guest.reservationId} className="text-sm text-slate-300">
                                                                <span className="font-medium text-white">{guest.displayName}</span>
                                                                <span> · {guest.allocatedSeats} {guest.allocatedSeats === 1 ? "guest" : "guests"}</span>
                                                                {guest.status === "offered" && (
                                                                    <span className="ml-2 rounded-full bg-amber-300/10 px-2 py-0.5 text-xs text-amber-200">
                                                                        Pending offer
                                                                    </span>
                                                                )}
                                                                {guest.hasAllergy && <span className="ml-2 text-amber-200">Allergy</span>}
                                                            </p>
                                                        ))}
                                                    </div>
                                                </article>
                                            );
                                        })}
                                    </div>
                                )}
                                {floor.tables.some((table) => table.overbooked) && (
                                    <p className="mt-4 text-sm text-amber-200">
                                        Some tables are over capacity. Review the seating allocations.
                                    </p>
                                )}
                            </section>

                            <section aria-label="Reservations in the selected time slot" className="rounded-2xl border border-white/10 bg-[#0e1622]/90 p-5 shadow-xl sm:p-6">
                                <h2 className="text-xl font-semibold text-white">Reservations</h2>
                                <p className="mt-1 text-sm text-slate-400">Select a reservation to find its tables and edit its details.</p>
                                {floor.reservations.length === 0 ? (
                                    <p className="mt-5 rounded-xl border border-dashed border-white/15 p-5 text-center text-slate-400">
                                        No reservations for this time slot.
                                    </p>
                                ) : (
                                    <ul className="mt-4 space-y-3">
                                        {floor.reservations.map((reservation) => {
                                            const active = selectedReservationId === reservation.reservationId;
                                            const tableNames = reservation.allocation.map((item) => item.tableCode).join(", ");
                                            return (
                                                <li
                                                    key={reservation.reservationId}
                                                    className={`rounded-xl border p-4 transition-colors ${active ? "border-sky-300 bg-sky-300/10" : "border-white/10 bg-[#090f19]"
                                                        }`}
                                                >
                                                    <button
                                                        type="button"
                                                        aria-pressed={active}
                                                        onClick={() => {
                                                            setSelectedReservationId(active ? null : reservation.reservationId);
                                                            setEditingReservationId(null);
                                                            setIsSeatingEditorOpen(false);
                                                        }}
                                                        className="w-full text-left"
                                                    >
                                                        <span className="flex items-start justify-between gap-3">
                                                            <span className="font-semibold text-white">{reservation.displayName || "Guest"}</span>
                                                            <span className="text-xs text-slate-400">#{reservation.reservationId}</span>
                                                        </span>
                                                        <span className="mt-2 block text-sm text-slate-300">
                                                            {reservation.partySize} {reservation.partySize === 1 ? "guest" : "guests"} · {tableNames || "Not seated"}
                                                        </span>
                                                        <span className="mt-2 flex flex-wrap gap-2">
                                                            {reservation.status === "waiting" && (
                                                                <span className="rounded-full bg-white/10 px-2 py-1 text-xs text-slate-300">
                                                                    Waiting list
                                                                </span>
                                                            )}
                                                            {reservation.status === "offered" && (
                                                                <span className="rounded-full bg-amber-300/10 px-2 py-1 text-xs text-amber-200">
                                                                    Pending offer
                                                                </span>
                                                            )}
                                                            {reservation.hasRequirements && (
                                                                <span className="rounded-full bg-sky-300/10 px-2 py-1 text-xs text-sky-200">Dietary requirements</span>
                                                            )}
                                                            {reservation.hasAllergy && (
                                                                <span className="rounded-full bg-red-300/10 px-2 py-1 text-xs text-red-200">Allergy</span>
                                                            )}
                                                        </span>
                                                        <span className="mt-3 block text-xs font-semibold text-sky-200">
                                                            {active ? "Selected — assigned tables highlighted" : "Select to highlight assigned tables"}
                                                        </span>
                                                    </button>
                                                    <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/10 pt-3">
                                                        <span className="text-xs text-slate-400">
                                                            {reservation.editable && canEditSlot ? "Confirmed reservation" : "View only"}
                                                        </span>
                                                        <div className="flex items-center gap-2">
                                                            {isWarden(user) && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setCancelError("");
                                                                        setCancellingReservation(reservation);
                                                                    }}
                                                                    disabled={!canEditSlot || !reservation.editable}
                                                                    className="btn btn-sm border-rose-400/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                                                                >
                                                                    Cancel
                                                                </button>
                                                            )}
                                                            <button
                                                                type="button"
                                                                onClick={() => openReservationEditor(reservation)}
                                                                disabled={!canEditSlot || !reservation.editable}
                                                                className="btn btn-sm border-sky-300/40 bg-sky-300/10 text-sky-100 hover:bg-sky-300/20 disabled:opacity-50"
                                                            >
                                                                Edit
                                                            </button>
                                                        </div>
                                                    </div>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </section>
                        </div>
                    )}

                    {canEditSlot && isSeatingEditorOpen && (
                        <div
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="seating-editor-title"
                            onClick={(event) => {
                                if (event.target === event.currentTarget && !isSavingSeating) setIsSeatingEditorOpen(false);
                            }}
                            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
                        >
                            <section className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-white/15 bg-[#0e1622] p-5 shadow-2xl sm:p-6">
                                <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                                    <div>
                                        <h2 id="seating-editor-title" className="text-xl font-semibold text-white">Rearrange seating</h2>
                                        <p className="mt-1 text-sm text-slate-400">
                                            Redistribute guests among the existing tables. Each party must add up to its guest count, and no table can exceed capacity. Changes save together.
                                        </p>
                                    </div>
                                </div>
                                <form onSubmit={saveSeating} className="space-y-4">
                                    {floor.reservations.filter((reservation) => reservation.status === "confirmed").map((reservation) => (
                                        <fieldset key={reservation.reservationId} className="rounded-xl border border-white/10 bg-[#090f19] p-4">
                                            <legend className="px-2 font-semibold text-white">
                                                {reservation.displayName} · {reservation.partySize} {reservation.partySize === 1 ? "guest" : "guests"}
                                            </legend>
                                            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                                {floor.tables.map((table) => (
                                                    <label key={table.tableId} className="space-y-1 text-sm text-slate-300">
                                                        <span className="block">{table.code} · capacity {table.seats}</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            max={table.seats}
                                                            step="1"
                                                            aria-label={`${reservation.displayName} guests at ${table.code}`}
                                                            value={seatingDraft[reservation.reservationId]?.[table.tableId] ?? 0}
                                                            onChange={(event) => changeSeating(reservation.reservationId, table.tableId, event.target.value)}
                                                            className="h-11 w-full rounded-lg border border-white/15 bg-[#0e1622] px-3 text-white outline-none focus:border-sky-300"
                                                        />
                                                    </label>
                                                ))}
                                            </div>
                                            <p className="mt-3 text-xs text-slate-400">
                                                Assigned: {Object.values(seatingDraft[reservation.reservationId] ?? {}).reduce((total, seats) => total + (Number(seats) || 0), 0)} / {reservation.partySize}
                                            </p>
                                        </fieldset>
                                    ))}
                                    {seatingError && <p role="alert" className="text-sm text-red-300">{seatingError}</p>}
                                    <div className="flex flex-wrap justify-end gap-3">
                                        <button type="button" onClick={() => setIsSeatingEditorOpen(false)} disabled={isSavingSeating} className="btn border-white/15 bg-white/5 text-white hover:bg-white/10">
                                            Cancel
                                        </button>
                                        <button type="submit" disabled={isSavingSeating || changedSeating.length === 0} className="btn border-sky-300 bg-sky-300 text-slate-950 hover:bg-sky-200 disabled:opacity-50">
                                            {isSavingSeating ? "Saving..." : "Save seating"}
                                        </button>
                                    </div>
                                </form>
                            </section>
                        </div>
                    )}

                    {canEditSlot && editingReservationId !== null && selectedReservation && (
                        <div
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="reservation-editor-title"
                            onClick={(event) => {
                                if (event.target === event.currentTarget && !isSavingReservation) {
                                    setEditingReservationId(null);
                                    setSelectedReservationId(null);
                                }
                            }}
                            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
                        >
                            <section className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-white/15 bg-[#0e1622] p-5 shadow-2xl sm:p-6">
                                <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                                    <div>
                                        <h2 id="reservation-editor-title" className="text-xl font-semibold text-white">Edit {selectedReservation.displayName}&apos;s reservation</h2>
                                        <p className="mt-1 text-sm text-slate-400">
                                            Change the time slot, party size, seating, or dietary needs. Registered hikers are sent an email when their reservation is modified.
                                        </p>
                                    </div>
                                </div>
                                <form onSubmit={saveReservation} className="space-y-6">
                                    <fieldset className="rounded-xl border border-white/10 bg-[#090f19] p-4">
                                        <legend className="px-2 font-semibold text-white">Time slot</legend>
                                        <p className="mb-3 text-xs text-slate-400">
                                            A moved party is automatically seated in the selected slot using available table capacity.
                                        </p>
                                        <div className="grid gap-4 sm:grid-cols-2">
                                            <label className="space-y-2 text-sm text-slate-300">
                                                <span className="block">Service date</span>
                                                <input
                                                    type="date"
                                                    value={targetSlotDate}
                                                    onChange={(event) => {
                                                        const date = event.target.value;
                                                        setTargetSlotDate(date);
                                                        setTargetSlotId("");
                                                        loadTargetSlots(date);
                                                    }}
                                                    className="scheme-dark h-11 w-full rounded-lg border border-white/15 bg-[#0e1622] px-3 text-white outline-none focus:border-sky-300"
                                                />
                                            </label>
                                            <label className="space-y-2 text-sm text-slate-300">
                                                <span className="block">Available time</span>
                                                <select
                                                    value={targetSlotId}
                                                    onChange={(event) => setTargetSlotId(event.target.value)}
                                                    disabled={loadingTargetSlots || targetSlots.length === 0}
                                                    className="h-11 w-full rounded-lg border border-white/15 bg-[#0e1622] px-3 text-white outline-none focus:border-sky-300 disabled:opacity-50"
                                                >
                                                    <option value="">
                                                        {loadingTargetSlots ? "Loading slots..." : "Select a future slot"}
                                                    </option>
                                                    {targetSlots.map((slot) => (
                                                        <option
                                                            key={slot.slotId}
                                                            value={slot.slotId}
                                                            disabled={!slot.bookingAllowed}
                                                        >
                                                            {slot.startTime}–{slot.endTime} · {
                                                                slot.restrictionReason === "Slot closed"
                                                                    ? "Closed"
                                                                    : `${slot.availableSeats} seats available`
                                                            }
                                                            {!slot.bookingAllowed &&
                                                                slot.restrictionReason !== "Slot closed"
                                                                ? ` · ${slot.restrictionReason || "Not available"}`
                                                                : ""}
                                                        </option>
                                                    ))}
                                                </select>
                                            </label>
                                        </div>
                                        {targetSlotsError && <p role="alert" className="mt-3 text-sm text-red-300">{targetSlotsError}</p>}
                                        {!loadingTargetSlots && !targetSlotsError && targetSlots.length === 0 && (
                                            <p className="mt-3 text-sm text-slate-400">No time slots with tables are available on this date.</p>
                                        )}
                                    </fieldset>

                                    <div className="grid gap-5 sm:grid-cols-2">
                                        <div className="space-y-2">
                                            <label htmlFor="employee-party-size" className="block text-sm font-medium text-slate-300">Party size</label>
                                            <input
                                                id="employee-party-size"
                                                type="number"
                                                min="1"
                                                step="1"
                                                value={partySize}
                                                onChange={(event) => setPartySize(event.target.value)}
                                                className="h-12 w-full rounded-xl border border-white/15 bg-[#090f19] px-4 text-white outline-none focus:border-sky-300"
                                            />
                                        </div>
                                        {Number(targetSlotId) === Number(selectedSlotId) ? (
                                            <div className="rounded-xl border border-white/10 bg-[#090f19] p-4 text-sm text-slate-300">
                                                <p className="font-semibold text-white">Table allocation</p>
                                                <p className="mt-1 text-xs text-slate-400">
                                                    Optional manual seating. Without a seating change, added guests are placed in available seats automatically. No table can exceed capacity.
                                                </p>
                                                <div className="mt-3 grid grid-cols-2 gap-3">
                                                    {floor.tables.map((table) => {
                                                        const currentSeats = selectedReservation.allocation
                                                            .find((item) => item.tableId === table.tableId)?.seats ?? 0;
                                                        const maxSeats = Math.max(
                                                            0,
                                                            table.seats -
                                                            (table.bookedSeats - currentSeats) -
                                                            (table.temporarilyReservedSeats ?? 0)
                                                        );
                                                        return (
                                                            <label key={table.tableId} className="space-y-1">
                                                                <span className="block text-xs">{table.code} · capacity {table.seats}</span>
                                                                <input
                                                                    type="number"
                                                                    min="0"
                                                                    max={maxSeats}
                                                                    step="1"
                                                                    aria-label={`Party allocation at ${table.code}`}
                                                                    value={reservationAllocation[table.tableId] ?? 0}
                                                                    onChange={(event) => {
                                                                        const value = event.target.value === "" ? "" : Number(event.target.value);
                                                                        setReservationAllocation((current) => ({ ...current, [table.tableId]: value }));
                                                                    }}
                                                                    className="h-10 w-full rounded-lg border border-white/15 bg-[#0e1622] px-3 text-white outline-none focus:border-sky-300"
                                                                />
                                                            </label>
                                                        );
                                                    })}
                                                </div>
                                                <p className="mt-2 text-xs text-slate-400">
                                                    Assigned: {Object.values(reservationAllocation).reduce((total, seats) => total + (Number(seats) || 0), 0)} / {Number(partySize) || 0}
                                                </p>
                                            </div>
                                        ) : (
                                            <div className="rounded-xl border border-sky-300/20 bg-sky-300/5 p-4 text-sm text-slate-300">
                                                <p className="font-semibold text-white">Automatic seating</p>
                                                <p className="mt-1 text-xs text-slate-400">
                                                    Table assignments from the current slot won’t carry over. The party will be seated automatically if the new slot has enough capacity.
                                                </p>
                                            </div>
                                        )}
                                    </div>

                                    <div className="border-t border-white/10 pt-5">
                                        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                                            <div>
                                                <h3 className="font-semibold text-white">Dietary requirements and allergies</h3>
                                                <p className="mt-1 text-xs text-slate-400">Requirement counts cannot exceed the party size.</p>
                                            </div>
                                            <span className="text-xs text-slate-400">{requirementPeople} of {Number(partySize) || 0} guests covered</span>
                                        </div>
                                        <div className="space-y-3">
                                            {requirements.map((requirement, index) => (
                                                <div key={requirement.id ?? `new-${index}`} className="rounded-xl border border-white/10 bg-[#090f19] p-4">
                                                    <div className="grid gap-4 sm:grid-cols-[minmax(6rem,0.35fr)_minmax(0,1fr)]">
                                                        <label className="space-y-2 text-sm text-slate-300">
                                                            <span className="block">People</span>
                                                            <input
                                                                type="number"
                                                                min="1"
                                                                step="1"
                                                                value={requirement.peopleCount}
                                                                onChange={(event) => setRequirements((current) => current.map((item, itemIndex) =>
                                                                    itemIndex === index ? { ...item, peopleCount: event.target.value } : item
                                                                ))}
                                                                className="h-11 w-full rounded-lg border border-white/15 bg-[#0e1622] px-3 text-white outline-none focus:border-sky-300"
                                                            />
                                                        </label>
                                                        <label className="space-y-2 text-sm text-slate-300">
                                                            <span className="block">Description</span>
                                                            <input
                                                                type="text"
                                                                value={requirement.description}
                                                                onChange={(event) => setRequirements((current) => current.map((item, itemIndex) =>
                                                                    itemIndex === index ? { ...item, description: event.target.value } : item
                                                                ))}
                                                                className="h-11 w-full rounded-lg border border-white/15 bg-[#0e1622] px-3 text-white outline-none focus:border-sky-300"
                                                            />
                                                        </label>
                                                    </div>
                                                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
                                                        <label className="flex items-center gap-2 text-sm text-slate-300">
                                                            <input
                                                                type="checkbox"
                                                                checked={Boolean(requirement.isAllergy)}
                                                                onChange={(event) => setRequirements((current) => current.map((item, itemIndex) =>
                                                                    itemIndex === index ? { ...item, isAllergy: event.target.checked } : item
                                                                ))}
                                                                className="h-4 w-4 accent-sky-300"
                                                            />
                                                            Allergy
                                                        </label>
                                                        <button
                                                            type="button"
                                                            onClick={() => setRequirements((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                                                            className="rounded-lg border border-red-300/30 px-3 py-2 text-sm text-red-200 hover:bg-red-300/10"
                                                        >
                                                            Remove
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        <div className="mt-4 rounded-xl border border-dashed border-white/15 bg-[#090f19] p-4">
                                            <h4 className="text-sm font-semibold text-white">Add requirement</h4>
                                            <div className="mt-3 grid gap-4 sm:grid-cols-[minmax(6rem,0.35fr)_minmax(0,1fr)]">
                                                <label className="space-y-2 text-sm text-slate-300">
                                                    <span className="block">People</span>
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        step="1"
                                                        value={requirementDraft.peopleCount}
                                                        onChange={(event) => setRequirementDraft((current) => ({ ...current, peopleCount: event.target.value }))}
                                                        className="h-11 w-full rounded-lg border border-white/15 bg-[#0e1622] px-3 text-white outline-none focus:border-sky-300"
                                                    />
                                                </label>
                                                <label className="space-y-2 text-sm text-slate-300">
                                                    <span className="block">Description</span>
                                                    <input
                                                        type="text"
                                                        value={requirementDraft.description}
                                                        onChange={(event) => setRequirementDraft((current) => ({ ...current, description: event.target.value }))}
                                                        placeholder="e.g. vegetarian, gluten-free"
                                                        className="h-11 w-full rounded-lg border border-white/15 bg-[#0e1622] px-3 text-white outline-none focus:border-sky-300"
                                                    />
                                                </label>
                                            </div>
                                            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                                                <label className="flex items-center gap-2 text-sm text-slate-300">
                                                    <input
                                                        type="checkbox"
                                                        checked={requirementDraft.isAllergy}
                                                        onChange={(event) => setRequirementDraft((current) => ({ ...current, isAllergy: event.target.checked }))}
                                                        className="h-4 w-4 accent-sky-300"
                                                    />
                                                    This is an allergy
                                                </label>
                                                <button type="button" onClick={addRequirement} className="btn btn-sm border-white/15 bg-white/5 text-white hover:bg-white/10">
                                                    Add
                                                </button>
                                            </div>
                                        </div>
                                    </div>

                                    {reservationError && <p role="alert" className="text-sm text-red-300">{reservationError}</p>}
                                    <div className="flex flex-wrap justify-end gap-3 border-t border-white/10 pt-5">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setEditingReservationId(null);
                                                setSelectedReservationId(null);
                                            }}
                                            disabled={isSavingReservation}
                                            className="btn border-white/15 bg-white/5 text-white hover:bg-white/10"
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            type="submit"
                                            disabled={isSavingReservation || loadingTargetSlots || !targetSlotId}
                                            className="btn border-sky-300 bg-sky-300 text-slate-950 hover:bg-sky-200 disabled:opacity-50"
                                        >
                                            {isSavingReservation ? "Saving..." : "Save reservation"}
                                        </button>
                                    </div>
                                </form>
                            </section>
                        </div>
                    )}
                </>
            )}

            <CancelReservationModal
                reservation={cancellingReservation}
                isSubmitting={isCancellingReservation}
                error={cancelError}
                onClose={() => {
                    if (!isCancellingReservation) {
                        setCancellingReservation(null);
                        setCancelError("");
                    }
                }}
                onConfirm={async (reason) => {
                    if (!cancellingReservation) return;
                    setIsCancellingReservation(true);
                    setCancelError("");
                    try {
                        await employeeReservationAPI.cancelReservation(
                            cancellingReservation.reservationId,
                            reason
                        );
                        setCancellingReservation(null);
                        await loadFloor(selectedSlotId);
                    } catch (err) {
                        setCancelError(err?.message || "Could not cancel the reservation. Please try again.");
                    } finally {
                        setIsCancellingReservation(false);
                    }
                }}
            />
        </section>
    );
};