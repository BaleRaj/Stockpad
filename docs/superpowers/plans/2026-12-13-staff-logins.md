# Staff Logins and Activity Log Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give each person in the shop their own login with an Owner, Manager or Staff role.
The server enforces each role's permissions, staff never receive cost data, and an owner-only
activity log records who did what.

**Architecture:**

- A self-contained permission map (`lib/permissions.ts`) is shared by the proxy, the API guard
  and the UI.
- The API guard `withAuth(handler, permission)` does four things on every call: it loads the
  actor from the JWT, checks the session version in the database, records an activity entry
  after each successful change, and strips cost keys from JSON sent to roles without
  `see_costs`.
- Database logins live in a new `User` table. The `.env` owner stays as the master key.

**Tech Stack:** Next.js 16.5 (App Router, `proxy.ts`), NextAuth 4 (JWT), Prisma 5 + PostgreSQL,
zod 4, Tailwind 4, `node:test` for unit tests, the existing `tests/*.mjs` integration suites.

**Spec:** `docs/superpowers/specs/2026-12-13-staff-logins-design.md`

## Global Constraints

- Roles are `OWNER`, `MANAGER` and `STAFF`. Staff permissions are `sell` and `view_stock` only.
  Managers get everything except `settings` and `users`.
- Wrong-password limits within 15 minutes: 5 per username, 10 per device, 30 in total.
- Database-login passwords: at least 8 characters, must not contain the username, and must not
  be all one character, a run like `12345678`/`abcdefgh`, or contain "password".
- Usernames: 3 to 30 characters from `a-z 0-9 . _ -`, saved trimmed and in lowercase, never
  containing `@`.
- The `.env` owner has the id `owner` and the role `OWNER`. It is never stored in the database
  and cannot be switched off.
- Sessions last 12 hours (unchanged). A change of role, password or active state increments
  `session_version`.
- Database changes are appended to `prisma/migration_v3.sql` as idempotent sections. Never run
  `prisma migrate dev`.
- Copy rules: sentence case, plain words, no middle-dot meta strings, no arrows on links.
- No commits: the owner commits when they choose.
- Before writing route or proxy code, read the relevant guide in `node_modules/next/dist/docs/`
  (AGENTS.md).

## Review Focus

1. **Owner changes a staff role while that person is mid-sale.** Their next save gets 401 and
   the page sends them to the login, not a silent failure. Tested in Task 4 (`users.mjs`:
   "role change logs out").
2. **An owner tries to demote or switch off their own database login.** They get a 400 with a
   reason. Tested in Task 6.
3. **The same username differs only in case or spaces** (`" Ravi"` and `"ravi"`). It is saved
   as `ravi`, and a duplicate gives a 409. Tested in Task 6.
4. **A staff member types a manager page's address** (`/purchase`). The page redirects to
   `/dashboard` and the API answers 403. Tested in Task 4 (API) and Task 8 (browser).
5. **A route added later forgets cost hiding.** The central filter still removes cost keys.
   Tested in Task 5: every staff-reachable GET reply is scanned for cost keys.

---

## Test server recipe (used by every "Run" step below)

1. Fresh throwaway database: build it from the init migration, `migration.sql`,
   `migration_v2.sql` and `migration_v3.sql`, then `scripts/db-app-role.sql`.
2. `npx prisma generate`, then `npm run build`.
3. Start `next start -p 3100` with a test login: `ADMIN_EMAIL=tester@example.com` and
   `ADMIN_PASSWORD_HASH` set to the hash of `test-pass-123`.
4. Run the suites in this order: `test:e2e`, `test:users`, `test:browser`, `test:security`.

## Files

