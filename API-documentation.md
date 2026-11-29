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

### POST `/api/sessions`
Logs a user into the site (the role depends from the type of account)
- Request body:
```json
{
   "email": "mario@example.com",
  "password": "password123"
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
`401 Unauthenticated` - "Invalid credentialsd"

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
  - `availableSeats` (total seats from assigned tables minus seats allocated to confirmed reservations)
  - `bookingAllowed`
  - `restrictionReason`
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
  - `hasTables`
  - `totalSeats`
  - `tables` (an array of `tableId`, `code`, `seats`)

```json
[
  {
    "slotId": 1,
    "startAt": "2026-11-02T11:00:00.000Z",
    "endAt": "2026-11-02T12:00:00.000Z",
    "menu": "**Lunch menu**\n- Polenta\n- Apple strudel",
    "hasTables": true,
    "totalSeats": 8,
    "tables": [
      { "tableId": 1, "code": "T1", "seats": 4 },
      { "tableId": 2, "code": "T2", "seats": 4 }
    ]
  },
  {
    "slotId": 2,
    "startAt": "2026-11-02T12:00:00.000Z",
    "endAt": "2026-11-02T13:00:00.000Z",
    "menu": null,
    "hasTables": false,
    "totalSeats": 0,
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

Checks whether a party fits in the slot (free seats and table layout, at least 2 hours before it starts) and how it would be split over the tables.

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

If the party does not fit, `available` is `false` and `tableAllocation` is empty.

- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT` (invalid `slotId` or `partySize`)
  - `404 Not Found` — `SLOT_NOT_FOUND`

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
  "hasTables": false,
  "totalSeats": 0,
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


## Reservations

### GET `/api/reservations`

Retrieves all the reservations of the authenticated user, to choose the one to change.

- **Authentication:** required.
- **Response:** `200 OK` — an array ordered from the latest time slot, empty if the user has no reservations. It contains all the reservations, also the cancelled ones (they have no tables): use `status` to choose which ones to show. Each element contains:
  - `reservationId`
  - `slotId`
  - `startAt` and `endAt` of the slot (ISO 8601, UTC)
  - `partySize`
  - `status` (`confirmed`, `waiting` or `cancelled`)
  - `createdAt` (when the reservation was made)
  - `requirements` (an array of `id`, `peopleCount`, `description`, `isAllergy`). The `id` is used to update or remove the requirement
  - `tableAllocation` (an array of `tableId`, `tableCode`, `allocatedSeats`)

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
    "tableAllocation": [
      { "tableId": 2, "tableCode": "T2", "allocatedSeats": 4 }
    ]
  }
]
```

- **Errors:**
  - `401 Unauthorized` — `UNAUTHORIZED`

### POST `/api/reservations`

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
  - `409 Conflict` — `ALREADY_BOOKED`

### PATCH `/api/reservations/:reservationId`

Modifies an existing reservation owned by the authenticated user. Changing the slot or party size recalculates the table allocation atomically. If the new party does not fit, nothing is changed and the reservation keeps its slot, its party size and its tables. Changes are admitted until 48 hours before the start of the booked slot, otherwise `EDIT_WINDOW_EXPIRED`.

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
  - `409 Conflict` — `RESERVATION_NOT_EDITABLE`
  - `409 Conflict` — `EDIT_WINDOW_EXPIRED`
  - `409 Conflict` — `BOOKING_TOO_LATE`
  - `409 Conflict` — `NO_AVAILABILITY`
  - `409 Conflict` — `ALREADY_BOOKED`

## Tables

### GET `/api/tables`

Retrieves the catalog of table types.

- **Authentication:** required (role `employee`).
- **Response:** `200 OK` — an array of tables ordered by code and seats, containing:
  - `tableId`
  - `code`
  - `seats`
- **Errors:**
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN`

### POST `/api/tables`

Adds a new table type to the catalog.

- **Authentication:** required (role `employee`).
- **Request body:** `code` is a non-empty string of at most 20 characters, `seats` an integer between 1 and 100.

```json
{
  "code": "T1",
  "seats": 6
}
```

- **Response:** `201 Created`

```json
{
  "tableId": 8,
  "code": "T1",
  "seats": 6
}
```

- **Errors:**
  - `400 Bad Request` — `INVALID_INPUT`
  - `401 Unauthorized` — `UNAUTHORIZED`
  - `403 Forbidden` — `FORBIDDEN`
  - `409 Conflict` — `TABLE_ALREADY_EXISTS` (same code and seats already in the catalog)




The menu of a slot is a free text with basic Markdown formatting, stored as it is and rendered by the frontend:
- `**bold**` and `*italic*`
- item lists with `- item`, sub-items indented by two spaces (`  - sub-item`)

The menu is returned in `GET /api/slots/capacity`, it is `null` if not defined. `POST /api/slots/copy-week` copies the menus too when `copyMenu` is `true` (default).


## Hikes

##### GET `/api/hikes/active`

Retrieves all hikers currently registered as being on a hike, including overdue hikes, ordered by expected arrival time ascending. Completed (`returned`) and `cancelled` hikes are excluded.

- **Authentication:** required (role `employee`).
- **Response:** `200 OK` — an array of active hikes ordered by `expectedArrival` ascending (empty if none), each containing:
  - `hikeId`
  - `destination`
  - `route`
  - `passages` (array of intermediate passage point names in route order, empty if none)
  - `scheduledDeparture` (ISO 8601, UTC)
  - `expectedArrival` (ISO 8601, UTC)
  - `partySize`
  - `members` (array of the other people of the party given by the hiker, at most `partySize - 1`, each `{ name, phone }` with `phone` `null` if not given; empty if none was given)
  - `status` (`scheduled`)
  - `createdAt` (ISO 8601, UTC)
  - `isOverdue` (boolean, `true` if `expectedArrival` is in the past)
  - `hiker` (an object containing `userId`, `name`, `email`, `phone`, `notes`, `emergencyContact`; `notes` and `emergencyContact` are `null` if not defined)

```json
[
  {
    "hikeId": 4,
    "destination": "Viso Mozzo",
    "route": "Ridge route, return through the Vallanta valley",
    "passages": [
      "Vallanta pass"
    ],
    "scheduledDeparture": "2026-11-18T08:00:00.000Z",
    "expectedArrival": "2026-11-18T15:00:00.000Z",
    "partySize": 1,
    "members": [],
    "status": "scheduled",
    "createdAt": "2026-11-18T07:45:00.000Z",
    "isOverdue": true,
    "hiker": {
      "userId": 5,
      "name": "Edward Coles",
      "email": "edward@mountainhut.test",
      "phone": "+393451234567",
      "notes": null,
      "emergencyContact": null
    }
  },
]
```
* **Errors:**
* `401 Unauthorized` — `UNAUTHORIZED`
* `401 Forbidden` — `FORBIDDEN` (the authenticated user is not an employee)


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


##### POST `/api/hikes`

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
  "passages": [
    "Pian del Re",
    "Colle delle Traversette",
    "Rifugio Quintino Sella"
  ],
  "members": [
    { "name": "Marco Rossi", "phone": "+393331111111" },
    { "name": "Giulia Bianchi" }
  ]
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
  "passages": [
    "Pian del Re",
    "Colle delle Traversette",
    "Rifugio Quintino Sella"
  ],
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
  - `400 Bad Request` - `DEPARTURE_IN_THE_PAST` (scheduled departure is in the past).
  - `401 Unauthorized` - `UNAUTHORIZED`.
  - `403 Forbidden` - `FORBIDDEN` (the authenticated user is not a hiker).
  - `409 Conflict` - `HIKE_TIME_CONFLICT` (the hiker already has a `scheduled` hike overlapping the requested time interval).
