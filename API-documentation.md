# mountain-hut APIs

## Authentication - Sessions

### GET `/api/sessions/current`

Gets the info of the user currently logged

- Request body: empty
- Response: `200 OK`
  Response body:

```json
{
  "user_id": 6,
  "name": "Mario Rossi",
  "email": "mario@example.com",
  "phone": "3331234567",
  "role": "hiker",
  "emergency_contact": "3332221110",
  "notes": "Mountain guide"
}
```

**ERRORS**
`401 Unauthenticated` - "UNAUTHORIZEDd"

### POST `/api/sessions`

Logs a user into the site (the role depends from the type of account)

- Request body:

```json
{
  "emaild": "mario@example.comd",
  "passwordd": "password123d"
}
```

- Response: `201 Created`
- Response body content: a json with user’s information

```json
{
  "user_idd": 6,
  "named": "Mario Rossid",
  "emaild": "mario@example.comd",
  "phoned": "3331234567d",
  "emergency_contact": "3332221110",
  "notes": "Mountain guide"
}
```

**ERRORS**
`401 Unauthenticated` - "Invalid credentialsd"

### DELETE `/api/sessions/current`

Deletes the active session

- Request body: empty
- Response: `204 No content`
- Response body: empty

- **ERRORS**
  `401 Unauthenticated` - "UNAUTHORIZEDd"

## Authentication - Users

### POST `/api/users`

Creates the account of a hiker, given his personal information ("emergency_contact" and "notes" are optional fields)
Request body:

```json
{
  "name": "Mario Rossi",
  "email": "mario@example.com",
  "phone": "3331234567",
  "password": "password123",
  "emergency_contact": "3332221110",
  "notes": "Mountain guide"
}
```

- Response: `201 Created`
- Response body content: a json with user’s information

```json
{
  "user_id": 6,
  "name": "Mario Rossi",
  "email": "mario@example.com",
  "phone": "3331234567",
  "emergency_contact": "3332221110",
  "notes": "Mountain guide"
}
```

**ERRORS**
`400 Bad request` - "All mandatory fields (name, email, phone, password) are required" / "The password must contain at least 6 characters."
`409 Conflict` - "Email already in used"

### POST `/api/users/password-reset`

Starts the password recovery: sends an email with a link to choose a new password.

- **Authentication:** not required (public)
- **Request body:** `email` is a non-empty string (leading and trailing spaces are removed).

```json
{
  "email": "mario@example.com"
}
```

- **Response:** `204 No Content`, with an empty body.
  If the email belongs to a hiker, an email is sent with the link `<FRONTEND_URL>/reset-password?token=<token>`.
- The link is valid for 24 hours and can be used only once.
- Only the SHA-256 hash of the token is saved: the token itself is only in the email.
- The current password keeps working until the link is used.
- If the email is not registered, nothing is sent. The answer is the same in both cases, so it does not tell whether the email is registered.
- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT` (missing, not a string, or empty `email`)

### POST `/api/users/password-reset/confirm`

Sets the new password using the token of the recovery link (`/reset-password?token=...`).

- **Authentication:** not required (public)
- **Request body:** `token` is the non-empty token of the link, `newPassword` a string of at least 6 characters.

```json
{
  "token": "Zx3hK9...",
  "newPassword": "newPassword123"
}
```

- **Response:** `204 No Content`, with an empty body. The user is not logged in by this call: the hiker has to log in with the new password.
  The new password is saved and the token is invalidated, so the link works only once.
- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT` (missing, not a string, or empty `token`)
  - `400 Bad Request` — "The password must contain at least 6 characters."
  - `400 Bad Request` — `INVALID_OR_EXPIRED_TOKEN` (the token does not exist, has already been used, or has expired)

### PUT `/api/users/password`

Changes the password of the logged user. It is used to replace the temporary password received at the first access (`passwordToChange`), and it clears that flag.

- **Authentication:** required.
- **Request body:** `newPassword` is a string of at least 6 characters.

```json
{
  "newPassword": "newPassword123"
}
```

- **Response:** `200 OK` — the updated user, with `passwordToChange` set to `false`. The session is renewed with the updated user.

```json
{
  "user_id": 6,
  "name": "Mario Rossi",
  "email": "mario@example.com",
  "phone": "3331234567",
  "role": "hiker",
  "passwordToChange": false
}
```

- **Errors:**
  - `400 Bad Request` — "The password must contain at least 6 characters." (missing, not a string, or too short)
  - `401 Unauthorized` — `UNAUTHORIZED` (no active session, or the user no longer exists)

## Slots

### GET `/api/slots?date=YYYY-MM-DD`

Retrieves the booking slots for the specified date including just the slots with at least one table.

- **Query parameter:** `date` (required, format: `YYYY-MM-DD`).
- **Response:** `200 OK` — an array of slots containing:
  - `slotId`
  - `startTime`
  - `endTime`
  - `availableSeats` (total seats from assigned tables minus seats allocated to confirmed reservations and pending waiting list offers)
  - `bookingAllowed` (`false` if the slot is closed or too close to its start)
  - `restrictionReason` (`null` if booking is allowed, otherwise `Slot closed`, `Less than 2 hours` or, for an employee, `Already started`)
- **Errors:**
  - `400 Bad Request` — `INVALID_DATE` (missing or invalid date).

### GET `/api/slots/capacity?from=YYYY-MM-DD&to=YYYY-MM-DD`

Retrieves all the slots ordered by start time.

- **Authentication:** required (role `employee`).
- **Query parameters:** `from` and `to` (both optional and included, format: `YYYY-MM-DD`). They are compared with the slot start date in the mountain hut's local time. For a single day use the same value for both.
- **Response:** `200 OK` — an array of slots containing:
  - `slotId`
  - `startAt`
  - `endAt`
  - `menu` (text, `null` if not defined, see MH-10)
  - `isOpen` (boolean, `false` if the slot has been closed)
  - `hasTables`
  - `totalSeats`
  - `bookedSeats` (seats allocated to confirmed reservations)
  - `temporarilyReservedSeats` (seats temporarily allocated to pending waiting list offers)
  - `remainingSeats` (`totalSeats - bookedSeats - temporarilyReservedSeats`)
  - `occupancyPercentage` (percentage of seats allocated to confirmed reservations, rounded to the nearest integer)
  - `tables` (an array of tables, each containing `tableId`, `code`, `seats`, `bookedSeats`, `temporarilyReservedSeats`, `remainingSeats` and `occupancyPercentage`)

Only confirmed reservations contribute to the occupancy percentage. Pending waiting list offers reduce the available capacity but are not counted as confirmed occupancy.

```json
[
  {
    "slotId": 1,
    "startAt": "2026-11-02T11:00:00.000Z",
    "endAt": "2026-11-02T12:00:00.000Z",
    "menu": "**Lunch menu**\n- Polenta\n- Apple strudel",
    "isOpen": true,
    "hasTables": true,
    "totalSeats": 8,
    "bookedSeats": 3,
    "temporarilyReservedSeats": 2,
    "remainingSeats": 3,
    "occupancyPercentage": 38,
    "tables": [
      {
        "tableId": 1,
        "code": "T1",
        "seats": 4,
        "bookedSeats": 3,
        "temporarilyReservedSeats": 0,
        "remainingSeats": 1,
        "occupancyPercentage": 75
      },
      {
        "tableId": 2,
        "code": "T2",
        "seats": 4,
        "bookedSeats": 0,
        "temporarilyReservedSeats": 2,
        "remainingSeats": 2,
        "occupancyPercentage": 0
      }
    ]
  },
  {
    "slotId": 2,
    "startAt": "2026-11-02T12:00:00.000Z",
    "endAt": "2026-11-02T13:00:00.000Z",
    "menu": null,
    "isOpen": true,
    "hasTables": false,
    "totalSeats": 0,
    "bookedSeats": 0,
    "temporarilyReservedSeats": 0,
    "remainingSeats": 0,
    "occupancyPercentage": 0,
    "tables": []
  }
]
```

- **Errors:**
  - `400 Bad Request` — `INVALID_DATE`
  - `400 Bad Request` — `INVALID_DATE_RANGE` (`from` after `to`)
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN`

### GET `/api/slots/:slotId/availability?partySize=N`

Checks whether a party fits in an open slot (free seats and table layout, at least 2 hours before it starts for hikers, or until it starts for employees) and how it would be split over the tables.

- **Authentication:** not required (public).
- **Path parameter:** `slotId` (positive integer), from `GET /api/slots?date=YYYY-MM-DD`.
- **Query parameter:** `partySize` (required, positive integer).
- **Response:** `200 OK`

```json
{
  "slotId": 6,
  "partySize": 6,
  "available": true,
  "tableAllocation": [
    { "tableId": 4, "tableCode": "T4", "allocatedSeats": 2 },
    { "tableId": 5, "tableCode": "T5", "allocatedSeats": 2 },
    { "tableId": 6, "tableCode": "T6", "allocatedSeats": 2 }
  ]
}
```

If the party does not fit, the slot is closed or the booking deadline has passed, `available` is `false` and `tableAllocation` is empty.

- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT` (invalid `slotId` or `partySize`)
  - `404 Not Found` — `SLOT_NOT_FOUND`

### GET `/api/slots/meals?date=YYYY-MM-DD`

Retrieves the meal times and menus of the specified date, only for the slots with at least one table, ordered by start time.