| File | Responsibility |
|---|---|
| `lib/permissions.ts` (new) | Roles, permissions, `can()`, page access map, role labels. No imports. |
| `lib/redact.ts` (new) | `redactCosts()`, which deep-removes cost keys. No imports. |
| `lib/password.ts` | Adds `userPasswordProblems()`. |
| `lib/users.ts` (new) | Username rules and the `Actor` type. |
| `lib/activity.ts` (new) | `writeActivity()`. Server only. |
| `lib/activity-groups.ts` (new) | Activity type groups used by the API filter and the page. No imports. |
| `lib/require-auth.ts` | `withAuth(handler, permission)` and `AuthContext`. |
| `lib/auth.ts` | The `.env` owner and database logins, the lockout, JWT/session callbacks, login activity. |
| `types/next-auth.d.ts` (new) | Adds `uid`, `role`, `sv` and `username` to the session and JWT types. |
| `proxy.ts` | Page access by role. |
| `prisma/schema.prisma`, `prisma/migration_v3.sql`, `scripts/db-app-role.sql` | The `User` and `ActivityLog` tables. |
| `app/api/users/route.ts`, `app/api/users/[id]/route.ts`, `app/api/account/password/route.ts`, `app/api/activity/route.ts` (new) | New APIs. |
| All existing `app/api/**/route.ts` | Permission per method and activity summaries. |
| `components/useAccess.ts` (new), `components/AppShell.tsx`, `components/icons.tsx` | Role-aware menu and footer. |
| `app/users/page.tsx`, `app/activity/page.tsx`, `app/account/page.tsx` (new) | New pages. |
| `app/{dashboard,sale,orders,inventory,bookings,login,settings}/page.tsx`, `components/CompanySearch.tsx`, `lib/api-client.ts` | Staff views and the 401 redirect. |
| `tests/unit/*.test.mjs`, `tests/users.mjs` (new), `tests/browser.mjs` | Tests. |
| `README.md`, `package.json` | Docs and the `test:unit` / `test:users` scripts. |

---

### Task 1: Permissions, cost filter and password rules

**Files:**
- Create: `lib/permissions.ts`, `lib/redact.ts`, `lib/activity-groups.ts`
- Modify: `lib/password.ts`
- Test: `tests/unit/permissions.test.mjs`, `tests/unit/redact.test.mjs`, `tests/unit/password.test.mjs`

**Interfaces:**
- Produces:
  - `type Role = "OWNER" | "MANAGER" | "STAFF"`
  - `type Permission = "sell" | "view_stock" | "see_costs" | "manage_stock" | "returns" | "purchases" | "money" | "companies" | "settings" | "users"`
  - `type Access = Permission | "signed_in"`
  - `can(role: Role | null | undefined, p: Access): boolean`
  - `pageAccess(pathname: string): Access | null` (`null` means a public page)
  - `ROLE_LABEL: Record<Role, string>`
  - `ROLE_HELP: Record<Role, string>`
  - `COST_KEYS: ReadonlySet<string>`
  - `redactCosts<T>(value: T): T`
  - `userPasswordProblems(password: string, username: string): string[]`
  - `ACTIVITY_GROUPS: { key: string; label: string; prefixes: string[] }[]`

- [ ] **Step 1: Write the failing unit tests.** Use `node:test` with `assert`, importing the `.ts` files by relative path.

```js
// permissions
assert.equal(can("STAFF", "sell"), true);
assert.equal(can("STAFF", "see_costs"), false);
assert.equal(can("MANAGER", "purchases"), true);
assert.equal(can("MANAGER", "users"), false);
assert.equal(can("OWNER", "users"), true);
assert.equal(can(null, "signed_in"), false);
assert.equal(pageAccess("/purchase"), "purchases");
assert.equal(pageAccess("/users"), "users");
assert.equal(pageAccess("/activity"), "users");
assert.equal(pageAccess("/account"), "signed_in");
assert.equal(pageAccess("/inventory"), "view_stock");
assert.equal(pageAccess("/login"), null);

// redact
const out = redactCosts({ a: 1, cost_price: "5", items: [{ profit: 2, item: { cost_price: "9", sku: "X" } }] });
assert.deepEqual(out, { a: 1, items: [{ item: { sku: "X" } }] });

// password
assert.deepEqual(userPasswordProblems("Counter#2026", "ravi"), []);
// each of these returns at least one problem:
// "short1", "ravi-2026-pass" (username "ravi"), "11111111", "12345678", "abcdefgh", "mypassword1"
```

- [ ] **Step 2: Run them to make sure they fail.** Run `node --test tests/unit/`. Expected: FAIL, because the modules don't exist yet.

