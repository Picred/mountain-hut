import { useNavigate } from "react-router"
import LogoutButton from "./AuthComponents/LogoutButton";
import { isEmployee, isWarden } from "../utils/roles";

export const Navbar = ({ user, loggedIn, onLogout }) => {
  const navigate = useNavigate()

  return (
    /* Header fisso in alto con sfocatura dello sfondo (Glassmorphism) */
    <header className="sticky top-0 z-50 bg-[#080e18]/95 backdrop-blur-md border-b border-white/10">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="navbar min-h-16 px-0 justify-between">

          {/* Logo con icona del brand */}
          <div className="flex-1">
            <button
              onClick={() => navigate("/")}
              className="btn btn-ghost normal-case text-xl font-bold tracking-wide text-white hover:bg-neutral-800/60 gap-2.5 px-2"
            >
              {/* Icona Montagna/Rifugio */}
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-sky-300"><path d="m8 3 4 8 5-5 5 15H2L8 3z" /><path d="M4.14 15.08c2.62-1.57 5.24-1.43 7.86.42 2.74 1.94 5.49 2 8.23.19" /></svg>
              <span>Mountain Hut</span>
            </button>
          </div>

          {/* Sezione Azioni e Profilo */}
          <div className="flex items-center gap-2 sm:gap-3">

            {/* Public page with meal times and menus.
                Hidden on small screens, where the navbar has no room left:
                there the page is reached from the Services page. */}
            {!user?.passwordToChange && (
              <button
                className="btn btn-ghost btn-sm hidden text-neutral-300 hover:text-white hover:bg-neutral-800 md:inline-flex"
                onClick={() => navigate("/meals")}
              >
                Menu
              </button>
            )}

            {/* CTA Principale: Prenota un tavolo */}
            {!user?.passwordToChange && (
              <button
                className="btn btn-sm bg-sky-300 hover:bg-sky-400 border-sky-300 hover:border-sky-400 text-slate-950 font-semibold shadow-md hover:shadow-lg transition-all gap-1.5"
                onClick={() =>
                  navigate(isEmployee(user) ? "/employee/reservations" : "/reservations")
                }
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-calendar-plus-2 preview-icon"><path d="M8 2v3" /><path d="M16 2v3" /><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18" /><path d="M10 15h4" /><path d="M12 13v4" /></svg>
                <span className="hidden sm:inline">
                  {isEmployee(user) ? "New reservation" : "Reserve a table"}
                </span>
                <span className="sm:hidden">
                  {isEmployee(user) ? "New" : "Book"}
                </span>
              </button>
            )}

            {user?.role === "hiker" && !user?.passwordToChange && (
              <button
                className="btn btn-sm bg-sky-300 hover:bg-sky-400 border-sky-300 hover:border-sky-400 text-slate-950 font-semibold shadow-md hover:shadow-lg transition-all gap-1.5"
                onClick={() => navigate("/hike-registration")}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m8 3 4 8 5-5 5 15H2L8 3z" /><path d="M4.14 15.08c2.62-1.57 5.24-1.43 7.86.42 2.74 1.94 5.49 2 8.23.19" /></svg>
                <span className="hidden sm:inline">Register a hike</span>
                <span className="sm:hidden">Hike</span>
              </button>
            )}

            {/* Pulsante Login secondario */}
            {!loggedIn && (
              <button
                className="btn btn-ghost btn-sm text-neutral-300 hover:text-white hover:bg-neutral-800"
                onClick={() => navigate("/login")}
              >
                Login
              </button>
            )}

            {/* Dropdown Profilo Utente */}
            {loggedIn && (
              <div className="dropdown dropdown-end">
                <div
                  tabIndex={0}
                  role="button"
                  className="btn btn-ghost h-11 w-auto min-w-11 px-3 gap-2 rounded-full border border-sky-300/30 bg-sky-300/5 hover:border-sky-300/60 hover:bg-sky-300/10 transition-all cursor-pointer"
                >
                  {isEmployee(user) ? (
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-sky-300"><path d="M12 12h.01" /><path d="M16 6V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" /><path d="M22 13a18.15 18.15 0 0 1-20 0" /><rect width="20" height="14" x="2" y="6" rx="2" /></svg>
                  ) : (
                    <div className="">
                      <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-sky-300"><circle cx="12" cy="8" r="5" /><path d="M20 21a8 8 0 0 0-16 0" /></svg>
                    </div>
                  )}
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
                    <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>

                <ul
                  className="dropdown-content menu p-2 mt-3 z-50 w-64 rounded-2xl bg-[#0e1622] text-slate-200 border border-white/15 shadow-2xl shadow-black/40 space-y-1"
                >
                  <li className="menu-title text-sky-300 text-[11px] px-3 py-2 font-semibold uppercase tracking-wider border-b border-white/10 mb-1">
                    My Account
                  </li>

                  {isEmployee(user) && !user?.passwordToChange && (
                    <li>
                      <button
                        type="button"
                        onClick={() => navigate("/capacity")}
                        className="rounded-lg text-slate-200 hover:bg-sky-300/10 hover:text-sky-300 transition-colors"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 2v4" /><path d="M16 2v4" /><rect width="18" height="18" x="3" y="4" rx="2" /><path d="M3 10h18" /><path d="M17.5 15.5 16 17l1.5 1.5" /><path d="M20 17h-4" /></svg>
                        <span>Capacity Management</span>
                      </button>
                    </li>
                  )}

                  {isEmployee(user) && !user?.passwordToChange && (
                    <li>
                      <button
                        type="button"
                        onClick={() => navigate("/occupancy")}
                        className="rounded-lg text-slate-200 hover:bg-sky-300/10 hover:text-sky-300 transition-colors"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3v16a2 2 0 0 0 2 2h16" /><path d="M18 17V9" /><path d="M13 17V5" /><path d="M8 17v-3" /></svg>
                        <span>Monitor occupancy</span>
                      </button>
                    </li>
                  )}

                  {isEmployee(user) && !user?.passwordToChange && (
                    <li>
                      <button
                        type="button"
                        onClick={() => navigate("/employee/seating-reservations")}
                        className="rounded-lg text-slate-200 hover:bg-sky-300/10 hover:text-sky-300 transition-colors"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="8" height="8" rx="1" /><rect x="13" y="3" width="8" height="8" rx="1" /><rect x="3" y="13" width="8" height="8" rx="1" /><rect x="13" y="13" width="8" height="8" rx="1" /></svg>
                        <span>Seating &amp; reservations</span>
                      </button>
                    </li>
                  )}

                  {isEmployee(user) && !user?.passwordToChange && (
                    <li>
                      <button
                        type="button"
                        onClick={() => navigate("/employee/hikes")}
                        className="rounded-lg text-slate-200 hover:bg-sky-300/10 hover:text-sky-300 transition-colors"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m8 3 4 8 5-5 5 15H2L8 3z" /><path d="M4.14 15.08c2.62-1.57 5.24-1.43 7.86.42 2.74 1.94 5.49 2 8.23.19" /></svg>
                        <span>Active Hikes</span>
                      </button>
                    </li>
                  )}

                  {isWarden(user) && !user?.passwordToChange && (
                    <li>
                      <button
                        type="button"
                        onClick={() => navigate("/warden/emergency-details")}
                        className="text-slate-200 hover:text-red-300"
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
                          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                          <path d="M12 9v4M12 17h.01" />
                        </svg>

                        <span>Emergency details</span>
                      </button>
                    </li>
                  )}

                  {user?.role === "hiker" && !user?.passwordToChange && (
                    <li>
                      <button
                        type="button"
                        onClick={() => navigate("/my-reservations")}
                        className="rounded-lg text-slate-200 hover:bg-sky-300/10 hover:text-sky-300 transition-colors"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4" /><path d="M8 2v4" /><path d="M3 10h18" /></svg>
                        <span>My reservations</span>
                      </button>
                    </li>
                  )}

                  {user?.role === "hiker" && !user?.passwordToChange && (
                    <li>
                      <button
                        type="button"
                        onClick={() => navigate("/my-hikes")}
                        className="rounded-lg text-slate-200 hover:bg-sky-300/10 hover:text-sky-300 transition-colors"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m8 3 4 8 5-5 5 15H2L8 3z" /><path d="M4.14 15.08c2.62-1.57 5.24-1.43 7.86.42 2.74 1.94 5.49 2 8.23.19" /></svg>
                        <span>My hikes</span>
                      </button>
                    </li>
                  )}

                  <li>
                    <LogoutButton onLogout={onLogout} />
                  </li>
                </ul>
              </div>
            )}

          </div>

        </div>
      </div>
    </header >
  )
}