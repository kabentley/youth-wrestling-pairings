# Programmer Guide

Start with the [local setup instructions](README.md#local-setup).

## Architecture

The app uses Next.js 16, React 19, TypeScript, Prisma 7, and NextAuth 4. Vitest covers unit tests, Playwright covers browser workflows, and ESLint provides type-aware linting.

| Location | Purpose |
| --- | --- |
| `src/app` | App Router pages and API routes |
| `src/components` | Shared UI components |
| `src/lib` | Authentication, authorization, pairings, imports, and email delivery |
| `prisma/schema.sqlite.prisma` | SQLite schema source |
| `prisma/schema.postgres.prisma` | PostgreSQL schema source |
| `prisma/schema.prisma` | Active schema copied by database selection scripts |
| `prisma/migrations` | PostgreSQL migration history |
| `prisma/seed.ts` | Initial admin, league, and team data |
| `tests/e2e` | Browser tests and fixtures |
| `scripts` | Database and maintenance utilities |

When changing the data model, update both schema sources and regenerate the client for your selected database. `src/lib/db.ts` selects the driver adapter from `DATABASE_URL`: `file:` uses SQLite; PostgreSQL URLs use the PostgreSQL adapter.

## Development commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Select SQLite, generate the client, and start development |
| `npm run build` | Select SQLite, generate the client, and build |
| `npm run dev:pg` | Select PostgreSQL, generate the client, apply development migrations, and start development |
| `npm run build:pg` | Select PostgreSQL, generate the client, and build |
| `npm start` | Serve an existing production build |
| `npm run lint` | Run ESLint with no warnings allowed |
| `npm test` | Run unit tests |
| `npm run test:watch` | Watch unit tests |
| `npm run test:coverage` | Run unit tests with coverage |
| `npm run test:e2e` | Run browser tests |
| `npm run test:all` | Run unit and browser tests |

Use Node.js 26 LTS and install Chromium for browser tests with `npx playwright install chromium`. Playwright defaults to port 3005, starts its own server, and runs tests serially against this checkout's `prisma/e2e.db`. Global setup resets that test database with `db push`; each test seeds its own data with email delivery disabled. Development and production database settings are overridden for browser tests.

## Database setup

For SQLite, follow the README. Apply schema changes with `npm run db:push:sqlite`. SQLite migration/reset scripts currently point at PostgreSQL migration history; use `db push` for SQLite instead.

For PostgreSQL, provision a database and set `DATABASE_URL` in `.env` to its connection string, then run:

```powershell
npm run prisma:generate:postgres
npm run migrate:pg
npx tsx prisma/seed.ts
npm run dev:pg
```

The `pg:up`, `pg:down`, `pg:logs`, and `dev:pg:reset` scripts reference `docker-compose.postgres.yml`, which is not included in this repository. Supply that file before using those scripts, or provision PostgreSQL separately.

`prisma.config.ts` invokes the seed through `npx.cmd`, so Prisma's seed command assumes Windows. `npx tsx prisma/seed.ts` runs the seed directly after schema setup and client generation.

## Authorization

Roles are `ADMIN`, `COACH`, `PARENT`, and `TABLE_WORKER`. Use helpers in `src/lib/rbac.ts` for session and role checks. Team and meet operations also enforce membership or coordinator access where required.

`requireRole` orders parent and table worker below coach, then admin. Routes supporting table workers explicitly use `requireAnyRole`. Parent routes allow scoped actions such as linking wrestlers and responding to attendance.

## Meet phases and results

The workflow is `ATTENDANCE` → `DRAFT` → `READY_FOR_CHECKIN` → `PUBLISHED`. Before publication, supported transitions allow returning to the previous phase. See `src/lib/meetPhase.ts` for transition rules and checkpoint behavior.

`PATCH /api/bouts/:boutId/result` accepts coaches, table workers, and admins. Coaches and table workers must belong to a participating team. Results become read-only when marked complete. Bouts containing a wrestler marked not coming cannot receive results.

Bout result fields include `resultWinnerId`, `resultType`, `resultScore`, `resultPeriod`, `resultTime`, `resultNotes`, `resultAt`, and `resultUpdatedBy`. Validation and normalization live in `src/lib/resultEntry.ts`.

## Email notifications

Meet notifications use `src/lib/notifications.ts`; delivery controls use `src/lib/emailDelivery.ts`. **Admin → Notifications** controls app email, including meet notifications and welcome emails:

- **Log** records messages without sending through SendGrid.
- **Whitelist** sends only to configured addresses.
- **Everyone** sends to all recipients.
- **None** disables delivery.

Meet events include `meet_ready_for_attendance` on creation in Attendance, `meet_published` when publishing, and `meet_attendees_message` for coordinator messages. Publication emails depend on the coordinator's notification selection; moving from Draft to Check-in does not send an email. Eligible accounts with linked wrestlers receive meet emails regardless of account role. Attendance deadlines in emails use Eastern time, including daylight-saving changes.

Run notification tests with `npx vitest run src/lib/notifications.test.ts`. For a manual check, select **Log**, create a meet, and inspect `NotificationLog`.

## Deployment

Configure Vercel to run `npm run vercel-build`. This selects PostgreSQL, generates the Prisma client, applies migrations, and builds Next.js.

Set `DATABASE_URL`, `NEXTAUTH_URL`, and a unique `NEXTAUTH_SECRET`. Configure `SENDGRID_API_KEY` and `SENDGRID_FROM` if sending email. Seed admin variables apply only when running the seed; the deployment build does not seed accounts.

## Backups and development refreshes

PostgreSQL backup and restore tools require `pg_dump` and `pg_restore` on `PATH`. Set `PROD_DATABASE_URL` and `DEV_DATABASE_URL` in the shell environment; these scripts do not automatically load `.env`.

```powershell
npm run db:backup:prod
npm run db:restore:dev:from-backup -- --in backups/prod-YYYYMMDDTHHMMSSZ.dump
```

Backups default to the repository's `backups/` directory. Restore cleans existing objects in the target database. Verify `DEV_DATABASE_URL` points to the intended development database before running it.

To back up and restore in one command:

```powershell
npm run db:refresh:dev:from-prod
```

Add `-- --keep` to retain the dump. Set the app's `DATABASE_URL` to the development PostgreSQL database before running `npm run dev:pg`; `DEV_DATABASE_URL` alone does not select the app database.

To refresh an existing local SQLite database from PostgreSQL:

```powershell
npm run db:refresh:sqlite:from-prod
```

This script also reads `.env`, uses `PROD_DATABASE_URL` as the source and `SQLITE_DATABASE_URL` or `DATABASE_URL` as the SQLite target, and backs up the SQLite file under `backups/` by default. The refresh replaces local data; create and apply the SQLite schema first.
