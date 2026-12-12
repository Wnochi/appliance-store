# SZKC Appliance Store project guide

This repository contains one appliance branch application with two interfaces. Customers browse appliances, place orders, track fulfillment, and request service. Staff use the dashboard to maintain the catalog, record payments, fulfill sales, receive stock, resolve claims, and report on branch activity. Both interfaces use the same branch records. The server supplies a different view according to the signed-in account.

## Start here in a new chat

1. Read the root [AGENTS.md](../AGENTS.md) for the current handoff. Use the task table below to choose the relevant sources.
2. Run commands from `appliance-app/`. Use Node.js 24 and the pnpm version pinned in [package.json](package.json). Open the browser at the exact address printed by the server. Cookies and the saved cart depend on the browser origin.
3. Use `pnpm rehearse` for local workflow changes. This gives you fictional records in an in-memory SQLite database you can edit freely. Use `pnpm rehearse --empty` to see genuinely empty screens.
4. Trace a business change through the UI, the shared API types, the server command, the domain rule, and the relevant tests. Trace a presentation-only change from the screen and its styles.
5. Run `pnpm test` and `pnpm build` for code changes. Exercise the affected journey in the isolated rehearsal if the behavior depends on browser state or navigation. Describe any hosted runtime checks still pending.

### Find the code for your task

| Task | Start reading | Follow through to |
| --- | --- | --- |
| Home, catalog, search, comparison, product details | [Shop.tsx](src/features/storefront/Shop.tsx), [shopping.ts](src/features/storefront/shopping.ts), [shop.css](src/features/storefront/shop.css) | [shopping.test.ts](src/features/storefront/shopping.test.ts), [product-photos.ts](src/features/storefront/product-photos.ts), [product attribution](public/products/SOURCES.md) |
| Cart, checkout, confirmation, receipt | [customer-store.tsx](src/app/customer-store.tsx), [Checkout.tsx](src/features/storefront/Checkout.tsx), [OrderPrint.tsx](src/features/storefront/OrderPrint.tsx) | [customer-domain.ts](src/shared/domain/customer-domain.ts), [domain.ts](src/shared/domain/domain.ts), [api.test.ts](server/api.test.ts) |
| Customer account, order tracking, service requests | [CustomerAccount.tsx](src/features/storefront/CustomerAccount.tsx), [http-api.ts](server/http-api.ts) | [customer-domain.test.ts](src/shared/domain/customer-domain.test.ts), [domain.test.ts](src/shared/domain/domain.test.ts), [api.test.ts](server/api.test.ts) |
| Staff navigation, protected routes, sign-in | [App.tsx](src/app/App.tsx), [CustomerAccount.tsx](src/features/storefront/CustomerAccount.tsx), [admin-auth.ts](src/features/admin/admin-auth.ts) | [store.tsx](src/app/store.tsx), [http-api.ts](server/http-api.ts), [admin-auth.test.ts](src/features/admin/admin-auth.test.ts) |
| Staff product, stock, sales, customer, payment, purchase, supplier, or claim screens | [Operations.tsx](src/features/admin/Operations.tsx) | [operations.ts](server/operations.ts), [domain.ts](src/shared/domain/domain.ts), [operations.test.ts](server/operations.test.ts) |
| Dashboard indicators and audit history | [Dashboard.tsx](src/features/admin/Dashboard.tsx), [Activity.tsx](src/features/admin/Activity.tsx) | [domain.ts](src/shared/domain/domain.ts), [reporting.ts](src/features/reporting/reporting.ts), [http-api.ts](server/http-api.ts) |
| Report dates, metrics, CSV, or sales summary API | [Reports.tsx](src/features/reporting/Reports.tsx), [reporting.ts](src/features/reporting/reporting.ts), [SalesExport.tsx](src/features/reporting/SalesExport.tsx) | [sales-summary.ts](src/features/reporting/sales-summary.ts), [sales-detail.ts](src/features/reporting/sales-detail.ts), [reporting.test.ts](src/features/reporting/reporting.test.ts) |
| SQLite, Supabase, concurrent writes | [branch-store.ts](server/branch-store.ts), [api.ts](server/api.ts), [database.ts](server/database.ts) | [Supabase migrations](supabase/migrations), [concurrency.test.ts](server/concurrency.test.ts) |
| Deployment or authentication handoff | [worker.ts](server/worker.ts), [production.ts](server/production.ts), [start.ts](server/start.ts) | [Cloudflare guide](CLOUDFLARE.md), [Node deployment guide](DEPLOYMENT.md), [SSO guide](SUPERADMIN-SSO.md) |
| Shared styles, loading, dialogs, keyboard behavior | [main.tsx](src/app/main.tsx), [app styles](src/app/styles), [shared UI](src/shared/ui) | [LoadingUI.tsx](src/shared/ui/LoadingUI.tsx), [interaction.test.ts](src/shared/ui/interaction.test.ts) |

