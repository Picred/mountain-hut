import { useEffect, useRef, useState } from 'react';
import hikeAPI from '../api/hike_api';

const pad = (value) => String(value).padStart(2, '0');

// Value of an <input type="datetime-local"> (local time, minute precision)
const toInputValue = (iso) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  return (
    [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-') +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
};

const sameList = (left, right) =>
  left.length === right.length && left.every((item, index) => item === right[index]);

const inputClass =
  'w-full rounded-xl border border-white/10 bg-[#090f19] px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-slate-400 focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30 disabled:opacity-60';

/**
 * Form, inside the card of the hike, to change destination, route, passages and times of a scheduled hike.
 * Only the fields that changed are sent. The departure cannot be changed once the hike has started.
 * onSaved(updatedHike, { alertsReset }) is called after the save.
 */
export const EditHikeForm = ({ hike, onClose, onSaved }) => {
  const formRef = useRef(null);

  const initial = {
    destination: hike.destination,
    route: hike.route,
    scheduledDeparture: toInputValue(hike.scheduledDeparture),
    expectedArrival: toInputValue(hike.expectedArrival),
    passages: [...(hike.passages ?? [])],
  };

  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  // evaluated once, when the form opens
  const [now] = useState(() => Date.now());

  // when opened from the pop-up the card can be out of the screen
  useEffect(() => {
    formRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  const hasStarted = new Date(hike.scheduledDeparture).getTime() <= now;
  const arrivalPassed = new Date(hike.expectedArrival).getTime() <= now;
  const minNow = toInputValue(new Date(now).toISOString());

  const setField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setError('');
  };

  const setPassage = (index, value) =>
    setField(
      'passages',
      form.passages.map((passage, i) => (i === index ? value : passage)),
    );

  // Only the fields that differ from the hike
  const getChanges = () => {
    const changes = {};
    const passages = form.passages.map((passage) => passage.trim());

    if (form.destination.trim() !== hike.destination) changes.destination = form.destination.trim();
    if (form.route.trim() !== hike.route) changes.route = form.route.trim();
    if (!sameList(passages, hike.passages ?? [])) changes.passages = passages;
    if (!hasStarted && form.scheduledDeparture !== initial.scheduledDeparture) {
      changes.scheduledDeparture = new Date(form.scheduledDeparture).toISOString();
    }
    if (form.expectedArrival !== initial.expectedArrival) {
      changes.expectedArrival = new Date(form.expectedArrival).toISOString();
    }

    return changes;
  };

  const validate = (changes) => {
    if (
      !form.destination.trim() ||
      !form.route.trim() ||
      !form.scheduledDeparture ||
      !form.expectedArrival
    ) {
      return 'Complete all required fields.';
    }
    if (form.passages.some((passage) => !passage.trim())) {
      return 'Remove empty passage fields or enter a passage name.';
    }
    if (Object.keys(changes).length === 0) {
      return 'Make at least one change before saving.';
    }
    if ('scheduledDeparture' in changes && new Date(form.scheduledDeparture).getTime() <= now) {
      return 'Departure must be in the future.';
    }
    if ('expectedArrival' in changes && new Date(form.expectedArrival).getTime() <= now) {
      return 'Expected arrival must be in the future.';
    }
    if (
      ('scheduledDeparture' in changes || 'expectedArrival' in changes) &&
      new Date(form.expectedArrival) <= new Date(form.scheduledDeparture)
    ) {
      return 'Expected arrival must be after departure.';
    }
    return '';
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isSaving) return;

    const changes = getChanges();
    const validationError = validate(changes);
    if (validationError) {
      setError(validationError);
      return;
    }

    setIsSaving(true);
    setError('');

    try {
      const updated = await hikeAPI.updateHike(hike.hikeId, changes);
      onSaved(updated, { alertsReset: 'expectedArrival' in changes && arrivalPassed });
    } catch (submitError) {
      setError(submitError.message);
      setIsSaving(false);
    }
  };

  return (
    // noValidate: an overdue hike has a past arrival that is fine if left unchanged, validate() checks the rest
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      noValidate
      aria-label="Update your plans"
      className="mt-5 space-y-5 border-t border-white/10 pt-4"
    >
      <p className="text-sm text-slate-400">Update your plans</p>

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-200">Destination</span>
          <input
            type="text"
            value={form.destination}
            onChange={(event) => setField('destination', event.target.value)}
            className={inputClass}
            required
          />
        </label>
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-200">Route</span>
          <input
            type="text"
            value={form.route}
            onChange={(event) => setField('route', event.target.value)}
            className={inputClass}
            required
          />
        </label>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-200">Scheduled departure</span>
          <input
            type="datetime-local"
            min={minNow}
            value={form.scheduledDeparture}
            onChange={(event) => setField('scheduledDeparture', event.target.value)}
            disabled={hasStarted}
            className={`scheme-dark ${inputClass}`}
            required
          />
          {hasStarted && (
            <span className="mt-2 block text-xs text-slate-400">
              The hike has already started: the departure can no longer be changed.
            </span>
          )}
        </label>
        <label className="block">
          <span className="mb-2 block text-sm font-medium text-slate-200">Expected arrival</span>
          <input
            type="datetime-local"
            min={form.scheduledDeparture > minNow ? form.scheduledDeparture : minNow}
            value={form.expectedArrival}
            onChange={(event) => setField('expectedArrival', event.target.value)}
            className={`scheme-dark ${inputClass}`}
            required
          />
          {arrivalPassed && (
            <span className="mt-2 block text-xs text-amber-200">
              The previous return time has passed. Choose a new one to reset the delay alerts.
            </span>
          )}
        </label>
      </div>

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-medium text-slate-200">
          Passages <span className="font-normal text-slate-400">(optional)</span>
        </legend>
        {form.passages.map((passage, index) => (
          <div key={index} className="flex gap-2">
            <input
              type="text"
              value={passage}
              onChange={(event) => setPassage(index, event.target.value)}
              className={`min-w-0 flex-1 ${inputClass}`}
              placeholder={`Passage ${index + 1}`}
            />
            <button
              type="button"
              onClick={() =>
                setField(
                  'passages',
                  form.passages.filter((_, i) => i !== index),
                )
              }
              className="mh-btn mh-btn-secondary hover:text-red-300! hover:border-red-400/40!"
              style={{ width: 40, padding: 0, fontSize: '1.25rem' }}
              aria-label={`Remove passage ${index + 1}`}
            >
              ×
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setField('passages', [...form.passages, ''])}
          className="mh-btn mh-btn-accent"
        >
          + Add passage
        </button>
      </fieldset>

      {error && (
        <p
          role="alert"
          className="rounded-lg border-2 border-red-400 bg-[#172333] p-3 text-sm font-semibold text-red-200 shadow-xl"
        >
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <button type="submit" disabled={isSaving} className="mh-btn mh-btn-success">
          {isSaving ? (
            'Saving...'
          ) : (
            <>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2Z" />
                <path d="M7 3v6h10V3M7 21v-8h10v8" />
              </svg>
              Save changes
            </>
          )}
        </button>
        <button
          type="button"
          onClick={onClose}
          disabled={isSaving}
          className="mh-btn mh-btn-secondary"
        >
          Discard changes
        </button>
      </div>
    </form>
  );
};