- **Authentication:** not required (public).
- **Query parameter:** `date` (required, format: `YYYY-MM-DD`).
- **Response:** `200 OK` — an array of meals containing:
  - `slotId`
  - `date` (`YYYY-MM-DD`)
  - `startAt`, `endAt` (ISO 8601, UTC)
  - `startTime`, `endTime` (`HH:mm`, timezone of the server)
  - `menu` (text with basic Markdown formatting, `null` if not defined, see MH-10)

```json
[
  {
    "slotId": 1,
    "date": "2026-12-15",
    "startAt": "2026-12-15T11:00:00.000Z",
    "endAt": "2026-12-15T13:00:00.000Z",
    "startTime": "12:00",
    "endTime": "14:00",
    "menu": "**Lunch menu**\n- Polenta\n- Apple strudel"
  }
]
```

- **Errors:**
  - `400 Bad Request` — `INVALID_DATE` (missing or invalid date)

### GET `/api/slots/:slotId/menu`

Retrieves the meal time and menu of a single slot, also if it has no tables.

- **Authentication:** not required (public).
- **Path parameter:** `slotId` (positive integer).
- **Response:** `200 OK` — a single meal, with the same fields of `GET /api/slots/meals`.
- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT` (invalid `slotId`)
  - `404 Not Found` — `SLOT_NOT_FOUND`

### GET `/api/slots/:slotId/floor`

Retrieves, in a single call, everything needed to draw the floor map of a slot: confirmed reservations, pending waiting list offers, and their table allocations.

- **Authentication:** required (role `employee`)
- **Path parameter:** `slotId`
- **Response:** `200 OK` — an object containing:
  - `slot` (`slotId`, `startAt`, `endAt`, `menu`, `isOpen` — boolean, `false` if the slot has been closed)
  - `tables` (all the tables of the slot, ordered by `tableId`), each with:
    - `tableId`, `code`, `seats`
    - `bookedSeats` (seats allocated to confirmed reservations)
    - `temporarilyReservedSeats` (seats temporarily allocated to pending waiting list offers)
    - `remainingSeats` (`seats - bookedSeats - temporarilyReservedSeats`)
    - `overbooked` (always `false`)
    - `guests` (the reservations allocated to the table: `reservationId`, `displayName`, `allocatedSeats`, `status`, `hasRequirements`, `hasAllergy`)
  - `reservations` (the `confirmed`, `waiting` and `offered` reservations of the slot, ordered by `reservationId`; the cancelled ones are not included), each with:
    - `reservationId`
    - `displayName` (the name of the hiker, or the name of the guest if the hiker is not registered)
    - `phone` (`null` if not available)
    - `isGuest` (boolean, `true` for a hiker not registered)
    - `partySize`
    - `status` (`confirmed`, `waiting` or `offered`)
    - `editable` (boolean, `true` only for `confirmed` reservations)
    - `hasRequirements`, `hasAllergy`
    - `requirements` (an array of `id`, `peopleCount`, `description`, `isAllergy`)
    - `allocation` (the tables allocated to the party: `tableId`, `tableCode`, `seats`; empty for waiting reservations)

Pending offers must be visually distinguished from confirmed reservations. Their seats are temporarily reserved and cannot be assigned to other reservations. Waiting and offered reservations cannot be edited by the employee.

Closed slots can still be retrieved, but their reservations have been cancelled and their table allocations released. The frontend uses `isOpen` to prevent further seating and reservation changes.

```json
{
  "slot": {
    "slotId": 2,
    "startAt": "2026-11-29T12:00:00.000Z",
    "endAt": "2026-11-29T13:00:00.000Z",
    "menu": null,
    "isOpen": true
  },
  "tables": [
    {
      "tableId": 1,
      "code": "T1",
      "seats": 4,
      "bookedSeats": 2,
      "temporarilyReservedSeats": 2,
      "remainingSeats": 0,
      "overbooked": false,
      "guests": [
        {
          "reservationId": 4,
          "displayName": "Edward Coles",
          "allocatedSeats": 2,
          "status": "confirmed",
          "hasRequirements": false,
          "hasAllergy": false
        },
        {
          "reservationId": 9,
          "displayName": "Mario Rossi",
          "allocatedSeats": 2,
          "status": "offered",
          "hasRequirements": false,
          "hasAllergy": false
        }
      ]
    }
  ],
  "reservations": [
    {
      "reservationId": 4,
      "displayName": "Edward Coles",
      "phone": "+393451234567",
      "isGuest": false,
      "partySize": 2,
      "status": "confirmed",
      "editable": true,
      "hasRequirements": false,
      "hasAllergy": false,
      "requirements": [],
      "allocation": [{ "tableId": 1, "tableCode": "T1", "seats": 2 }]
    },
    {
      "reservationId": 9,
      "displayName": "Mario Rossi",
      "phone": "3331234567",
      "isGuest": false,
      "partySize": 2,
      "status": "offered",
      "editable": false,
      "hasRequirements": false,
      "hasAllergy": false,
      "requirements": [],
      "allocation": [{ "tableId": 1, "tableCode": "T1", "seats": 2 }]
    }
  ]
}
```

- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT` (invalid `slotId`)
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN`
  - `404 Not Found` — `SLOT_NOT_FOUND`

### GET `/api/slots/meals?date=YYYY-MM-DD`

Retrieves meal times and menus for open slots with at least one assigned table on the selected date. Closed slots are excluded.

- **Authentication:** not required (public).
- **Query parameter:** `date` (required, format: `YYYY-MM-DD`).
- **Response:** `200 OK` — an array of meals containing:
  - `slotId`
  - `date`
  - `startAt`
  - `endAt`
  - `startTime`
  - `endTime`
  - `menu` (text, `null` if not defined)
- **Errors:**
  - `400 Bad Request` — `INVALID_DATE`

### GET `/api/slots/:slotId/menu`

Retrieves meal times and menu for a specific open slot.

- **Authentication:** not required (public).
- **Path parameter:** `slotId` (positive integer).
- **Response:** `200 OK` — an object with the same fields as an element of `GET /api/slots/meals`.
- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT`
  - `404 Not Found` — `SLOT_NOT_FOUND` (the slot does not exist or is closed)

### GET `/api/slots/menus`

Retrieves the menus already defined (distinct texts), to reuse and change them in another slot.

- **Authentication:** required (role `employee`).
- **Response:** `200 OK` — an array (at most 50) ordered from the most recently used menu, containing:
  - `menu`
  - `lastUsedAt` (start of the latest slot with this menu, ISO 8601, UTC)

```json
[
  {
    "menu": "**Dinner menu**\n- Main course\n  - *Braised beef* with polenta",
    "lastUsedAt": "2026-11-04T18:00:00.000Z"
  }
]
```

