# labbook

A web app for research labs to book shared equipment (microscopes, PCR machines,
centrifuges) without double-booking, and to log the experiment runs that happen
during each booking.

> **Status:** early development. The database schema, equipment and bookings APIs,
> GitHub login and per-lab roles are in place. The UI lands in follow-up PRs (see the
> roadmap below).

## Stack

- [Next.js](https://nextjs.org/) (App Router) + TypeScript in strict mode
- PostgreSQL 16 via [Prisma](https://www.prisma.io/) 7 (node-postgres driver adapter)
- [Auth.js](https://authjs.dev/) 5 (beta) for GitHub login with database sessions
- [Zod](https://zod.dev/) for request validation
- [Vitest](https://vitest.dev/) for unit tests and database integration tests
- ESLint (Next.js core-web-vitals + TypeScript rules) and Prettier
- GitHub Actions CI: format check, lint, typecheck, tests and production build on
  every pull request, plus a job that migrates and seeds a real Postgres and runs
  the integration tests against it

## Getting started

Requires Node.js 22 (see `.nvmrc`; 20.9+ works) and Docker for the local database.

```bash
git clone https://github.com/Ariha4/labbook.git
cd labbook
npm install            # also generates the Prisma client
cp .env.example .env   # DATABASE_URL works as is; see below for login
docker compose up -d   # Postgres 16 on localhost:5432
npm run db:deploy      # apply migrations
npm run db:seed        # demo lab, two users, three instruments, a few bookings
npm run dev            # http://localhost:3000
```

To sign in, create a [GitHub OAuth app](https://github.com/settings/developers) with
the callback URL `http://localhost:3000/api/auth/callback/github`, then put its id and
secret in `.env` along with an `AUTH_SECRET` (`openssl rand -base64 33`). A new account
belongs to no lab, so after signing in once at `/api/auth/signin`, make yourself an admin
of the demo lab:

```bash
SEED_ADMIN_EMAIL=you@example.com npm run db:seed   # the email on your GitHub account
```

Seed users are `admin@example.com` (lab admin) and `member@example.com`. They own the
demo bookings but have no login. The seed can be re-run at any time; it replaces the
demo lab's bookings with fresh ones in the coming week.

## API

All routes are JSON and need a signed-in session (the Auth.js session cookie).
Errors always look like `{ "error": "...", "issues": [...] }`,
where `issues` (validation failures only) lists `{ path, message }` per field.

| Method   | Route                              | Notes                                                                         |
| -------- | ---------------------------------- | ----------------------------------------------------------------------------- |
| `GET`    | `/api/labs/:labSlug/equipment`     | Active equipment by name; `?includeRetired=true` adds retired                 |
| `POST`   | `/api/labs/:labSlug/equipment`     | Admin. `{ name, description?, location? }` → 201                              |
| `GET`    | `/api/labs/:labSlug/equipment/:id` | One item, including retired ones                                              |
| `PATCH`  | `/api/labs/:labSlug/equipment/:id` | Admin. Any of `name`, `description`, `location`, `active`; `null` clears text |
| `DELETE` | `/api/labs/:labSlug/equipment/:id` | Admin. Retires the item (sets `active: false`)                                |

Status codes: `400` invalid body or query, `401` not signed in, `403` a member trying
an admin-only action, `404` unknown lab, a lab you don't belong to, or equipment that
doesn't exist or belongs to a different lab, `409` duplicate name within the lab.

### Bookings

| Method   | Route                                                 | Notes                                                        |
| -------- | ----------------------------------------------------- | ------------------------------------------------------------ |
| `GET`    | `/api/labs/:labSlug/equipment/:id/bookings?from=&to=` | Bookings overlapping `[from, to)`, earliest first (≤62 days) |
| `POST`   | `/api/labs/:labSlug/equipment/:id/bookings`           | `{ startsAt, endsAt, purpose? }` → 201, booked as you        |
| `DELETE` | `/api/labs/:labSlug/bookings/:bookingId`              | Cancels an upcoming or in-progress booking → 204             |

Times must include an offset (`Z` or `-05:00`). A booking is at most 7 days long and
can't start more than 5 minutes in the past. Any member can book, always in their own
name (a body with a `userId` is rejected), and can cancel their own bookings; admins can
cancel anyone's. Status codes: `403` cancelling someone else's booking as a member,
`409` the slot overlaps another booking (the body's `conflict` field gives that
booking's id and times), the equipment is retired, or the booking has already ended and
can't be cancelled.

To try the API with curl, sign in in the browser, copy the `authjs.session-token`
cookie from the developer tools, and send it along:

```bash
COOKIE='authjs.session-token=...'
curl -b "$COOKIE" localhost:3000/api/labs/demo-lab/equipment
curl -b "$COOKIE" -X POST localhost:3000/api/labs/demo-lab/equipment \
  -H 'content-type: application/json' -d '{"name": "Plate reader", "location": "Bench 2"}'
```

## Scripts

| Command                    | What it does                                          |
| -------------------------- | ----------------------------------------------------- |
| `npm run dev`              | Start the dev server                                  |
| `npm run build`            | Production build                                      |
| `npm run lint`             | ESLint, failing on any warning                        |
| `npm run typecheck`        | `tsc --noEmit`                                        |
| `npm test`                 | Run unit tests once                                   |
| `npm run test:watch`       | Run unit tests in watch mode                          |
| `npm run format`           | Format all files with Prettier                        |
| `npm run format:check`     | Check formatting without writing (used in CI)         |
| `npm run test:integration` | Database tests (needs Postgres; truncates tables)     |
| `npm run db:migrate`       | Create and apply a migration after editing the schema |
| `npm run db:deploy`        | Apply committed migrations                            |
| `npm run db:seed`          | Load demo data                                        |
| `npm run db:check`         | Fail if the database and `schema.prisma` differ       |
| `npm run db:generate`      | Regenerate the Prisma client                          |

CI runs `format:check`, `lint`, `typecheck`, `test` and `build`, and in a second
job applies the migrations to an empty Postgres, runs `db:check`, seeds twice and
runs `test:integration`.

## Project layout

```
prisma/
  schema.prisma Data model (users and logins, labs, equipment, bookings)
  migrations/   SQL migrations, applied in order
  seed.ts       Demo data
src/
  auth.ts       Auth.js configuration (GitHub login, database sessions)
  app/          Next.js routes (App Router)
  lib/          Framework-free logic, unit tested with Vitest
  app/api/      Route handlers (thin: validate, call server/, respond)
  server/       Server-only code: database client, data access, sessions and
                authorization, HTTP error mapping
  generated/    Prisma client (generated, not committed)
tests/
  integration/  Tests against a real Postgres
```

## Design notes

**Booking times are half-open ranges, `[start, end)`.** A booking from 09:00 to
10:00 and another from 10:00 to 11:00 do not overlap, so back-to-back slots are
allowed. Two ranges overlap exactly when each starts before the other ends. See
`src/lib/time-range.ts`.

**Timestamps must carry a timezone offset.** The API will reject `2026-03-02T09:00`
and accept `2026-03-02T09:00Z` or `2026-03-02T09:00-05:00`, so a booking never
depends on the timezone the server runs in.

**Booking times are stored as `timestamptz`.** Prisma's default `DateTime` column on
Postgres is `timestamp` without a timezone, which stores a wall-clock reading and
leaves its meaning up to whoever reads it. Every timestamp column here is
`timestamptz`, so the database stores the instant and any session sees it in its
own offset.

**Some rules live in the database, not just the app.** A `CHECK` constraint
(hand-written in the first migration, since Prisma's schema language can't express
it) rejects bookings whose end isn't after their start, equipment names are unique
within a lab, and a user with bookings can't be deleted. Deleting a lab removes its
equipment, memberships and bookings. `tests/integration/schema.test.ts` covers each
rule.

**Equipment is retired, not deleted.** Deleting a row would cascade to its bookings
and erase the record of who used it and when, so `DELETE` sets `active: false`.
Retired equipment disappears from the default list and can be restored with
`PATCH { "active": true }`.

**Every lookup is scoped to the lab in the URL.** Equipment is fetched by lab and id
together, never by id alone, so knowing another lab's equipment id gets you a 404,
not its data. `tests/integration/equipment-api.test.ts` checks this for read,
update and retire.

**Sessions are database rows, not JWTs.** A signed JWT would save a query per request
but stay valid until it expires. Deleting a session row signs that browser out on its
next request.

**GitHub access tokens aren't stored.** Labbook only needs GitHub to say who someone is,
so the token is dropped after login. People are matched by GitHub account id, so changing
their GitHub email doesn't create a second user. A first login whose email already
belongs to another user is refused, not merged. `tests/integration/auth.test.ts` runs
the whole flow with GitHub's servers stubbed.

**Overlapping bookings are prevented under a row lock.** Creating a booking runs in
a transaction that locks the equipment's row (`SELECT ... FOR UPDATE`), checks for an
overlapping booking, then inserts. A concurrent request for the same equipment waits
for that lock, so its check sees the first booking and it gets a `409`; without the
lock both checks could pass before either insert. Requests for different equipment
don't block each other. `tests/integration/bookings-api.test.ts` fires eight
overlapping requests at once and expects exactly one to succeed.

**Database sessions run in UTC.** The Prisma driver adapter sends timestamps without
an offset, so on a Postgres whose default timezone isn't UTC they would be stored as
the wrong instant (and read back with the same error, hiding it). The client pins
`TimeZone=UTC` per connection; `tests/integration/timezone.test.ts` checks this
against a database set to New York time.

**Who may do what is one small, pure function.** `src/lib/permissions.ts` maps each
role to the actions it allows (members read the lab and book; admins also manage
equipment and cancel other people's bookings), and every route asks it before doing
anything. Roles are per lab, so running one lab gives no rights in another. A signed-in
user outside a lab gets the same `404` as for a lab that doesn't exist, so the API
doesn't reveal which labs are real; a member who tries an admin action gets `403`.
`tests/integration/authorization.test.ts` calls every route signed out, as an outsider,
as a member and as an admin.

**Bookings are made in the caller's own name.** The booking's user comes from the
session, never the request body, so a member can't book (or later be blamed for a
booking) as someone else.

**Duplicate names are caught by the database, not a pre-check.** Checking "is this
name taken?" before inserting would race with a concurrent request; the unique
index can't, and its error is mapped to a `409`.

## Roadmap

1. ~~Scaffold: Next.js, strict TypeScript, lint/format, Vitest, CI~~
2. ~~Database: Prisma schema (User, Lab, Equipment, Booking), Docker Compose
   Postgres, seed script~~
3. ~~Equipment CRUD API with Zod validation~~
4. ~~Bookings with conflict detection inside a database transaction~~
5. ~~Auth.js login with GitHub, then per-lab roles (admin / member) enforced on every
   API route~~
6. UI: equipment list, weekly calendar, booking form
7. Experiment run log attached to bookings, with search and filters
8. Playwright end-to-end tests in CI
9. Deploy-readiness: env validation, error handling, rate limiting, architecture
   docs

## License

[MIT](LICENSE)