- [ ] **Step 3: Implement.**
  - **Page map:**
    - `/dashboard`, `/sale`, `/bookings`, `/orders`: `sell`
    - `/inventory`: `view_stock`
    - `/returns`: `returns`
    - `/purchase`: `purchases`
    - `/summary`, `/expenses`, `/analysis`, `/reports`: `money`
    - `/masters`: `companies`
    - `/settings`: `settings`
    - `/users`, `/activity`: `users`
    - `/account`: `signed_in`
    - Anything else that isn't public (including `/`): `sell`
  - **`COST_KEYS`:** `cost_price`, `total_cost`, `cost`, `costValue`, `cost_value`, `profit`, `margin`, `repair_cost`.
  - **`ACTIVITY_GROUPS`:**
    - Sales and payments: `sale.`, `payment.`, `booking.create`, `booking.payment`
    - Returns and refunds: `return.`, `booking.cancel`
    - Stock: `item.`
    - Purchases: `purchase.`, `supplier.`
    - Money and staff: `expense.`, `worker.`, `attendance.`, `export.`
    - Logins: `login.`, `logout`, `account.`
    - Users, companies and settings: `user.`, `company.`, `settings.`

- [ ] **Step 4: Run the tests to make sure they pass.** Run `node --test tests/unit/`. Expected: all pass. `npx tsc --noEmit` reports 0 errors.

### Task 2: Database tables

**Files:**
- Modify: `prisma/schema.prisma`, `prisma/migration_v3.sql` (add sections 14 and 15), `scripts/db-app-role.sql`

**Interfaces:**
- Produces:
  - Prisma `enum UserRole { OWNER MANAGER STAFF }`
  - Prisma `model User`, with fields:
    - `id`, `name`, `username` (`@unique`), `password_hash`, `role` (default `STAFF`)
    - `active` (default true), `session_version` (Int, default 0), `last_login_at` (optional)
    - `createdAt`, `updatedAt`
  - Prisma `model ActivityLog`, with fields:
    - `id`, `at` (default now), `actor_id`, `actor_name`, `actor_role`, `action`, `summary`
    - `entity_type?`, `entity_id?`, `details` (`Json?`), `ip?`
    - indexes on `at`, `[actor_id, at]` and `[entity_type, entity_id]`

- [ ] **Step 1: Write the SQL and the schema.** The SQL must be idempotent: `CREATE TYPE` inside a `DO` block, and `CREATE TABLE`/`CREATE INDEX IF NOT EXISTS`. Add one more DO block: if the role `stockpad_app` exists, revoke UPDATE and DELETE on `ActivityLog` from it. Add the same revoke to `db-app-role.sql`, after the grants.
- [ ] **Step 2: Verify on the test database.** Apply `migration_v3.sql` twice. Expected: no errors. `prisma migrate diff --from-url <test db> --to-schema-datamodel prisma/schema.prisma` shows nothing for `User` or `ActivityLog`. As `stockpad_app`, `INSERT` into `ActivityLog` works, while `UPDATE` and `DELETE` give "permission denied".
- [ ] **Step 3: Generate the client.** Run `npx prisma generate`. Expected: "Generated Prisma Client".

### Task 3: Logins

**Files:**
- Create: `lib/users.ts`, `lib/activity.ts`, `types/next-auth.d.ts`, `tests/users.mjs`
- Modify: `lib/auth.ts`, `app/login/page.tsx`, `lib/api-client.ts`, `package.json` (add `test:users`)

**Interfaces:**
- Consumes: `Role`, `userPasswordProblems` (Task 1); `User`, `ActivityLog` (Task 2).
- Produces:
  - `type Actor = { id: string; name: string; role: Role; username?: string }`
  - `ENV_OWNER_ID = "owner"`
  - `normalizeUsername(s: string): string`
  - `usernameProblem(u: string): string | null`
  - `writeActivity(actor: Actor | { id: string; name: string; role: string }, entry: ActivityEntry, ip?: string): Promise<void>`
  - `type ActivityEntry = { action: string; summary: string; entityType?: string; entityId?: string; details?: unknown }`
  - JWT claims `uid`, `role`, `sv` and `username`; `session.user` gets `{ id, name, role, username?, email? }`

- [ ] **Step 1: Write the failing tests in `tests/users.mjs`.** It refuses to run unless the business name is "Test Traders".
  - As the `.env` owner, `POST /api/users` creates `{ name: "Ravi", username: " Ravi ", role: "STAFF", password: "Counter#2026" }`. It returns 201 with username `ravi`.
  - Staff can log in with username `RAVI` (any case).
  - A wrong password for `ravi` is refused.
  - After 5 wrong passwords for `ravi`, logins for `ravi` are paused, while a manager login still works.
  - The owner's `GET /api/activity?group=logins` shows `login.failed` with actor name `ravi` and `login.success` for Ravi.
