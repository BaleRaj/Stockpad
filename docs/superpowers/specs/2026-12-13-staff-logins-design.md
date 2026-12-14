# Staff logins and activity log: design

Status: approved in conversation on 2026-12-13 (three roles; staff sell only).

## Why

The shop owner wants employees to bill customers without seeing what each unit cost, and to
know who did what when cash or stock does not add up. Today everyone shares the single owner
login, so every action looks like the owner's.

## Goals

- A login per person, with one of three roles. Permissions are enforced by the server.
- Cost price, margin, profit and stock value are never sent to a staff login.
- An activity log of every change, refund, price change, export download and login attempt,
  in plain words, with who and when.
- Switching a login off, changing its role or resetting its password logs that person out
  on every device at once.

## Non-goals

- Choosing permissions per person (option C). Two-step login. Password reset by SMS or email.
- Linking logins to the wages and attendance list under Expenses & staff. That list stays
  separate.

## Anti-goals (a failure even if it "works")

- Costs hidden only on screen while the server still sends them.
- The owner able to lock themselves out.
- Log entries that can be edited or deleted from the app.
- Breaking the existing owner login in `.env`.

## Approaches considered

What a staff login can do:

- **A. Sell only (picked by the owner):** staff never see a cost, and refunds stay with
  managers.
- B. Run the counter: adds returns and buybacks. Staff would see buyback costs and could
  give refunds.
- C. Tick boxes per person: most flexible, more to set up and easier to get wrong.

How it is built:

- **Permissions** come from a fixed role-to-permission map, checked by the shared API guard
  (`withAuth`) on every route method (picked). The alternative was ad-hoc checks inside each
  handler, which are easy to miss.
- **Cost hiding** is done on the server (picked). The staff-visible handlers (dashboard,
  items, item counts, item history, orders, bookings) leave cost fields out, and a central
  filter in `withAuth` removes known cost keys from any JSON sent to a login without the
  "see costs" permission. Hiding them in the UI only was rejected because the data would
  still reach the browser.
- **Activity capture** is done by `withAuth`, which writes a log entry after every successful
  change (picked). Handlers add a plain-words summary through a helper; anything without one
  still gets a generic entry, so nothing is missed. Database triggers were rejected because
  they don't know who acted. Calling the log only explicitly was rejected because a call is
  easy to forget.
- **Sessions** stay as NextAuth JWTs, with a session version checked against the database on
  every API call (picked). Database sessions were rejected as a bigger change for the same result.

## Design

### Roles

| | Owner | Manager | Staff |
|---|---|---|---|
| New sale, bookings (create, take payment), Bills & dues (view, receive payment), invoices | ✓ | ✓ | ✓ |
| Inventory: view stock, print labels | ✓ | ✓ | ✓ |
| See cost, margin, profit, stock value | ✓ | ✓ | |
| Inventory: add, edit, damage, restore | ✓ | ✓ | |
| Returns and refunds, booking cancel with refund | ✓ | ✓ | |
| Purchases, buybacks, supplier payments | ✓ | ✓ | |
| Expenses, staff wages and attendance, day closing, company analysis, reports and exports | ✓ | ✓ | |
| Companies: add, edit, delete (search is open to all) | ✓ | ✓ | |
| Settings, security checklist | ✓ | | |
| Users page and activity log | ✓ | | |

### Logins

- The `.env` owner (ADMIN_EMAIL with ADMIN_PASSWORD_HASH) stays as the master key. It is
  always Owner and is not stored in the database, so it cannot be switched off.
- Database logins have a name, a username (3 to 30 characters: small letters, digits, `.`,
  `_`, `-`, and no `@`, so it can never clash with the owner email), a scrypt password hash,
  a role, active on or off, a session version and a last-login time. Logins are never
  deleted; they are switched off.
- The login page asks for "Email or username".
- Wrong-password limits within 15 minutes: 5 per username, 10 per device, 30 in total.
  Devices that are already logged in keep working.
- Passwords for database logins must be at least 8 characters, must not contain the
  username, and must not be an obvious one (all one character, a run like 12345678, or
  "password").

### Pages

- **Users** (owner only, Setup menu): a list with name, username, role, status and last login.
  The owner can add a login, change name or role, reset the password and switch it off or on.
  The `.env` owner is shown first, read-only. Owners cannot demote or switch off their own login.
- **Activity log** (owner only): newest first, grouped by day. Filters for person, type
  (sales and payments, stock, purchases, money, returns, logins, users and settings) and dates,
  plus a search. Older entries load on request.
- **My account** (everyone, from the sidebar footer): shows your name and role, and lets
  database logins change their own password. The `.env` owner is told to use
  `npm run hash-password`.
- **Menu:** shows only the pages the role can open. Opening any other page redirects to the
  dashboard; the API answers 403.
- **Staff views:** the dashboard has no margin, profit, month result, stock value or supplier
  dues. New sale has no margin line. Bills has no margin and no return link. Inventory has no
  cost column, no add, edit or damage buttons, and item history without cost. Bookings has no
  cancel. The New sale buyer search has no "add company" link.

### Activity log entry

Each entry records the time, who (id, name and role, copied so history survives later
changes), the action (for example `sale.create`), a summary in plain words, the affected
record (type and id), details (for example before and after prices), and the IP address.
Login successes and failures are logged from the login check; logouts are logged too. The
app has no way to edit or delete entries, and `scripts/db-app-role.sql` removes UPDATE and
DELETE on the table from the app's database account.

### Upgrade

New sections are added to `prisma/migration_v3.sql`, which the client has not run yet and
which is safe to re-run. The schema goes into `schema.prisma`. The README covers how to add
users.

### Tests

A new `tests/users.mjs` covers:

- the permission matrix for each role;
- that no cost fields appear in staff replies;
- instant logout on switch-off, role change and password reset;
- the actor names in the log and that the log is owner-only;
- per-username lockout.

The browser suite gains a staff-login pass (menu, dashboard, redirects).

## Left to the builder

Exact labels and wording, activity type grouping, page size of the log, and the visual
details of the new pages, all following the existing design system.
