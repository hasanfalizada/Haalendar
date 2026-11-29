# Running Haalendar securely

+++===+++ 2026-11-26 — Hasan Alizada — HAAL-153 (D-129). What the operator of an installation looks after; what the app
does by itself is in the [security baseline](../../security/security-baseline.md).

The operator of an installation decides who uses it and keeps its data, so they are the one responsible for that
data (the controller, in GDPR terms). The app does the rest by default: HTTPS-only cookies, a strict Content Security
Policy, rate limits, locks after wrong passwords, row-level security in the database, and no data sent anywhere.

## Before the first users

- [ ] The public address is `https://`, with a valid certificate (the bundled Caddy gets one by itself).
- [ ] `HAALENDAR_SECRET_KEY`, `HAALENDAR_SETUP_TOKEN`, `POSTGRES_PASSWORD` and `HAALENDAR_APP_DB_PASSWORD` are random
      and each one different; `.env` is readable by its owner only (`chmod 600 .env`).
- [ ] The app's port is published on `127.0.0.1` only (the default) or not at all; the database is never published.
- [ ] Mail is configured, so that resets and invitations go to the person's own address
      ([configuration.md](configuration.md#e-mail)).
- [ ] New accounts by invitation only, unless anyone reaching the address may sign up ([users.md](users.md#instance-settings)).
- [ ] Two-factor sign-in on for each administrator, then **Administrators must use 2FA**.
- [ ] `HAALENDAR_SECURITY_CONTACT` set, so that people who find a problem with your installation know where to say so.
- [ ] Nightly backups with a copy on another machine, and one restore tried ([backup.md](backup.md)).

## While it runs

- **Upgrades:** watch the [releases](https://github.com/hasanfalizada/Haalendar/releases) and the
  [security advisories](https://github.com/hasanfalizada/Haalendar/security/advisories) (GitHub can notify you: Watch
  → Custom → Releases and Security alerts). A fix comes as a patch version; upgrade with the usual steps
  ([install.md](install.md#3-upgrade)).
- **The image** you run is the one this project's CI built and signed; check it before an upgrade
  ([install.md](install.md#2-install), `gh attestation verify`).
- **Logs** never hold passwords, tokens or the content of calendars, notes and boards. Failed sign-ins and locks show as
  `login_failed` and `account_locked` events; many of them from many addresses mean someone is guessing passwords.
- **Metrics**, if turned on, need their token; keep `/metrics` off the public address at your proxy if you can.
- **A reverse proxy of your own** must pass `Host`, `X-Forwarded-For` and `X-Forwarded-Proto`, and the app must trust
  only that proxy (`HAALENDAR_FORWARDED_ALLOW_IPS`), or rate limits and logs see the proxy instead of the clients.

## When something goes wrong

- **A lost device:** its owner ends that session in Settings → Security; an administrator's password reset ends every
  session of the account.
- **A leaked secret:** replace it in `.env` and run `docker compose up -d`. `HAALENDAR_APP_DB_PASSWORD` needs nothing
  more: `migrate` gives the app's role the new password at the start. `POSTGRES_PASSWORD` is changed in the database
  first, then in `.env`: `docker compose exec db psql -U haalendar -d haalendar`, then `\password haalendar` asks for
  the new one twice (it never shows up in the shell history), `\q`.
  `HAALENDAR_SECRET_KEY` needs one step more: see [Changing the secret key](#changing-the-secret-key).
- **A problem in Haalendar itself:** report it privately as the [security policy](../../../SECURITY.md) says, not as
  a public issue.

## Changing the secret key

<!-- +++===+++ 2026-11-28 — Hasan Alizada — HAAL-198 (D-131). -->
`HAALENDAR_SECRET_KEY` encrypts the two-factor secrets of the users and the installation's Web Push key in the
database. To change it (for example after it leaked), keep the old one for one start:

1. Make a backup ([Back up and restore](backup.md)).
2. In `.env`: move the current value to `HAALENDAR_SECRET_KEY_PREVIOUS=`, put a new one (`openssl rand -hex 32`) in
   `HAALENDAR_SECRET_KEY=`, then `docker compose up -d`.
3. `docker compose logs migrate | grep secrets_rotation_done` shows how many secrets were encrypted again with the new
   key (`reencrypted`) and that none was left unreadable (`two_factor_unreadable` is 0).
4. Remove the line `HAALENDAR_SECRET_KEY_PREVIOUS=` from `.env` and run `docker compose up -d` again. Nobody notices
   the change: two-factor sign-in and browser notifications go on working.

If the old key is lost, set only the new one. Nothing fails, but:

- people with two-factor sign-in are told to sign in with one of their recovery codes, then to turn two-factor
  sign-in off and set it up again in Settings (administrators too, even when the installation requires it for them:
  the administration stays closed to them until it is set up again);
- the installation gets a new Web Push key, and browser notifications are off on every device until their users turn
  them on again in Settings (`push_key_replaced` in the log of `migrate`).

Tell the users before.
