import { useEffect, useRef, useState } from 'react';
import MenuMarkdown from './MenuMarkdown';
import capacityAPI from '../api/capacity_api';

const SlotMenuEditor = ({ slot, onMenuSaved, onMenuDeleted }) => {
  const [menu, setMenu] = useState(slot.menu ?? '');
  const [showPreview, setShowPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const textareaRef = useRef(null);
  const [previousMenus, setPreviousMenus] = useState([]);
  const [loadingMenus, setLoadingMenus] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false);

  const isPastSlot = new Date(slot.startAt) <= new Date();

  useEffect(() => {
    if (isPastSlot) return;

    const loadPreviousMenus = async () => {
      try {
        setLoadingMenus(true);

        const menus = await capacityAPI.getPreviousMenus();

        setPreviousMenus(menus);
      } catch (err) {
        setError(err.message || 'Unable to retrieve previous menus.');
      } finally {
        setLoadingMenus(false);
      }
    };

    void loadPreviousMenus();

    return () => {};
  }, [isPastSlot]);

  const insertFormatting = (before, after = before) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;

    const selectedText = menu.substring(start, end);

    const updatedMenu =
      menu.substring(0, start) + before + selectedText + after + menu.substring(end);

    if (updatedMenu.length > 2000) return;

    setMenu(updatedMenu);
    setSuccess('');
    setError('');

    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(start + before.length, end + before.length);
    });
  };

  const insertList = (indent = '') => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;

    const lineStart = menu.lastIndexOf('\n', start - 1) + 1;

    const lineEndIndex = menu.indexOf('\n', end);
    const lineEnd = lineEndIndex === -1 ? menu.length : lineEndIndex;

    const selectedLines = menu.substring(lineStart, lineEnd);

    const formattedLines = selectedLines
      .split('\n')
      .map((line) => {
        const content = line.replace(/^\s*-\s+/, '');

        return `${indent}- ${content}`;
      })
      .join('\n');

    const updatedMenu = menu.substring(0, lineStart) + formattedLines + menu.substring(lineEnd);

    if (updatedMenu.length > 2000) return;

    setMenu(updatedMenu);
    setError('');
    setSuccess('');

    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(lineStart, lineStart + formattedLines.length);
    });
  };

  const handleSave = async () => {
    setError('');
    setSuccess('');

    if (!menu.trim()) {
      setError('The menu cannot be empty.');
      return;
    }

    try {
      setSaving(true);

      const savedSlotMenu = await capacityAPI.saveSlotMenu(slot.slotId, menu);

      onMenuSaved(savedSlotMenu.menu);

      setSuccess('Menu saved successfully!');
    } catch (err) {
      setError(err.message || 'Unable to save the menu.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setError('');
    setSuccess('');

    try {
      setDeleting(true);

      await capacityAPI.deleteSlotMenu(slot.slotId);

      setMenu('');
      setShowPreview(false);

      onMenuDeleted();
      setShowDeleteConfirmation(false);

      setSuccess('Menu deleted successfully!');
    } catch (err) {
      setError(err.message || 'Unable to delete the menu.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h4 className="text-lg font-semibold text-white">
          {isPastSlot ? 'Slot Menu' : slot.menu ? 'Edit Slot Menu' : 'Define Slot Menu'}
        </h4>

        <p className="mt-1 text-sm text-slate-400">
          {isPastSlot
            ? 'This slot has already started. Its menu cannot be modified.'
            : 'Write a new menu or reuse a previous one.'}
        </p>
      </div>
      {!isPastSlot && (
        <div>
          <label htmlFor="previous-menu" className="mb-2 block text-sm font-medium text-slate-300">
            Reuse a Previous Menu
          </label>

          <select
            id="previous-menu"
            defaultValue=""
            disabled={loadingMenus || previousMenus.length === 0}
            onChange={(event) => {
              const selectedMenu = previousMenus[Number(event.target.value)];

              if (selectedMenu) {
                setMenu(selectedMenu.menu);
                setShowPreview(false);
                setError('');
                setSuccess('');
              }
            }}
            className="w-full rounded-xl border border-white/15 bg-[#080e18] px-4 py-3 text-sm text-white outline-none transition focus:border-sky-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <option value="">
              {loadingMenus
                ? 'Loading previous menus...'
                : previousMenus.length === 0
                  ? 'No previous menus available'
                  : 'Select a previous menu...'}
            </option>

            {previousMenus.map((previousMenu, index) => (
              <option key={index} value={index}>
                {previousMenu.menu.replace(/[#*_]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80)}
              </option>
            ))}
          </select>

          <p className="mt-2 text-xs text-slate-400">
            Selecting a previous menu copies its content into the editor. You can modify it without
            changing the original menu.
          </p>
        </div>
      )}
      {!isPastSlot && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setShowPreview(false)}
            className={`mh-btn ${!showPreview ? 'mh-btn-primary' : 'mh-btn-secondary'}`}
          >
            Edit
          </button>

          <button
            type="button"
            onClick={() => setShowPreview(true)}
            className={`mh-btn ${showPreview ? 'mh-btn-primary' : 'mh-btn-secondary'}`}
          >
            Preview
          </button>
        </div>
      )}

      {showPreview || isPastSlot ? (
        <div className="min-h-40 rounded-xl border border-white/10 bg-[#080e18] p-4 text-sm text-slate-200">
          {menu.trim() ? (
            <MenuMarkdown menu={menu} />
          ) : (
            <p className="text-slate-400">No menu defined for this slot.</p>
          )}
        </div>
      ) : (
        <div>
          <div className="mb-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => insertFormatting('**')}
              aria-label="Bold"
              title="Bold"
              className="mh-btn mh-btn-secondary font-bold!"
              style={{ minHeight: 36, width: 36, height: 36, padding: 0 }}
            >
              B
            </button>
            <button
              type="button"
              onClick={() => insertFormatting('*')}
              aria-label="Italic"
              title="Italic"
              className="mh-btn mh-btn-secondary font-serif italic"
              style={{ minHeight: 36, width: 36, height: 36, padding: 0 }}
            >
              I
            </button>
            <button
              type="button"
              onClick={() => insertList()}
              aria-label="Bulleted List"
              title="Bulleted List"
              className="mh-btn mh-btn-secondary"
              style={{ minHeight: 36, width: 36, height: 36, padding: 0 }}
            >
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
              >
                <line x1="8" y1="6" x2="21" y2="6" />
                <line x1="8" y1="12" x2="21" y2="12" />
                <line x1="8" y1="18" x2="21" y2="18" />
                <line x1="3" y1="6" x2="3.01" y2="6" />
                <line x1="3" y1="12" x2="3.01" y2="12" />
                <line x1="3" y1="18" x2="3.01" y2="18" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => insertList('  ')}
              aria-label="Nested List"
              title="Nested List"
              className="mh-btn mh-btn-secondary"
              style={{ minHeight: 36, width: 36, height: 36, padding: 0 }}
            >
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
              >
                <circle cx="4" cy="5" r="0.35" />
                <line x1="8" y1="5" x2="21" y2="5" />

                <circle cx="10" cy="12" r="0.35" />
                <line x1="14" y1="12" x2="21" y2="12" />

                <circle cx="10" cy="19" r="0.35" />
                <line x1="14" y1="19" x2="21" y2="19" />
              </svg>
            </button>
          </div>
          <textarea
            ref={textareaRef}
            value={menu}
            onChange={(event) => setMenu(event.target.value)}

            maxLength={2000}
            rows={8}
            placeholder={`**Lunch / Dinner Menu**
- Starter
  - ...
- First course
  - ...
- Main course
  - ...
- Side dish
  - ...
- Dessert
  - ...`}
            className="w-full resize-y rounded-xl border border-white/15 bg-[#080e18] p-4 text-sm text-white outline-none transition focus:border-sky-300"
          />

          <p className="mt-2 text-right text-xs text-slate-400">{menu.length} / 2000 characters</p>
        </div>
      )}
      {!isPastSlot && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {slot.menu && (
            <button
              type="button"
              onClick={() => setShowDeleteConfirmation(true)}
              disabled={deleting || saving}
              className="mh-btn mh-btn-danger"
            >
              {deleting ? (
                'Deleting...'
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
                    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                    <path d="M10 10v6M14 10v6" />
                  </svg>
                  Delete Menu
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || deleting || !menu.trim()}
            className="mh-btn mh-btn-success"
          >
            {saving ? (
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
                Save Menu
              </>
            )}
          </button>
        </div>
      )}

      {showDeleteConfirmation && (
        <div className="rounded-xl border-2 border-red-400 bg-[#172333] p-4 font-semibold shadow-xl">
          <div className="flex items-start gap-3">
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
              className="mt-0.5 shrink-0 text-red-400"
            >
              <path d="m10.29 3.86-8.47 14.14A2 2 0 0 0 3.53 21h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>

            <div>
              <h5 className="text-sm font-semibold text-white">Delete this menu?</h5>
              <p className="mt-1 text-sm text-slate-400">
                Are you sure you want to delete this menu? This action cannot be undone.
              </p>
            </div>
          </div>

          <div className="mt-4 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowDeleteConfirmation(false)}
              disabled={deleting}
              className="mh-btn mh-btn-secondary"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              className="mh-btn mh-btn-danger"
            >
              {deleting ? (
                'Deleting...'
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
                    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                    <path d="M10 10v6M14 10v6" />
                  </svg>
                  Confirm Delete
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl border-2 border-red-400 bg-[#172333] p-4 text-sm font-semibold text-red-400 shadow-xl"
        >
          {error}
        </p>
      )}

      {success && (
        <p
          role="status"
          className="rounded-xl border-2 border-emerald-400 bg-[#172333] p-4 text-sm font-semibold text-emerald-300 shadow-xl"
        >
          {success}
        </p>
      )}
    </div>
  );
};

export default SlotMenuEditor;
