# StockPad

A client project: a full-stack inventory, billing and accounts system built for a
refurbished electronics business in Mumbai that buys, repairs and resells laptops,
desktops, monitors and parts.

## Project background

The client needed to replace a WhatsApp + notebook system that was breaking down as
their inventory grew. StockPad was built from scratch and runs on the shop's own
Windows PC, with phones on the shop Wi-Fi able to use it too.

## What it does

**Stock**
- Laptops, desktops / CPUs, monitors and servers tracked one unit at a time (own SKU, serial, grade A/B/C)
- Components and peripherals tracked by quantity, with low-stock alerts
- Barcode labels (62 × 40 mm) with the shop name, grade, configuration and serial number, and USB
  scanner support; buying 20 laptops creates 20 SKUs and 20 labels, one serial number per unit
- One serial number, one unit: a serial already on another unit in the shop is refused
- Purchases from suppliers and buybacks from customers, paid in cash, UPI, bank, or on credit
- Supplier dues: pay off credit purchases in parts, see what you owe each supplier
- Damage and repair tracking, with restore to stock

**Selling**
- Scan-to-sell counter with per-line discounts
- A laptop, desktop, monitor or server can't be sold without its serial number; the sale screen asks
  for it when the unit has none on record
- Warranty on every item sold: defaults per category in Settings, changeable at the sale, printed on
  the bill with its end date ("Warranty 3 months, until 13 Mar 2027" or "No warranty")
- The bill lists each unit's serial number, grade, processor, RAM, storage, screen and condition,
  as sold. It doesn't change if the unit later comes back, is edited or is sold again
- GST tax invoices (CGST/SGST or IGST by state, HSN codes, amount in words), for business buyers and walk-in customers
- Cash, UPI, bank and credit sales; part payment now, the rest later, with due dates and WhatsApp reminders
- Advance bookings: take an advance, hold a unit, deliver it later through the sale screen
- Returns with refund, replacement or "faulty" outcome; refunds in cash or adjusted against dues
- A replacement unit goes on the original bill at no charge, with its own serial number and
  warranty (by default the rest of the original warranty). The bill lists it under Replacements,
  and it can be returned or replaced again like any unit sold
- Returns check the serial number on the machine against the bill. A mismatch is refused unless
  the owner or a manager writes why it is accepted, which goes into the activity log. The return
  screen shows in red when the warranty has ended

**Money**
- Expenses with name, rate × quantity, nature of expense, paid through, payment mode and remark
- Staff attendance, advances and a monthly salary statement (days × wage − advances)
- Day closing: money in and out by cash / UPI / bank, to check the cash drawer
- Dashboard, company-wise analysis, profit and loss for any period
- CSV exports for the accountant: sales register, item-wise GST sales (for GSTR-1), payments, expenses, purchases, stock

**People**
- Owner, manager and staff logins. Staff can sell, take bookings and payments and look up stock,
  but never see cost prices, margins or profit
- Activity log: who sold, refunded, changed a price, deleted an expense or logged in, and when

## Tech stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, PostgreSQL, Prisma 5, NextAuth, Zod.

## New installation

Needs Node.js 20 or newer and PostgreSQL 14 or newer.