- [ ] **Step 2: Run the tests to make sure they fail.** Use the test server recipe and run `npm run test:users`. Expected: FAIL, because the `POST /api/users` endpoint doesn't exist yet.
- [ ] **Step 3: Implement the login check in `lib/auth.ts`.**
  - An identifier containing `@` checks the `.env` owner. Anything else is looked up as a username in the database: the login must be active and its scrypt hash must match.
  - Unknown usernames still run one scrypt check, so the response time doesn't reveal whether a username exists.
  - Lockout keys are `user:<id>`, `ip:<ip>` and `all`. A login is refused whenever any of them is over its limit.
  - On success, set `last_login_at` and log `login.success`.
  - On failure, log `login.failed` with the summary `Wrong password for "<u>"` or `Unknown login name "<u>"`. When a limit is reached, also log `login.locked`.
  - Use `events.signOut` to log `logout`.
- [ ] **Step 4: Change the login page.** The label is "Email or username" on an `input type="text" autoComplete="username"`; the credential key stays `email`.
- [ ] **Step 5: Handle 401 in `lib/api-client.ts`.** It sends the browser to `/login?next=<current path>`.
- [ ] **Step 6: Make the login tests pass.** These need Task 6's users API; run them once Task 6 is done.

### Task 4: The API guard and page access

**Files:**
- Modify: `lib/require-auth.ts`, `proxy.ts`
- Test: `tests/users.mjs`

**Interfaces:**
- Consumes: `can`, `pageAccess`, `redactCosts` (Task 1); `Actor`, `writeActivity` (Task 3).
- Produces:
  - `withAuth<C>(handler: (req: NextRequest, ctx: C, auth: AuthContext) => Promise<Response>, access: Access): (req, ctx) => Promise<Response>`
  - `type AuthContext = { actor: Actor; can(p: Access): boolean; log(entry: ActivityEntry): void }`

- [ ] **Step 1: Add the failing tests.**
  - Staff gets 403 on all of these:
    - `GET /api/summary`, `POST /api/purchases`, `GET /api/expenses`, `POST /api/returns`
    - `GET /api/users`, `GET /api/activity`, `PUT /api/settings`, `GET /api/export/sales`
  - Staff gets 200 or 201 on: `GET /api/items`, `POST /api/orders`, `POST /api/orders/:id/payments`, `POST /api/bookings`, and the invoice.
  - Staff opening `/purchase` gets a 307 to `/dashboard`.
  - After the owner PATCHes Ravi's role to `MANAGER`, Ravi's old cookie gets 401 on `GET /api/items`.
  - After the owner switches the login off, the cookie gets 401 and a new login is refused.
- [ ] **Step 2: Run the tests to make sure they fail.** Expected: the 403 checks fail, because staff currently get 200.
- [ ] **Step 3: Implement `withAuth`.** Its steps, in order:
  1. the cross-site check, as today;
  2. the token check;
  3. resolve the actor: `uid === "owner"` is the `.env` owner; otherwise load the `User` and return 401 "Your login was changed or switched off. Please log in again." if it is missing, inactive or its `sv` differs;
  4. `can(access)`, otherwise 403 "Your login can't do this. Ask the owner.";
  5. run the handler;
  6. if `res.ok`, write the entry set with `auth.log`, or for POST, PUT, PATCH or DELETE without one, a generic entry `{ action: "<method> <path>", summary: "Saved changes (<METHOD> <path>)" }`;
  7. if the response is JSON and the actor can't `see_costs`, return `redactCosts(body)` with the same status and headers.
  - Log-write errors are printed to the server log and never change the response.
- [ ] **Step 4: Implement page access in `proxy.ts`.** If `pageAccess(path)` is set and `can(token.role, access)` is false, redirect to `/dashboard`. A token without a `role` goes to `/login`.
- [ ] **Step 5: Run the tests.** Expected: they pass once Task 5 has set the access for every route.

### Task 5: Permissions and activity on every existing route