- **Errors:**
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN`

### POST `/api/slots`

Creates a slot without tables.

- **Authentication:** required (role `employee`).
- **Request body:** `startAt` and `endAt` are ISO 8601 date-times with timezone, they are saved in UTC.

```json
{
  "startAt": "2026-11-02T12:00:00Z",
  "endAt": "2026-11-02T13:00:00Z"
}
```

- **Response:** `201 Created`

```json
{
  "slotId": 2,
  "startAt": "2026-11-02T12:00:00.000Z",
  "endAt": "2026-11-02T13:00:00.000Z",
  "menu": null,
  "isOpen": true,
  "hasTables": false,
  "totalSeats": 0,
  "bookedSeats": 0,
  "temporarilyReservedSeats": 0,
  "remainingSeats": 0,
  "occupancyPercentage": 0,
  "tables": []
}
```

- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT`
  - `400 Bad Request` — `INVALID_TIME_RANGE` (`endAt` not after `startAt`)
  - `400 Bad Request` — `SLOT_IN_THE_PAST`
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN`
  - `409 Conflict` — `SLOT_OVERLAP`

### PATCH `/api/slots/:slotId`

Modifies the time and/or table configuration of an existing meal slot.

- Authentication: required.
- Roles: employee or warden.
- Path parameters:
  - `slotId`: positive integer identifying the slot.
- Request body:
  - `startAt` (optional): new start timestamp in ISO 8601 format.
  - `endAt` (optional): new end timestamp in ISO 8601 format.
  - `tableIds` (optional): array of table IDs representing the complete
    new table configuration.

At least one field must be provided. Omitted fields remain unchanged.

Example:

```json
{
  "startAt": "2026-12-20T12:30:00.000Z",
  "endAt": "2026-12-20T13:30:00.000Z",
  "tableIds": [1, 2, 4]
}
```

If the slot time changes, registered hikers with confirmed reservations
or pending offers receive an email containing the updated time.
For pending offers, the email also includes the applicable acceptance
deadline. No additional confirmation is required for confirmed bookings.

Waiting list requests without a pending offer do not receive a
slot time change email.

Responses:

- `200 OK`: updated slot, using the same response structure as
  `GET /api/slots/capacity`.
- `400 Bad Request`:
  - `INVALID_INPUT`
  - `INVALID_TIME_RANGE`
  - `SLOT_NOT_SAME_DAY`
  - `SLOT_DATE_CHANGE_NOT_ALLOWED`
  - `SLOT_IN_THE_PAST`
  - `DUPLICATE_TABLE_CODE`
- `401 Unauthorized`: `UNAUTHORIZED`
- `403 Forbidden`: `FORBIDDEN`
- `404 Not Found`:
  - `SLOT_NOT_FOUND`
  - `TABLE_NOT_FOUND`
- `409 Conflict`:
  - `SLOT_CLOSED`
  - `SLOT_ALREADY_STARTED`
  - `SLOT_OVERLAP`
  - `INSUFFICIENT_CAPACITY`
  - `ALLOCATION_MISMATCH`

### POST `/api/slots/:id/tables`

Adds tables of the catalog to a slot.

- **Authentication:** required (role `employee`).
- **Request body:**

```json
{
  "tableIds": [1, 2, 3]
}
```

- **Response:** `201 Created` — the slot with all its tables
- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT` (invalid slot id, or `tableIds` is not a non-empty array of positive integers)
  - `400 Bad Request` — `DUPLICATE_TABLE_CODE` (two selected tables have the same code)
  - `400 Bad Request` — `SLOT_NOT_SAME_DAY` (slot starts and ends in two different days)
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN`
  - `404 Not Found` — `SLOT_NOT_FOUND`
  - `404 Not Found` — `TABLE_NOT_FOUND`
  - `409 Conflict` — `SLOT_HAS_RESERVATIONS`
  - `409 Conflict` — `TABLE_CODE_ALREADY_IN_SLOT` (the slot already has a table with the same code, or the same table)

### POST `/api/slots/:id/copy-tables`

Copies the tables of another slot into this slot.

- **Authentication:** required (role `employee`).
- **Request body:**

```json
{
  "fromSlotId": 1
}
```

- **Response:** `201 Created` — the destination slot with all its tables
- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT`
  - `400 Bad Request` — `SAME_SLOT`
  - `400 Bad Request` — `NO_TABLES_TO_COPY` (the source slot has no tables)
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN`
  - `404 Not Found` — `SLOT_NOT_FOUND` (destination)
  - `404 Not Found` — `SOURCE_SLOT_NOT_FOUND`
  - `409 Conflict` — `SLOT_HAS_RESERVATIONS`
  - `409 Conflict` — `TABLE_CODE_ALREADY_IN_SLOT`

### PUT `/api/slots/:slotId/menu`

Sets (or replaces) the menu of a slot that has not started yet. Changing a reused menu only affects this slot.

- **Authentication:** required (role `employee`).
- **Request body:** `menu` is a non-empty text of at most 2000 characters (leading and trailing spaces are removed).

```json
{
  "menu": "**Lunch menu**\n- First course\n  - *Polenta concia*\n- Apple strudel"
}
```

- **Response:** `200 OK`

```json
{
  "slotId": 1,
  "menu": "**Lunch menu**\n- First course\n  - *Polenta concia*\n- Apple strudel"
}
```

- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT`
  - `400 Bad Request` — `SLOT_IN_THE_PAST` (the slot has already started)
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN`
  - `404 Not Found` — `SLOT_NOT_FOUND`
  - `409 Conflict` — `SLOT_CLOSED`

### DELETE `/api/slots/:slotId/menu`

Removes the menu of a slot that has not started yet.

- **Authentication:** required (role `employee`).
- **Response:** `204 No Content`
- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT`
  - `400 Bad Request` — `SLOT_IN_THE_PAST`
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN`
  - `404 Not Found` — `SLOT_NOT_FOUND`
  - `409 Conflict` — `SLOT_CLOSED`

### PUT `/api/slots/:slotId/close`

Closes a slot (e.g. water or electricity limitations at the hut) and cancels all its active reservations (`confirmed`, `waiting` and `offered`).

The slot is not deleted: it stays in the database with `is_open = 0`. All active reservations are updated to status `cancelled`, their table allocations are released and pending waiting list offers are removed. Reservation history and requirements are preserved. Already cancelled reservations remain unchanged.

All operations are performed in a single transaction.

After the transaction commits, a cancellation email is sent to each registered hiker whose reservation was previously `confirmed`, informing them that the meal slot has been closed due to service unavailability.

No email is sent for temporary guests, waiting list reservations, pending offers or already cancelled reservations. Email failures are logged and do not affect the slot closure.

A closed slot cannot be booked, joined through the waiting list, or chosen as the target slot of a reservation change. Its menu cannot be changed (`SLOT_CLOSED`).

No new waiting list offers are generated for closed slots. Closed slots are excluded from the public Meals page.

- **Authentication:** required (role `warden`)
- **Path parameter:** `slotId`
- **Request body:** none
- **Response:** `204 No Content`
- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT` (invalid `slotId`)
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN`
  - `404 Not Found` — `SLOT_NOT_FOUND`
  - `409 Conflict` — `SLOT_ALREADY_CLOSED`

### GET /api/slots/:slodId/affected-reservations

Returns which reservations will be affected if the slot is closed. This is used by wardens to see the impact before proceeding with closure. Returns a list of reservation IDs and details that will be cancelled when the slot is closed.

- **Authentication:** required (role `warden`)
- **Path parameter:** `slotId`
- **Request body:** none
- **Response:** `200 OK`

```json
{
  "slotId": 12,
  "affectedReservations": [
    {
      "reservationId": 41,
      "slotId": 12,
      "userId": 3,
      "partySize": 2,
      "status": "confirmed",
      "createdAt": "2026-12-10T08:15:00.000Z"
    },
    {
      "reservationId": 45,
      "slotId": 12,
      "userId": null,
      "partySize": 4,
      "status": "waiting",
      "createdAt": "2026-12-11T17:40:12.000Z"
    }
  ],
  "count": 2,
  "message": "These are the reservations that will be affected if the slot is closed."
}
```

- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT` (invalid `slotId`)
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` - `FORBIDDEN`

## Reservations

### Reservation statuses

A reservation can have one of the following statuses:

- `confirmed`: the reservation is confirmed and its seats are allocated.
- `waiting`: the hiker has joined the waiting list. No seats are allocated.
- `offered`: seats have become available and are temporarily allocated to the reservation while the hiker's acceptance is pending.
- `cancelled`: the reservation has been cancelled and no seats are allocated.

Both confirmed reservations and pending waiting list offers reduce seat availability. Only confirmed reservations contribute to the occupancy percentage.

Waiting list reservations and pending offers cannot be modified through the reservation update endpoint. They can be withdrawn by the hiker.

When processing the waiting list, the system selects the largest compatible party first. For parties of the same size, older requests have priority. Multiple offers can be pending simultaneously if enough seats are available.

An offer is valid for at most 6 hours and cannot remain valid beyond the beginning of the slot.

#### Offers: notifications, acceptance and expiry

- When an offer is created, an email is sent to the hiker after the transaction commits, with the slot, the party size, the temporarily reserved tables and the deadline (`expiresAt`). The time of the email is saved in `waiting_list_offers.email_sent_at`: an email that could not be sent is retried at the next run of the background job.
- The hiker accepts the offer with `POST /api/reservations/:reservationId/accept-offer` (the seats are already allocated: the reservation becomes `confirmed`), or withdraws it with `DELETE /api/reservations/:reservationId`.
- A background job runs every minute (more often with `WAITING_LIST_TIME_SCALE > 1`) and, in a single transaction:
  1. cancels all the `waiting` and `offered` reservations of the slots already started, releasing the offered seats. No email is sent and no new offer is created;
  2. cancels the expired offers (status `cancelled`, seats released);
  3. processes the waiting list of every future open slot with `waiting` reservations, so the released seats are offered to the next parties. This also covers seats freed by operations that do not process the waiting list themselves. Closed slots are excluded from waiting list processing.
     After the commit it sends the emails of the new offers. If the server was down, the first run handles everything that expired in the meantime.

### GET `/api/reservations`

Retrieves all the reservations of the authenticated user, to choose the one to change.

- **Authentication:** required.
- **Response:** `200 OK` — an array ordered from the latest time slot, empty if the user has no reservations. It contains all the reservations, also the cancelled ones (they have no tables): use `status` to choose which ones to show. Each element contains:
  - `reservationId`
  - `slotId`
  - `startAt` and `endAt` of the slot (ISO 8601, UTC)
  - `partySize`
  - `status` (`confirmed`, `waiting`, `offered` or `cancelled`)
  - `createdAt` (when the reservation was made)
  - `requirements` (an array of `id`, `peopleCount`, `description`, `isAllergy`). The `id` is used to update or remove the requirement
  - `tableAllocation` (an array of `tableId`, `tableCode`, `allocatedSeats`; empty for waiting and cancelled reservations, temporarily reserved for offered reservations)
  - `offer` (only for `offered` reservations, otherwise `null`): `offeredAt` and `expiresAt` (ISO 8601, UTC), the deadline to accept the offer

```json
[
  {
    "reservationId": 9,
    "slotId": 1,
    "startAt": "2026-11-04T11:00:00.000Z",
    "endAt": "2026-11-04T12:00:00.000Z",
    "partySize": 4,
    "status": "confirmed",
    "createdAt": "2026-11-03T10:15:00.000Z",
    "requirements": [
      { "id": 12, "peopleCount": 1, "description": "1 vegan, peanut allergy", "isAllergy": true },
      { "id": 13, "peopleCount": 2, "description": "2 vegetarians", "isAllergy": false }
    ],
    "tableAllocation": [{ "tableId": 2, "tableCode": "T2", "allocatedSeats": 4 }],
    "offer": null
  },
  {
    "reservationId": 12,
    "slotId": 3,
    "startAt": "2026-11-04T17:30:00.000Z",
    "endAt": "2026-11-04T19:00:00.000Z",
    "partySize": 2,
    "status": "offered",
    "createdAt": "2026-11-02T09:00:00.000Z",
    "requirements": [],
    "tableAllocation": [{ "tableId": 4, "tableCode": "T4", "allocatedSeats": 2 }],
    "offer": {
      "offeredAt": "2026-11-03T08:00:00.000Z",
      "expiresAt": "2026-11-03T14:00:00.000Z"
    }
  }
]
```

- **Errors:**
  - `401 Unauthorized` — `UNAUTHORIZED`

### GET `/api/reservations/:reservationId`

Retrieves the full detail of a reservation (also of a guest, or a cancelled one).

- **Authentication:** required (role `employee`)
- **Path parameter:** `reservationId`
- **Response:** `200 OK` — an object containing:
  - `reservationId`, `slotId`
  - `startAt` and `endAt` of the slot (ISO 8601, UTC)
  - `partySize`
  - `status` (`confirmed`, `waiting`, `offered` or `cancelled`)
  - `createdAt`
  - `createdBy` (`userId`, `name`: who made the reservation, the hiker or an employee)
  - `hiker` (`userId`, `isGuest`, `name`, `email`, `phone`, `notes`, `emergencyContact`). For a guest `userId` is `null`, `isGuest` is `true`, and `email`, `notes` and `emergencyContact` are `null`
  - `requirements` (an array of `id`, `peopleCount`, `description`, `isAllergy`)
  - `tableAllocation` (an array of `tableId`, `tableCode`, `allocatedSeats`; empty for waiting and cancelled reservations, temporarily reserved for offered reservations)

```json
{
  "reservationId": 4,
  "slotId": 2,
  "startAt": "2026-11-29T12:00:00.000Z",
  "endAt": "2026-11-29T13:00:00.000Z",
  "partySize": 8,
  "status": "confirmed",
  "createdAt": "2026-11-28T06:00:00.000Z",
  "createdBy": { "userId": 5, "name": "Edward Coles" },
  "hiker": {
    "userId": 5,
    "isGuest": false,
    "name": "Edward Coles",
    "email": "edward@mountainhut.test",
    "phone": "+393451234567",
    "notes": null,
    "emergencyContact": null
  },
  "requirements": [
    { "id": 3, "peopleCount": 1, "description": "lactose free", "isAllergy": false }
  ],
  "tableAllocation": [
    { "tableId": 1, "tableCode": "T1", "allocatedSeats": 4 },
    { "tableId": 2, "tableCode": "T2", "allocatedSeats": 4 }
  ]
}
```

- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT`
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN`
  - `404 Not Found` — `RESERVATION_NOT_FOUND`

### POST `/api/reservations` (hiker)

Creates a confirmed reservation for the authenticated user.

- **Authentication:** required.

- **Request body:**

`requirements` is optional. If provided, each entry must include a positive integer `peopleCount`, a non-empty `description`, and a boolean `isAllergy`. The sum of all `peopleCount` values must not exceed `partySize`.

```json
{
  "slotId": 1,
  "partySize": 3,
  "requirements": [
    {
      "peopleCount": 1,
      "description": "peanut allergy",
      "isAllergy": true
    },
    {
      "peopleCount": 2,
      "description": "vegetarian",
      "isAllergy": false
    }
  ]
}
```

- **Response:** `201 Created`

When `requirements` is included in the request, it is included in the response:

```json
{
  "reservationId": 9,
  "slotId": 1,
  "partySize": 3,
  "status": "confirmed",
  "requirements": [
    {
      "peopleCount": 1,
      "description": "peanut allergy",
      "isAllergy": true
    },
    {
      "peopleCount": 2,
      "description": "vegetarian",
      "isAllergy": false
    }
  ],
  "tableAllocation": [
    {
      "tableId": 2,
      "tableCode": "B1",
      "allocatedSeats": 3
    }
  ]
}
```

If `requirements` is omitted, the response does not include that field.

- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT`
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `404 Not Found` — `SLOT_NOT_FOUND`
  - `409 Conflict` — `BOOKING_TOO_LATE`
  - `409 Conflict` — `NO_AVAILABILITY`
  - `409 Conflict` — `ALREADY_BOOKED` (the registered hiker already has a `confirmed`, `waiting` or `offered` reservation for the slot)
  - `409 Conflict` — `SLOT_CLOSED`

