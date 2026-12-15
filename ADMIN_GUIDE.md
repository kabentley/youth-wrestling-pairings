# Admin Guide

League administrators manage accounts, teams, league settings, pairing defaults, and email delivery. For setup, deployment, and backups, see the [programmer guide](PROGRAMMER.md).

## Admin accounts

The [local setup](README.md#local-setup) creates an admin if the configured username does not already exist. Defaults are `admin` / `admin1234`.

Set these values in `.env` before seeding to customize the account:

```dotenv
ADMIN_USERNAME="youradmin"
ADMIN_PASSWORD="strongpassword"
ADMIN_EMAIL="admin@example.com"
ADMIN_PHONE=""
```

Seeding does not update an existing account's password. Use account management to change it. Replace default credentials before making the application available to other users.

## User and league management

Open **Admin** at `/admin`. Its tabs include Users, Teams, Head Coaches, League, Pairings, and Notifications where available.

- Use **Users** to create accounts, manage roles and team assignments, and reset passwords.
- Use **Teams** and **Head Coaches** to manage teams and coaching assignments.
- Use **League** to configure league information and parent self-signup.
- Use **Pairings** to configure league pairing settings.
- Use **Notifications** to configure email delivery and inspect notification records.

Coaches can manage their team's parents, coaches, and table workers through **Team Settings**. Parents can create accounts only when self-signup is enabled.

## Roster imports

Roster imports match wrestlers by team and trimmed, case-insensitive first and last names. Existing matches can update weight, birthdate, experience, skill, and sex when supplied. New names create new wrestlers.

Imports do not delete wrestlers or change existing active status. Re-importing the same data avoids duplicate records, but missing experience and skill values use defaults; review the source file before importing an update.

Import the initial roster, re-import updated weigh-in data as needed, and verify roster counts and changed fields afterward. A changed name may create a new record.

## Meets and results

See the [user guide](USER_GUIDE.md#meets) for the meet workflow. Coaches, table workers, and admins can enter results. Coaches and table workers must belong to a participating team. Results become read-only when marked complete.

## Email delivery

Choose the delivery mode in **Admin → Notifications**:

- **None** disables app email.
- **Log** records email without sending it.
- **Whitelist** sends only to approved addresses.
- **Everyone** sends to all recipients.

For development or a trial run, use **Log** and inspect notification records. Sending email requires SendGrid configuration; see the [deployment instructions](PROGRAMMER.md#deployment).

## Operational care

Use unique admin passwords and a unique `NEXTAUTH_SECRET`, restrict database credentials, and enable your PostgreSQL provider's automated backups. Export rosters before major changes. Restores and refreshes replace target data; follow the [backup instructions](PROGRAMMER.md#backups-and-development-refreshes) and verify the target first.
