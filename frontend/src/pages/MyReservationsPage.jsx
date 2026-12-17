import { useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router';
import {
  CalendarCheck,
  RefreshCw,
  CheckCircle2,
  Pencil,
  Trash2,
  X,
  ChevronDown,
  Save,
} from 'lucide-react';
import {
  getHikerReservations,
  updateHikerReservation,
  cancelHikerReservation,
} from '../api/booking_api';
import { acceptOffer } from '../api/waiting_list_api';
import { listAvailableSlots } from '../api/reservation_api';
import { dateKey, localDateKey, formatDateTime } from '../utils/dates';
import { statusClass, statusLabel } from '../utils/reservationStatus';

const isEditable = (reservation) => {
  if (reservation.status !== 'confirmed') return false;
  // Changes are admitted until 48 hours before the booked slot starts.
  const startAt = new Date(reservation.startAt).getTime();
  return Number.isFinite(startAt) && startAt - Date.now() >= 48 * 60 * 60 * 1000;
};

const isCancellable = (reservation) => {
  // A reservation can be cancelled at any time, also after the slot has started.
  return ['confirmed', 'waiting', 'offered'].includes(reservation.status);
};

const sameRequirement = (left, right) =>
  left.peopleCount === right.peopleCount &&
  left.description.trim() === right.description.trim() &&
  left.isAllergy === right.isAllergy;

const reservationPriority = (reservation, now) => {
  switch (reservation.status) {
    case 'offered':
      return 0;
    case 'waiting':
      return 1;
    case 'confirmed':
      return new Date(reservation.endAt).getTime() > now ? 2 : 3;
    case 'cancelled':
      return 4;
    default:
      return 5;
  }
};

export const MyReservationsPage = () => {
  const { refreshNotifications, hikerReservations } = useOutletContext();
  const [reservations, setReservations] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [selectedReservation, setSelectedReservation] = useState(null);
  const [editDate, setEditDate] = useState('');
  const [slotId, setSlotId] = useState('');
  const [partySize, setPartySize] = useState(1);
  const [requirements, setRequirements] = useState([]);
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState('');
  const [requirementDraft, setRequirementDraft] = useState({
    peopleCount: 1,
    description: '',
    isAllergy: false,
  });
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [reservationToCancel, setReservationToCancel] = useState(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [acceptingOfferId, setAcceptingOfferId] = useState(null);

  const handleAcceptOffer = async (reservationId) => {
    setAcceptingOfferId(reservationId);
    setNotice('');
    setLoadError('');
    try {
      const updated = await acceptOffer(reservationId);
      setReservations((current) =>
        current.map((r) =>
          r.reservationId === reservationId
            ? {
                ...r,
                status: updated.status,
                tableAllocation: updated.tableAllocation,
                offer: null,
              }
            : r,
        ),
      );
      setNotice(`Offer accepted! Reservation #${reservationId} is now confirmed.`);
      void refreshNotifications();
    } catch (err) {
      setLoadError(err.message || 'Could not accept the offer.');
    } finally {
      setAcceptingOfferId(null);
    }
  };
  const [cancelError, setCancelError] = useState('');

  const reloadReservations = async () => {
    setLoadError('');
    const data = await getHikerReservations();
    if (!Array.isArray(data)) {
      throw new Error('The reservations response was not in the expected format.');
    }
    setReservations(data);
  };

  useEffect(() => {
    let cancelled = false;

    getHikerReservations()
      .then((data) => {
        if (!Array.isArray(data)) {
          throw new Error('The reservations response was not in the expected format.');
        }
        if (!cancelled) setReservations(data);
      })
      .catch((error) => {
        if (!cancelled) setLoadError(error.message);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (Array.isArray(hikerReservations)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setReservations(hikerReservations);
    }
  }, [hikerReservations]);

  useEffect(() => {
    if (!editDate) return;

    let cancelled = false;
    listAvailableSlots(editDate)
      .then((data) => {
        if (cancelled) return;
        const bookableSlots = (data || []).filter((slot) => slot.bookingAllowed);
        setSlots(bookableSlots);
        setSlotId((current) =>
          bookableSlots.some((slot) => String(slot.slotId) === String(current)) ? current : '',
        );
      })
      .catch((error) => {
        if (!cancelled) {
          setSlots([]);
          setSlotId('');
          setSlotsError(error.message || 'Could not load time slots.');
        }
      })
      .finally(() => {
        if (!cancelled) setSlotsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [editDate, selectedReservation?.reservationId]);

  const requirementPeople = useMemo(
    () => requirements.reduce((total, requirement) => total + Number(requirement.peopleCount), 0),
    [requirements],
  );

  const openEditor = (reservation) => {
    setSelectedReservation(reservation);
    setEditDate(localDateKey(reservation.startAt));
    setSlotId(String(reservation.slotId));
    setPartySize(reservation.partySize);
    setRequirements(reservation.requirements.map((requirement) => ({ ...requirement })));
    setRequirementDraft({ peopleCount: 1, description: '', isAllergy: false });
    setFormError('');
    setSlotsLoading(true);
    setSlotsError('');
    setNotice('');
  };

  const closeEditor = () => {
    setSelectedReservation(null);
    setSlots([]);
    setSlotsLoading(false);
    setFormError('');
    setSlotsError('');
  };

  const openCancelDialog = (reservation) => {
    setReservationToCancel(reservation);
    setCancelError('');
    setNotice('');
  };

  const closeCancelDialog = () => {
    if (isCancelling) return;

    setReservationToCancel(null);
    setCancelError('');
  };

  const confirmCancellation = async () => {
    if (!reservationToCancel || isCancelling) return;

    setIsCancelling(true);
    setCancelError('');

    try {
      await cancelHikerReservation(reservationToCancel.reservationId);
      void refreshNotifications();

      const cancelledReservationId = reservationToCancel.reservationId;

      setReservationToCancel(null);
      setNotice(`Reservation #${cancelledReservationId} has been cancelled successfully.`);

      // Update the reservation immediately in the UI.
      setReservations((current) =>
        current.map((reservation) =>
          reservation.reservationId === cancelledReservationId
            ? {
                ...reservation,
                status: 'cancelled',
                tableAllocation: [],
              }
            : reservation,
        ),
      );

      // Synchronize the list with the backend.
      try {
        await reloadReservations();
      } catch (error) {
        setLoadError(
          `The reservation was cancelled, but the list could not be refreshed: ${error.message}`,
        );
      }
    } catch (error) {
      setCancelError(error.message || 'Could not cancel this reservation.');
    } finally {
      setIsCancelling(false);
    }
  };

  const addRequirement = () => {
    const peopleCount = Number(requirementDraft.peopleCount);
    const description = requirementDraft.description.trim();
    if (!Number.isInteger(peopleCount) || peopleCount <= 0 || !description) {
      setFormError('Enter a positive number of people and a description.');
      return;
    }
    if (requirementPeople + peopleCount > Number(partySize)) {
      setFormError('The total number of people with requirements cannot exceed the party size.');
      return;
    }

    setRequirements((current) => [
      ...current,
      { peopleCount, description, isAllergy: requirementDraft.isAllergy },
    ]);
    setRequirementDraft({ peopleCount: 1, description: '', isAllergy: false });
    setFormError('');
  };

  const updateRequirement = (index, field, value) => {
    setRequirements((current) =>
      current.map((requirement, itemIndex) =>
        itemIndex === index
          ? { ...requirement, [field]: field === 'peopleCount' ? Number(value) : value }
          : requirement,
      ),
    );
    setFormError('');
  };

  const saveChanges = async (event) => {
    event.preventDefault();
    if (!selectedReservation) return;
    setFormError('');
    setNotice('');

    if (!editDate || !slotId || !Number.isInteger(Number(partySize)) || Number(partySize) <= 0) {
      setFormError('Choose a date, time slot, and valid party size.');
      return;
    }
    if (
      requirements.some(
        (requirement) =>
          !Number.isInteger(Number(requirement.peopleCount)) ||
          Number(requirement.peopleCount) <= 0 ||
          !requirement.description.trim(),
      )
    ) {
      setFormError('Each requirement needs a positive people count and a description.');
      return;
    }
    if (requirementPeople > Number(partySize)) {
      setFormError('The total number of people with requirements cannot exceed the party size.');
      return;
    }

    const changes = {};
    if (Number(slotId) !== selectedReservation.slotId) changes.slotId = Number(slotId);
    if (Number(partySize) !== selectedReservation.partySize) changes.partySize = Number(partySize);

    const originalById = new Map(
      selectedReservation.requirements.map((requirement) => [requirement.id, requirement]),
    );
    const currentIds = new Set(
      requirements
        .filter((requirement) => requirement.id !== undefined)
        .map((requirement) => requirement.id),
    );
    const added = requirements
      .filter((requirement) => requirement.id === undefined)
      .map(({ peopleCount, description, isAllergy }) => ({
        peopleCount: Number(peopleCount),
        description: description.trim(),
        isAllergy,
      }));
    const updated = requirements
      .filter((requirement) => requirement.id !== undefined)
      .filter((requirement) => {
        const original = originalById.get(requirement.id);
        return original && !sameRequirement(original, requirement);
      })
      .map(({ id, peopleCount, description, isAllergy }) => ({
        id,
        peopleCount: Number(peopleCount),
        description: description.trim(),
        isAllergy,
      }));
    const removed = selectedReservation.requirements
      .filter((requirement) => !currentIds.has(requirement.id))
      .map((requirement) => requirement.id);

    if (added.length || updated.length || removed.length) {
      changes.requirements = { add: added, update: updated, remove: removed };
    }

    if (Object.keys(changes).length === 0) {
      setFormError('Make at least one change before saving.');
      return;
    }

    setIsSaving(true);
    try {
      await updateHikerReservation(selectedReservation.reservationId, changes);
      closeEditor();
      setNotice('Your reservation was updated.');
      try {
        await reloadReservations();
      } catch (error) {
        setLoadError(
          `Changes were saved, but the reservation list could not be refreshed: ${error.message}`,
        );
      }
    } catch (error) {
      setFormError(error.message || 'Could not update this reservation.');
    } finally {
      setIsSaving(false);
    }
  };

  const sortedReservations = useMemo(() => {
    // eslint-disable-next-line react-hooks/purity
    const now = Date.now();

    return [...reservations].sort((a, b) => {
      const priorityA = reservationPriority(a, now);
      const priorityB = reservationPriority(b, now);

      if (priorityA !== priorityB) {
        return priorityA - priorityB;
      }

      // Pending offers: earliest expiration first.
      if (a.status === 'offered') {
        const expiresA = Date.parse(a.offer?.expiresAt) || Infinity;
        const expiresB = Date.parse(b.offer?.expiresAt) || Infinity;

        if (expiresA !== expiresB) {
          return expiresA - expiresB;
        }
      }

      const dateA = new Date(a.startAt).getTime();
      const dateB = new Date(b.startAt).getTime();

      // Past and cancelled reservations: most recent first.
      if (priorityA === 3 || priorityA === 4) {
        return dateB - dateA;
      }

      // Upcoming reservations: closest date first.
      return dateA - dateB;
    });
  }, [reservations]);

  const today = dateKey(new Date());
  const selectedTimeSlot = slots.find((slot) => String(slot.slotId) === String(slotId));

  return (
    <section className="w-full max-w-6xl mx-auto self-start px-4 sm:px-6 py-10 sm:py-12 text-slate-100">
      <div>
        <header className="mb-8">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-sky-300/25 bg-sky-300/10 text-sky-300">
              <CalendarCheck aria-hidden="true" size={24} strokeWidth={2} />
            </span>
            <h1 className="text-3xl font-bold text-white sm:text-4xl">My reservations</h1>
          </div>
          <p className="mt-3 text-sm text-slate-300">
            Review your bookings and update the date, time, party size, or party requirements.
            Changes are allowed until 48 hours before the booked date.
          </p>
        </header>

        {notice && (
          <p
            role="status"
            className="mb-5 rounded-xl border-2 border-emerald-400 bg-[#172333] p-4 font-semibold text-emerald-200 shadow-xl"
          >
            {notice}
          </p>
        )}
        {loadError && (
          <div
            role="alert"
            className="mb-5 rounded-xl border-2 border-red-400 bg-[#172333] p-4 font-semibold text-red-200 shadow-xl"
          >
            <p>{loadError}</p>
            <button
              className="mh-btn mh-btn-secondary mt-3"
              type="button"
              onClick={() => {
                setIsLoading(true);
                reloadReservations()
                  .catch((error) => setLoadError(error.message))
                  .finally(() => setIsLoading(false));
              }}
            >
              <RefreshCw aria-hidden="true" size={18} strokeWidth={2} />
              Try again
            </button>
          </div>
        )}

        {isLoading ? (
          <p
            role="status"
            className="rounded-2xl border border-white/10 bg-[#0e1622]/90 p-6 text-slate-300"
          >
            Loading your reservations…
          </p>
        ) : !loadError && reservations.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/15 bg-[#0e1622]/65 p-9 text-center">
            <CalendarCheck
              aria-hidden="true"
              className="mx-auto mb-4 text-slate-400"
              size={32}
              strokeWidth={2}
            />
            <h2 className="text-xl font-semibold text-white">No reservations yet</h2>
            <p className="mt-2 text-sm text-slate-400">
              Your bookings will appear here after you reserve a table.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {sortedReservations.map((reservation) => {
              const editable = isEditable(reservation);
              const isCancelled = reservation.status === 'cancelled';
              return (
                <article
                  key={reservation.reservationId}
                  className={`rounded-2xl border-2 bg-[#0e1622]/95 p-5 shadow-lg sm:p-6 transition-colors duration-200 ${
                    reservation.status === 'offered'
                      ? 'border-sky-300 shadow-sky-300/10'
                      : 'border-white/10'
                  }`}
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-3">
                        <h2
                          className={`text-lg font-semibold text-white ${isCancelled ? 'opacity-60' : ''}`}
                        >
                          Reservation #{reservation.reservationId}
                        </h2>
                        <span
                          className={`rounded-full border px-3 py-1 text-xs font-semibold capitalize ${statusClass[reservation.status] || statusClass.cancelled}`}
                        >
                          {statusLabel[reservation.status] || reservation.status}
                        </span>
                      </div>
                      <p className={`mt-3 text-slate-200 ${isCancelled ? 'opacity-60' : ''}`}>
                        {formatDateTime(reservation.startAt)}
                      </p>
                      <p
                        className={`mt-1 text-sm text-slate-400 ${isCancelled ? 'opacity-60' : ''}`}
                      >
                        {reservation.partySize} {reservation.partySize === 1 ? 'guest' : 'guests'}
                        {reservation.tableAllocation?.length > 0 && (
                          <>
                            {' '}
                            · Tables{' '}
                            {reservation.tableAllocation.map((table) => table.tableCode).join(', ')}
                          </>
                        )}
                      </p>
                      {reservation.status === 'offered' && reservation.offer?.expiresAt && (
                        <p className="mt-2 text-sm font-medium text-sky-300">
                          Table offered! Accept by {formatDateTime(reservation.offer.expiresAt)}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-3">
                      {reservation.status === 'offered' && (
                        <button
                          type="button"
                          disabled={acceptingOfferId === reservation.reservationId}
                          className="mh-btn mh-btn-success mh-btn-sm"
                          onClick={() => handleAcceptOffer(reservation.reservationId)}
                        >
                          {acceptingOfferId === reservation.reservationId ? (
                            'Accepting...'
                          ) : (
                            <>
                              <CheckCircle2 aria-hidden="true" size={18} strokeWidth={2} />
                              Accept offer
                            </>
                          )}
                        </button>
                      )}
                      {editable && (
                        <button
                          type="button"
                          className="mh-btn mh-btn-primary mh-btn-sm"
                          onClick={() => openEditor(reservation)}
                        >
                          <Pencil aria-hidden="true" size={16} strokeWidth={2} />
                          Change reservation
                        </button>
                      )}

                      {isCancellable(reservation) && (
                        <button
                          type="button"
                          className="mh-btn mh-btn-danger mh-btn-sm"
                          onClick={() => openCancelDialog(reservation)}
                        >
                          <Trash2 aria-hidden="true" size={16} strokeWidth={2} />
                          {['waiting', 'offered'].includes(reservation.status)
                            ? 'Withdraw'
                            : 'Cancel booking'}
                        </button>
                      )}

                      {!isCancellable(reservation) && (
                        <p className="text-sm text-slate-400">
                          This reservation has been cancelled.
                        </p>
                      )}

                      {reservation.status === 'confirmed' && !editable && (
                        <p className="w-full text-sm text-slate-400 sm:text-right">
                          Changes are no longer allowed less than 48 hours before the booked date.
                        </p>
                      )}
                    </div>
                  </div>

                  {reservation.requirements?.length > 0 && (
                    <div
                      className={`mt-5 border-t border-white/10 pt-4 ${
                        isCancelled ? 'opacity-60' : ''
                      }`}
                    >
                      <h3 className="mb-2 text-sm font-semibold text-slate-300">
                        Party requirements
                      </h3>
                      <ul className="space-y-1 text-sm text-slate-400">
                        {reservation.requirements.map((requirement) => (
                          <li key={requirement.id}>
                            {requirement.peopleCount}{' '}
                            {requirement.peopleCount === 1 ? 'person' : 'people'}:{' '}
                            {requirement.description}
                            {requirement.isAllergy && (
                              <span className="ml-2 text-amber-300">(allergy)</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {reservationToCancel && (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4">
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="cancel-reservation-title"
              className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0e1622] p-6 shadow-2xl shadow-black/40"
            >
              <div className="mb-5">
                <h2 id="cancel-reservation-title" className="text-2xl font-bold text-white">
                  Cancel reservation?
                </h2>

                <p className="mt-3 text-slate-300">
                  Are you sure you want to cancel reservation #{reservationToCancel.reservationId}?
                </p>

                <p className="mt-2 text-sm text-slate-400">
                  {formatDateTime(reservationToCancel.startAt)}
                </p>

                <p className="mt-4 text-sm text-red-300">This action cannot be undone.</p>
              </div>

              {cancelError && (
                <p
                  role="alert"
                  className="mb-5 rounded-lg border-2 border-red-400 bg-[#172333] p-3 text-sm font-semibold text-red-200 shadow-xl"
                >
                  {cancelError}
                </p>
              )}

              <div className="flex flex-col-reverse justify-end gap-3 sm:flex-row">
                <button
                  type="button"
                  className="mh-btn mh-btn-secondary"
                  onClick={closeCancelDialog}
                  disabled={isCancelling}
                >
                  Keep reservation
                </button>

                <button
                  type="button"
                  className="mh-btn mh-btn-danger"
                  onClick={confirmCancellation}
                  disabled={isCancelling}
                >
                  {isCancelling ? (
                    'Cancelling…'
                  ) : (
                    <>
                      <X aria-hidden="true" size={18} strokeWidth={2} />
                      Yes, cancel booking
                    </>
                  )}
                </button>
              </div>
            </section>
          </div>
        )}

        {selectedReservation && (
          <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/70 p-4 py-8">
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="edit-reservation-title"
              className="w-full max-w-2xl rounded-2xl border border-white/15 bg-[#0e1622] p-5 shadow-2xl shadow-black/40 sm:p-7"
            >
              <div className="mb-6 flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm text-sky-300">
                    Reservation #{selectedReservation.reservationId}
                  </p>
                  <h2 id="edit-reservation-title" className="mt-1 text-2xl font-bold text-white">
                    Change your booking
                  </h2>
                </div>
                <button
                  type="button"
                  className="mh-btn mh-btn-secondary"
                  onClick={closeEditor}
                  disabled={isSaving}
                >
                  <X aria-hidden="true" size={18} strokeWidth={2} />
                  Close
                </button>
              </div>

              <form onSubmit={saveChanges} className="space-y-6">
                <div className="grid items-start gap-5 sm:grid-cols-3">
                  <div className="space-y-2">
                    <label
                      htmlFor="edit-reservation-date"
                      className="block text-sm font-medium text-slate-300"
                    >
                      Date
                    </label>
                    <input
                      id="edit-reservation-date"
                      type="date"
                      min={today}
                      value={editDate}
                      onChange={(event) => {
                        setSlotsLoading(true);
                        setSlotsError('');
                        setEditDate(event.target.value);
                      }}
                      className="scheme-dark h-12 w-full rounded-xl border border-white/15 bg-[#0e1622] px-4 text-sm text-white outline-none focus:border-sky-300"
                      required
                    />
                  </div>
                  <div className="space-y-2 sm:col-span-2">
                    <label
                      htmlFor="edit-reservation-slot"
                      className="block text-sm font-medium text-slate-300"
                    >
                      Time slot
                    </label>
                    <div className="relative">
                      <select
                        id="edit-reservation-slot"
                        value={slotId}
                        onChange={(event) => setSlotId(event.target.value)}
                        className="h-12 w-full appearance-none rounded-xl border border-white/15 bg-[#0e1622] py-3 pl-4 pr-12 text-sm text-white outline-none focus:border-sky-300"
                        disabled={slotsLoading || slots.length === 0}
                        required
                      >
                        <option value="">
                          {slotsLoading ? 'Loading slots…' : 'Choose a time'}
                        </option>
                        {slots.map((slot) => (
                          <option key={slot.slotId} value={slot.slotId}>
                            {slot.startTime} – {slot.endTime}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        aria-hidden="true"
                        className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-300"
                        size={16}
                        strokeWidth={1.8}
                      />
                    </div>
                  </div>
                </div>
                {slotsError && (
                  <p
                    role="alert"
                    className="rounded-xl border-2 border-red-400 bg-[#172333] p-4 text-sm font-semibold text-red-300 shadow-xl"
                  >
                    {slotsError}
                  </p>
                )}
                {!slotsLoading && editDate && !slotsError && slots.length === 0 && (
                  <p className="text-sm text-amber-200">
                    No bookable time slots are available on this date.
                  </p>
                )}
                {selectedTimeSlot && (
                  <p className="text-sm text-slate-400">
                    Availability is checked when you save. If the updated party cannot be seated,
                    your original reservation remains unchanged.
                  </p>
                )}

                <div className="max-w-xs space-y-2">
                  <label
                    htmlFor="edit-reservation-party-size"
                    className="block text-sm font-medium text-slate-300"
                  >
                    Party size
                  </label>
                  <input
                    id="edit-reservation-party-size"
                    type="number"
                    min="1"
                    step="1"
                    value={partySize}
                    onChange={(event) => setPartySize(event.target.value)}
                    className="h-12 w-full rounded-xl border border-white/15 bg-[#0e1622] px-4 text-sm text-white outline-none focus:border-sky-300"
                    required
                  />
                </div>

                <div className="border-t border-white/10 pt-5">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-white">Party requirements</h3>
                      <p className="text-xs text-slate-400">
                        Allergy flag and description can be changed for each entry.
                      </p>
                    </div>
                    <span className="text-xs text-slate-400">
                      {requirementPeople} of {Number(partySize) || 0} guests covered
                    </span>
                  </div>

                  <div className="space-y-3">
                    {requirements.map((requirement, index) => (
                      <div
                        key={requirement.id ?? `new-${index}`}
                        className="space-y-4 rounded-xl border border-white/10 bg-[#090f19] p-4"
                      >
                        <div className="grid items-start gap-5 sm:grid-cols-2">
                          <div className="space-y-2">
                            <label
                              htmlFor={`requirement-${requirement.id ?? index}-people`}
                              className="block text-sm font-medium text-slate-300"
                            >
                              Number of people
                            </label>
                            <input
                              id={`requirement-${requirement.id ?? index}-people`}
                              type="number"
                              min="1"
                              step="1"
                              value={requirement.peopleCount}
                              onChange={(event) =>
                                updateRequirement(index, 'peopleCount', event.target.value)
                              }
                              className="h-12 w-full rounded-xl border border-white/15 bg-[#0e1622] px-4 text-sm text-white outline-none focus:border-sky-300"
                            />
                          </div>
                          <div className="space-y-2">
                            <label
                              htmlFor={`requirement-${requirement.id ?? index}-description`}
                              className="block text-sm font-medium text-slate-300"
                            >
                              Description
                            </label>
                            <textarea
                              id={`requirement-${requirement.id ?? index}-description`}
                              rows="2"
                              value={requirement.description}
                              onChange={(event) =>
                                updateRequirement(index, 'description', event.target.value)
                              }
                              className="min-h-12 w-full resize-y rounded-xl border border-white/15 bg-[#0e1622] px-4 py-3 text-sm leading-6 text-white outline-none focus:border-sky-300"
                              required
                            />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
                          <label className="flex cursor-pointer items-start gap-3 text-sm text-slate-300">
                            <input
                              aria-label={`Requirement ${index + 1} is allergy`}
                              type="checkbox"
                              checked={requirement.isAllergy}
                              onChange={(event) =>
                                updateRequirement(index, 'isAllergy', event.target.checked)
                              }
                              className="mt-0.5 h-4 w-4 accent-sky-300"
                            />
                            <span>Contains allergies</span>
                          </label>
                          <button
                            type="button"
                            className="mh-btn mh-btn-secondary hover:text-red-300! hover:border-red-400/40!"
                            onClick={() =>
                              setRequirements((current) =>
                                current.filter((_, itemIndex) => itemIndex !== index),
                              )
                            }
                          >
                            <Trash2 aria-hidden="true" size={18} strokeWidth={2} />
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-5 space-y-4 rounded-xl border border-dashed border-white/15 bg-[#090f19] p-4">
                    <div className="grid items-start gap-5 sm:grid-cols-2">
                      <div className="space-y-2">
                        <label
                          htmlFor="new-requirement-people"
                          className="block text-sm font-medium text-slate-300"
                        >
                          Number of people
                        </label>
                        <input
                          id="new-requirement-people"
                          type="number"
                          min="1"
                          step="1"
                          value={requirementDraft.peopleCount}
                          onChange={(event) =>
                            setRequirementDraft((current) => ({
                              ...current,
                              peopleCount: event.target.value,
                            }))
                          }
                          className="h-12 w-full rounded-xl border border-white/15 bg-[#0e1622] px-4 text-sm text-white outline-none focus:border-sky-300"
                        />
                      </div>
                      <div className="space-y-2">
                        <label
                          htmlFor="new-requirement-description"
                          className="block text-sm font-medium text-slate-300"
                        >
                          Description
                        </label>
                        <textarea
                          id="new-requirement-description"
                          rows="2"
                          value={requirementDraft.description}
                          onChange={(event) =>
                            setRequirementDraft((current) => ({
                              ...current,
                              description: event.target.value,
                            }))
                          }
                          placeholder="e.g. Vegan, peanut allergy"
                          className="min-h-12 w-full resize-y rounded-xl border border-white/15 bg-[#0e1622] px-4 py-3 text-sm leading-6 text-white outline-none focus:border-sky-300"
                        />
                      </div>
                    </div>
                    <div className="flex flex-col gap-4 border-t border-white/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
                      <label className="flex cursor-pointer items-start gap-3 text-sm text-slate-300">
                        <input
                          aria-label="New requirement is allergy"
                          type="checkbox"
                          checked={requirementDraft.isAllergy}
                          onChange={(event) =>
                            setRequirementDraft((current) => ({
                              ...current,
                              isAllergy: event.target.checked,
                            }))
                          }
                          className="mt-0.5 h-4 w-4 accent-sky-300"
                        />
                        <span>Contains allergies</span>
                      </label>
                      <button
                        type="button"
                        className="mh-btn mh-btn-primary w-full sm:w-auto"
                        onClick={addRequirement}
                      >
                        + Add requirement
                      </button>
                    </div>
                  </div>
                </div>

                {formError && (
                  <p
                    role="alert"
                    className="rounded-lg border-2 border-red-400 bg-[#172333] p-3 text-sm font-semibold text-red-200 shadow-xl"
                  >
                    {formError}
                  </p>
                )}

                <div className="flex flex-col-reverse justify-end gap-3 border-t border-white/10 pt-5 sm:flex-row">
                  <button
                    type="button"
                    className="mh-btn mh-btn-secondary"
                    onClick={closeEditor}
                    disabled={isSaving}
                  >
                    <X aria-hidden="true" size={18} strokeWidth={2} />
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="mh-btn mh-btn-success"
                    disabled={isSaving || slotsLoading || !slotId || slotsError !== ''}
                  >
                    {isSaving ? (
                      'Saving…'
                    ) : (
                      <>
                        <Save aria-hidden="true" size={18} strokeWidth={2} />
                        Save changes
                      </>
                    )}
                  </button>
                </div>
              </form>
            </section>
          </div>
        )}
      </div>
    </section>
  );
};