### POST `/api/reservations/waiting-list`

Creates a waiting list reservation for the authenticated hiker when the selected slot cannot accommodate the requested party.

The reservation is saved with status `waiting`, without allocating any seats. The party size may exceed the current total capacity of the slot, since the capacity may be increased later.

- **Authentication:** required (role `hiker`).
- **Request body:** `slotId` and `partySize` must be positive integers. The slot must start in at least 2 hours.

`requirements` is optional and follows the same validation rules as `POST /api/reservations`.

```json
{
  "slotId": 1,
  "partySize": 8,
  "requirements": [
    {
      "peopleCount": 1,
      "description": "vegetarian",
      "isAllergy": false
    }
  ]
}
```

- **Response:** `201 Created`

```json
{
  "reservationId": 9,
  "slotId": 1,
  "partySize": 8,
  "status": "waiting",
  "requirements": [
    {
      "peopleCount": 1,
      "description": "vegetarian",
      "isAllergy": false
    }
  ],
  "tableAllocation": []
}
```

If `requirements` is omitted, the response does not include that field.

No seats are allocated when joining the waiting list.

- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT`
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN` (the authenticated user is not a hiker)
  - `404 Not Found` — `SLOT_NOT_FOUND`
  - `409 Conflict` — `BOOKING_TOO_LATE` (the slot starts in less than 2 hours)
  - `409 Conflict` — `ALREADY_BOOKED` (the hiker already has a confirmed, waiting or offered reservation for the slot)
  - `409 Conflict` — `SEATS_AVAILABLE` (the requested party can be accommodated through a regular reservation)
  - `409 Conflict` — `SLOT_CLOSED`

### POST `/api/reservations/:reservationId/accept-offer`

Accepts a pending waiting list offer. The seats are already temporarily allocated to the reservation, so the allocation is not recalculated: the status changes from `offered` to `confirmed`.

- **Authentication:** required (role `hiker`, owner of the reservation).
- **Path parameter:** `reservationId` (positive integer).
- **Request body:** empty.
- **Response:** `200 OK` — the confirmed reservation:

```json
{
  "reservationId": 12,
  "slotId": 3,
  "partySize": 2,
  "status": "confirmed",
  "requirements": [{ "id": 7, "peopleCount": 1, "description": "vegetarian", "isAllergy": false }],
  "tableAllocation": [{ "tableId": 4, "tableCode": "T4", "allocatedSeats": 2 }]
}
```

A booking confirmation email is sent to the hiker.

- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT`
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN` (the user is not a hiker, or the reservation is not theirs)
  - `404 Not Found` — `RESERVATION_NOT_FOUND`
  - `409 Conflict` — `OFFER_NOT_PENDING` (the reservation is not `offered`: still waiting, already confirmed or cancelled)
  - `409 Conflict` — `OFFER_EXPIRED` (the deadline has passed or the slot has started; the reservation is cancelled by the background job)

### POST `/api/reservations` (employee)

The same endpoint described above for the hiker, with a different behavior when the authenticated user is an employee: the employee books on behalf of a hiker.

- **Authentication:** required (role `employee`).
- **Differences from the hiker:**
  - the field `hiker` is required and says who the reservation is for (the employee cannot book for themselves);
  - the employee can book until the slot starts, the hiker until 2 hours before;
  - the reservation is saved with the employee as `created_by`.
- **Request body:** `slotId`, `partySize` and `requirements` follow the same rules of the hiker. `hiker` is an object in one of these three forms:
  - **registered hiker:** `userId` (positive integer, the user must have the role `hiker`)
  - **new hiker:** `name`, `email`, `phone` (non-empty strings) and optional `emergency_contact` and `notes` (strings). The hiker is registered in the same transaction of the reservation, with a random password that must be changed at the first login. If the reservation fails, the account is not created.
  - **guest (temporary hiker):** `name` (non-empty string) and optional `phone` (string). The guest has no account and cannot log in.
    The form is chosen by the fields: `userId` first, then `email`, otherwise the guest.
    Registered hiker:

```json
{
  "slotId": 1,
  "partySize": 3,
  "requirements": [{ "peopleCount": 1, "description": "peanut allergy", "isAllergy": true }],
  "hiker": { "userId": 3 }
}
```

New hiker:

```json
{
  "slotId": 1,
  "partySize": 2,
  "hiker": {
    "name": "Mario Rossi",
    "email": "mario@example.com",
    "phone": "3331234567",
    "emergency_contact": "Luisa Rossi (wife), +39 333 7654321",
    "notes": "Registered mountain guide"
  }
}
```

Guest:

```json
{
  "slotId": 1,
  "partySize": 2,
  "hiker": { "name": "Mark Rossi", "phone": "0123456789" }
}
```

- **Response:** `201 Created` — the reservation, as for the hiker, plus:
  - `hiker` (`userId`, `name`, `email`, `phone`). For a guest `userId` and `email` are `null`, and `phone` is `null` if not given
  - `temporaryPassword` (only when a new hiker is registered). It is shown only in this response: the employee has to give it to the hiker, who is forced to change it at the first access (see `PUT /api/users/password`)

```json
{
  "reservationId": 10,
  "slotId": 1,
  "partySize": 2,
  "status": "confirmed",
  "hiker": {
    "userId": 9,
    "name": "Mario Rossi",
    "email": "mario@example.com",
    "phone": "3331234567"
  },
  "tableAllocation": [{ "tableId": 4, "tableCode": "T4", "allocatedSeats": 2 }],
  "temporaryPassword": "q3F8xT1pZ0aB"
}
```

