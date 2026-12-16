import { useState } from 'react';
import AuthErrorAlert from './AuthErrorAlert';
import { Link, useNavigate } from 'react-router';

export default function RegisterForm({ onRegister }) {
  const navigate = useNavigate();

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    emergency_contact: '',
    notes: '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!formData.phone.trim()) {
      setError('Phone number is required.');
      return;
    }

    setLoading(true);
    try {
      await onRegister(
        formData.name.trim(),
        formData.email.trim(),
        formData.phone.trim(),
        formData.password,
        formData.emergency_contact.trim() || null,
        formData.notes.trim() || null,
      );
    } catch (err) {
      setError(err.message || 'Registration failed. Please try again.');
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
          onClick={() => navigate('/')}
          className="mh-btn mh-btn-secondary absolute left-6 top-6"
          style={{ minHeight: 36, width: 36, height: 36, padding: 0 }}
          aria-label="Back to homepage"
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
            <path d="M19 12H5" />
            <path d="m12 19-7-7 7-7" />
          </svg>
        </button>

        <div className="mb-8 pt-8 text-center">
          <h2 className="text-3xl font-bold tracking-tight text-white">Create an account</h2>
          <p className="mt-3 text-sm text-slate-300">Join us for your next mountain adventure.</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="register-name"
              className="mb-2 block text-sm font-medium text-slate-200"
            >
              Full name
            </label>
            <input
              id="register-name"
              type="text"
              placeholder="Mario Rossi"
              className="w-full rounded-xl border border-white/10 bg-[#172333] px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-slate-500 focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              required
            />
          </div>

          <div>
            <label
              htmlFor="register-email"
              className="mb-2 block text-sm font-medium text-slate-200"
            >
              Email address
            </label>
            <input
              id="register-email"
              type="email"
              placeholder="mario@example.com"
              className="w-full rounded-xl border border-white/10 bg-[#172333] px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-slate-500 focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30"
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              required
            />
          </div>

          <div>
            <label
              htmlFor="register-phone"
              className="mb-2 block text-sm font-medium text-slate-200"
            >
              Phone number
            </label>
            <input
              id="register-phone"
              type="tel"
              placeholder="333 1234567"
              className="w-full rounded-xl border border-white/10 bg-[#172333] px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-slate-500 focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30"
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              required
            />
          </div>

          <div>
            <label
              htmlFor="register-password"
              className="mb-2 block text-sm font-medium text-slate-200"
            >
              Password
            </label>
            <input
              id="register-password"
              type="password"
              placeholder="••••••••"
              className="w-full rounded-xl border border-white/10 bg-[#172333] px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-slate-500 focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30"
              value={formData.password}
              onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              required
              minLength={6}
            />
          </div>

          <div>
            <label
              htmlFor="emergency-contact"
              className="mb-2 block text-sm font-medium text-slate-200"
            >
              Emergency contact (optional)
            </label>
            <input
              id="emergency-contact"
              type="tel"
              placeholder="333 1234567"
              className="w-full rounded-xl border border-white/10 bg-[#172333] px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-slate-500 focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30"
              value={formData.emergency_contact}
              onChange={(e) => setFormData({ ...formData, emergency_contact: e.target.value })}
            />
          </div>

          <div>
            <label htmlFor="notes" className="mb-2 block text-sm font-medium text-slate-200">
              Notes (optional)
            </label>
            <input
              id="notes"
              type="text"
              placeholder="Mountain guide"
              className="w-full rounded-xl border border-white/10 bg-[#172333] px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-slate-500 focus:border-sky-300/60 focus:ring-1 focus:ring-sky-300/30"
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
            />
          </div>

          <AuthErrorAlert error={error} />

          <button type="submit" disabled={loading} className="mh-btn mh-btn-primary mt-3 w-full">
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
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M19 8v6" />
                  <path d="M22 11h-6" />
                </svg>
                Create account
              </>
            )}
          </button>
        </form>
        <div className="mt-8 border-t border-white/10 pt-6 text-center text-sm">
          <span className="text-slate-400">Already have an account? </span>

          <Link
            to="/login"
            className="font-semibold text-sky-300 transition-colors hover:text-sky-200"
          >
            Log in
          </Link>
        </div>
      </div>
    </div>
  );
}
