# Testing Strategy — Mountain Hut

_Adapted from external template to match current project architecture_

---

## Shape: The Testing Trophy

Most effort goes into **integration tests**. They run the real backend (Express + SQLite) so they catch what users actually hit.

| Level           | Amount                               | Question it answers                                                                                        |
| --------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| **E2E**         | few (~15 files)                      | Can a user complete the story in the browser?                                                              |
| **Integration** | most (16 backend + 4 frontend files) | Does the API do what the story says, with the real database? Does the real app react correctly to the API? |
| **Unit**        | some (~10 files)                     | Is the business rule right?                                                                                |

---

## Levels — What Is Tested Where

| Level           | What Is Tested                                                                           | Project Mapping                                                                                                                                                                                                             |
| --------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Unit**        | Pure business logic & shared utilities                                                   | `backend/utils/missingHikeRules.js`, `backend/models/dao/reservationDAO.js` (`findBestAllocation`), `backend/services/missingHikeJob.js` (pure functions), `backend/utils/validator.js`, `backend/services/emailService.js` |
| **Integration** | Backend: API routes through the HTTP layer. Frontend: the real `App` with a fake network | Backend: `backend/api/*.js` — real `node index.js` process per file, called with `fetch`, on a temporary SQLite database. Frontend: `frontend/src/App.jsx` rendered with Testing Library, `fetch` stubbed                   |
| **E2E**         | Full user stories in browser                                                             | Playwright/Cypress — critical happy paths + main failures                                                                                                                                                                   |

### What Is NOT Tested In Isolation

| Layer                                           | Reason                                                        |
| ----------------------------------------------- | ------------------------------------------------------------- |
| DAOs (`backend/models/dao/*.js`)                | Covered by integration tests; SQL is an implementation detail |
| DTOs / API request/response shapes              | Covered by integration tests; `zod`/`validator` tested there  |
| Frontend components (unit)                      | No `*.test.jsx` for components — tested via E2E               |
| Frontend API clients (`frontend/src/api/*.js`)  | Thin `fetch` wrappers — contract tested in integration/E2E    |
| Database helpers (`backend/utils/dbHelpers.js`) | Trivial wrappers — covered by integration                     |

---

## Unit Tests

**Location:** `tests/backend/unit/` (one file per module)

**Scope:** Pure functions with no external dependencies, or functions with injected dependencies.

**Good candidates in this project:**

- `utils/missingHikeRules.js` → `dueAlertNumber`, `alertUnitMs`, `checkIntervalMs`, `getTimeScale`
- `models/dao/reservationDAO.js` → `findBestAllocation` (complex table allocation algorithm)
- `services/missingHikeJob.js` → `computeDueAlerts`, `buildAlertEmail`, `createMissingAlerts`, `sendPendingAlertEmails`
- `utils/validator.js` → `isPositiveNumber`, `isValidEmail`, etc.
- `services/emailService.js` → email building logic (transport mocked)

**Rules:**

- Mock collaborators via dependency injection (see `checkMissingHikes(now, deps)` pattern already in code)
- **Assert outcomes only** — never `.toHaveBeenCalledWith()`, never assert SQL, never assert internal call order
- Control time with `vi.setSystemTime` or pass `now` as parameter (already done in `missingHikeJob.js`)
- No database in unit tests

---

## Integration Tests

### Backend

**Location:** `tests/backend/integration/` — one file per user story: `<story>.test.js`

**Scope:** Full HTTP request → Express router → middleware → DAO → SQLite → response. Nothing is mocked.

**How a file runs:**

- `beforeAll`: creates a temporary database with `backend/db/init-db.js` (the demo seed), then starts `node index.js` with its own `DB_PATH` and its own `PORT`
- Every file has a **unique port** (3201–3216, one per file in alphabetical order), so files never share a server or a database
- Requests are made with `fetch`; the test also opens the same database with `node:sqlite` (`DatabaseSync`) for setup and for the checks listed below
- `PRAGMA busy_timeout = 5000` on the test connection: it waits for the backend's writes instead of failing with "database is locked"
- `MISSING_HIKE_TIME_SCALE: '1'` in the server environment (newer files): real hours for the alerts job, whatever `backend/.env` sets for demos