A confirmation email is sent to the registered hiker (also to a new one, but the email does not contain the temporary password). Guests have no email: nothing is sent.

- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT` (`hiker` missing or not an object, invalid `userId`, missing `name`, `email` or `phone` for a new hiker, missing `name` for a guest, plus the errors of the hiker)
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `404 Not Found` — `SLOT_NOT_FOUND`
  - `404 Not Found` — `HIKER_NOT_FOUND` (`userId` does not exist or is not a hiker)
  - `409 Conflict` — `BOOKING_TOO_LATE` (the slot has already started)
  - `409 Conflict` — `NO_AVAILABILITY`
  - `409 Conflict` — `ALREADY_BOOKED` (the registered hiker already has a `confirmed`, `waiting` or `offered` reservation for the slot)
  - `409 Conflict` — `EMAIL_ALREADY_USED` (new hiker with an email already registered)
  - `409 Conflict` — `SLOT_CLOSED`

### PATCH `/api/reservations/:reservationId` (hiker)

Modifies an existing confirmed reservation owned by the authenticated user. Changing the slot or party size recalculates the table allocation atomically. If the new party does not fit, nothing is changed and the reservation keeps its slot, its party size and its tables. Changes are admitted until 48 hours before the start of the booked slot, otherwise `EDIT_WINDOW_EXPIRED`.

Waiting list reservations and pending offers cannot be modified.

If the modification releases seats by reducing the party size or moving the reservation to another slot, the waiting list of the original slot is automatically processed within the same transaction.

- **Authentication:** required.
- **Path parameter:** `reservationId` (positive integer).
- **Request body:** at least one field must be provided. The `requirements` object and each of its operations (`add`, `update`, `remove`) are optional. After the change the party size cannot be reduced under the number of people with requirements unless the requirements are reduced in the same request.

```json
{
  "slotId": 7,
  "partySize": 3,
  "requirements": {
    "add": [
      {
        "peopleCount": 1,
        "description": "nut allergy",
        "isAllergy": true
      }
    ],
    "update": [
      {
        "id": 12,
        "peopleCount": 2,
        "description": "vegetarian",
        "isAllergy": false
      }
    ],
    "remove": [13]
  }
}
```

- **Response:** `200 OK` — containing the complete updated reservation:

```json
{
  "reservationId": 9,
  "slotId": 7,
  "partySize": 3,
  "status": "confirmed",
  "requirements": [
    {
      "id": 12,
      "peopleCount": 2,
      "description": "vegetarian",
      "isAllergy": false
    }
  ],
  "tableAllocation": [
    {
      "tableId": 1,
      "tableCode": "T1",
      "allocatedSeats": 3
    }
  ]
}
```

- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT`
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN`
  - `404 Not Found` — `RESERVATION_NOT_FOUND`
  - `404 Not Found` — `SLOT_NOT_FOUND`
  - `404 Not Found` — `REQUIREMENT_NOT_FOUND`
  - `409 Conflict` — `RESERVATION_NOT_EDITABLE` (the reservation is not `confirmed`)
  - `409 Conflict` — `EDIT_WINDOW_EXPIRED`
  - `409 Conflict` — `BOOKING_TOO_LATE`
  - `409 Conflict` — `NO_AVAILABILITY`
  - `409 Conflict` — `ALREADY_BOOKED` (the hiker already has a confirmed, waiting or offered reservation in the target slot)
  - `409 Conflict` — `SLOT_CLOSED` (the target slot is closed)

### PATCH `/api/reservations/:reservationId` (employee)

The same endpoint described above for the hiker, with a different behavior when the authenticated user is an employee. The employee can modify any `confirmed` reservation (also of a guest), until the slot starts (no late changes), to manage last minute issues: change the slot, add or remove people, change dietary requirements or allergies.

If the modification releases seats by reducing the party size or moving the reservation to another slot, the waiting list of the original slot is automatically processed within the same transaction.

People cannot be moved to other tables by hand: any change of `slotId` or `partySize` is treated as a new booking, so the seats are released and the whole party is seated again with the usual algorithm, possibly at other tables. Seats temporarily reserved for pending waiting list offers cannot be used.

- **Authentication:** required (role `employee`).
- **Differences from the hiker:**
  - no ownership check and no 48 hours limit;
  - `slotId` can be changed without the 48 hours limit;
  - the response is the full detail of the reservation (same as `GET /api/reservations/:reservationId`) plus `overbookedTables`.
- **Request body:** at least one of `slotId`, `partySize`, `requirements`.
  - `slotId` (positive integer): moves the reservation to another slot that has not started yet (the registered hiker must not already have a `confirmed`, `waiting` or `offered` reservation in the target slot).
  - `partySize` (positive integer)
  - `requirements` (`add`, `update`, `remove`, same format and rules of the hiker). The people with requirements cannot exceed the new `partySize`.
- **Tables:**
  - `slotId` or `partySize` changed: the whole party is seated again automatically (`NO_AVAILABILITY` if it does not fit).
  - `slotId` and `partySize` unchanged: the tables do not change.
- **All the changes are atomic:** if something fails, nothing is changed.

```json
{
  "slotId": 2,
  "partySize": 9,
  "requirements": {
    "add": [{ "peopleCount": 1, "description": "celiac", "isAllergy": true }],
    "remove": [3]
  }
}
```

- **Response:** `200 OK` — the full detail of the reservation, plus `overbookedTables` (always empty, since overbooking is not allowed):

```json
{
  "reservationId": 4,
  "slotId": 2,
  "startAt": "2026-11-29T12:00:00.000Z",
  "endAt": "2026-11-29T13:00:00.000Z",
  "partySize": 9,
  "status": "confirmed",
  "createdAt": "2026-11-28T06:00:00.000Z",
  "createdBy": { "userId": 5, "name": "Edward Coles" },
  "hiker": {
    "userId": 5,
    "isGuest": false,
    "name": "Edward Coles",
    "email": "edward@mountainhut.test",
    "phone": "+393451234567",
    "notes": null,
    "emergencyContact": null
  },
  "requirements": [{ "id": 14, "peopleCount": 1, "description": "celiac", "isAllergy": true }],
  "tableAllocation": [
    { "tableId": 1, "tableCode": "T1", "allocatedSeats": 4 },
    { "tableId": 2, "tableCode": "T2", "allocatedSeats": 4 },
    { "tableId": 3, "tableCode": "T3", "allocatedSeats": 1 }
  ],
  "overbookedTables": []
}
```

An email with the updated details (including the tables) is sent to the registered hiker. Guests have no email: nothing is sent.

- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT` (no field, invalid values, requirements covering more people than the party)
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `404 Not Found` — `RESERVATION_NOT_FOUND`
  - `404 Not Found` — `SLOT_NOT_FOUND` (target slotId does not exist)
  - `404 Not Found` — `REQUIREMENT_NOT_FOUND`
  - `409 Conflict` — `RESERVATION_NOT_EDITABLE` (the reservation is not `confirmed`)
  - `409 Conflict` — `SLOT_ALREADY_STARTED` (the current slot of the reservation has already started)
  - `409 Conflict` — `BOOKING_TOO_LATE` (the target slotId has already started)
  - `409 Conflict` — `SLOT_CLOSED` (the target slotId is closed)
  - `409 Conflict` — `ALREADY_BOOKED` (the registered hiker already has a confirmed, waiting or offered reservation in the target slot)
  - `409 Conflict` — `NO_AVAILABILITY` (the party does not fit in the slot)
  - `409 Conflict` — `TABLE_OVERBOOKED` (the sum of confirmed and temporarily reserved seats would exceed the capacity of a table)

### DELETE `/api/reservations/:reservationId`

Cancels a confirmed reservation or withdraws a waiting list reservation or a pending offer. The reservation is kept in the database with status `cancelled` and any allocated seats are released.

Hikers can only cancel or withdraw their own reservations, while wardens can cancel any reservation (`confirmed`, `waiting` or `offered`). There are no time constraints: a reservation can be cancelled at any time, also after the beginning of the slot.

If a confirmed reservation or a pending offer is cancelled, the waiting list of the corresponding slot is automatically processed within the same transaction, and the emails of the new offers are sent after the commit.

When the slot starts, the `waiting` and `offered` reservations still pending are cancelled automatically by the background job, without any email.

When a hiker cancels, a cancellation email is sent only if the previous status of the reservation was `confirmed`. When a warden cancels, the hiker is always notified by email, whatever the previous status (`confirmed`, `waiting` or `offered`), with a text adapted to the case and the optional `reason`. Reservations without a registered hiker (guests entered by an employee) have no email address and no message is sent.

- **Authentication:** required (role `hiker` or `warden`).
- **Path parameter:** `reservationId` (positive integer).
- **Request body:** optional `reason` (string, used only when the authenticated user is a warden): it is shown in the cancellation email sent to the hiker. It has no length limit.
- **Response:** `200 OK`

```json
{
  "reservationId": 9,
  "status": "cancelled"
}
```

- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT`
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN` (a hiker cancelling a reservation that is not theirs, or an unauthorized role)
  - `404 Not Found` — `RESERVATION_NOT_FOUND`
  - `409 Conflict` — `RESERVATION_NOT_CANCELLABLE` (the reservation is already cancelled)

