import { useState } from 'react';
import AuthErrorAlert from './AuthErrorAlert';
import { Link, useNavigate } from 'react-router';

/**
 * Password recovery: the hiker enters the email and, if it belongs to an
 * account, receives a link to choose a new password. The answer is always the same,
 * so it does not tell whether the email is registered.
 */
export default function ForgotPasswordForm({ onResetPassword }) {
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await onResetPassword(email.trim());
      setSent(true);
    } catch (err) {
      setError(err.message || 'Could not send the request. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex w-full min-h-[calc(100vh-5rem)] items-center justify-center px-4 py-12">
      <div className="relative w-full max-w-lg rounded-3xl border border-white/10 bg-[#0e1622]/90 p-7 shadow-2xl shadow-black/20 sm:p-10">
        {/* Go back button */}
        <button
          type="button"
          onClick={() => navigate('/login')}
          className="mh-btn mh-btn-secondary absolute left-6 top-6"
          style={{ minHeight: 36, width: 36, height: 36, padding: 0 }}
          aria-label="Back to login"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="18"
            height="18"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth="2"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-white"
          >
            <path d="M19 12H5" />
            <path d="m12 19-7-7 7-7" />
          </svg>
        </button>

        <div className="mb-8 pt-8 text-center">
          <h2 className="text-3xl font-bold tracking-tight text-white">Forgot your password?</h2>
          <p className="mt-3 text-sm text-slate-300">
            Enter your email and we will send you a link to choose a new password.
          </p>
        </div>

        {sent ? (
          <div
            role="status"
            className="rounded-xl border-2 border-emerald-400 bg-[#172333] px-4 py-4 text-sm font-semibold leading-relaxed text-emerald-200 shadow-xl"
          >
            <p>
              If an account exists with this email, a link to choose a new password has been sent to
              it.
            </p>
            <p className="mt-2 text-emerald-200/80">
              The link is valid for 24 hours and can be used only once.
            </p>

            <Link
              to="/login"
              className="mt-4 inline-block font-semibold text-sky-300 transition-colors hover:text-sky-200"
            >
              Go to login
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="recovery-email"
                className="mb-2 block text-sm font-medium text-slate-200"
              >
                Email address
              </label>
              <input
                id="recovery-email"
                type="email"
                placeholder="mario@example.com"
                className="w-full rounded-xl border border-white/10 bg-[#172333] px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-slate-500 focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <AuthErrorAlert error={error} />

            <button type="submit" disabled={loading} className="mh-btn mh-btn-primary mt-2 w-full">
              {loading ? (
                <span className="loading loading-spinner loading-sm"></span>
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
                    <rect width="20" height="16" x="2" y="4" rx="2" />
                    <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                  </svg>
                  Send link
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