**Files and routes (matching `backend/index.js`):**

| File                             | Routes                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `authentication.test.js`         | `/api/sessions`, `/api/sessions/current`, `/api/users`, `/api/users/password`                                            |
| `passwordReset.test.js`          | `/api/users/password-reset`, `/api/users/password-reset/confirm`                                                         |
| `availability.test.js`           | `/api/slots/:slotId/availability`                                                                                        |
| `defineSlot.test.js`             | `/api/slots` (POST), `/api/slots/capacity`, `/api/slots/:slotId/tables`, `/api/slots/:slotId/copy-tables`, `/api/tables` |
| `monitorOccupancy.test.js`       | `/api/slots/capacity` (occupancy)                                                                                        |
| `repeatWeeklySchedule.test.js`   | `/api/slots/copy-week`                                                                                                   |
| `slotMenu.test.js`               | `/api/slots/:slotId/menu` (PUT, DELETE), `/api/slots/menus`                                                              |
| `viewMealDetails.test.js`        | `/api/slots/meals`, `/api/slots/:slotId/menu` (GET)                                                                      |
| `reservation.test.js`            | `/api/slots`, `/api/reservations` (POST, hiker and employee), `/api/hikers`                                              |
| `reservationChanges.test.js`     | `/api/reservations` (GET, PATCH), `/api/reservations/:id`, `/api/slots/:slotId/floor`                                    |
| `cancelReservation.test.js`      | `/api/reservations/:id` (DELETE)                                                                                         |
| `closeSlot.test.js`              | `/api/slots/:slotId/close`                                                                                               |
| `createHike.test.js`             | `/api/hikes` (POST)                                                                                                      |
| `confirmSafeArrival.test.js`     | `/api/hikes/:hikeId/confirm-arrival` (PUT), `/api/hikes` (GET)                                                           |
| `viewActiveHikes.test.js`        | `/api/hikes/active`                                                                                                      |
| `identifyOverdueHikers.test.js`  | `/api/hikes/missing`, `/api/hikes/returned` + the alerts job (`checkMissingHikes(now, { sendEmail })`)                   |
| `wardenEmergencyDetails.test.js` | `/api/hikes/overdue`, `/api/hikes/:hikeId`                                                                               |

**Each integration test file MUST:**

1. **Cover every acceptance criterion** of its story, and every error branch of its routes and DAOs (coverage is checked by reading the code: the backend runs in another process, so vitest cannot measure it)
2. **Access control:** test every endpoint with every role that matters:
   - Visitor (no auth) → 401
   - Hiker → 403 on staff endpoints
   - Employee
   - Warden — has the employee rights too (`hasRole`), so staff endpoints are also called as warden
3. **Validation:** every validation rule has its own case. Cases of the same endpoint are grouped in a **labelled table** run in one test with `Promise.all`; the label is part of the assertion, so a failure names the case:
   ```js
   cases.forEach(([label, , status, error], i) => {
     expect({ label, ...results[i] }).toEqual({ label, status, body: { error } });
   });
   ```
4. **Check results** through the API response first; the database is read directly for:
   - effects no endpoint exposes (password hashes, reset tokens, `created_by`, alerts)
   - "nothing was saved after a refused request" (rollback)
   - exact table allocations and requirements rows

   The database is written directly only for setup the API cannot do or would make slow: slots in the past or starting soon, slots without tables, hikes with a given status, many rows at once (in one transaction)

5. **Emails:** the backend has no SMTP in tests (`MAIL_USER: ''`), so it prints every email to stdout. Tests read the server output:
   - wait for an email with `vi.waitFor` (never a fixed wait)
   - prove "nothing sent" by triggering a later email that MUST be sent and checking it is the only one
6. **`.toHaveBeenCalled*()`** only where the collaborator is injected and its calls are the outcome (`identifyOverdueHikers`: the `sendEmail` given to `checkMissingHikes`), with a comment saying so

**Speed rules:**

