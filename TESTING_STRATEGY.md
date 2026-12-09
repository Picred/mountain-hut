# Testing Strategy — Mountain Hut

*Adapted from external template to match current project architecture*

---

## Shape: The Testing Trophy

Most effort goes into **integration tests**. They run the real backend (Express + SQLite) so they catch what users actually hit.

| Level | Amount | Question it answers |
|-------|--------|---------------------|
| **E2E** | few (~15 files) | Can a user complete the story in the browser? |
| **Integration** | most (~25 files) | Does the API do what the story says, with the real database? |
| **Unit** | some (~10 files) | Is the business rule right? |

---

## Levels — What Is Tested Where

| Level | What Is Tested | Project Mapping |
|-------|---------------|-----------------|
| **Unit** | Pure business logic & shared utilities | `backend/utils/missingHikeRules.js`, `backend/models/dao/reservationDAO.js` (`findBestAllocation`), `backend/services/missingHikeJob.js` (pure functions), `backend/utils/validator.js`, `backend/services/emailService.js` |
| **Integration** | API routes through HTTP layer | `backend/api/*.js` — tested with `supertest` against real SQLite |
| **E2E** | Full user stories in browser | Playwright/Cypress — critical happy paths + main failures |

### What Is NOT Tested In Isolation

| Layer | Reason |
|-------|--------|
| DAOs (`backend/models/dao/*.js`) | Covered by integration tests; SQL is an implementation detail |
| DTOs / API request/response shapes | Covered by integration tests; `zod`/`validator` tested there |
| Frontend components (unit) | No `*.test.jsx` for components — tested via E2E |
| Frontend API clients (`frontend/src/api/*.js`) | Thin `fetch` wrappers — contract tested in integration/E2E |
| Database helpers (`backend/utils/dbHelpers.js`) | Trivial wrappers — covered by integration |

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

**Location:** `tests/backend/integration/` — one file per feature: `<feature>.integration.test.js`

**Scope:** Full HTTP request → Express router → middleware → DAO → SQLite → response

**Features to cover (matching current `backend/api/`):**
| Feature | File | Routes |
|---------|------|--------|
| Authentication | `authentication.integration.test.js` | `/api/sessions`, `/api/users`, `/api/users/password` |
| Slots / Availability | `slots.integration.test.js` | `/api/slots`, `/api/slots/:id/availability` |
| Reservations | `reservations.integration.test.js` | `/api/reservations` (POST, PATCH, DELETE) |
| Hikes | `hikes.integration.test.js` | `/api/hikes` |
| Hiker Reservations | `hiker-reservations.integration.test.js` | `/api/hiker-reservations` |
| Capacity | `capacity.integration.test.js` | `/api/capacity` |
| Meals | `meals.integration.test.js` | `/api/meals` |
| Employees | `employees.integration.test.js` | `/api/employees` (if exists) |

**Each integration test file MUST:**

1. **Cover every acceptance criterion** of its feature with at least one test
2. **Access control:** Test every endpoint with every role:
   - Visitor (no auth)
   - Hiker (logged in)
   - Employee (logged in, role=employee)
   - Warden (logged in, role=warden)
3. **Validation:** One test per validation rule per field:
   - Required field → test missing
   - Range (e.g., partySize 1–20) → test 0, test 21
   - Format (email) → test invalid format
   - **Skip** `zod`/`validator` internals (wrong type, unknown field stripped)
4. **Check results through the API** — follow-up `GET` after `POST`/`PATCH`
   - Read database **only** for effects no endpoint exposes:
     - Password hashes
     - "Nothing was saved after refused request" (verify rollback)
   - Write to database directly **only** for setup impossible via API:
     - Slot without tables
     - Past-date booking for time-window tests
5. **External collaborators (email):** Mock `services/emailService.js`
   - Use shared fake: `vi.mock("../../services/emailService", () => import("../fake-email-service"))`
   - Assert on `fakeEmailService.inbox`
   - Prove "nothing sent" by triggering a later email that MUST be sent and verifying it's the only one

**Isolation:**
- `resetTestDatabase()` in `beforeEach` — fixed seed in `tests/fixtures/seed.sql`
- Login each role once in `beforeAll` (sessions survive reset)
- Time: `vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime` → restore in `afterEach`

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

| ❌ Don't | ✅ Do |
|----------|-------|
| Assert SQL text | Assert HTTP response / DB state via API |
| Assert private helper calls | Assert return value / thrown error |
| Assert mock call count/args | Assert outcome |
| Test `zod`, `express`, `luxon`, `sqlite3` | Test YOUR business rules |
| Re-read value test gave to mock | Assert derived/transformed result |

**Consequence:** `.toHaveBeenCalled*()` heavily discouraged. If used, add comment explaining why.

### Time Handling

- **No fixed waits** (`waitForTimeout`, polling to prove nothing happens)
- Wait for condition: `expect.poll()` or web-first assertions (Playwright)
- Tests must run in parallel — no shared state, no file-order dependency
- CI does not retry — flaky test = bug to fix

---

## Current → Target Migration

### Current State (87 files, 1588 tests, ~73s)

| Layer | Files | Tests | Issues |
|-------|-------|-------|--------|
| Frontend Unit | 21 | ~400 | Tests API clients (fetch mocks), duplicates integration |
| Frontend Integration | 4 | ~30 | Overlaps with E2E |
| Backend Unit | 6 | ~100 | Good — keep |
| Backend Integration | 7 | ~200 | Duplicates E2E |
| Backend E2E | 18 | ~800 | Good — keep as primary |

### Target State (~45 files, ~800 tests, ~25-30s)

| Layer | Files | Action |
|-------|-------|--------|
| Backend Unit | ~10 | **Keep + expand** (missingHikeRules, findBestAllocation, validator, emailService) |
| Backend Integration | ~18 | **Create** (one per API route file, with supertest) |
| Backend E2E | ~15 | **Keep + prune** (remove validation tests, keep happy path + 2 failures) |
| Frontend Unit | 0 | **Delete all** (no component unit tests) |
| Frontend Integration | 0 | **Delete all** |
| Frontend E2E | ~5 | **Add** (Playwright, critical stories only) |

---

## Immediate Actions

### Phase 1: Delete Redundant Tests (1 hour)
```bash
# Frontend unit tests that only test fetch wrappers
rm tests/frontend/unit/*/api/*.test.jsx  # or delete describe('xxx_api') blocks in each file

# Backend integration tests (duplicated by e2e)
rm tests/backend/integration/*.test.js
```

### Phase 2: Create Integration Tests (4-6 hours)
Create `tests/backend/integration/` with one file per route module, using supertest + real SQLite + `resetTestDatabase()`.

### Phase 3: Add E2E (Playwright) (3-4 hours)
```bash
npm install -D @playwright/test
npx playwright install
```
Create critical story specs in `tests/e2e/`.

### Phase 4: Configure Parallelism
```javascript
// backend/vitest.config.js
test: {
  fileParallelism: true,  // e2e files each spin own DB + server
  // ...
}
```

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
│   ├── integration/
│   │   ├── authentication.integration.test.js
│   │   ├── slots.integration.test.js
│   │   ├── reservations.integration.test.js
│   │   ├── hikes.integration.test.js
│   │   ├── hiker-reservations.integration.test.js
│   │   ├── capacity.integration.test.js
│   │   ├── meals.integration.test.js
│   │   └── fake-email-service.js          # shared mock for emailService
│   └── fixtures/
│       └── seed.sql                       # fixed test data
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
