# Wrestling Scheduler

A web application for managing youth wrestling rosters, meets, attendance, pairings, and results.

- Meets with 2–5 teams
- Pairing generation with age, weight, experience, and skill constraints
- Manual pairing adjustments, mat assignments, and mat boards
- Roster imports that create or update wrestlers
- Parent attendance responses and published match views
- Admin, coach, parent, and table worker roles
- SQLite for local development and tests; PostgreSQL for production

## Local setup

Use Node.js 22 LTS and npm for local development and tests. Run these commands from the repository root in PowerShell:

```powershell
npm install
Copy-Item .env.example .env
npm run prisma:generate:sqlite
npm run db:push:sqlite
npx tsx prisma/seed.ts
npm run dev
```

Open [localhost:3000](http://localhost:3000). The default seeded login is `admin` / `admin1234`. Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` in `.env` before seeding to use different credentials. Seeding leaves an existing admin account unchanged.

Use a unique `NEXTAUTH_SECRET` before sharing or deploying the app. The checked-in migration history is for PostgreSQL, so SQLite setup uses `db push` instead of `migrate dev`.

## Documentation

- [User guide](USER_GUIDE.md): attendance, rosters, meets, and results
- [Admin guide](ADMIN_GUIDE.md): accounts, league settings, and email delivery
- [Programmer guide](PROGRAMMER.md): development, testing, deployment, and database operations
- [Contributing](CONTRIBUTING.md): contribution workflow and validation
- [License](LICENSE) and [copyright](COPYRIGHT.md)