## Hikes

### GET `/api/hikes/active`

Retrieves all hikers currently registered as being on a hike (scheduled and already started), including overdue hikes, ordered by expected arrival time ascending. Completed (`returned`) and `cancelled` hikes are excluded.

For a warden, the hikes that are overdue also include the party, the emergency information of the hiker and the history of the alerts. The other hikes have the same fields for everybody. Note that `isOverdue` is `true` as soon as the expected return time has passed, while the emergency details are available from 2 hours later (with or without alerts).

- **Authentication:** required (role `employee` or `warden`).
- **Response:** `200 OK` — an array of active hikes ordered by `expectedArrival` ascending (empty if none), each containing:
  - `hikeId`
  - `destination`
  - `route`
  - `passages` (array of intermediate passage point names in route order, empty if none)
  - `scheduledDeparture` (ISO 8601, UTC)
  - `expectedArrival` (ISO 8601, UTC)
  - `partySize`
  - `status` (`scheduled`)
  - `createdAt` (ISO 8601, UTC)
  - `isOverdue` (boolean, `true` if `expectedArrival` is in the past)
  - `hasEmergencyDetails` (boolean, `true` only for a warden and for the hikes with the emergency details below)
  - `hiker` (an object containing `userId`, `name`, `phone`)

Employee (and warden, for a hike without emergency details):

```json
{
  "hikeId": 4,
  "destination": "Viso Mozzo",
  "route": "Ridge route, return through the Vallanta valley",
  "passages": ["Vallanta pass"],
  "scheduledDeparture": "2026-11-18T08:00:00.000Z",
  "expectedArrival": "2026-11-18T15:00:00.000Z",
  "partySize": 3,
  "status": "scheduled",
  "createdAt": "2026-11-18T07:45:00.000Z",
  "isOverdue": true,
  "hasEmergencyDetails": false,
  "hiker": { "userId": 5, "name": "Edward Coles", "phone": "+393451234567" }
}
```

For a **warden**, a hike with `hasEmergencyDetails` `true` has these additional fields:

- `members` (array of the other people of the party given by the hiker, at most `partySize - 1`, each `{ name, phone }` with `phone` `null` if not given; empty if none was given)
- `hiker` also contains `email`, `notes` and `emergencyContact` (`notes` and `emergencyContact` are `null` if not defined)
- `alertNumber` (number of the last alert, `0` if no alert has been created yet)
- `lastAlertAt` (ISO 8601, UTC, `null` if no alert)
- `totalAlerts` (the number of alerts that are sent before the alerts stop)
- `alerts` (history of the alerts, the first one first, empty if none): each `{ alertNumber, createdAt, emailSentAt }`, where `emailSentAt` is `null` until the email to the wardens has been sent

```json
{
  "hikeId": 4,
  "destination": "Viso Mozzo",
  "route": "Ridge route, return through the Vallanta valley",
  "passages": ["Vallanta pass"],
  "scheduledDeparture": "2026-11-18T08:00:00.000Z",
  "expectedArrival": "2026-11-18T15:00:00.000Z",
  "partySize": 3,
  "status": "scheduled",
  "createdAt": "2026-11-18T07:45:00.000Z",
  "isOverdue": true,
  "hasEmergencyDetails": true,
  "hiker": {
    "userId": 5,
    "name": "Edward Coles",
    "email": "edward@mountainhut.test",
    "phone": "+393451234567",
    "notes": null,
    "emergencyContact": null
  },
  "members": [
    { "name": "Matteo Ferri", "phone": "+393334444444" },
    { "name": "Chiara Longo", "phone": null }
  ],
  "alertNumber": 2,
  "lastAlertAt": "2026-11-18T18:00:00.000Z",
  "totalAlerts": 5,
  "alerts": [
    {
      "alertNumber": 1,
      "createdAt": "2026-11-18T17:00:00.000Z",
      "emailSentAt": "2026-11-18T17:00:01.000Z"
    },
    { "alertNumber": 2, "createdAt": "2026-11-18T18:00:00.000Z", "emailSentAt": null }
  ]
}
```

- **Errors:**
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN` (the authenticated user is neither an employee nor a warden)

### GET `/api/hikes/missing`

Lists the hikers considered missing: hikes still `scheduled` for which at least one alert has been raised. It feeds the pop-up shown to employees and wardens.
Hikers are considered missing after 2 hours has passed from the scheduled arrival time.
Every hour an alert and an email must be sent up until 6 hours after the scheduled arrival time. The alert is independent from the email. If the server goes down only the last alert is sent.
Everything is managed by a background job.

- **Authentication:** required, role `employee` (the warden can use it too).
- **Request body / query:** none.

- **Response:** `200 OK` — array of hikes ordered by expected return time (empty array if nobody is missing). Each element has the same fields as `GET /api/hikes/active`, plus:
  - `alertNumber`: number of the last alert raised for the hike (1 to `totalAlerts`)
  - `lastAlertAt`: ISO date of the last alert
  - `totalAlerts`: total number of alerts (5)

```json
[
  {
    "hikeId": 4,
    "destination": "Viso Mozzo",
    "route": "Ridge route, return through the Vallanta valley",
    "passages": ["Vallanta pass"],
    "scheduledDeparture": "2026-11-24T13:40:47.185Z",
    "expectedArrival": "2026-11-24T20:40:47.185Z",
    "partySize": 1,
    "members": [],
    "status": "scheduled",
    "createdAt": "2026-11-24T22:40:47.515Z",
    "isOverdue": true,
    "hiker": {
      "userId": 5,
      "name": "Edward Coles",
      "email": "edward@mountainhut.test",
      "phone": "+393451234567",
      "notes": null,
      "emergencyContact": null
    },
    "alertNumber": 1,
    "lastAlertAt": "2026-11-24T22:40:47.670Z",
    "totalAlerts": 5
  }
]
```

- **Errors:**
  - `401 Unauthorized` — not logged in
  - `403 Forbidden` — the user is not an employee or a warden

### GET `/api/hikes/returned`

Lists the hikers considered missing (at least one alert raised) who confirmed the safe arrival in the last 24 hours, the latest return first. It feeds the pop-up that tells employees and wardens that the emergency is solved. With `MISSING_HIKE_TIME_SCALE=60` the 24 hours last 24 minutes.

- **Authentication:** required, role `employee` (the warden can use it too).
- **Request body / query:** none.

- **Response:** `200 OK` — array of hikes (empty array if nobody returned). Each element has the same fields as `GET /api/hikes/active` (with `status` `returned`), plus:
  - `returnedAt`: ISO date of the safe arrival confirmation

- **Errors:**
  - `401 Unauthorized` — not logged in
  - `403 Forbidden` — the user is not an employee or a warden

### GET `/api/hikes/late`

Lists the hikes of the logged-in hiker whose expected return time has passed by more than 30 minutes and whose safe arrival has not been confirmed yet (status `scheduled`). It feeds the pop-up shown to the hiker: a hike leaves the list as soon as the hiker confirms the arrival (`PUT /api/hikes/:hikeId/confirm-arrival`).

Besides the pop-up, a background job (the same one of the missing hikers alerts) emails the hiker once per hike, when the hike becomes late. If the email cannot be sent it is tried again at the next check. With `MISSING_HIKE_TIME_SCALE=60` the 30 minutes last 30 seconds.

- **Authentication:** required, role `hiker`.
- **Request body / query:** none.

- **Response:** `200 OK` — array of hikes, the latest expected return first (empty array if the hiker is not late). Each element has the same fields as `GET /api/hikes`.

```json
[
  {
    "hikeId": 4,
    "destination": "Viso Mozzo",
    "route": "Ridge route, return through the Vallanta valley",
    "passages": ["Vallanta pass"],
    "scheduledDeparture": "2026-11-24T13:40:47.185Z",
    "expectedArrival": "2026-11-24T20:40:47.185Z",
    "partySize": 3,
    "members": [],
    "status": "scheduled",
    "createdAt": "2026-11-24T10:40:47.515Z"
  }
]
```

- **Errors:**
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN` (the user is not a hiker)

### GET `/api/hikes/overdue`

Lists the overdue hikes: as missing hikers in MH-24, those whose expected return time passed more than 2 hours ago and whose hiker has not confirmed the arrival (status `scheduled`), also those without any alert yet. The 2 hours are scaled by `MISSING_HIKE_TIME_SCALE`. It is the list from which the warden opens the details of a hike (`GET /api/hikes/:hikeId`).

- **Authentication:** required, role `warden` (the employee cannot use it).
- **Request body / query:** none.

- **Response:** `200 OK` — array of hikes ordered by expected return time (empty array if there are none). Each element is a summary, the details are in `GET /api/hikes/:hikeId`:
  - `hikeId`
  - `destination`
  - `scheduledDeparture` (ISO 8601, UTC)
  - `expectedArrival` (ISO 8601, UTC)
  - `partySize`
  - `hiker` (an object containing `userId`, `name`, `phone`)
  - `alertNumber`: number of the last alert raised for the hike (`0` if no alert has been raised yet)
  - `lastAlertAt`: ISO date of the last alert (`null` if none)
  - `totalAlerts`: total number of alerts (5)

```json
[
  {
    "hikeId": 4,
    "destination": "Viso Mozzo",
    "scheduledDeparture": "2026-11-24T13:40:47.185Z",
    "expectedArrival": "2026-11-24T20:40:47.185Z",
    "partySize": 1,
    "hiker": { "userId": 5, "name": "Edward Coles", "phone": "+393451234567" },
    "alertNumber": 0,
    "lastAlertAt": null,
    "totalAlerts": 5
  }
]
```

