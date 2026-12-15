import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import capacityAPI from "../api/capacity_api";
import Calendar from "../components/Calendar";
import CopyWeeklySchedule from "../components/CopyWeeklySchedule";
import SlotMenuEditor from "../components/SlotMenuEditor";
import { CloseSlotModal } from "../components/CloseSlotModal";
import { useSlotsByDate } from "../hooks/useSlotsByDate";
import { isWarden } from "../utils/roles";
import { dateKey, formatTime } from "../utils/dates";
import SharedSlotRow from "../components/SharedSlotRow";

// Mark calendar dates according to the configuration of their open slots.
const getCapacityDayStatus = (daySlots) => {
    const openSlots = daySlots.filter(
        (slot) => slot.isOpen !== false
    );

    const allConfigured = openSlots.every(
        (slot) =>
            (slot.tables?.length ?? 0) > 0 &&
            Boolean(slot.menu?.trim())
    );

    return allConfigured ? "success" : "warning";
};

// Error message for an invalid slot time interval, or null when it is valid.
const timeRangeError = (start, end) => {
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        return "Please enter valid times.";
    }
    if (end <= start) {
        return "End time must be after start time.";
    }
    if (start <= new Date()) {
        return "The slot must start in the future.";
    }
    return null;
};

export const CapacityPage = ({ user }) => {
    const navigate = useNavigate();
    const canCloseSlot = isWarden(user);

    // Data fetched from the capacity API and request status.
    const [slots, setSlots] = useState([]);
    const [availableTables, setAvailableTables] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [saving, setSaving] = useState(false);

    // Calendar selection and form visibility.
    const [selectedDate, setSelectedDate] = useState(() => dateKey(new Date()));
    const [showCreateForm, setShowCreateForm] = useState(false);
    const [startTime, setStartTime] = useState("");
    const [endTime, setEndTime] = useState("");
    // Expanded slot and table assignment/copy selections.
    const [selectedSlotId, setSelectedSlotId] = useState(null);
    const [selectedTableIds, setSelectedTableIds] = useState([]);
    const [sourceSlotId, setSourceSlotId] = useState("");
    // New times of the slot being modified.
    const [editStartTime, setEditStartTime] = useState("");
    const [editEndTime, setEditEndTime] = useState("");
    const [tableMode, setTableMode] = useState("assign");
    // Validation messages and new-table form state.
    const [tableError, setTableError] = useState("");
    const [slotError, setSlotError] = useState("");
    const [createTableError, setCreateTableError] = useState("");
    const [showCreateTableForm, setShowCreateTableForm] = useState(false);
    const [newTableCode, setNewTableCode] = useState("");
    const [newTableSeats, setNewTableSeats] = useState("");

    const [showCopyWeeklySchedule, setShowCopyWeeklySchedule] = useState(false);
    const [expandedSection, setExpandedSection] = useState(null);

    const [slotToClose, setSlotToClose] = useState(null);

    // Refresh the capacity data after a closure. The modal stays open to show the summary.
    const handleSlotClosed = async () => {
        setSelectedSlotId(null);
        setExpandedSection(null);

        try {
            setSlots(await capacityAPI.getSlots());
        } catch {
            setError("The slot was closed, but the page could not be refreshed. Please reload the page.");
        }
    };

    const handleWeeklyScheduleCopied = async () => {
        try {
            const updatedSlots = await capacityAPI.getSlots();
            setSlots(updatedSlots);
            setSelectedSlotId(null);
            setError(null);
        } catch (err) {
            setError(err.message);
        }
    };


    // Load slots and reusable tables once when the page mounts.
    useEffect(() => {
        const loadData = async () => {
            try {
                const [slotsData, tablesData] = await Promise.all([
                    capacityAPI.getSlots(),
                    capacityAPI.getTables(),
                ]);
                setSlots(slotsData);
                setAvailableTables(tablesData);
            } catch (err) {
                setError(err.message);
            } finally {
                setLoading(false);
            }
        };
        void loadData();
    }, []);

    // Group slots by local date, order each day chronologically, and compute calendar statuses.
    const { dateStatuses, daySlots } = useSlotsByDate(
        slots,
        selectedDate,
        dateKey,
        getCapacityDayStatus
    );

    // Switching dates closes open forms and clears previous selections/errors.
    const selectDate = (key) => {
        setSelectedDate(key);
        setShowCreateForm(false);
        setSelectedSlotId(null);
        setSelectedTableIds([]);
        setSourceSlotId("");
        setTableMode("assign");
        setTableError("");
        setSlotError("");
        setShowCreateTableForm(false);
        setCreateTableError("");
    };

    // Expand or collapse the selected section of a slot.
    const toggleSlot = (slotId, section) => {
        const isAlreadyOpen =
            selectedSlotId === slotId && expandedSection === section;

        setSelectedSlotId(isAlreadyOpen ? null : slotId);
        setExpandedSection(isAlreadyOpen ? null : section);

        // Reset table controls when switching sections.
        setSelectedTableIds([]);
        setSourceSlotId("");
        setTableMode("assign");
        setTableError("");
    };

    // Validate the selected time interval, then create and reload slots.
    const handleCreateSlot = async (event) => {
        event.preventDefault();
        setSlotError("");

        const start = new Date(`${selectedDate}T${startTime}`);
        const end = new Date(`${selectedDate}T${endTime}`);
        const invalidTimes = timeRangeError(start, end);

        if (invalidTimes) {
            setSlotError(invalidTimes);
            return;
        }

        setSaving(true);

        try {
            await capacityAPI.createSlot(start.toISOString(), end.toISOString());
            setSlots(await capacityAPI.getSlots());
            setShowCreateForm(false);
            setStartTime("");
            setEndTime("");
        } catch (err) {
            setSlotError(
                err.message === "SLOT_OVERLAP"
                    ? "This time slot overlaps with an existing slot."
                    : err.message
            );
        } finally {
            setSaving(false);
        }
    };

    // Open the modify panel prefilled with the current times and tables of the slot.
    const toggleEdit = (slot) => {
        toggleSlot(slot.slotId, "edit");
        setSelectedTableIds(slot.tables.map((table) => table.tableId));
        setEditStartTime(formatTime(slot.startAt));
        setEditEndTime(formatTime(slot.endAt));
    };

    // Validate the new times, then modify the slot and reload slots.
    const handleModifySlot = async (event, slot) => {
        event.preventDefault();
        setTableError("");

        const start = new Date(`${selectedDate}T${editStartTime}`);
        const end = new Date(`${selectedDate}T${editEndTime}`);
        const invalidTimes = timeRangeError(start, end);

        if (invalidTimes) {
            setTableError(invalidTimes);
            return;
        }

        setSaving(true);

        try {
            await capacityAPI.modifySlot(slot.slotId, {
                startAt: start.toISOString(),
                endAt: end.toISOString(),
                tableIds: selectedTableIds,
            });
            setSlots(await capacityAPI.getSlots());
            toggleSlot(null);
        } catch (err) {
            const messages = {
                SLOT_OVERLAP: "This time slot overlaps with an existing slot.",
                SLOT_ALREADY_STARTED: "The slot has already started and cannot be modified.",
                INSUFFICIENT_CAPACITY: "The selected tables do not have enough seats for the existing reservations.",
                DUPLICATE_TABLE_CODE: "You cannot assign two tables with the same code to the same slot.",
            };
            setTableError(messages[err.message] ?? err.message);
        } finally {
            setSaving(false);
        }
    };

    // Toggle a table in the list selected for assignment.
    const handleTableSelection = (tableId) => {
        setSelectedTableIds((current) =>
            current.includes(tableId)
                ? current.filter((id) => id !== tableId)
                : [...current, tableId]
        );
    };

    // Assign selected tables to a slot that has not been configured yet.
    const handleSaveTables = async (slot) => {
        if (slot.tables?.length > 0) return;
        if (selectedTableIds.length === 0) return;

        setTableError("");
        setSaving(true);

        try {
            await capacityAPI.addTablesToSlot(slot.slotId, selectedTableIds);
            setSlots(await capacityAPI.getSlots());
            toggleSlot(null);
        } catch (err) {
            const message =
                err.message === "DUPLICATE_TABLE_CODE"
                    ? "You cannot assign two tables with the same code to the same slot."
                    : err.message;

            setTableError(message);
        } finally {
            setSaving(false);
        }
    };

    // Copy the table configuration from another configured slot.
    const handleCopyTables = async (slot) => {
        if (slot.tables?.length > 0 || !sourceSlotId) return;

        setTableError("");
        setSaving(true);

        try {
            await capacityAPI.copyTablesToSlot(
                slot.slotId,
                Number(sourceSlotId)
            );

            setSlots(await capacityAPI.getSlots());
            toggleSlot(null);
        } catch (err) {
            setTableError(err.message);
        } finally {
            setSaving(false);
        }
    };

    // Human-readable heading for the date selected in the calendar.
    const selectedDateLabel = new Date(`${selectedDate}T12:00:00`).toLocaleDateString(
        "en-GB",
        { weekday: "long", day: "numeric", month: "long", year: "numeric" }
    );

    // Validate and create a reusable table, then refresh the table list.
    const handleCreateTable = async (e) => {
        e.preventDefault();
        setCreateTableError("");

        const code = newTableCode.trim();
        const seats = Number(newTableSeats);

        if (!code || code.length > 20) {
            setCreateTableError(
                "Table code must contain between 1 and 20 characters."
            );
            return;
        }

        if (!newTableSeats.trim() || !Number.isInteger(seats) || seats < 1 || seats > 100) {
            setCreateTableError(
                "Number of seats must be between 1 and 100."
            );
            return;
        }

        setSaving(true);

        try {
            await capacityAPI.createTable(code, seats);

            const updatedTables = await capacityAPI.getTables();
            setAvailableTables(updatedTables);

            setNewTableCode("");
            setNewTableSeats("");
            setCreateTableError("");
            setShowCreateTableForm(false);
        } catch (err) {
            setCreateTableError(
                err.message === "TABLE_ALREADY_EXISTS"
                    ? "A table with this code and number of seats already exists."
                    : err.message
            );
        } finally {
            setSaving(false);
        }
    };

    // Checkbox list of the reusable tables, shared by table assignment and slot modification.
    const renderTableCheckboxes = (idPrefix) => (
        <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {availableTables.map((table) => {
                const checkboxId = `${idPrefix}-${table.tableId}`;

                return (
                    <div
                        key={table.tableId}
                        className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 hover:bg-white/10"
                    >
                        <label htmlFor={checkboxId} className="flex-1 cursor-pointer p-3">
                            <span className="block text-sm font-medium text-white">{table.code}</span>
                            <span className="block text-xs text-slate-400 mt-1">{table.seats} seats</span>
                        </label>
                        <input
                            id={checkboxId}
                            type="checkbox"
                            className="checkbox checkbox-info checkbox-sm mr-3"
                            checked={selectedTableIds.includes(table.tableId)}
                            onChange={() => handleTableSelection(table.tableId)}
                        />
                    </div>
                );
            })}
        </div>
    );

    // Render the calendar, slot creation form, and per-slot table controls.
    return (
        <section className="w-full max-w-6xl mx-auto self-start px-4 sm:px-6 py-10 sm:py-12">
            <header className="mb-8">
                <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-sky-300/25 bg-sky-300/10 text-sky-300">
                        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-calendar preview-icon"><path d="M8 2v3" /><path d="M16 2v3" /><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18" /></svg>
                    </span>
                    <h1 className="text-3xl sm:text-4xl font-bold text-white">Slot Management</h1>
                </div>
                <p className="mt-3 text-sm text-slate-300">Choose a date to manage dining time slots and table capacity.</p>
            </header>

            <button
                type="button"
                onClick={() => setShowCopyWeeklySchedule(true)}
                className="btn mb-6 bg-sky-300 hover:bg-sky-400 border-sky-300 hover:border-sky-400 text-slate-950 font-semibold"
            >
                Copy Weekly Schedule
            </button>

            {error && (
                <div role="alert" className="mb-6 rounded-xl border-2 border-red-400 bg-[#172333] p-4 font-semibold text-red-300 shadow-xl">
                    {error}
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-7 items-start">

                {/* Calendar with indicators for configured and unconfigured days. */}
                <Calendar
                    selectedDate={selectedDate}
                    onDateSelect={selectDate}
                    dateStatuses={dateStatuses}
                    minDate={dateKey(new Date())}
                    statusLegend={[
                        {
                            status: "success",
                            label: "All slots configured",
                        },
                        {
                            status: "warning",
                            label: "Some slots need tables or menus",
                        },
                    ]}
                />

                <div className="min-w-0">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-5">
                        <div>
                            <p className="text-xs uppercase tracking-widest text-sky-300 font-semibold mb-1">Selected date</p>
                            <h2 className="text-xl sm:text-2xl font-semibold text-white">{selectedDateLabel}</h2>
                            <p className="text-sm text-slate-400 mt-1">{daySlots.length} {daySlots.length === 1 ? "slot" : "slots"} defined</p>
                        </div>

                        <button
                            type="button"
                            onClick={() => {
                                setShowCreateForm((current) => !current);
                                setStartTime("");
                                setEndTime("");
                                setSlotError("");
                            }}
                            className="btn bg-sky-300 hover:bg-sky-400 border-sky-300 hover:border-sky-400 text-slate-950 font-semibold"
                        >
                            {showCreateForm ? (
                                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
                            ) : (
                                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14" /><path d="M12 5v14" /></svg>
                            )}
                            {showCreateForm ? "Cancel" : "Create New Slot"}
                        </button>

                    </div>

                    {/* Form for defining a new dining time slot. */}
                    {showCreateForm && (
                        <form onSubmit={handleCreateSlot} className="mb-5 rounded-2xl border border-sky-300/25 bg-[#0e1622]/90 p-5 shadow-xl">
                            <h3 className="text-lg font-semibold text-white mb-1">Create New Slot</h3>
                            <p className="text-sm text-slate-400 mb-5">{selectedDateLabel}</p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label htmlFor="slot-start" className="block text-sm text-slate-300 mb-2">Start Time</label>
                                    <input id="slot-start" type="time" required value={startTime} onChange={(event) => setStartTime(event.target.value)} className="scheme-dark input w-full bg-[#080e18] border-white/20 text-white focus:border-sky-300" />
                                </div>
                                <div>
                                    <label htmlFor="slot-end" className="block text-sm text-slate-300 mb-2">End Time</label>
                                    <input id="slot-end" type="time" required value={endTime} onChange={(event) => setEndTime(event.target.value)} className="scheme-dark input w-full bg-[#080e18] border-white/20 text-white focus:border-sky-300" />
                                </div>
                            </div>
                            {slotError && (
                                <div
                                    role="alert"
                                    className="mt-4 rounded-xl border-2 border-red-400 bg-[#172333] px-4 py-3 text-sm font-semibold text-red-300 shadow-xl"
                                >
                                    {slotError}
                                </div>
                            )}
                            <button type="submit" disabled={saving} className="btn mt-5 w-full bg-sky-300 hover:bg-sky-400 border-sky-300 text-slate-950 font-semibold disabled:opacity-40">
                                {saving ? "Creating..." : "Create Slot"}
                            </button>
                        </form>
                    )}

                    {/* Show loading/empty states or the slots for the selected day. */}
                    {loading ? (
                        <p className="rounded-2xl border border-white/10 bg-[#0e1622]/85 p-6 text-slate-300">Loading slots...</p>
                    ) : daySlots.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-white/15 bg-[#0e1622]/65 p-9 text-center">
                            <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mx-auto mb-4 text-slate-400"><path d="M8 2v3" /><path d="M16 2v3" /><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18" /></svg>
                            <h3 className="text-xl font-semibold text-white">No slots for this day</h3>
                            <p className="mt-2 text-sm text-slate-400">Use Create New Slot to add a dining time slot.</p>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {daySlots.map((slot) => {
                                const isClosed = slot.isOpen === false;

                                // A slot becomes bookable only after tables are assigned.
                                const configured = (slot.tables?.length ?? 0) > 0;
                                const menuConfigured = Boolean(slot.menu?.trim());
                                const expanded = selectedSlotId === slot.slotId;
                                const tablesExpanded = expanded && expandedSection === "tables";
                                const menuExpanded = expanded && expandedSection === "menu";
                                const editExpanded = expanded && expandedSection === "edit";
                                const started = new Date(slot.startAt) <= new Date();
                                // Only other configured slots can be used as copy sources.
                                const sourceSlots = slots.filter((other) => other.slotId !== slot.slotId && (other.tables?.length ?? 0) > 0);
                                if (isClosed) {
                                    return <SharedSlotRow key={slot.slotId} slot={slot} />;
                                }
                                return (
                                    <article
                                        key={slot.slotId}
                                        className="rounded-2xl border bg-[#0e1622]/90 p-5 shadow-xl border-white/10"
                                    >
                                        <>
                                                <div className="flex items-start justify-between gap-4">
                                                    <div className="min-w-0">
                                                        <p className="text-xl font-semibold text-white">{formatTime(slot.startAt)} – {formatTime(slot.endAt)}</p>
                                                        <p className="mt-2 text-sm text-slate-400">{slot.tables?.length ?? 0} tables <span className="mx-1 text-slate-600">·</span> {slot.totalSeats ?? 0} seats</p>
                                                        <p className={`mt-2 text-xs font-medium ${configured ? "text-emerald-300" : "text-amber-300"}`}>
                                                            {configured ? "Table set configured" : "No tables assigned · Not bookable"}
                                                        </p>
                                                        <p
                                                            className={`mt-1 text-xs font-medium ${menuConfigured ? "text-emerald-300" : "text-amber-300"
                                                                }`}
                                                        >
                                                            {menuConfigured ? "Menu configured" : "No menu defined"}
                                                        </p>
                                                    </div>
                                                    <div className="flex shrink-0 flex-col items-stretch gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => toggleSlot(slot.slotId, "tables")}
                                                            aria-label={tablesExpanded ? (configured ? "Close" : "Cancel") : (configured ? "View Tables" : "Assign Tables")}
                                                            aria-expanded={tablesExpanded}
                                                            title={tablesExpanded ? (configured ? "Close" : "Cancel") : (configured ? "View Tables" : "Assign Tables")}
                                                            className={`flex shrink-0 items-center justify-center gap-2 whitespace-nowrap cursor-pointer h-9 px-4 rounded-xl border font-semibold text-sm transition-colors ${tablesExpanded
                                                                ? "bg-sky-300 text-slate-950 border-sky-300"
                                                                : "bg-sky-300/10 border-sky-300/30 text-sky-300 hover:bg-sky-300/20"
                                                                }`}
                                                        >
                                                            {tablesExpanded ? (
                                                                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
                                                            ) : configured ? (
                                                                <svg width="35" height="35" className="shrink-0" fill="currentColor" version="1.1" id="Capa_1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="-30.04 -30.04 274.62 274.62" xml:space="preserve"><g id="SVGRepo_bgCarrier" strokeWidth="0"></g><g id="SVGRepo_tracerCarrier" strokeLinecap="round" strokeLinejoin="round"></g><g id="SVGRepo_iconCarrier"> <g> <g> <path d="M121.164,154.578h-6.625V89.14h38.937c4.014,0,7.269-3.254,7.269-7.269s-3.254-7.269-7.269-7.269h-92.41 c-4.014,0-7.269,3.254-7.269,7.269s3.254,7.269,7.269,7.269h38.936v65.438h-6.625c-4.014,0-7.269,3.254-7.269,7.27 c0,4.015,3.254,7.269,7.269,7.269h27.787c4.015,0,7.27-3.254,7.27-7.269C128.433,157.832,125.179,154.578,121.164,154.578z"></path> <path d="M73.783,120.777c0-4.014-3.254-7.269-7.269-7.269H54.833H34.219c-11.08,0-13.41-16.14-13.509-16.869l-6.239-45.122 c-0.55-3.977-4.217-6.748-8.196-6.205c-3.976,0.55-6.754,4.219-6.205,8.196l6.229,45.053c0.831,6.47,4.167,16.593,11.367,23.133 l-7.485,38.956c-0.758,3.942,1.824,7.752,5.766,8.509c3.946,0.761,7.752-1.825,8.509-5.766l6.792-35.349h17.579l6.792,35.349 c0.668,3.479,3.714,5.897,7.13,5.897c0.455,0,0.916-0.043,1.379-0.132c3.942-0.757,6.524-4.566,5.766-8.509l-6.265-32.605h2.883 C70.527,128.046,73.783,124.791,73.783,120.777z"></path> <path d="M208.267,45.313c-3.975-0.543-7.646,2.229-8.196,6.205l-6.244,45.165c-0.094,0.687-2.424,16.827-13.504,16.827h-20.614 h-11.681c-4.014,0-7.27,3.254-7.27,7.269s3.255,7.269,7.27,7.269h2.883l-6.265,32.605c-0.758,3.942,1.824,7.752,5.766,8.509 c3.946,0.761,7.752-1.825,8.509-5.766l6.792-35.349h17.579l6.792,35.349c0.668,3.479,3.714,5.897,7.13,5.897 c0.455,0,0.916-0.043,1.38-0.132c3.941-0.757,6.523-4.566,5.766-8.509l-7.485-38.953c7.198-6.534,10.532-16.64,11.357-23.065 l6.238-45.123C215.021,49.533,212.242,45.863,208.267,45.313z"></path> </g> </g> </g></svg>
                                                            ) : (
                                                                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14" /><path d="M12 5v14" /></svg>
                                                            )}

                                                            <span>
                                                                {tablesExpanded
                                                                    ? (configured ? "Close" : "Cancel")
                                                                    : (configured ? "View Tables" : "Assign Tables")}
                                                            </span>
                                                        </button>

                                                        <button
                                                            type="button"
                                                            onClick={() => toggleSlot(slot.slotId, "menu")}
                                                            aria-expanded={menuExpanded}
                                                            aria-label={
                                                                menuExpanded
                                                                    ? "Close"
                                                                    : slot.menu
                                                                        ? "Edit Menu"
                                                                        : "Define Menu"
                                                            }
                                                            className={`flex h-9 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl border px-2.5 text-sm font-semibold transition-colors ${menuExpanded
                                                                ? "border-sky-300 bg-sky-300 text-slate-950"
                                                                : "border-sky-300/30 bg-sky-300/10 text-sky-300 hover:bg-sky-300/20"
                                                                }`}
                                                        >
                                                            {menuExpanded ? (
                                                                <svg
                                                                    xmlns="http://www.w3.org/2000/svg"
                                                                    width="20"
                                                                    height="20"
                                                                    viewBox="0 0 24 24"
                                                                    fill="none"
                                                                    stroke="currentColor"
                                                                    strokeWidth="2"
                                                                    strokeLinecap="round"
                                                                    strokeLinejoin="round"
                                                                    aria-hidden="true"
                                                                >
                                                                    <path d="M18 6 6 18" />
                                                                    <path d="m6 6 12 12" />
                                                                </svg>
                                                            ) : (
                                                                <svg
                                                                    xmlns="http://www.w3.org/2000/svg"
                                                                    width="20"
                                                                    height="20"
                                                                    viewBox="0 0 24 24"
                                                                    fill="none"
                                                                    stroke="currentColor"
                                                                    strokeWidth="2"
                                                                    strokeLinecap="round"
                                                                    strokeLinejoin="round"
                                                                    aria-hidden="true"
                                                                >
                                                                    <path d="M4 3v7a3 3 0 0 0 6 0V3" />
                                                                    <path d="M7 3v19" />
                                                                    <path d="M20 22V3a5 5 0 0 0-5 5v6h5" />
                                                                </svg>
                                                            )}
                                                            {menuExpanded
                                                                ? "Close"
                                                                : new Date(slot.startAt) <= new Date()
                                                                    ? "View Menu"
                                                                    : slot.menu
                                                                        ? "Edit Menu"
                                                                        : "Define Menu"}
                                                        </button>

                                                        {/* A slot can be modified only before it starts (MH-19). */}
                                                        {!started && (
                                                            <button
                                                                type="button"
                                                                onClick={() => toggleEdit(slot)}
                                                                aria-expanded={editExpanded}
                                                                className={`flex h-9 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl border px-2.5 text-sm font-semibold transition-colors ${editExpanded
                                                                    ? "border-sky-300 bg-sky-300 text-slate-950"
                                                                    : "border-sky-300/30 bg-sky-300/10 text-sky-300 hover:bg-sky-300/20"
                                                                    }`}
                                                            >
                                                                {editExpanded ? (
                                                                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
                                                                ) : (
                                                                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
                                                                )}
                                                                {editExpanded ? "Close" : "Modify slot"}
                                                            </button>
                                                        )}

                                                        {/* Only slots with assigned tables have an occupancy to monitor. */}
                                                        {configured && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    navigate("/occupancy", {
                                                                        state: {
                                                                            date: selectedDate,
                                                                            slotId: slot.slotId,
                                                                        },
                                                                    })
                                                                }
                                                                className="flex h-9 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-sky-300/30 bg-sky-300/10 px-2.5 text-sm font-semibold text-sky-300 transition-colors hover:bg-sky-300/20"
                                                            >
                                                                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3v16a2 2 0 0 0 2 2h16" /><path d="M18 17V9" /><path d="M13 17V5" /><path d="M8 17v-3" /></svg>
                                                                View occupancy
                                                            </button>
                                                        )}
                                                        {canCloseSlot && slot.isOpen && (
                                                            <button
                                                                type="button"
                                                                onClick={() => setSlotToClose(slot)}
                                                                disabled={saving}
                                                                className="flex h-9 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-rose-400/30 bg-rose-400/10 px-2.5 text-sm font-semibold text-rose-300 transition-colors hover:bg-rose-400/20 disabled:opacity-40"
                                                            >
                                                                <svg
                                                                    xmlns="http://www.w3.org/2000/svg"
                                                                    width="20"
                                                                    height="20"
                                                                    viewBox="0 0 24 24"
                                                                    fill="none"
                                                                    stroke="currentColor"
                                                                    strokeWidth="2"
                                                                    strokeLinecap="round"
                                                                    strokeLinejoin="round"
                                                                    aria-hidden="true"
                                                                >
                                                                    <rect width="18" height="11" x="3" y="11" rx="2" />
                                                                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                                                                </svg>
                                                                Close slot
                                                            </button>
                                                        )}
                                                    </div>

                                                </div>

                                                {/* Expanded panel: view assigned tables or configure an empty slot. */}
                                                {
                                                    tablesExpanded && (
                                                        <div className="mt-5 pt-5 border-t border-white/10">
                                                            {configured ? (
                                                                <>
                                                                    <h4 className="font-semibold text-white mb-3">Assigned Tables</h4>
                                                                    <div className="grid grid-cols-2 gap-3">
                                                                        {slot.tables.map((table) => (
                                                                            <div key={table.tableId} className="rounded-xl border border-white/10 bg-white/5 p-3">
                                                                                <p className="text-sm font-semibold text-white">{table.code}</p>
                                                                                <p className="text-xs text-slate-400 mt-1">{table.seats} seats</p>
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <div className="flex gap-2 mb-5">
                                                                        <button type="button" onClick={() => { setTableMode("assign"); setSourceSlotId(""); setTableError(""); }} className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold border cursor-pointer ${tableMode === "assign" ? "bg-sky-300 text-slate-950 border-sky-300" : "border-white/15 text-slate-300 hover:bg-white/10"}`}>Assign Tables</button>
                                                                        <button type="button" onClick={() => { setTableMode("copy"); setSelectedTableIds([]); setTableError(""); }} className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold border cursor-pointer ${tableMode === "copy" ? "bg-sky-300 text-slate-950 border-sky-300" : "border-white/15 text-slate-300 hover:bg-white/10"}`}>Copy Tables</button>
                                                                    </div>

                                                                    {tableError && (
                                                                        <div
                                                                            role="alert"
                                                                            className="mb-4 rounded-xl border-2 border-red-400 bg-[#172333] px-4 py-3 text-sm font-semibold text-red-300 shadow-xl"
                                                                        >
                                                                            {tableError}
                                                                        </div>
                                                                    )}

                                                                    {/* Choose tables manually or copy them from another slot. */}
                                                                    {tableMode === "assign" ? (
                                                                        <>
                                                                            <h4 className="text-sm font-semibold text-white mb-3">Select available tables</h4>
                                                                            <div className="mb-5">
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => {
                                                                                        setShowCreateTableForm((current) => !current);
                                                                                        setCreateTableError("");
                                                                                    }}
                                                                                    className="rounded-xl cursor-pointer border border-sky-400/30 bg-sky-400/10 px-4 py-2 text-sm font-medium text-sky-300 transition hover:bg-sky-400/20"
                                                                                >
                                                                                    {showCreateTableForm ? "Cancel" : "+ Create New Table"}
                                                                                </button>

                                                                                {/* Create a reusable table without leaving this page. */}
                                                                                {showCreateTableForm && (
                                                                                    <form
                                                                                        onSubmit={handleCreateTable}
                                                                                        className="mt-4 space-y-4 rounded-2xl border border-sky-400/20 bg-slate-900/60 p-5"
                                                                                    >
                                                                                        <div>
                                                                                            <label htmlFor="new-table-code" className="mb-2 block text-sm text-slate-300">
                                                                                                Table Code
                                                                                            </label>
                                                                                            <input
                                                                                                type="text"
                                                                                                value={newTableCode}
                                                                                                onChange={(e) => setNewTableCode(e.target.value)}
                                                                                                maxLength={20}
                                                                                                placeholder="e.g. T1"
                                                                                                required
                                                                                                className="w-full rounded-xl border border-white/10 bg-slate-800/80 px-4 py-3 text-white outline-none transition focus:border-sky-400"
                                                                                            />
                                                                                        </div>

                                                                                        <div>
                                                                                            <label htmlFor="new-table-code" className="mb-2 block text-sm text-slate-300">
                                                                                                Number of Seats
                                                                                            </label>
                                                                                            <input
                                                                                                type="number"
                                                                                                value={newTableSeats}
                                                                                                onChange={(e) => setNewTableSeats(e.target.value)}
                                                                                                min={1}
                                                                                                max={100}
                                                                                                step={1}
                                                                                                placeholder="e.g. 4"
                                                                                                required
                                                                                                className="w-full rounded-xl border border-white/10 bg-slate-800/80 px-4 py-3 text-white outline-none transition focus:border-sky-400"
                                                                                            />
                                                                                        </div>
                                                                                        {createTableError && (
                                                                                            <div
                                                                                                role="alert"
                                                                                                className="rounded-xl border-2 border-red-400 bg-[#172333] px-4 py-3 text-sm font-semibold text-red-300 shadow-xl"
                                                                                            >
                                                                                                {createTableError}
                                                                                            </div>
                                                                                        )}

                                                                                        <button
                                                                                            type="submit"
                                                                                            disabled={saving}
                                                                                            className="rounded-xl bg-sky-400 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-300 disabled:opacity-40"
                                                                                        >
                                                                                            {saving ? "Creating..." : "Create Table"}
                                                                                        </button>
                                                                                    </form>
                                                                                )}
                                                                            </div>
                                                                            {availableTables.length === 0 ? (
                                                                                <p className="text-sm text-slate-400">No tables available.</p>
                                                                            ) : (
                                                                                renderTableCheckboxes(`table-${slot.slotId}`)
                                                                            )}
                                                                            <button type="button" disabled={saving || selectedTableIds.length === 0} onClick={() => handleSaveTables(slot)} className="btn mt-4 w-full bg-sky-300 hover:bg-sky-400 border-sky-300 text-slate-950 font-semibold disabled:opacity-40">
                                                                                {saving ? "Saving..." : "Save Tables"}
                                                                            </button>
                                                                        </>
                                                                    ) : (
                                                                        <>
                                                                            <h4 className="text-sm font-semibold text-white mb-3">Copy from another slot</h4>
                                                                            {sourceSlots.length === 0 ? (
                                                                                <p className="text-sm text-slate-400">No configured source slots available.</p>
                                                                            ) : (
                                                                                <>
                                                                                    <select value={sourceSlotId} onChange={(event) => setSourceSlotId(event.target.value)} className="select w-full bg-[#080e18] border-white/20 text-white focus:border-sky-300">
                                                                                        <option value="">Select a source slot</option>
                                                                                        {sourceSlots.map((other) => (
                                                                                            <option key={other.slotId} value={other.slotId}>
                                                                                                {new Date(other.startAt).toLocaleDateString("en-GB")} | {formatTime(other.startAt)} | {other.tables.length} tables
                                                                                            </option>
                                                                                        ))}
                                                                                    </select>
                                                                                    <button type="button" disabled={saving || !sourceSlotId} onClick={() => handleCopyTables(slot)} className="btn mt-4 w-full bg-sky-300 hover:bg-sky-400 border-sky-300 text-slate-950 font-semibold disabled:opacity-40">
                                                                                        {saving ? "Copying..." : "Copy Tables"}
                                                                                    </button>
                                                                                </>
                                                                            )}
                                                                        </>
                                                                    )}
                                                                </>
                                                            )}
                                                        </div>
                                                    )
                                                }
                                                {/* Modify panel: new times and the complete new set of tables. */}
                                                {
                                                    editExpanded && (
                                                        <form onSubmit={(event) => handleModifySlot(event, slot)} className="mt-5 pt-5 border-t border-white/10">
                                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
                                                                <div>
                                                                    <label htmlFor={`edit-start-${slot.slotId}`} className="block text-sm text-slate-300 mb-2">Start Time</label>
                                                                    <input id={`edit-start-${slot.slotId}`} type="time" required value={editStartTime} onChange={(event) => setEditStartTime(event.target.value)} className="scheme-dark input w-full bg-[#080e18] border-white/20 text-white focus:border-sky-300" />
                                                                </div>
                                                                <div>
                                                                    <label htmlFor={`edit-end-${slot.slotId}`} className="block text-sm text-slate-300 mb-2">End Time</label>
                                                                    <input id={`edit-end-${slot.slotId}`} type="time" required value={editEndTime} onChange={(event) => setEditEndTime(event.target.value)} className="scheme-dark input w-full bg-[#080e18] border-white/20 text-white focus:border-sky-300" />
                                                                </div>
                                                            </div>
                                                            <h4 className="text-sm font-semibold text-white mb-3">Tables</h4>
                                                            {renderTableCheckboxes(`edit-table-${slot.slotId}`)}
                                                            <p className="mt-4 text-sm text-slate-400">Existing reservations are kept. If the time changes, the hikers who reserved are notified by email.</p>
                                                            {tableError && (
                                                                <div
                                                                    role="alert"
                                                                    className="mt-4 rounded-xl border-2 border-red-400 bg-[#172333] px-4 py-3 text-sm font-semibold text-red-300 shadow-xl"
                                                                >
                                                                    {tableError}
                                                                </div>
                                                            )}
                                                            <button type="submit" disabled={saving} className="btn mt-4 w-full bg-sky-300 hover:bg-sky-400 border-sky-300 text-slate-950 font-semibold disabled:opacity-40">
                                                                {saving ? "Saving..." : "Save Changes"}
                                                            </button>
                                                        </form>
                                                    )
                                                }
                                                {
                                                    menuExpanded && (
                                                        <div className="mt-5 border-t border-white/10 pt-5">
                                                            <SlotMenuEditor
                                                                key={slot.slotId}
                                                                slot={slot}
                                                                onMenuSaved={(savedMenu) => {
                                                                    setSlots((currentSlots) =>
                                                                        currentSlots.map((currentSlot) =>
                                                                            currentSlot.slotId === slot.slotId
                                                                                ? { ...currentSlot, menu: savedMenu }
                                                                                : currentSlot
                                                                        )
                                                                    );
                                                                    toggleSlot(slot.slotId, "menu");
                                                                }}
                                                                onMenuDeleted={() => {
                                                                    setSlots((currentSlots) =>
                                                                        currentSlots.map((currentSlot) =>
                                                                            currentSlot.slotId === slot.slotId
                                                                                ? { ...currentSlot, menu: null }
                                                                                : currentSlot
                                                                        )
                                                                    );
                                                                    toggleSlot(slot.slotId, "menu");
                                                                }}
                                                            />
                                                        </div>
                                                    )
                                                }
                                            </>
                                    </article>
                                );
                            })}
                        </div>
                    )
                    }
                </div>
            </div>

            {
                showCopyWeeklySchedule && (
                    <CopyWeeklySchedule
                        onClose={() => setShowCopyWeeklySchedule(false)}
                        onSuccess={handleWeeklyScheduleCopied}
                    />
                )
            }

            {
                canCloseSlot && slotToClose && (
                    <CloseSlotModal
                        key={slotToClose.slotId}
                        slot={slotToClose}
                        onClose={() => setSlotToClose(null)}
                        onClosed={handleSlotClosed}
                    />
                )
            }

        </section >
    );
};