1. Copy the project to the PC, for example `C:\StockPad`
2. `npm install`
3. `copy .env.example .env` and fill in the database password and the owner email. Then run
   `npm run new-secret` and `npm run hash-password` and put the lines they print into `.env`
   (see [Security](#security))
4. Create an empty database called `stockpad`, then create the tables: `npx prisma db push`
5. `npm run build`
6. `npm run start` (or double-click `app\start.bat`)
7. Log in, open **Settings** and enter the business name, address, GSTIN and bank / UPI details. They print on every invoice.
   The **Security** box at the bottom of Settings must show no red items.
8. Open **Users** and add a login for each person who uses StockPad (see
   [Users and activity log](#users-and-activity-log)).

`npx prisma db push` is only for an empty database. Do not use it, or `prisma migrate dev`,
on a database that already has data.

## Upgrading the existing installation

The client's database was set up with hand-run SQL files, so upgrades are SQL files too.

1. **Back up first:** `npm run backup`
2. Replace the project files with the new version (keep `.env`)
3. `npm install`
4. Apply the upgrade. It is safe to run more than once:
   `psql -U postgres -d stockpad -f prisma\migration_v3.sql`
   (psql is in `C:\Program Files\PostgreSQL\<version>\bin`)
5. `npx prisma generate`
6. Delete the `.next` folder (old build output), then `npm run build` and restart StockPad
7. Open **Settings** once and save the business details
8. **Security (once):** `npm run new-secret` and `npm run hash-password`, put the printed lines
   in `.env` (delete the old `NEXTAUTH_SECRET` and `ADMIN_PASSWORD` lines), restart, and check that
   **Settings > Security** shows no red items.
9. Everyone has to log in again after this upgrade. Log in with the owner email from `.env`,
   open **Users** and add a login for each person (see [Users and activity log](#users-and-activity-log)).
10. Open **Settings > Warranty** and set the default warranty for each category (for example
    laptops 3 months, components 7 days). Until a category has one, each sale asks for it.

`migration_v3.sql` adds the new categories (desktop, monitor), bookings, payments,
supplier payments, expense fields, settings, user logins, the activity log, serial numbers and
warranty on bills, and replacement units on bills. It also records each existing cash / GPay sale as a payment so old bills show
as paid, and tidies existing serial numbers (spaces removed, upper case).

Existing stock keeps working. A laptop, desktop, monitor or server bought before this upgrade with
no serial number gets one at the sale. Bills made before the upgrade print as before, without a
warranty line. A return against one is checked against the serial on the unit's record; if the unit
has no serial either, the return needs a written reason.

Never run `npx prisma migrate dev` against the shop database. Prisma will see the
hand-applied changes as drift and may offer to reset it, which deletes everything.

## Backups

All data lives on one PC, so back it up every day:

```
npm run backup
powershell -ExecutionPolicy Bypass -File scripts\backup.ps1 -CopyTo "E:\StockPadBackups"
```

Backups go to `backups\` (kept 30 days) and, with `-CopyTo`, to a USB drive or a synced
Google Drive / OneDrive folder. `scripts\backup.ps1` explains how to schedule it nightly
with Windows Task Scheduler and how to restore a backup.

## Using StockPad from phones

`npm run start` listens on the whole local network. Set `NEXTAUTH_URL` in `.env` to the
PC's address (for example `http://192.168.1.20:3000`) and rebuild. When Windows Firewall asks
about Node.js, allow **Private networks only**, or add this rule in an administrator PowerShell,
which lets in only devices on the shop's own network:

```
New-NetFirewallRule -DisplayName "StockPad" -Direction Inbound -Protocol TCP -LocalPort 3000 -Profile Private -RemoteAddress LocalSubnet -Action Allow
```

Then open that address on a phone on the same Wi-Fi. The shop Wi-Fi must have a password and
must not be the one customers use.

## Users and activity log

The owner login in `.env` is the master key: it always works and cannot be switched off from
StockPad. Everyone else gets their own login, made on the **Users** page.

| Role | What it can do |
|---|---|
| Owner | Everything, including Users, the Activity log and Settings |
| Manager | Everything except Users, the Activity log and Settings. Sees costs and profit |
| Staff | New sale, bookings, bills and dues (take payments, print invoices), and stock look-up with labels. Never sees cost prices, margins, stock value, profit or who the stock was bought from |

- **Add a login:** Users > Add login. Give a name, a username (3 to 30 small letters, numbers,
  dots, dashes or underscores), the role and a starting password of 8 or more characters
  (StockPad refuses easy ones such as `12345678` or one containing the username). Staff log in
  with the username, then change the password on **My account** at the bottom of the menu.
- Changing someone's role or password, or switching their login off, logs them out on every
  device at once. Logins are never deleted, so their history stays readable.
- **Forgotten password:** the owner sets a new one on the Users page. The `.env` owner's
  password is changed with `npm run hash-password`.
- **Activity log** (owner only): every sale, payment, booking, return, stock change, purchase,
  expense, export, login and failed login, newest first, with who did it, when, and from which
  device. Filter by person, type or date, or search for a bill number or SKU. Nobody can edit or
  delete entries from StockPad; with the `stockpad_app` database account (Security, item 3) not
  even StockPad itself can.

## Security

### Built in

- Every page and API route needs a login, and each API route checks that login's role itself,
  not only the proxy. A page the role cannot use sends the person to the dashboard.
- Staff logins never receive cost prices, margins, stock value, profit, or where stock was
  bought (supplier, buyback seller, purchase notes): the server removes them from every reply,
  so they are not sitting hidden in the page.
- Wrong passwords within 15 minutes: 5 for one login pause that login, 10 from one device pause
  that device, and 30 in total pause every new login, each for 15 minutes. Devices already
  logged in keep working. Failed logins appear in the Activity log.
- A login lasts 12 hours after the last use on that device. Changing a person's role or
  password, or switching their login off, logs them out everywhere at once.
- Passwords are stored as scrypt hashes: every staff and manager login, and the owner's when
  `ADMIN_PASSWORD_HASH` is used, so neither the database nor `.env` reveals them.
- Pages carry a strict Content Security Policy with a fresh nonce on every request: the browser
  runs only StockPad's own scripts, so a name or note typed into a form can never run as code.
  The invoice has its own policy. Pages cannot be framed by other sites.
- Requests that change data must be JSON from StockPad's own pages; other websites are refused
  (cross-site request forgery). Bodies over 256 KB, text over 5,000 characters and absurd
  amounts are refused before they reach the database.
- All database access goes through Prisma with parameters (no SQL built from text).
- CSV exports neutralise Excel formulas, so a customer named `=HYPERLINK(...)` stays plain text.
- API replies are not kept in the browser cache.

### Set-up checklist for the shop PC

**Settings > Security** checks the first four items itself.

1. **Login secret:** `npm run new-secret`, put the line in `.env`. Anyone who knows the secret can
   log in without the password. Changing it logs out every device (do this if a phone is lost).
2. **Owner password:** `npm run hash-password` (12+ characters), put the line in `.env` and delete
   `ADMIN_PASSWORD`. Do not share the owner login: give everyone else their own login on the
   Users page.
3. **Own database account:** `psql -U postgres -d stockpad -f scripts\db-app-role.sql`, then use
   `stockpad_app` in `DATABASE_URL`. It can read and write StockPad's rows but cannot drop
   tables or run programs on the PC. Upgrades and restores still use `postgres`.
4. **HTTPS** if StockPad is used outside the shop Wi-Fi. Do not forward port 3000 on the router.
   For access from outside, install [Tailscale](https://tailscale.com) on the PC and the phones,
   run `tailscale serve --bg 3000`, and set `NEXTAUTH_URL` to the `https://….ts.net` address it shows.
5. Give the PostgreSQL `postgres` account a long password. In `postgresql.conf` set
   `listen_addresses = 'localhost'`, so the database cannot be reached from the network at all.
6. Windows: a password on the PC's user account, screen lock after a few minutes, and
   Device encryption (Settings > Privacy & security) or BitLocker, so a stolen PC does not mean
   stolen data. Keep Windows, Node.js and PostgreSQL updated; run `npm audit` after updates.
7. Backups contain every customer and price: keep the USB drive locked away, and use a cloud
   folder only with two-step login on that account.

### Limits to know

- The Activity log records what is done in StockPad. Someone with the PostgreSQL `postgres`
  password can still change the database directly, and that leaves no entry (item 5).
- The device address in the Activity log is what the device sends, and someone with technical
  skill can fake it. The login name and the time are recorded by the server.
- Login pauses are kept in memory, so restarting StockPad clears them.
- On plain HTTP (the default on the shop Wi-Fi), someone on the same Wi-Fi with the right tools
  could read what is sent. Use HTTPS (item 4) on any network you do not control.
- Anyone with full access to the PC itself can read `.env` and the database.

## Demo copy for showing clients

Show StockPad to a new client on a separate demo database filled with sample data, never on a
shop's real database: everything clicked in a demo becomes a real bill. The walkthrough to follow
is in `docs\demo-plan.html` (open it in a browser and print it).

The sample data is a fictional shop, "Laptop Hub (Demo)": suppliers, laptops, desktops,
monitors and parts with serial numbers, a week of cash, UPI, credit and GST bills, an overdue
bill, a booking, a return, expenses, staff attendance and two logins: the manager `priya`
(password `Manager#2026`) and the staff member `ravi` (`Counter#2026`). You log in as the owner
from your own `.env`. The dates are relative to the day the script runs, so on the day of each
demo, recreate the demo database.

In PowerShell, in the StockPad folder (change `18` to your PostgreSQL version and use your
PostgreSQL password):

1. Window 1, create the demo database and start StockPad on it:
   ```
   $pg = "C:\Program Files\PostgreSQL\18\bin"
   & "$pg\createdb.exe" -U postgres stockpad_demo
   $env:DATABASE_URL="postgresql://postgres:PASSWORD@localhost:5432/stockpad_demo"
   npx prisma db push
   npm run build
   npm run start
   ```
2. Window 2, fill it (StockPad must be running, and the script asks for your owner email and
   password):
   ```
   $env:DATABASE_URL="postgresql://postgres:PASSWORD@localhost:5432/stockpad_demo"
   npm run demo-data
   ```
   It prints the bill, item and booking numbers the demo plan uses.

To recreate it on a later day, leave window 1 running and in window 2 run:
```
$pg = "C:\Program Files\PostgreSQL\18\bin"
& "$pg\dropdb.exe" -U postgres --force stockpad_demo
& "$pg\createdb.exe" -U postgres stockpad_demo
$env:DATABASE_URL="postgresql://postgres:PASSWORD@localhost:5432/stockpad_demo"
npx prisma db push
npm run demo-data
```

Always set `$env:DATABASE_URL` in the same window first: without it, `npx prisma db push` would
use the database in `.env`. The script refuses a database whose name does not contain "demo",
one that already has data, and one the running StockPad is not using.

## Development

```
npm run dev     # http://localhost:3000
npm run lint
npx tsc --noEmit
```

How money is counted, in one place: every rupee received is a `Payment` row (at sale,
later credit collections, booking advances); every rupee paid to a supplier after a
credit purchase is a `SupplierPayment`. A bill's balance is total − payments − refunds
adjusted against dues. Day closing is, per mode: received − expenses − purchases paid −
supplier payments − staff advances − refunds. Profit is counted before GST, so a refund on a
GST bill takes only its value before GST off profit. A sale or buyback reuses a customer only
when both the phone number and the name match (capitals and spaces aside), so a bill always
carries the name typed at the counter.

### Testing

Unit tests need no server: `npm run test:unit` (50 tests).

Four more suites run against a real StockPad server. **Only use a throwaway database**: the
tests create bills, purchases, staff and logins, and the first one refuses to run if the
database already has any bills or stock.

1. Create an empty database whose name contains "test", and build its tables from the same SQL
   files as the shop: `prisma\migrations\20260418160414_init\migration.sql`, `prisma\migration.sql`,
   `prisma\migration_v2.sql`, `prisma\migration_v3.sql`.
2. `npm run hash-password` and type `test-pass-123` twice. Then `npm run build` and start a
   server on the test database with that test login (PowerShell; these override `.env`):
   ```
   $env:DATABASE_URL="postgresql://postgres:PASSWORD@localhost:5432/stockpad_test"
   $env:ADMIN_EMAIL="tester@example.com"; $env:ADMIN_PASSWORD_HASH="<the hash it printed>"
   $env:NEXTAUTH_SECRET="any-long-random-text-for-the-test-server-only"; $env:NEXTAUTH_URL="http://localhost:3100"
   npx next start -p 3100
   ```
3. In a second window, with `TEST_DATABASE_URL` set to the same test database and `PSQL` to
   psql.exe if it is not on PATH:
   ```
   npm run test:e2e        # 202 checks: sales, GST, credit, bookings, returns, stock, salary, exports,
                           #   serial numbers, warranty, the bill, replacements, labels
   npm run test:users      # 121 checks: logins, roles, hidden costs, activity log, login pauses
   npm run test:browser    # 44 checks in headless Edge: every page under the security policy, a staff login
   npm run test:security   # 49 checks: headers, CSRF, input limits, CSV, invoice, login limits
   ```
   Run them once, in this order, on a freshly started server. The users and security suites
   make wrong logins on purpose and the server remembers them for 15 minutes, so to run them
   again, restart the server and start from a new empty test database.
