import { useState } from 'react';

const TemporaryPassword = ({ password, email }) => {
  const [copied, setCopied] = useState(false);

  const copyPassword = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      role="status"
      className="mt-6 rounded-xl border-2 border-amber-400 bg-[#172333] p-5 font-semibold shadow-xl"
    >
      <p className="text-sm font-semibold text-amber-200">Temporary password</p>

      <div className="mt-3 flex items-center justify-between gap-3">
        <code className="select-all break-all font-mono text-xl tracking-wider text-white">
          {password}
        </code>

        <button
          type="button"
          onClick={copyPassword}
          className="mh-btn mh-btn-secondary mh-btn-sm shrink-0"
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
            aria-hidden="true"
          >
            {copied ? (
              <path d="m5 12 4 4L19 6" />
            ) : (
              <>
                <rect x="8" y="8" width="12" height="12" rx="2" />
                <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
              </>
            )}
          </svg>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>

      <p className="mt-3 text-xs leading-relaxed text-amber-100">
        This password is shown only now. Give it to the hiker
        {email ? ` (${email})` : ''}: it must be changed at the first login.
      </p>
    </div>
  );
};

export default TemporaryPassword;
