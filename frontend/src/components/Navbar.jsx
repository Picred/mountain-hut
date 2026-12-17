import { useNavigate, useLocation } from 'react-router';
import LogoutButton from './AuthComponents/LogoutButton';
import { isEmployee } from '../utils/roles';

export const Navbar = ({
  user,
  loggedIn,
  onLogout,
  offerCount = 0,
  lateHikeCount = 0,
  missingHikeCount = 0,
}) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const hasHikerNotifications =
    user?.role === 'hiker' && !user?.passwordToChange && (offerCount > 0 || lateHikeCount > 0);

  const hasStaffNotifications = isEmployee(user) && !user?.passwordToChange && missingHikeCount > 0;

  const navItemClass = (path) => `
  relative inline-flex items-center justify-center gap-2
  h-11 px-3 rounded-lg text-sm font-medium whitespace-nowrap
  transition-colors duration-200
  hover:bg-sky-300/5 hover:text-sky-300
  after:absolute after:bottom-0 after:left-3 after:right-3
  after:h-0.5 after:rounded-full after:transition-colors
  ${pathname === path ? 'text-sky-300 after:bg-sky-300' : 'text-slate-300 after:bg-transparent'}
  `;

  const profileMenuItemClass = (path) => `
  rounded-lg transition-colors duration-200
  hover:bg-sky-300/10 hover:text-sky-300
  ${pathname === path ? 'bg-sky-300/10 text-sky-300 font-medium' : 'text-slate-200'}
  `;

  const isProfilePage = [
    '/capacity',
    '/occupancy',
    '/employee/seating-reservations',
    '/employee/hikes',
    '/employee/hike-registration',
    '/my-reservations',
    '/my-hikes',
  ].includes(pathname);

  return (
    /* Header fisso in alto con sfocatura dello sfondo (Glassmorphism) */
    <header className="sticky top-0 z-50 bg-[#080e18]/95 backdrop-blur-md border-b border-white/10">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="navbar min-h-16 px-0 justify-between">
          {/* Logo con icona del brand */}
          <div className="flex-1">
            <button
              onClick={() => navigate('/')}
              className="btn btn-ghost normal-case text-xl font-bold tracking-wide text-white hover:bg-neutral-800/60 gap-2.5 px-2"
            >
              {/* Icona Montagna/Rifugio */}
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
                className="text-sky-300"
              >
                <path d="m8 3 4 8 5-5 5 15H2L8 3z" />
                <path d="M4.14 15.08c2.62-1.57 5.24-1.43 7.86.42 2.74 1.94 5.49 2 8.23.19" />
              </svg>
              <span>Mountain Hut</span>
            </button>
          </div>

          {/* Sezione Azioni e Profilo */}
          <div className="flex items-center gap-2 sm:gap-3">
            {!user?.passwordToChange && (
              <button
                type="button"
                className={`${navItemClass('/meals')} hidden md:inline-flex`}
                onClick={() => navigate('/meals')}
                aria-current={pathname === '/meals' ? 'page' : undefined}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4 3v7a3 3 0 0 0 6 0V3" />
                  <path d="M7 3v19" />
                  <path d="M20 22V3a5 5 0 0 0-5 5v6h5" />
                </svg>
                <span>Menu</span>
              </button>
            )}

            {/* CTA Principale: Prenota un tavolo */}
            {!user?.passwordToChange && (
              <button
                className={navItemClass(
                  isEmployee(user) ? '/employee/reservations' : '/reservations',
                )}
                aria-current={
                  pathname === (isEmployee(user) ? '/employee/reservations' : '/reservations')
                    ? 'page'
                    : undefined
                }
                onClick={() =>
                  navigate(isEmployee(user) ? '/employee/reservations' : '/reservations')
                }
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="lucide lucide-calendar-plus-2 preview-icon"
                >
                  <path d="M8 2v3" />
                  <path d="M16 2v3" />
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <path d="M3 9h18" />
                  <path d="M10 15h4" />
                  <path d="M12 13v4" />
                </svg>
                <span className="hidden sm:inline">
                  {isEmployee(user) ? 'New reservation' : 'Reserve a table'}
                </span>
                <span className="sm:hidden">{isEmployee(user) ? 'New' : 'Book'}</span>
              </button>
            )}

            {user?.role === 'hiker' && !user?.passwordToChange && (
              <button
                className={navItemClass('/hike-registration')}
                aria-current={pathname === '/hike-registration' ? 'page' : undefined}
                onClick={() => navigate('/hike-registration')}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m8 3 4 8 5-5 5 15H2L8 3z" />
                  <path d="M4.14 15.08c2.62-1.57 5.24-1.43 7.86.42 2.74 1.94 5.49 2 8.23.19" />
                </svg>
                <span className="hidden sm:inline">Register a hike</span>
                <span className="sm:hidden">Hike</span>
              </button>
            )}

            {!user?.passwordToChange && (
              <div className="hidden sm:block h-7 w-px bg-white/15 mx-1" aria-hidden="true" />
            )}

            {!loggedIn && (
              <button
                type="button"
                onClick={() => navigate('/login')}
                aria-current={pathname === '/login' ? 'page' : undefined}
                className={`inline-flex items-center justify-center h-11 px-3 gap-2 rounded-full border bg-sky-300/5 text-sm font-medium transition-colors duration-200 hover:border-sky-300/60 hover:bg-sky-300/10 hover:text-sky-300
                    ${
                      pathname === '/login'
                        ? 'border-sky-300 text-sky-300'
                        : 'border-sky-300/30 text-slate-200'
                    }
                `}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="text-sky-300"
                  aria-hidden="true"
                >
                  <path d="m10 17 5-5-5-5" />
                  <path d="M15 12H3" />
                  <path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7" />
                </svg>
                <span>Login</span>
              </button>
            )}

            {/* Dropdown Profilo Utente */}
            {loggedIn && (
              <div className="dropdown dropdown-end">
                <div
                  tabIndex={0}
                  role="button"
                  className={`btn btn-ghost h-11 w-auto min-w-11 px-3 gap-2 rounded-full border bg-sky-300/5 hover:border-sky-300/60 hover:bg-sky-300/10 transition-all cursor-pointer
                    ${isProfilePage ? 'border-sky-300' : 'border-sky-300/30'}
                  `}
                >
                  <div className="relative shrink-0">
                    {isEmployee(user) ? (
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="20"
                        height="20"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="text-sky-300"
                      >
                        <path d="M12 12h.01" />
                        <path d="M16 6V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
                        <path d="M22 13a18.15 18.15 0 0 1-20 0" />
                        <rect width="20" height="14" x="2" y="6" rx="2" />
                      </svg>
                    ) : (
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="24"
                        height="24"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="text-sky-300"
                      >
                        <circle cx="12" cy="8" r="5" />
                        <path d="M20 21a8 8 0 0 0-16 0" />
                      </svg>
                    )}
                    {(hasHikerNotifications || hasStaffNotifications) && (
                      <span
                        className={`absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full ring-2 ring-[#080e18] ${
                          hasStaffNotifications ? 'bg-red-400' : 'bg-yellow-400'
                        }`}
                        role="img"
                        aria-label={
                          hasStaffNotifications
                            ? `${missingHikeCount} missing hikes`
                            : `${offerCount} pending offers and ${lateHikeCount} late hikes`
                        }
                      />
                    )}
                  </div>
                  {user?.name && (
                    <span className="hidden sm:inline text-sm font-medium text-slate-200">
                      {user.name}
                    </span>
                  )}
                  <svg
                    aria-hidden="true"
                    className="h-4 w-4 text-slate-300"
                    viewBox="0 0 20 20"
                    fill="none"
                  >
                    <path
                      d="m5 7.5 5 5 5-5"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>

                <ul className="dropdown-content menu p-2 mt-3 z-50 w-64 rounded-2xl bg-[#0e1622] text-slate-200 border border-white/15 shadow-2xl shadow-black/40 space-y-1">
                  <li className="menu-title text-sky-300 text-[11px] px-3 py-2 font-semibold uppercase tracking-wider border-b border-white/10 mb-1">
                    My Account
                  </li>

                  {isEmployee(user) && !user?.passwordToChange && (
                    <li>
                      <button
                        type="button"
                        onClick={() => navigate('/capacity')}
                        className={profileMenuItemClass('/capacity')}
                        aria-current={pathname === '/capacity' ? 'page' : undefined}
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M8 2v4" />
                          <path d="M16 2v4" />
                          <rect width="18" height="18" x="3" y="4" rx="2" />
                          <path d="M3 10h18" />
                          <path d="M17.5 15.5 16 17l1.5 1.5" />
                          <path d="M20 17h-4" />
                        </svg>
                        <span>Capacity Management</span>
                      </button>
                    </li>
                  )}

                  {isEmployee(user) && !user?.passwordToChange && (
                    <li>
                      <button
                        type="button"
                        onClick={() => navigate('/occupancy')}
                        className={profileMenuItemClass('/occupancy')}
                        aria-current={pathname === '/occupancy' ? 'page' : undefined}
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M3 3v16a2 2 0 0 0 2 2h16" />
                          <path d="M18 17V9" />
                          <path d="M13 17V5" />
                          <path d="M8 17v-3" />
                        </svg>
                        <span>Monitor occupancy</span>
                      </button>
                    </li>
                  )}

                  {isEmployee(user) && !user?.passwordToChange && (
                    <li>
                      <button
                        type="button"
                        onClick={() => navigate('/employee/seating-reservations')}
                        className={profileMenuItemClass('/employee/seating-reservations')}
                        aria-current={
                          pathname === '/employee/seating-reservations' ? 'page' : undefined
                        }
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <rect x="3" y="3" width="8" height="8" rx="1" />
                          <rect x="13" y="3" width="8" height="8" rx="1" />
                          <rect x="3" y="13" width="8" height="8" rx="1" />
                          <rect x="13" y="13" width="8" height="8" rx="1" />
                        </svg>
                        <span>Seating &amp; reservations</span>
                      </button>
                    </li>
                  )}

                  {isEmployee(user) && !user?.passwordToChange && (
                    <li>
                      <button
                        type="button"
                        onClick={() => navigate('/employee/hikes')}
                        className={profileMenuItemClass('/employee/hikes')}
                        aria-current={pathname === '/employee/hikes' ? 'page' : undefined}
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="m8 3 4 8 5-5 5 15H2L8 3z" />
                          <path d="M4.14 15.08c2.62-1.57 5.24-1.43 7.86.42 2.74 1.94 5.49 2 8.23.19" />
                        </svg>
                        <span className="flex-1">Active Hikes</span>
                        {missingHikeCount > 0 && (
                          <span
                            className="ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-red-400 px-1.5 text-xs font-bold text-slate-950"
                            aria-label={`${missingHikeCount} missing hikes`}
                          >
                            {missingHikeCount}
                          </span>
                        )}
                      </button>
                    </li>
                  )}

                  {isEmployee(user) && !user?.passwordToChange && (
                    <li>
                      <button
                        type="button"
                        onClick={() => navigate('/employee/hike-registration')}
                        className={profileMenuItemClass('/employee/hike-registration')}
                        aria-current={
                          pathname === '/employee/hike-registration' ? 'page' : undefined
                        }
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="m8 3 4 8 5-5 5 15H2L8 3z" />
                          <path d="M12 14v6M9 17h6" />
                        </svg>
                        <span>Register a hiker’s plan</span>
                      </button>
                    </li>
                  )}

                  {user?.role === 'hiker' && !user?.passwordToChange && (
                    <li>
                      <button
                        type="button"
                        onClick={() => navigate('/my-reservations')}
                        className={profileMenuItemClass('/my-reservations')}
                        aria-current={pathname === '/my-reservations' ? 'page' : undefined}
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <rect x="3" y="4" width="18" height="18" rx="2" />
                          <path d="M16 2v4" />
                          <path d="M8 2v4" />
                          <path d="M3 10h18" />
                        </svg>
                        <span className="flex-1">My reservations</span>
                        {offerCount > 0 && (
                          <span
                            className="ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-yellow-400 px-1.5 text-xs font-bold text-slate-950"
                            aria-label={`${offerCount} pending offers`}
                          >
                            {offerCount}
                          </span>
                        )}
                      </button>
                    </li>
                  )}

                  {user?.role === 'hiker' && !user?.passwordToChange && (
                    <li>
                      <button
                        type="button"
                        onClick={() => navigate('/my-hikes')}
                        className={profileMenuItemClass('/my-hikes')}
                        aria-current={pathname === '/my-hikes' ? 'page' : undefined}
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="m8 3 4 8 5-5 5 15H2L8 3z" />
                          <path d="M4.14 15.08c2.62-1.57 5.24-1.43 7.86.42 2.74 1.94 5.49 2 8.23.19" />
                        </svg>
                        <span className="flex-1">My hikes</span>
                        {lateHikeCount > 0 && (
                          <span
                            className="ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-yellow-400 px-1.5 text-xs font-bold text-slate-950"
                            aria-label={`${lateHikeCount} late hikes`}
                          >
                            {lateHikeCount}
                          </span>
                        )}
                      </button>
                    </li>
                  )}

                  <li className="border-t border-white/10 pt-2">
                    <LogoutButton onLogout={onLogout} />
                  </li>
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