**Files:**
- Modify: every `app/api/**/route.ts` except `auth`
- Test: `tests/users.mjs`

**Interfaces:**
- Consumes: `withAuth(handler, access)`, `auth.log(entry)`, `auth.can()` (Task 4).

Access per method:

| Route | Access |
|---|---|
| `orders` (GET, POST); `orders/[id]/payments` (POST); `orders/[id]/invoice` (GET) | `sell` |
| `bookings`, `bookings/[id]` (all); `dashboard` (GET); `companies` (GET) | `sell` |
| `items` (GET); `items/[id]` (GET); `items/counts` (GET); `barcode/[sku]` (GET) | `view_stock` |
| `items` (POST); `items/[id]` (PATCH); `damage` (all) | `manage_stock` |
| `returns` (all) | `returns` |
| `purchases` (all); `purchases/[id]/payments` (POST) | `purchases` |
| `expenses`, `workers`, `workers/[id]`, `workers/salary`, `attendance`, `summary`, `analysis`, `export/[kind]` (all) | `money` |
| `companies` (POST); `companies/[id]` (all) | `companies` |
| `settings` (GET) | `signed_in` |
| `settings` (PUT); `security` (GET) | `settings` |

- [ ] **Step 1: Add the failing tests.**
  - Every staff-reachable GET reply has no key in `COST_KEYS`, checked to any depth: dashboard, items, an item's history, counts, orders, bookings and a single booking.
  - The staff dashboard has no `month`, `payables` or `stock.costValue`.
  - Staff PATCH on a booking with `action: "cancel"` gets 403, while `action: "payment"` gets 200.
  - The activity log shows `sale.create` by Ravi with a summary containing the invoice number, and `item.update` by the manager with `details.selling_price` holding before and after values.
  - `GET /api/export/expenses` by the owner logs `export.download`.
- [ ] **Step 2: Run the tests to make sure they fail.**
- [ ] **Step 3: Implement.**
  - Wrap each route with its access, following the table.
  - In the dashboard handler, leave out `today.profit`, `month`, `payables` and `stock` values for actors who can't `see_costs`.
  - In the bookings PATCH, `cancel` requires `auth.can("returns")`.
  - Each changing handler calls `auth.log`, with a summary in plain words that names the record, for example:
    - `sale.create`: "Sold ITEM-104, ITEM-105 to Shree Traders for ₹38,500 (INV-0312, cash)"
    - `payment.receive`: "Received ₹5,000 for INV-0312 (UPI)"
    - `item.update`: "Edited ITEM-221: selling price ₹24,000 to ₹21,500"
    - `expense.delete`: "Deleted expense Tea, ₹120"
    - `export.download`: "Downloaded sales CSV, 1 Dec 2026 to 13 Dec 2026"
- [ ] **Step 4: Run the full test server recipe.** Expected: `test:e2e` 121/121, and `test:users` all pass.

### Task 6: Users, account and activity APIs

**Files:**
- Create: `app/api/users/route.ts`, `app/api/users/[id]/route.ts`, `app/api/account/password/route.ts`, `app/api/activity/route.ts`
- Test: `tests/users.mjs`

**Interfaces:**
- `GET /api/users` (`users`) returns `{ envOwner: { email }, users: UserRow[] }`, where `UserRow` has no hash.
- `POST /api/users` (`users`) takes `{ name, username, role, password }`. It returns 201, 409 for a duplicate, or 400 with the username or password problem.
- `PATCH /api/users/:id` (`users`) takes `{ name?, role?, active?, password? }`.
  - A change of `role`, `active` or `password` increments `session_version`.
  - Changing your own `role` or `active` gives 400 "You can't change your own role or switch off your own login".
- `POST /api/account/password` (`signed_in`) takes `{ current, next }`.
  - The `.env` owner gets 400 "The owner password is set in the .env file: run npm run hash-password".
  - A wrong current password gives 400.
  - On success it increments `session_version`.
- `GET /api/activity` (`users`) accepts the query `actor`, `group`, `from`, `to`, `q`, `before` (`<iso>_<id>`) and `limit` (default 50, maximum 200).
  - It returns `{ entries, next }`, newest first, with the cursor on `(at, id)`.

