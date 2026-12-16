# mountain-hut

## Running with Docker

You can run the entire application using only **Docker** and **Docker Compose** by pulling the pre-built images from Docker Hub

### Prerequisites

- [Docker](https://docs.docker.com/get-docker/) (with Docker Compose v2+)

### Quick Start

**Clone the repository:**

```bash
git clone https://github.com/Picred/mountain-hut.git
cd mountain-hut
```

**Set the session secret** (required: without it the login does not work). Create a `.env` file in the project root containing `SESSION_SECRET=` followed by a long random string. For example:

- macOS / Linux:
  ```bash
  echo "SESSION_SECRET=$(openssl rand -hex 32)" > .env
  ```
- Windows (PowerShell):
  ```powershell
  Set-Content .env -Encoding ascii -Value "SESSION_SECRET=$([guid]::NewGuid().ToString('N'))$([guid]::NewGuid().ToString('N'))"
  ```

_(Optional)_ **Configure email delivery:** To enable real email sending via SMTP, copy the environment template and fill in your credentials:

```bash
cp backend/env.example backend/.env
```

_(If skipped, the application will still run normally and print outgoing emails to the backend container logs.)_

**Pull the images from Docker Hub and start the containers:**

```bash
docker compose pull
docker compose up -d
```

### Access the Application

Once the containers are running, open your browser at:

- **Frontend:** http://localhost:5173
- **Backend API:** http://localhost:3001

### Useful Commands

```bash
# View backend logs (e.g., to check simulated emails)
docker compose logs -f backend
```

```bash
# Reset the SQLite database to its initial seed state
docker compose exec backend npm run db:reset
```

```bash
# Stop the application
docker compose down
```

```bash
# Stop the application and remove the database volume (clean reset)
docker compose down -v
```

## License

This project is released under the **GNU Affero General Public License v3.0 (AGPL-3.0)**.
The full license text is available in the [LICENSE](./LICENSE) file.

### Why AGPL v3

We chose AGPL v3 because we want this software to stay open for good, even when it is used as an online service. The mountain is already hard enough, managing a hut should be simple and free. The AGPL ensures this software, and every improvement made to it, stays that way.

- **Strong copyleft**: anyone who modifies this code or includes it in another program and distributes it must release the entire derivative work under the same license, with the source code made available.
- **Protection for networked software**: the obligation also applies when the software is offered as a service without being distributed.
- **No proprietary lock-in**: nobody can take the project, improve it, and sell it as a closed product without sharing their changes.
- **Improvements flow back to the community**: enhancements made by third parties remain available to everyone, benefiting the project as a whole.
- **User freedoms guaranteed**: the freedom to use, study, modify, and redistribute the software.
- **Patent protection**: the license includes an express patent grant from contributors.

### What this means in practice

- You can use the app freely, including for commercial purposes.
- You can modify and redistribute it, as long as you keep the same license and provide the source code.
- If you offer a modified version as an online service, you must make the source code available to the users of that service.

## Architecture

- Architecture: client - server
- Backend: Node.js
- Frontend: React
- Database: relational (sqlite)
- Authentication: Passport
- Email: Nodemailer

### Database tables

- `users` contains user_id, name (text), email (text), phone (text), password_hash (text), salt (text), role (text), password_to_change (0/1), reset_token_hash (text), reset_token_expires_at (text), notes (text, nullable), emergency_contact (text, nullable)

- `slots` contains slot_id, start_at (text), end_at (text), menu (text, nullable), is_open (integer 0/1, default 1)
- `tables` contains table_id, table_code (text), seats (number)
- `slot_tables` contains slot_table_id, slot_id, table_id
- `reservations` contains reservation_id, slot_id, user_id, guest_name (text), guest_phone (text), created_by (user_id), party_size (number), status (text), created_at (text)
- `reservation_table` contains reservation_id, slot_table_id, allocated_seats (number)
- `reservation_requirements` contains id, reservation_id, people_count (number), description (text), is_allergy (boolean)
- `hikes` contains hike_id, user_id, destination (text), route (text), scheduled_departure (text), expected_arrival (text), party_size (number), status (text), created_at (text), late_email_sent_at (text, nullable): when the hiker was emailed for being late, returned_at (text, nullable): when the hiker confirmed the safe arrival
- `hike_passages` contains hike_id, position (number), name (text)
- `hike_alerts` containse hike_id, alert_number (number), created_at (text), email_sent_at (text)
- `hike_members` contains hike_id, position (number), name (text), phone (text, nullable): the other people of the party of a hike, some or all of them (at most party_size - 1), the hiker who registered the hike is the point of contact

Dates and times (`start_at`, `end_at`, `created_at`) are ISO 8601 strings in UTC.

## Email confirmation format

Recipient: the hiker who made the reservation (email of the user)

Subject: Mountain Hut - Booking confirmation #9

Content (plain text and HTML):

- booking reference: `#` followed by `reservation_id`
- date and time slot
- party size
- party requirements (allergies, diets): None if there are none
- name of the hiker who made the reservation

### Password recovery email format

Recipient: the hiker who asked for the recovery

Subject: Mountain Hut - Password recovery

Content (plain text and HTML):

- the link to choose a new password (`/reset-password?token=...`)
- the link is valid for 24 hours and can be used only once
- if the hiker did not make the request, the email can be ignored: the password does not change

After a successful `POST /api/reservations`, a confirmation email is sent to the hiker who made the reservation.
After a successful `PATCH /api/reservations/:reservationId`, a confirmation email is sent to the hiker who changed the reservation.
After a successful `DELETE /api/reservations/:reservationId`, a confirmation email is sent to the hiker who cancelled the reservation.
After a successful `PUT /api/users/password`, a recovery password email is sent to the hiker who requested the password recovery.
When the expected return time of a hike has passed by more than 30 minutes without the safe arrival confirmed, a late return email is sent once to the hiker who registered the hike (Subject: Mountain Hut - Late return from your hike to `destination`).
After a successful `PUT /api/hikes/:hikeId/confirm-arrival` of a hiker considered missing, a "hiker returned" email is sent to the wardens (Subject: [Mountain Hut] Hiker returned - `hiker name`).
After a successful `PATCH /api/hikes/:hikeId` that changes the expected arrival of a hiker considered missing, a "hiker plans updated" email is sent to the wardens (Subject: [Mountain Hut] Hiker plans updated - `hiker name`).

## APIs

[Documentazione API](API-documentation.md)

## Useful account logins

Role | email | password
Warden | warden@mountainhut.test | password
Employee | employee@mountainhut.test | password
Hiker | anna@mountainhut.test | password