- **Errors:**
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN` (the user is not a warden)

### GET `/api/hikes/templates`

Retrieves the predefined hikes that a hiker, employee or warden can choose to fill in the destination, the route and the passage points of a new hike (see `POST /api/hikes`). The data are defined by the hut.

- **Authentication:** required (role `hiker`, `employee` or `warden`).
- **Response:** `200 OK` — an array ordered by `name` (case insensitive, empty if no hike is defined), each containing:
  - `templateId`
  - `name` (the label to show in the list, unique)
  - `destination`
  - `route`
  - `passages` (array of intermediate passage point names in route order, empty if none)

`destination`, `route` and `passages` have the same format as the fields with the same names in the body of `POST /api/hikes`, so they can be sent as they are, or after the user has changed them.

```json
[
  {
    "templateId": 1,
    "name": "Lake Chiaretto",
    "destination": "Lake Chiaretto",
    "route": "Via the Chiaretto lake, return by the same path",
    "passages": ["Viso Mozzo", "Chiaretto saddle"]
  },
  {
    "templateId": 2,
    "name": "Mount Viso - normal route",
    "destination": "Mount Viso",
    "route": "Normal route from the hut, descent by the south ridge",
    "passages": []
  }
]
```

- **Errors:**
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN` (the authenticated user is not a hiker, employee or warden)

### GET `/api/hikes/:hikeId`

Gives the warden all the information of an overdue hike (route, party, emergency information, alert history) to pass on to the rescue services.

- **Authentication:** required, role `warden`.
- **Path parameter:** `hikeId` (positive integer)
- **Response:** `200 OK` — the same fields as an element of `GET /api/hikes/active` (`route`, `passages`, `members`, `status`, `createdAt`, `isOverdue`, `hiker` with `email`, `notes` and `emergencyContact`), plus `alertNumber`, `lastAlertAt`, `totalAlerts` and:
  - `alerts`: history of the alerts raised for the hike, from the first to the last (empty if none), each with `alertNumber`, `createdAt` (ISO 8601, UTC) and `emailSentAt` (ISO 8601, UTC, `null` if the email to the warden has not been sent yet)

  The emergency information are `hiker.phone`, `hiker.emergencyContact`, `hiker.notes` and the `name` and `phone` of each of the `members`.

```json
{
  "hikeId": 4,
  "destination": "Viso Mozzo",
  "route": "Ridge route, return through the Vallanta valley",
  "passages": ["Vallanta pass"],
  "scheduledDeparture": "2026-11-24T13:40:47.185Z",
  "expectedArrival": "2026-11-24T20:40:47.185Z",
  "partySize": 3,
  "members": [
    { "name": "Luca Verdi", "phone": "+393332222222" },
    { "name": "Sara Neri", "phone": null }
  ],
  "status": "scheduled",
  "createdAt": "2026-11-24T22:40:47.515Z",
  "isOverdue": true,
  "hiker": {
    "userId": 5,
    "name": "Edward Coles",
    "email": "edward@mountainhut.test",
    "phone": "+393451234567",
    "notes": null,
    "emergencyContact": "Clara Coles (wife), +39 011 7654321"
  },
  "alertNumber": 2,
  "lastAlertAt": "2026-11-24T23:40:47.670Z",
  "totalAlerts": 5,
  "alerts": [
    {
      "alertNumber": 1,
      "createdAt": "2026-11-24T22:40:47.670Z",
      "emailSentAt": "2026-11-24T22:40:48.100Z"
    },
    { "alertNumber": 2, "createdAt": "2026-11-24T23:40:47.670Z", "emailSentAt": null }
  ]
}
```

- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT` (`hikeId` is not a positive integer)
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN` (the user is not a warden)
  - `404 Not Found` — `HIKE_NOT_FOUND`
  - `409 Conflict` — `HIKE_NOT_OVERDUE` (the expected return time passed less than 2 hours ago, or the hike is `returned` or `cancelled`)

### POST `/api/hikes` (hiker)

Registers a planned hike for the authenticated hiker.

- **Authentication:** required (role `hiker`).
- **Request body:** `scheduledDeparture` and `expectedArrival` must be valid ISO 8601 date-times with an explicit timezone. They are normalized to UTC. `partySize` is optional (default `1`, the hiker alone): if given, it must be a positive integer. `passages` is an optional array of non-empty strings, stored in the specified order (default `[]`). `members` lists the other people of the party (the authenticated hiker is the point of contact): it is optional (default `[]`) and can contain some or all of them, at most `partySize - 1` objects `{ name, phone }`, where `name` is a non-empty string and `phone` is optional (a non-empty string or `null`). The scheduled departure must be in the future, and the expected arrival must be after departure.

```json
{
  "destination": "Monte Viso",
  "route": "Pian del Re - Colle delle Traversette - Monte Viso",
  "scheduledDeparture": "2026-11-26T08:00:00Z",
  "expectedArrival": "2026-11-26T17:00:00Z",
  "partySize": 3,
  "passages": ["Pian del Re", "Colle delle Traversette", "Rifugio Quintino Sella"],
  "members": [{ "name": "Marco Rossi", "phone": "+393331111111" }, { "name": "Giulia Bianchi" }]
}
```

- **Response:** `201 Created` - the newly registered hike, with its generated ID, the authenticated hiker's ID, normalized dates, and initial status `scheduled`.

```json
{
  "hikeId": 7,
  "userId": 3,
  "destination": "Monte Viso",
  "route": "Pian del Re - Colle delle Traversette - Monte Viso",
  "scheduledDeparture": "2026-11-26T08:00:00.000Z",
  "expectedArrival": "2026-11-26T17:00:00.000Z",
  "partySize": 3,
  "passages": ["Pian del Re", "Colle delle Traversette", "Rifugio Quintino Sella"],
  "members": [
    { "name": "Marco Rossi", "phone": "+393331111111" },
    { "name": "Giulia Bianchi", "phone": null }
  ],
  "status": "scheduled"
}
```

- **Errors:**
  - `400 Bad Request` - `INVALID_INPUT` (missing or invalid fields, non-positive party size, invalid passages, or invalid members).
  - `400 Bad Request` - `PARTY_SIZE_MISMATCH` (more `members` than `partySize - 1`).
  - `400 Bad Request` - `INVALID_DATE` (invalid date-time format or value).
  - `400 Bad Request` - `INVALID_TIME_RANGE` (expected arrival is not after scheduled departure).
  - `400 Bad Request` - `DEPARTURE_IN_THE_PAST` (scheduled departure is not in the future).
  - `401 Unauthorized` - `UNAUTHORIZED`.
  - `403 Forbidden` - `FORBIDDEN` (the authenticated user is not a hiker, employee or warden).
  - `409 Conflict` - `HIKE_TIME_CONFLICT` (the hiker already has a `scheduled` hike overlapping the requested time interval).

### POST `/api/hikes` (employee)

The same endpoint described above for the hiker, with a different behavior when the authenticated user is an employee or a warden: the employee registers a planned hike on behalf of a hiker (MH-28).

- **Authentication:** required (role `employee` or `warden`).
- **Differences from the hiker:**
  - the field `hiker` is required and identifies the hiker for whom the hike is registered;
  - the hike can be registered for an existing hiker or a new regular hiker account;
  - temporary guests are not supported;
  - a confirmation email containing the registered hiking plan is sent to the hiker.
- **Request body:** `destination`, `route`, `scheduledDeparture`, `expectedArrival`, `partySize`, `passages` and `members` follow the same rules and defaults as for the hiker. The scheduled departure must be in the future.
- `hiker` is an object in one of these two forms:
  - **registered hiker:** `userId` (positive integer, the user must have the role `hiker`);
  - **new hiker:** `name`, `email`, `phone` (non-empty strings) and optional `emergency_contact` and `notes` (strings). The hiker is registered in the same transaction as the hike, with a random password that must be changed at the first login. If the hike registration fails, the account is not created.

The selected or newly registered hiker is the point of contact for the party. The `members` array contains the other people of the party.

Registered hiker:

```json
{
  "destination": "Monte Viso",
  "route": "Pian del Re - Colle delle Traversette - Monte Viso",
  "scheduledDeparture": "2027-01-10T08:00:00Z",
  "expectedArrival": "2027-01-10T17:00:00Z",
  "partySize": 3,
  "passages": ["Pian del Re", "Colle delle Traversette"],
  "members": [{ "name": "Marco Rossi", "phone": "+393331111111" }, { "name": "Giulia Bianchi" }],
  "hiker": { "userId": 3 }
}
```

New hiker:

```json
{
  "destination": "Lake Chiaretto",
  "route": "Via the Chiaretto lake, return by the same path",
  "scheduledDeparture": "2027-01-10T08:00:00Z",
  "expectedArrival": "2027-01-10T16:00:00Z",
  "partySize": 2,
  "passages": ["Viso Mozzo"],
  "members": [{ "name": "Anna Rossi" }],
  "hiker": {
    "name": "Mario Rossi",
    "email": "mario@example.com",
    "phone": "3331234567",
    "emergency_contact": "Luisa Rossi (wife), +39 333 7654321",
    "notes": "Registered mountain guide"
  }
}
```