- Log in every role **once** in `beforeAll`, in parallel (`Promise.all`): every login hashes the password with scrypt, which is slow. Tests that log out or change a password use their own login
- Merge tests that share the same setup into one scenario; independent requests in a test run together with `Promise.all`
- Writes on different rows can run in parallel: the backend serializes its transactions (`inTransaction` → `runExclusive`). Avoid a direct database read in parallel with a backend commit
- Many inserts → one `BEGIN`/`COMMIT`

**Isolation:**

- Each file: its own temporary database (demo seed from `init-db.js`) and its own server
- `afterEach` deletes the rows created by the test (ids above the seed's maximum, read in `beforeAll`), so every test starts from the demo data
- Time: real clock, with dates relative to `Date.now()` (e.g. "a slot in 72 hours"), and dates that do not depend on the weekday the tests run. The alerts job is tested by passing `now` to `checkMissingHikes`

**Running:**

```bash
npx vitest run tests/backend/integration --fileParallelism   # files in parallel, ~8s
npx vitest run tests/backend/integration                     # one file at a time (config default)
```

`backend/vitest.config.js` keeps `fileParallelism: false` because the backend e2e tests share port 3002; the integration files share nothing, so the flag can turn parallelism on for them only.

### Frontend

**Location:** `tests/frontend/integration/` — `authentication`, `availability`, `defineSlot`, `reservation` (`.test.jsx`)

**Scope:** the real `App` (routes, pages, Navbar, forms, API clients) rendered in jsdom with `MemoryRouter`; only the network is fake.

**Rules:**

- `fetch` is replaced with `vi.stubGlobal('fetch', ...)` by a small fake server: `"METHOD /path"` → `{ status, body }`. A route can be a function, so the same route can answer first with an error and then with success, or depend on the query string
- Assert what the user sees (roles, text, enabled/disabled buttons) and the requests sent (URL and body)
- One test per user flow: error cases are steps of the same flow (wrong password → then login; refused booking → then confirmed; overlap → then slot created) instead of separate renders
- `userEvent.setup({ delay: null })`: no delay between keys, same events
- Time: where the page depends on today's date, `vi.useFakeTimers({ toFake: ['Date'] })` + `vi.setSystemTime`, restored in `afterEach`; timers stay real
- No duplicated flows across files (the hiker authentication flow lives in `authentication.test.jsx` only)

```bash
npx vitest run tests/frontend/integration   # ~8s
```

---

## E2E Tests

**Location:** `tests/e2e/` — one spec per user story

**Scope:** Playwright driving real frontend + real backend

**Per story, test only:**

1. **Happy path** (complete user journey)
2. **At most two main failures** as the user sees them:
   - Slot full / no availability
   - Booking too late (< 2 hours)
   - Hiker already booked
   - Not authenticated / forbidden
3. **UI-only behavior** no other test covers (role-based visibility, client-side validation before submit)

**NOT in E2E:**

- Server-side validation (covered by integration)
- API-only requests with no browser step
- One test per role when UI is identical
- Proving "nothing happened" by waiting (integration checks DB state)

**Data & Isolation:**

- Create data through API, not UI
- Log in through API unless login IS the test
- Each spec uses its own day offsets (no overlap) — parallel-safe

---

## Writing Robust Tests

### Tests Must Not Depend on Implementation

A refactor preserving behavior must not break tests.

| ❌ Don't                                  | ✅ Do                                   |
| ----------------------------------------- | --------------------------------------- |
| Assert SQL text                           | Assert HTTP response / DB state via API |
| Assert private helper calls               | Assert return value / thrown error      |
| Assert mock call count/args               | Assert outcome                          |
| Test `zod`, `express`, `luxon`, `sqlite3` | Test YOUR business rules                |
| Re-read value test gave to mock           | Assert derived/transformed result       |

**Consequence:** `.toHaveBeenCalled*()` heavily discouraged. If used, add comment explaining why.

### Time Handling

- **No fixed waits** (`waitForTimeout`, polling to prove nothing happens)
- Wait for condition: `expect.poll()` or web-first assertions (Playwright)
- Tests must run in parallel — no shared state, no file-order dependency
- CI does not retry — flaky test = bug to fix

---

## Current → Target Migration

### Current State (87 files, 1588 tests, ~73s)

| Layer                | Files | Tests | Issues                                                         |
| -------------------- | ----- | ----- | -------------------------------------------------------------- |
| Frontend Unit        | 21    | ~400  | Tests API clients (fetch mocks), duplicates integration        |
| Frontend Integration | 4     | 16    | Refactored: one test per user flow, no duplicates              |
| Backend Unit         | 6     | ~100  | Good — keep                                                    |
| Backend Integration  | 16    | 71    | Refactored: grouped cases, one login per role, ~8s in parallel |
| Backend E2E          | 18    | ~800  | Good — keep as primary                                         |

### Target State (~45 files, ~800 tests, ~25-30s)

| Layer                | Files | Action                                                                            |
| -------------------- | ----- | --------------------------------------------------------------------------------- |
| Backend Unit         | ~10   | **Keep + expand** (missingHikeRules, findBestAllocation, validator, emailService) |
| Backend Integration  | 16    | **Keep** (one per user story, real server process; supertest not needed)          |
| Backend E2E          | ~15   | **Keep + prune** (remove validation tests, keep happy path + 2 failures)          |
| Frontend Unit        | 0     | **Delete all** (no component unit tests)                                          |
| Frontend Integration | 4     | **Keep** (real `App`, fake network)                                               |
| Frontend E2E         | ~5    | **Add** (Playwright, critical stories only)                                       |

---

## Immediate Actions

### Phase 1: Delete Redundant Tests (1 hour)

```bash
# Frontend unit tests that only test fetch wrappers
rm tests/frontend/unit/*/api/*.test.jsx  # or delete describe('xxx_api') blocks in each file
```

Backend integration tests are **kept**: they are the main level of the trophy.

### Phase 2: Integration Tests — done

`tests/backend/integration/` (16 files, 71 tests) and `tests/frontend/integration/` (4 files, 16 tests) are refactored as described above. Supertest is not used: the real server process per file is fast enough in parallel; its only extra value would be measured coverage.

### Phase 3: Add E2E (Playwright) (3-4 hours)

```bash
npm install -D @playwright/test
npx playwright install
```

Create critical story specs in `tests/e2e/`.

### Phase 4: Configure Parallelism

Integration files already run in parallel without config changes:

```bash
npx vitest run tests/backend/integration --fileParallelism
```

`fileParallelism: false` stays in `backend/vitest.config.js` until the backend e2e files stop sharing port 3002.

---

## File Structure After Migration

```
tests/
├── backend/
│   ├── unit/
│   │   ├── missingHikeRules.test.js       # dueAlertNumber, getTimeScale, etc.
│   │   ├── findBestAllocation.test.js     # table allocation algorithm
│   │   ├── validator.test.js              # validation helpers
│   │   ├── emailService.test.js           # email building (transport mocked)
│   │   └── computeDueAlerts.test.js       # pure function from missingHikeJob
│   └── integration/                       # one file per user story, own port and database
│       ├── authentication.test.js
│       ├── availability.test.js
│       ├── cancelReservation.test.js
│       ├── confirmSafeArrival.test.js
│       ├── createHike.test.js
│       ├── defineSlot.test.js
│       ├── identifyOverdueHikers.test.js
│       ├── monitorOccupancy.test.js
│       ├── passwordReset.test.js
│       ├── repeatWeeklySchedule.test.js
│       ├── reservation.test.js
│       ├── reservationChanges.test.js
│       ├── slotMenu.test.js
│       ├── viewActiveHikes.test.js
│       ├── viewMealDetails.test.js
│       └── wardenEmergencyDetails.test.js
├── frontend/
│   └── integration/                       # real App, fake fetch
│       ├── authentication.test.jsx
│       ├── availability.test.jsx
│       ├── defineSlot.test.jsx
│       └── reservation.test.jsx
└── e2e/
    ├── reservation-happy-path.spec.js
    ├── reservation-slot-full.spec.js
    ├── reservation-too-late.spec.js
    ├── employee-books-for-hiker.spec.js
    ├── hike-registration.spec.js
    └── helpers/
        ├── api.js                         # API helpers for test setup
        └── days.js                        # day offsets per spec
```