## How the app starts

1. [index.html](index.html) loads [main.tsx](src/app/main.tsx). React mounts the app with providers for the API workspace and customer UI state.
2. [StoreProvider](src/app/store.tsx) fetches `GET /api/workspace`. It stores the latest successful response and chooses the staff or storefront data according to the hash route. Initial loading and request errors have a dedicated UI. Authentication and successful commands refresh the workspace. Open staff screens also refresh periodically, and visible windows refresh on focus or visibility changes subject to request spacing. A sequence counter keeps late responses from replacing newer data.
3. [CustomerProvider](src/app/customer-store.tsx) manages the cart and cart drawer. The cart is stored in the browser as product IDs and quantities. The server rechecks prices, product status, and stock at order creation.
4. [App.tsx](src/app/App.tsx) listens for hash changes and chooses the storefront or staff shell. Major screens load lazily. [Shop.tsx](src/features/storefront/Shop.tsx) interprets storefront paths and search parameters. Staff navigation selects the dashboard, reports, activity, or an operations view.

| Browser entry | What it opens |
| --- | --- |
| `/#shop` or `/` | Storefront home |
| `/#shop/catalog` | Catalog with filters and search state in the hash query |
| `/#shop/product/<id>` | Product detail |
| `/#shop/cart`, `/#shop/checkout` | Cart and checkout |
| `/#shop/sign-in`, `/#shop/register` | Shared sign-in and customer registration |
| `/#shop/account`, `/#shop/orders`, `/#shop/service` | Customer profile, transactions, and service |
| `/#admin/login` | Staff entry URL. The shell sends signed-out users to the shared sign-in screen with a validated staff return route. |
| `/#admin/dashboard`, `/#admin/orders`, `/#admin/reports` | Representative staff pages. See the navigation list in `App.tsx` for all staff sections. |

The part after `#` is handled by React in the browser. Server routes start with `/api/` or, on hosted runtimes, include `/healthz`. Start with `App.tsx` when a link leads to the wrong screen, and with `http-api.ts` when a real HTTP request fails.

## How a business change reaches storage

1. A screen calls `useStore().mutate(command, message, audience)`. The command shape is defined in [api-types.ts](src/shared/domain/api-types.ts). The browser sends the command, audience, and a request ID to `POST /api/commands`.
2. [http-api.ts](server/http-api.ts) checks the request origin and content type, resolves sessions from cookies, checks the audience, and opens a branch change. The session determines the caller's role and customer identity. The browser's audience field selects which session to use.
3. [operations.ts](server/operations.ts) dispatches by command type and validates inputs. [domain.ts](src/shared/domain/domain.ts) and [customer-domain.ts](src/shared/domain/customer-domain.ts) implement workflow transitions, stock calculations, and customer ownership checks.
4. The store commits the updated database and request receipt together. The receipt keys a request to the browser and request ID and stores a fingerprint that includes the caller and command. Repeating an already-committed request can return its original result. The browser keeps the same request ID for an ambiguous failure and suppresses simultaneous duplicate submits. Validation failures allow a fresh attempt after correction.
5. On success, the UI refreshes `/api/workspace` and displays feedback. Checkout uses the returned order ID to open confirmation. A refresh failure after a successful command can leave the UI stale even though the write committed.

### HTTP routes and data visibility