- [ ] **Step 1: Add the failing tests.**
  - Creating `" Ravi"` again gives 409.
  - The password `"ravi1234"` for `ravi` gives 400.
  - An owner-role database login trying to switch itself off gives 400.
  - After an owner password reset for Ravi, his old cookie gets 401 and the new password works.
  - Ravi changing his own password: a wrong `current` gives 400; with the right one, his old cookie gets 401 and the new password logs in.
  - Paging the activity log with `limit=2` across 5 or more entries returns no repeats and no gaps.
  - Managers and staff get 403 on `/api/activity` and `/api/users`.
- [ ] **Step 2: Run the tests to make sure they fail.**
- [ ] **Step 3: Implement the four routes.** Use zod schemas with the Global Constraints rules, `hashPassword` from `lib/password.ts`, and `readJson`. Each change is logged as `user.create`, `user.update`, `user.password_reset`, `user.activate`, `user.deactivate` or `account.password`.
- [ ] **Step 4: Run the tests to make sure they pass.** Expected: all of `test:users` passes.

### Task 7: Role-aware menu and the new pages

**Files:**
- Create: `components/useAccess.ts`, `app/users/page.tsx`, `app/activity/page.tsx`, `app/account/page.tsx`
- Modify: `components/AppShell.tsx`, `components/icons.tsx` (add `IconKey` and `IconHistory`)

**Interfaces:**
- `useAccess(): { ready: boolean; role: Role | null; name: string; isEnvOwner: boolean; can(p: Access): boolean }`

- [ ] **Step 1: Build the pages and menu.**
  - **Menu:** filtered by `can(pageAccess(href))`, with empty groups hidden. The Setup group gains "Users" and "Activity log".
  - **Footer:** shows the name and role label, a "My account" link and "Log out".
  - **Security banner:** fetched only when `can("settings")`.
  - **Users page:**
    - The `.env` owner row comes first and is read-only.
    - The table shows name, username, role, status and last login.
    - Modals for "Add login", "Edit", "Reset password" and "Switch off/on".
    - A short "What each role can do" panel built from `ROLE_HELP`.
  - **Activity page:**
    - Filters for person, type (from `ACTIVITY_GROUPS`), dates (Today, 7 days, 30 days, All) and search.
    - Entries grouped by day, showing time, person with role and summary.
    - "Show details" opens before/after values; "Load older" fetches more.
  - **Account page:** shows name and role, and a change-password form. After a change, the user is signed out and sent to `/login`.
- [ ] **Step 2: Check it in the browser suite (Task 8).**

### Task 8: Staff views and browser checks

**Files:**
- Modify:
  - `app/dashboard/page.tsx`: the Margin tile, the month panel, the stock value line and supplier dues show only with `can("see_costs")`.
  - `app/sale/page.tsx`: the margin line.
  - `app/orders/page.tsx`: margin, plus the return link (`can("returns")`).
  - `app/inventory/page.tsx`: the Cost column, add, edit and damage buttons (`can("manage_stock")`), and the cost line in history.
  - `app/bookings/page.tsx`: cancel (`can("returns")`).
  - `components/CompanySearch.tsx`: the "add company" link (`can("companies")`).
  - `app/settings/page.tsx`: account text.
  - `tests/browser.mjs`
- Test: `tests/browser.mjs`

- [ ] **Step 1: Add the failing browser checks.** These run as a staff login created through the API, with username `browser-staff`:
  - The menu has no "Purchases", "Reports & export", "Users" or "Activity log".
  - The dashboard text has no "Margin".
  - The inventory table has no "Cost" header.
  - Opening `/purchase` lands on `/dashboard`.
  - There are no policy violations.
  - The owner pass shows the Users and Activity log pages without errors.
- [ ] **Step 2: Run them to make sure they fail.** Then implement the page changes and run them again. Expected: pass.

### Task 9: Docs and full verification

**Files:**
- Modify: `README.md` (add the "Users and activity log" section, the upgrade note and the test order), `package.json` (`test:unit`), `.env.example` (comment)

- [ ] **Step 1: Write the docs.**
- [ ] **Step 2: Run the full verification.** Expected:
  - `node --test tests/unit/`: pass
  - `npx tsc --noEmit`: 0 errors
  - `npx eslint .`: 0 problems
  - `npm run build`: OK
  - The test server recipe: e2e 121/121, users all pass, browser all pass, security 46/46
  - `npm audit`: 0