- **Response:** `201 Created` — the newly registered hike, as for the hiker, plus:
  - `hiker` (`userId`, `name`, `email`, `phone`);
  - `temporaryPassword` (only when a new hiker is registered). It is shown only in this response: the employee has to give it to the hiker, who is forced to change it at the first access (see `PUT /api/users/password`).

```json
{
  "hikeId": 8,
  "userId": 9,
  "destination": "Lake Chiaretto",
  "route": "Via the Chiaretto lake, return by the same path",
  "scheduledDeparture": "2027-01-10T08:00:00.000Z",
  "expectedArrival": "2027-01-10T16:00:00.000Z",
  "partySize": 2,
  "passages": ["Viso Mozzo"],
  "members": [{ "name": "Anna Rossi", "phone": null }],
  "status": "scheduled",
  "hiker": {
    "userId": 9,
    "name": "Mario Rossi",
    "email": "mario@example.com",
    "phone": "3331234567"
  },
  "temporaryPassword": "q3F8xT1pZ0aB"
}
```

When registering a hike for an existing hiker, the response does not include `temporaryPassword`.

A confirmation email containing the hiking plan is sent to the hiker after the transaction commits, also when a new account is created. The email does not contain the temporary password. Email failures are logged and do not affect the hike registration.

The hike belongs to the selected or newly registered hiker and appears in their list of hikes (`GET /api/hikes`).

- **Errors:**
  - `400 Bad Request` - `INVALID_INPUT` (missing or invalid hike fields, missing or invalid `hiker` object, invalid `userId`, missing `name`, `email` or `phone` for a new hiker, or an attempt to register a hike for a temporary guest).
  - `400 Bad Request` - `PARTY_SIZE_MISMATCH` (more `members` than `partySize - 1`).
  - `400 Bad Request` - `INVALID_DATE` (invalid date-time format or value).
  - `400 Bad Request` - `INVALID_TIME_RANGE` (expected arrival is not after scheduled departure).
  - `400 Bad Request` - `DEPARTURE_IN_THE_PAST` (scheduled departure is not in the future).
  - `401 Unauthorized` - `UNAUTHORIZED`.
  - `403 Forbidden` - `FORBIDDEN` (the authenticated user has an unauthorized role).
  - `404 Not Found` - `HIKER_NOT_FOUND` (`userId` does not exist or is not a hiker).
  - `409 Conflict` - `EMAIL_ALREADY_USED` (new hiker with an email already registered).
  - `409 Conflict` - `HIKE_TIME_CONFLICT` (the hiker already has a `scheduled` hike overlapping the requested time interval).

### GET `/api/hikes`

Lists the hikes belonging to the authenticated hiker, including those registered on their behalf by an employee or a warden, ordered by `scheduledDeparture` ascending.

- **Authentication:** required (role `hiker`).
- **Response:** `200 OK` — an array of hikes (empty if none), each containing `hikeId`, `destination`, `route`, `passages`, `scheduledDeparture`, `expectedArrival`, `partySize`, `members`, `status` (`scheduled`, `returned` or `cancelled`) and `createdAt`, with the same format of `GET /api/hikes/active`.

```json
[
  {
    "hikeId": 7,
    "destination": "Monte Viso",
    "route": "Pian del Re - Colle delle Traversette - Monte Viso",
    "passages": ["Pian del Re", "Colle delle Traversette"],
    "scheduledDeparture": "2026-11-26T08:00:00.000Z",
    "expectedArrival": "2026-11-26T17:00:00.000Z",
    "partySize": 3,
    "members": [{ "name": "Marco Rossi", "phone": "+393331111111" }],
    "status": "scheduled",
    "createdAt": "2026-11-20T10:15:00.000Z"
  }
]
```

- **Errors:**
  - `401 Unauthorized` - `UNAUTHORIZED`.
  - `403 Forbidden` - `FORBIDDEN` (the authenticated user is not a hiker).

### PUT `/api/hikes/:hikeId/party`

Replaces the party of a hike of the authenticated hiker: the party size and the details of some or all of the other members. The party can be changed until the hike starts (MH-23); the route and the timing are not changed here.

- **Authentication:** required (role `hiker`).
- **Path parameter:** `hikeId` (positive integer).
- **Request body:** `partySize` and `members`, with the same rules and defaults of `POST /api/hikes` (`partySize` default `1`, `members` default `[]`, at most `partySize - 1` objects `{ name, phone }`). The members given replace the previous ones.

```json
{
  "partySize": 3,
  "members": [{ "name": "Marco Rossi", "phone": "+393331111111" }, { "name": "Giulia Bianchi" }]
}
```

- **Response:** `200 OK` — the updated hike, with the same fields as an element of `GET /api/hikes`.
- **Errors:**
  - `400 Bad Request` - `INVALID_INPUT` (invalid `hikeId`, party size or members).
  - `400 Bad Request` - `PARTY_SIZE_MISMATCH` (more `members` than `partySize - 1`).
  - `401 Unauthorized` - `UNAUTHORIZED`.
  - `403 Forbidden` - `FORBIDDEN` (the authenticated user is not a hiker).
  - `404 Not Found` - `HIKE_NOT_FOUND` (no hike with this id belongs to the hiker).
  - `409 Conflict` - `HIKE_ALREADY_STARTED` (the scheduled departure has passed).
  - `409 Conflict` - `HIKE_ALREADY_CONFIRMED` (the hike is already `returned` or `cancelled`).

### PATCH `/api/hikes/:hikeId`

Changes the route and the timing of a hike of the authenticated hiker: destination, route, passage points, scheduled departure and expected arrival. The hike can be changed until it is marked as completed (status `scheduled`); the party is changed with `PUT /api/hikes/:hikeId/party`.

- Only the fields given are changed; a missing or `null` field is left as it is. `passages`, if given, replaces all the previous passage points (`[]` removes them all).
- The scheduled departure can be changed only before the hike starts, and only to a future time. Sending the current departure of a hike already started is allowed.
- The expected arrival, if given, must be in the future and after the departure. The new time range must not overlap another `scheduled` hike of the hiker.

When the expected arrival changes, the late and missing notices restart from the new time: the hike leaves `GET /api/hikes/late` and `GET /api/hikes/missing` at once, its alerts are removed, and the late return email and the alerts are sent again if the hiker is late with respect to the new time. If the hiker was considered missing (at least one alert), a "hiker plans updated" email is sent to the wardens. A failed email is only logged and does not affect the change.

- **Authentication:** required (role `hiker`).
- **Path parameter:** `hikeId` (positive integer).
- **Request body:** at least one of `destination`, `route`, `passages`, `scheduledDeparture` and `expectedArrival`, with the same format as in `POST /api/hikes`.

```json
{
  "route": "Return through the Vallanta valley",
  "passages": ["Rifugio Vallanta"],
  "expectedArrival": "2026-12-20T17:30:00.000Z"
}
```

- **Response:** `200 OK` — the updated hike, with the same fields as an element of `GET /api/hikes`.
- **Errors:**
  - `400 Bad Request` - `INVALID_INPUT` (invalid `hikeId`, no field given, or a field with the wrong format).
  - `400 Bad Request` - `INVALID_DATE` (`scheduledDeparture` or `expectedArrival` is not a valid ISO 8601 date-time).
  - `400 Bad Request` - `INVALID_TIME_RANGE` (the expected arrival is not after the departure).
  - `400 Bad Request` - `ARRIVAL_IN_THE_PAST` (the expected arrival is not in the future).
  - `400 Bad Request` - `DEPARTURE_IN_THE_PAST` (the new departure is not in the future).
  - `401 Unauthorized` - `UNAUTHORIZED`.
  - `403 Forbidden` - `FORBIDDEN` (the authenticated user is not a hiker).
  - `404 Not Found` - `HIKE_NOT_FOUND` (no hike with this id belongs to the hiker).
  - `409 Conflict` - `HIKE_ALREADY_STARTED` (the departure is changed after the hike has started).
  - `409 Conflict` - `HIKE_ALREADY_CONFIRMED` (the hike is already `returned` or `cancelled`).
  - `409 Conflict` - `HIKE_TIME_CONFLICT` (the new time range overlaps another scheduled hike of the hiker).

### PUT `/api/hikes/:hikeId/confirm-arrival`

Declares a `scheduled` hike of the authenticated hiker as completed, so the hut knows that no follow-up action is required. If the hike has already started its status becomes `returned` (safe arrival); if it has not started yet it becomes `cancelled`. In both cases the hike is no longer monitored: only `scheduled` hikes appear in the active, late and missing hikes.

If the hiker was considered missing (at least one alert raised), a "hiker returned" email is sent to the wardens and the return appears in `GET /api/hikes/returned`, so the staff know that the emergency is solved. A failed email is only logged and does not affect the confirmation.

- **Authentication:** required (role `hiker`).
- **Path parameter:** `hikeId` (positive integer).
- **Request body:** none.
- **Response:** `200 OK`

```json
{
  "hikeId": 7,
  "userId": 3,
  "status": "returned"
}
```

- **Errors:**
  - `400 Bad Request` - `INVALID_INPUT` (invalid `hikeId`).
  - `401 Unauthorized` - `UNAUTHORIZED`.
  - `403 Forbidden` - `FORBIDDEN` (the authenticated user is not a hiker).
  - `404 Not Found` - `HIKE_NOT_FOUND` (no hike with this id belongs to the hiker).
  - `409 Conflict` - `HIKE_ALREADY_CONFIRMED` (the hike is already `returned` or `cancelled`).
