import { useNavigate, useLocation } from 'react-router';
import LogoutButton from './AuthComponents/LogoutButton';
import { isEmployee } from '../utils/roles';
import {
  Mountain,
  Utensils,
  CalendarPlus2,
  LogIn,
  Briefcase,
  User,
  ChevronDown,
  CalendarCog,
  BarChart3,
  LayoutGrid,
  CalendarDays,
} from 'lucide-react';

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
              <Mountain aria-hidden="true" className="text-sky-300" size={24} strokeWidth={2} />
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
                <Utensils aria-hidden="true" size={20} strokeWidth={1.5} />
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
                <CalendarPlus2 aria-hidden="true" size={20} strokeWidth={1.5} />
                <span className="hidden sm:inline">
                  {isEmployee(user) ? 'New reservation' : 'Reserve a table'}
                </span>
                <span className="sm:hidden">{isEmployee(user) ? 'New' : 'Book'}</span>
              </button>
            )}

            {(user?.role === 'hiker' || isEmployee(user)) && !user?.passwordToChange && (
              <button
                type="button"
                className={navItemClass(
                  isEmployee(user) ? '/employee/hike-registration' : '/hike-registration',
                )}
                aria-current={
                  pathname ===
                  (isEmployee(user) ? '/employee/hike-registration' : '/hike-registration')
                    ? 'page'
                    : undefined
                }
                onClick={() =>
                  navigate(isEmployee(user) ? '/employee/hike-registration' : '/hike-registration')
                }
              >
                <Mountain aria-hidden="true" size={20} strokeWidth={1.5} />
                <span className="hidden sm:inline">
                  {isEmployee(user) ? 'New hike' : 'Register a hike'}
                </span>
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
                <LogIn aria-hidden="true" className="text-sky-300" size={20} strokeWidth={1.5} />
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
                      <Briefcase
                        aria-hidden="true"
                        className="text-sky-300"
                        size={20}
                        strokeWidth={1.5}
                      />
                    ) : (
                      <User
                        aria-hidden="true"
                        className="text-sky-300"
                        size={24}
                        strokeWidth={1.5}
                      />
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
                  <ChevronDown
                    aria-hidden="true"
                    className="text-slate-300"
                    size={16}
                    strokeWidth={1.8}
                  />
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
                        <CalendarCog aria-hidden="true" size={20} strokeWidth={1.5} />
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
                        <BarChart3 aria-hidden="true" size={20} strokeWidth={1.5} />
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
                        <LayoutGrid aria-hidden="true" size={20} strokeWidth={1.5} />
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
                        <Mountain aria-hidden="true" size={20} strokeWidth={1.5} />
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

                  {user?.role === 'hiker' && !user?.passwordToChange && (
                    <li>
                      <button
                        type="button"
                        onClick={() => navigate('/my-reservations')}
                        className={profileMenuItemClass('/my-reservations')}
                        aria-current={pathname === '/my-reservations' ? 'page' : undefined}
                      >
                        <CalendarDays aria-hidden="true" size={20} strokeWidth={1.5} />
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
                        <Mountain aria-hidden="true" size={20} strokeWidth={1.5} />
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
