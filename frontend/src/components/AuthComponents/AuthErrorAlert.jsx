export default function AuthErrorAlert({ error }) {
  if (!error) return null;

  return (
    <div
      role="alert"
      className="flex min-w-0 items-start gap-3 rounded-xl border-2 border-red-400 bg-[#172333] px-4 py-3 text-sm font-semibold leading-relaxed text-red-300 shadow-xl"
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
        className="mt-0.5 shrink-0"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" />
        <path d="M12 8v4" />
        <path d="M12 16h.01" />
      </svg>

      <span className="min-w-0 flex-1 break-words">{error}</span>
    </div>
  );
}