| Method and path | Contract |
| --- | --- |
| `GET /api/workspace` | Returns the public or customer storefront projection, optional staff data, each session summary, and demo capability flags. It also establishes the browser cookie used for command receipts. |
| `POST /api/sign-in` | Verifies credentials, issues the selected audience's session cookie, and returns the audience. |
| `POST /api/register` | Creates the customer and password credential within a branch change, then issues a customer session. |
| `POST /api/sign-out` | Removes the selected audience's session and clears its cookie. |
| `POST /api/commands` | Executes a supported command in the chosen audience. Checkout requires a customer session. |
| `GET /api/branch-export` | Manager-only branch JSON download. The export carries business records and branch metadata. Treat it as private when it contains customer data. |
| `GET /api/sales-summary` | Public sales reporting response with date parameters. Read the current published fields and date examples in the [README sales API section](README.md#sales-summary-export-and-api). |
| `GET /api/sso` | Worker-specific redemption of a central superadmin handoff. |
| `GET /healthz` | Hosted runtime health route. A successful response alone leaves end-to-end credential and mutation flows unverified. |

The customer and staff cookies can coexist in one browser. Signing out one role affects that audience. Inspect `view()` in [http-api.ts](server/http-api.ts) for public and customer data projection. Storefront order and claim records are scoped to the signed-in customer. Staff data is returned only with a staff session. Non-managers receive an empty audit list, and warehouse views also redact customer emails and omit claims and installment records. When adding a field or entity, check each projection as well as the export and report routes. UI visibility and server authorization need separate verification.

The storefront projection uses the same `Database` type as the staff workspace. It removes product costs and supplier IDs and supplies synthetic stock movements. The server subtracts other customers' reservations before generating those movements. The shared stock calculation then subtracts the current customer's reservations from the orders they can see. Use the full staff workspace for physical inventory and historical movement reporting.

## Business records and rules

[types.ts](src/shared/domain/types.ts) describes the version 1 `Database` object. It contains arrays for products, customers, suppliers, orders, stock movements, purchases, claims, installments, and audit entries. The branch ID is `SZKC-APPLIANCE`. Product, customer, supplier, and transaction relationships use record IDs. Sales and purchase lines store the price and cost captured at creation so later catalog edits preserve historical amounts.

### Stock and order lifecycle

- **Physical on hand** is the sum of signed movements through the requested business date. Opening balances, receipts, returns, and positive adjustments increase it. Sales and negative adjustments decrease it.
- **Reserved** is the quantity on pending or processing orders that are still unfulfilled. **Available** is physical on hand minus reservations. `stockSnapshot()` calculates aggregates for screen rendering. Check [stock.test.ts](src/shared/domain/stock.test.ts) when changing the calculation.
- A new order is pending, unpaid, and unfulfilled. Checkout merges duplicate product lines, checks sellable quantity, copies current prices and costs, and creates the reservation through the order state. A cart alone holds no inventory.
- Manager or Sales records payment or a failed attempt. A failed attempt keeps the pending order and its reservation. Cash, GCash / Maya, and card are recorded methods. All start awaiting branch confirmation.
- Manager or Warehouse can prepare a paid order as Ready for Pickup or Out for Delivery, then fulfill it. Fulfillment marks the order completed and appends negative Sale movements. The reservation ends at fulfillment, so a fulfilled unit is counted once against availability.
- Manager or Sales can cancel an unpaid order. A customer can cancel their own unpaid order. Cancellation releases its reservation. Paid orders require the service and refund workflow.
- Pickup is free. Delivery fees are calculated server-side from the items subtotal. Compare `deliveryFeeFor()`, `total()`, and `orderTotal()` in [domain.ts](src/shared/domain/domain.ts) before changing any displayed or reported total. Older rows can lack a delivery fee.

For example, 10 physical units and a new 2-unit order give 8 available. Payment and preparation leave 10 physical and 2 reserved. Fulfillment leaves 8 physical and 0 reserved. Cancelling the unpaid order instead would restore 10 available.

### Staff operations and customer service

| Workflow | Rules to preserve |
| --- | --- |
| Product maintenance | Manager saves products. Models must be unique under case-insensitive comparison. Product photo metadata, featured selection, warranty, supplier, and specifications have server validation. Explicitly clearing a photo differs from omitting its field during an edit. |
| Purchasing | Manager creates, approves, or rejects purchase orders. Manager or Warehouse receives an approved purchase in full, once. Only receipt adds stock. |
| Stock adjustments | Manager or Warehouse records a signed whole-number adjustment with a reason. The server rejects adjustments that would make available stock negative. |
| Customer profiles | Manager or Sales maintains customer records. Customer self-service uses the ID from the session and validates the customer's mobile number when supplied. |
| Supplier maintenance | Manager saves supplier records. |
| Returns and warranties | Service intake checks the order, purchased item, ownership or staff role, eligibility, and competing claims. Returns use a seven-day policy for paid single-item, single-unit purchases. Warranty timing uses the product's recorded coverage. |
| Service resolution | Manager reviews, rejects, repairs a warranty claim, or restocks an approved return. Restocking adds a Return movement and records a refund date and payment status. Repair resolves a warranty request without a stock movement. |
| Installments | Historical records are retained. The review command reports that the workflow is unavailable pending agreed terms. |

### Dates and reporting

- [branch-date.ts](src/shared/domain/branch-date.ts) derives the branch business date in `Asia/Manila`. The fixture `DEMO_DATE` in `types.ts` anchors the sample dataset and some UI or export metadata. Check which date a screen uses before changing a date filter or a workflow.
- Gross sales are completed-order item totals by order date. Gross collections use the payment date and include subsequently refunded orders. Refunds use the refund date. Older refunds without a refund date are excluded from dated refund totals.
- Product, brand, and category reports combine saved transaction prices with catalog classifications. Purchasing reports distinguish order date and receipt date. Historical stock is reconstructed from dated movements.
- [reporting.ts](src/features/reporting/reporting.ts) builds internal report tables. [sales-summary.ts](src/features/reporting/sales-summary.ts) and [sales-detail.ts](src/features/reporting/sales-detail.ts) build sales endpoint data. [SalesExport.tsx](src/features/reporting/SalesExport.tsx) presents the export view. Check these consumers together when changing a metric shared across screens or the API.
- CSV values should go through the shared escaping logic in [domain.ts](src/shared/domain/domain.ts) and [exports.ts](src/shared/exports.ts). Include boundary dates, refunds, and fee behavior when validating report totals.

## Runtime and storage map

| Runtime | Entry point | Data and sessions |
| --- | --- | --- |
| Isolated rehearsal | `pnpm rehearse` → [local-preview.ts](scripts/local-preview.ts) | In-memory SQLite on 4178. Empty mode uses 4179. `--test-payments` uses 4180 and shows test-mode payment UI. Records disappear when the process ends. |
| Vite development or build preview | `pnpm dev` or `pnpm preview` → [vite.config.ts](vite.config.ts) | Attaches the same Node API as middleware. Defaults to local SQLite but can select Supabase through environment settings. |
| Hosted Node | `pnpm start` → [start.ts](server/start.ts) → [production.ts](server/production.ts) | Serves built assets and the API. See [DEPLOYMENT.md](DEPLOYMENT.md) for settings, persistent sessions, and recovery. |
| Cloudflare Worker | [wrangler.jsonc](wrangler.jsonc) → [worker.ts](server/worker.ts) | Serves built assets from `dist`, stores sessions and redeemed SSO handoffs in D1, and reads branch business data from Supabase. Checked-in config selects relational storage and enables business writes. |

[api.ts](server/api.ts) wires Node storage and authentication to the shared HTTP handler. [database.ts](server/database.ts) opens SQLite, manages transactions, and seeds local demo records when appropriate. `SZKC_DB_PATH` selects the SQLite file. The seed lives in [seed.ts](src/shared/domain/seed.ts).

[branch-store.ts](server/branch-store.ts) gives the HTTP layer a common read/change interface. Supabase has a legacy snapshot mode and a relational mode. In relational mode the app still works with a `Database` snapshot in memory. The database RPCs assemble it on read and apply it on write. A revision check detects concurrent writes so the adapter can reload current state and retry. Changes such as checkout must validate against the transaction's current snapshot. Keep external side effects outside a callback the storage layer may rerun.

The schema for relational records, credentials, and request receipts is in [the relational migration](supabase/migrations/202611220002_empty_relational_store.sql). D1 authentication tables use [a separate migration](cloudflare/migrations/0001_auth_sessions.sql). Inspect both storage paths when changing the data contract. Older stored records may omit fields that later versions introduced, such as delivery, payment, refund, or receipt metadata.

For deployment, follow the [Cloudflare guide](CLOUDFLARE.md) or [Node guide](DEPLOYMENT.md) and use the tracked `.dev.vars.example` or `.env.example` for configuration names. Keep secrets on the server. Local Wrangler can still use a remote Supabase project. The Worker write switch controls business registration and commands. For a local write rehearsal with guaranteed isolation, use the in-memory rehearsal command.

### Central handoff and repository data

- The Worker implementation supports an SSO handoff for one designated central superadmin to the branch Manager account. [superadmin-sso.ts](server/superadmin-sso.ts) verifies the handoff, and [worker.ts](server/worker.ts) records redemption and creates a staff session. Use the [SSO deployment guide](SUPERADMIN-SSO.md) and root [handoff](../AGENTS.md#open-handoff) for the central maintainer's steps and live verification status.
- The Manager branch export is a manual data handoff. The SSO path provides sign-in. The public sales endpoint provides reporting data. Check the instructions for the specific integration before assuming it syncs branch records.
- [demo-catalog](demo-catalog) contains catalog input and review files. [public/products](public/products) contains served assets and attribution. [supabase/migrations](supabase/migrations) records database schema and historical data work. Local fixture counts and dates can differ from a selected Supabase environment.
- Read [README catalog and history sections](README.md#existing-supabase-catalog) before running data scripts. `inspect:history` is for inspection. Import and apply scripts that accept `--apply` can persist changes to the selected backend. Read the script and confirm its target before using that flag. The catalog verification script creates and fulfills an order.
- A `.patch` file is an artifact. Runtime behavior comes from the actual app entry points and imports. Check those before treating a proposed patch as a shipped feature.

## Rehearse and verify

From `appliance-app/`, install the pinned dependencies and run the checks.

```powershell
pnpm install --frozen-lockfile
pnpm test
pnpm build
pnpm rehearse
```

1. In the rehearsal storefront, place one in-stock product in the cart. Register a fictional account, complete pickup checkout, and record the order ID. Expect Pending payment.
2. Sign in as staff via `/#admin/login` using the local demo accounts shown by the sign-in UI. Find the order. Record payment, prepare pickup, and fulfill it. Reopen customer orders and verify its completed status.
3. Compare inventory before checkout, after checkout, and after fulfillment. Check both reserved and physical units. For a cancellation change, exercise a separate unpaid order.
4. For a purchase change, create or use a pending purchase order, approve it, and receive it. Compare inventory before approval and after receipt. For a service change, start from a completed purchase eligible for the intended type of claim.
5. For auth or API changes, check signed-out access, customer ownership, target staff roles, and simultaneous customer/staff sessions. For write changes, also check repeated submission and concurrent stock claims. Use [production.test.ts](server/production.test.ts) and [superadmin-sso.test.ts](server/superadmin-sso.test.ts) for hosted HTTP and handoff verification logic.

When a check fails, locate the symptom before editing. An empty catalog can mean an empty backend or an active filter. A hidden staff action can mean the wrong staff role. A rejected command can mean missing browser/session cookies, a stale order state, or paused writes. A mismatch in totals can come from comparing subtotal, total with delivery, dated payment collections, or completed sales. Inspect the workspace request, source rule, and runtime configuration relevant to that symptom. Avoid logging session tokens, secret values, or private customer data.

The standard test command runs the explicit list in [package.json](package.json). For a focused test, use Node's test runner with the same TypeScript flag, for example `node --experimental-strip-types --test server/api.test.ts`. A local build checks TypeScript and Vite bundling. Confirm Worker/D1/Supabase behavior separately when a change depends on those services.
