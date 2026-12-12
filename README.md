# SZKC Appliance Branch Dashboard and Storefront

For dedicated admin setup and credential recovery, see [Account management](ACCOUNT-MANAGEMENT.md).

New to the codebase? Start with the [Project guide](PROJECT-GUIDE.md) for architecture, request flows, business rules, and a task-by-task source map.

React and TypeScript storefront and staff workspace for the SZKC appliance branch. For the school project, use [Cloudflare Workers Free](CLOUDFLARE.md) with the existing Supabase relational store. The [Node deployment guide](DEPLOYMENT.md) documents the alternate server and Supabase backup and recovery.

The prepared [100-product catalog update](demo-catalog/expansion/README.md) retains the existing 20 products, adds 80 at zero stock, and maps products to 20 brand-named suppliers. Its [visual review](demo-catalog/expansion/review.html), source snapshot, bundled photos and offline validation are ready; no hosted import or deployment has been performed for this update.

## Run locally

Use Node.js 24 and pnpm. From `appliance-app`:

```sh
pnpm install
pnpm test
pnpm build
pnpm preview
```

Open the address printed by Vite. The default preview address is `http://127.0.0.1:4173/`. Frontend development uses `pnpm dev` at `http://127.0.0.1:5173/`. Use the same address throughout a browser session.

For safe mutation rehearsals, use `pnpm rehearse` at `http://127.0.0.1:4178`. It uses an in-memory SQLite backend and bypasses all environment-selected remote stores. `pnpm rehearse --empty` starts an empty backend at port 4179. These records disappear when the process stops. Normal `dev` and `preview` commands can connect to Supabase when local environment settings select it; they are not isolation controls.

Staff sign in at `/#admin/login`. Manager, sales, and warehouse accounts use the corresponding `SZKC_MANAGER_PASSWORD`, `SZKC_SALES_PASSWORD`, and `SZKC_WAREHOUSE_PASSWORD` server settings. Share account access privately. Customer registration and password sign-in use salted server-side hashes and HttpOnly sessions. Public credential panels and passwordless sample-account access have been removed. Guest access lasts until its session expires or the customer signs out.

## Included

- Figma-based dashboard layout, burgundy navigation, attention cards, green sales chart, summary metrics, recent orders, low-stock watchlist, category revenue, payment mix, category stock, and top sellers.
- Products, inventory, sales orders, customers, payments, purchasing, suppliers, returns and warranties, and historical reports.
- Product and contact forms, multi-item sales and supplier orders, stock reservations, staff-recorded payment outcomes, fulfillment, purchase approvals, verified full receipts, stock adjustments, and service requests.
- Reproducible sample transactions covering November 2023 through October 2026, plus current demo activity through November 17, 2026. Dashboard and reports calculate from those records.
- Date and year filtering, quarter shortcuts, CSV exports, branch-tagged JSON export, responsive layouts, native accessible dialogs, and keyboard navigation.
- A warm cream and burgundy customer storefront: home, searchable and filterable catalog, appliance details, persistent cart, pickup/delivery checkout, confirmation, customer orders, profile editing, and return/warranty requests. Mobile layouts include a filter dialog and purchase controls.
- Separate server-side customer and staff sessions. Both interfaces read the same SQLite records, and open views refresh automatically.
- Responsive skeleton screens cover startup and actual page-code loading, including staff metrics/tables, the catalog, account forms, and checkout. Product photos show placeholders until loaded and fall back to illustrations on failure. Cached local pages render immediately; no artificial loading delay is added.
- Subtle page fades, dialog entrances, hover/press feedback, a cart count animation, and an added-item checkmark. Reduced-motion preferences disable animation and shimmer. Tabs support arrow keys, Home, and End; dialogs restore focus, and page navigation focuses the main content. Failed page loads offer a reload without resetting saved records.
- A readable charcoal and burgundy palette with dark secondary text, white cards, stronger form outlines and selected states, and larger body text and labels. Phone layouts wrap larger content instead of shrinking it to tiny type. Chart labels stay readable in a keyboard-accessible horizontally scrollable region. Color changes on controls happen together to avoid briefly fading labels into their backgrounds.
- The storefront header stays visible while scrolling on desktop and phones, keeping search, account, and cart actions reachable. Scroll targets and the sticky order summary leave room below it; expanded phone navigation scrolls within the available screen height.

## Try the customer journey

Browse without signing in, add an appliance, and continue from the cart. Register or sign in with a customer account before checkout. Your cart carries over after sign-in. Existing guest orders remain accessible from their original session until it expires or the customer signs out.

Choose pickup or simulated delivery, then cash, wallet, or card. Every method creates an order awaiting payment. Authorized manager or sales staff record payment or a failed attempt; customers cannot choose or submit a successful payment result. Payment simulation remains internal: no card/account credentials, provider calls, or money movement. The order appears in the staff workspace, where paid orders can be fulfilled. Customer order tracking reflects those changes. Open a completed purchase to request return/warranty assessment under the demo policy.

## Demo rules

The configured demo date is in `src/shared/domain/types.ts`. Returns use an illustrative seven-day policy and support paid, single-unit, single-appliance orders only; partial returns are explicitly unavailable at intake. Staff maintain each product’s warranty duration, specifications, photo metadata and featured selection. Installment navigation and review are disabled until terms and application rules are agreed; existing records are retained. Unpaid orders cannot be fulfilled. Purchase receipts are full-order receipts; partial receiving is a future extension.

Revenue is gross completed-order sales by order date. Gross collections include paid and refunded orders by payment date. Refund reports use recorded refund dates and original prices; earlier undated refunds are explicitly excluded. Product/category/brand reports use current catalog classifications and saved order prices. Supplier reports distinguish ordered cost by order date from received cost by receipt date. Equivalent-year comparisons show both date ranges; incomplete current periods are dated. Retail stock value is not inventory acquisition cost. Historical stock balances are reconstructed from dated movements. Changing a product price does not change historical order-item prices.

## Storage and central handoff

When SQLite is selected, the first run creates `appliance.sqlite` and loads the sample records. Supabase relational storage is separate and is never populated from that seed automatically. Later starts open the same database without reseeding. Set `SZKC_DB_PATH` to point at a separate SQLite file, for example for a clean rehearsal. To set different demo passwords for a new database, configure `SZKC_MANAGER_PASSWORD`, `SZKC_SALES_PASSWORD`, `SZKC_WAREHOUSE_PASSWORD`, before the first run. There is no passwordless customer shortcut.

The branch backend checks customer ownership, staff permissions, prices, stock, and valid workflow transitions. It applies stock/payment changes and duplicate request checks within a SQLite transaction. Use fictional data and simulated payments for the local demo.

Earlier browser-local records are left in their original browser storage. At the same origin used with the earlier app, a manager can open **Appliance branch workspace** and select **Export earlier browser records** to retain a copy. The local SQLite seed and hosted relational data are separate; verify the selected backend’s actual coverage.

**Export appliance branch JSON** downloads a manager-only snapshot of the selected backend’s records. It carries the branch ID `SZKC-APPLIANCE`, the sample date range, the dataset version, and stable record IDs. The receiving system can use branch ID, entity name, and record ID as the import key for duplicate-safe upserts. Credential hashes and sessions are excluded. The central teammate has yet to supply an integration interface, so this file is only a manual handoff artifact and proves no central persistence.

## Local demo rehearsal

1. Open the storefront in a separate browser profile. Register a fictional customer and continue to checkout. Add one appliance, choose pickup, and choose a payment method. Verify the confirmation shows Pending.
2. In the staff browser, open Sales orders, find the new reference, record payment, prepare it, and mark it fulfilled. Refresh order tracking in the customer browser to show the completed order.
3. In Purchasing, approve a supplier order and verify the receipt. Compare stock before approval and after receipt. Confirm that stock changes only on receipt.
4. Request a return for the fulfilled single-appliance order and approve the demo refund after confirming resale condition. Check the order and stock.
5. Open Reports, select a historical period, and download a CSV. From **Appliance branch workspace**, download the branch JSON for the central handoff.

## Checks

The test suite covers the store rules and the local HTTP flow, including password verification, customer isolation, role enforcement, request retries, checkout and fulfillment, purchasing, returns and refunds, and reconciliation of the 36 historical months against source records.

The UI uses Inter and Manrope from Google Fonts, with local system-font fallbacks. Four storefront appliance families use locally stored representative manufacturer photos; other products use original SVG illustrations with explicit captions. Demo model codes, capacities, and prices are fictional. Photo attribution is in `public/products/SOURCES.md`. Icons use lucide-react.

## Existing Supabase catalog

`demo-catalog/review.html` previews 20 real appliance models, prices, costs, opening stock and source links. CSVs and the canonical `catalog.json` are alongside it. Each appliance has its matching retailer listing photo. Models, brands and basic specifications come from SM Appliance product listings; selling prices are rounded reference prices, while unit costs, stock and supplier arrangements are sample values. No supplier relationship is claimed. Product and photo references are in `demo-catalog/sources.json` and `public/products/catalog/SOURCES.md`. Copyright remains with each image owner.

The catalog has five suppliers, four products per category, and 139 opening units: 15 normal-stock, three low-stock and two out-of-stock products. Opening movements use November 17, 2026 to match `DEMO_DATE`.

`node scripts/import-catalog.ts` validates the import files locally. Its `--apply` option writes to Supabase. `scripts/verify-catalog.ts` creates and fulfills an order and belongs on an isolated test database. Production deployment uses the current catalog and skips both scripts.

## Activity and history inspection

## Sales summary export and API

To give currently unsold catalog products sample sales, use `supabase/migrations/202611290003_catalog_sales_coverage.sql` after committing the 1500-customer migration. Export a current branch backup, run the whole file with its final `ROLLBACK`, and review `newly_sold_products`, `added_orders` and `added_gross_sales`. With the inspected catalog, 80 products need coverage. Each receives 9–18 completed, paid, fulfilled sample orders across November 2023–October 2026, with varied dates, quantities, payment methods and illustrative prices at 88–98% of current retail. Existing synthetic customers are reused; no customer profiles are added. Product introduction dates are assumed, not verified.

The migration adds historical opening units and matching sale deductions that net to zero per product. It preserves current stock/reservations, existing transactions, catalog metadata and authentication data. It inserts corresponding order-item and payment rows, records synthetic provenance under `HIST-COVER-V1` and an audit marker, and rejects duplicate applications. Change only the final `ROLLBACK` to `COMMIT` and run the whole file again to save. Overall sales totals will increase by the reviewed sample sales. The existing API and dashboard read the updated data automatically; no application rebuild or deployment is needed. Every product will have sales across the full history, while narrower date ranges can still have zero-sales products. Codex prepares the SQL for manual execution and does not apply it remotely.

After the 1600-customer migration is committed, use **`supabase/migrations/202611290002_customer_contacts_1500.sql`** for the revised customer request. Export a current branch backup first. Run the entire file in Supabase SQL Editor with its default final `ROLLBACK` to rehearse. Expect **1500 synthetic customers, 1503 total customers** if the existing three real/guest profiles are unchanged, **3001 orders, 100 products and 100 removed synthetic profiles**. Total customer/order counts can grow with normal app use. Change only the final `ROLLBACK` to `COMMIT` and run the entire file again to save. Do not rerun the earlier migration.

This follow-up retains customer IDs 1–1500, reassigns historical orders from the last 100 profiles before removing those profiles, and updates historical order contact/address fields. It creates lowercase name-based Gmail addresses without numbers, adding middle names only for duplicate mailboxes. Gmail uniqueness ignores dots, case and plus-tags, including real Gmail/googlemail accounts already present. Existing varied synthetic phone/address data is retained. Any synthetic profile with credentials, or a removed profile with a nonhistorical order, blocks the migration for review. Real/guest profiles, credentials, request receipts, order financials and dates, product keys, stock and unrelated records are checked unchanged. Addresses and phone numbers remain fictional and Gmail ownership is unverified. Codex prepares this file for manual execution and does not apply it remotely.

The optional local PostgreSQL integration check is `node --test scripts/customer-contacts-migration.test.ts`. Its temporary runtime setup command is documented at the top of the test; it stays under ignored `private-backups/sql-test` and adds no application dependency. It covers rollback, commit, unique number-free Gmail mailboxes, protected real accounts, orphan prevention, unchanged stock/credentials, and rejection of unsafe edits and reruns.

The manual `supabase/migrations/202611290001_realistic_history.sql` upgrade removes the `DEMO-` prefix from the original 20 product keys and updates their references. It improves generated contacts, uses a 1600-customer pool for three years of historical orders, and gives received purchases a placement date before their receipt. It preserves real customers, sales financials, order dates and stock movements. Historical customer IDs remain stable; `HIST-V1`/`HIST-V2` identify synthetic provenance, while registered customers use random `C-` IDs and guests use `G-` IDs. Emails stay under `example.test`; phone numbers and addresses are fictional, and no real model availability is claimed.

Run the whole SQL file in the Supabase SQL Editor. Its final `ROLLBACK` performs a rehearsal only. Verify the result reports 100 products, 0 old product IDs, 3001 orders, 36 historical months and 1600 synthetic customers; then change only the final `ROLLBACK` to `COMMIT` and run the whole file again. It records `MIGRATION-REALISTIC-HISTORY-V2` and refuses reruns. Do not rerun the original V1 history importer or old catalog import fixtures afterward. This migration has been prepared for manual execution; it has not been applied by Codex.

Sales orders → Export CSV offers **Summary totals** or **Detailed records**, retaining the current search/status filters. Reports → Sales → Export CSV offers **Summary totals** or **Monthly breakdown**, retaining the selected date range. Summary exports contain one row with branch, dates, currency, units sold, completed orders and gross sales. Only completed orders count; gross sales use saved transaction prices before refunds, including orders subsequently refunded. Empty selections export zero totals.

`GET /api/sales-summary?start=2025-01-01&end=2025-12-31` is public and requires no login, session cookie or API key. Cross-origin GET requests are allowed (`Access-Control-Allow-Origin: *`), with OPTIONS preflight support. The response includes branch/date/currency metadata, overall units sold, completed orders and gross sales, a `products` array covering every catalog product, and a `monthly` array. It also includes public sample detail and the current low-stock list. Invalid, reversed, or future dates receive HTTP 400. Dates default to November 1, 2023 through today's date in the Philippines (`Asia/Manila`). Explicit `start` and `end` values select a fixed historical range. New orders use the Philippine date at checkout and count toward that date's sales once fulfilled.

Summary fields in an illustrative single-month response:

```json
{
  "branchId": "SZKC-APPLIANCE",
  "start": "2026-07-01",
  "end": "2026-07-31",
  "currency": "PHP",
  "unitsSold": 200,
  "completedOrders": 150,
  "grossSales": 300000,
  "products": [
    {
      "productId": "SZ-SA-001",
      "productName": "Rice Cooker",
      "model": "RC-18",
      "unitsSold": 200,
      "completedOrders": 150,
      "grossSales": 300000
    }
  ],
  "monthly": [
    {
      "month": "2026-07",
      "grossSales": 300000,
      "orders": 150
    }
  ]
}
```

`monthly` includes every calendar month overlapping the requested range, sorted oldest to newest as `YYYY-MM`. Months without sales contain zeros. Partial first/last months include only the requested dates. `orders` counts completed orders, not units or product rows; monthly sales and order counts sum to the overall totals.

Products are grouped by stable product ID, with current catalog names/models and saved transaction prices. Completed orders within the inclusive order-date range count, including subsequently refunded orders: figures are gross sales before refunds, not net sales. Pending, processing and cancelled orders do not count. Products sort by gross sales descending, then product ID. Product units and gross sales sum to the overall totals. Product order counts can overlap when an order contains multiple products, so do not sum them to obtain overall orders. Empty periods return zero totals and every catalog product with zeros; an empty catalog returns an empty array. The default end date is still the configured business date, not today's date.

Browser example (replace the dates as needed):

```js
const response = await fetch(
  'https://appliance-store.nightmare52506.workers.dev/api/sales-summary?start=2025-01-01&end=2025-12-31',
  { credentials: 'omit' }
);
const report = await response.json();
if (!response.ok) throw new Error(report.error || 'Sales report request failed');
console.log(report.grossSales, report.products);
```

The same response also includes:

- `orders` returns up to 200 marked sample orders, newest first. Each has a public `SO-…` order `id`, `customer`, `date`, `amount` in pesos, and `status` of `Paid`, `Processing`, `Pending`, or `Cancelled`.
- `inventory` lists active products at or below their reorder threshold, using available stock after reservations. Each has a `sku` (product ID), `item`, `stock`, and `reorder`. `lowStock` counts the listed products.
- `customers` returns marked sample profiles with `name`, a name-based Gmail-style `email` for display, an `orders` count, paid and unrefunded `lifetimeValue` in pesos, and `lastOrderDate` (null when the customer has no orders). Duplicate mailbox names receive a numeric suffix. `activeCustomers` counts distinct sample customers who ordered during the 12 months ending on the configured business date. [Preview the sample addresses in Supabase](scripts/preview-public-sample-gmail.sql).
- `activities` shows sample order and payment activity with `action`, `user`, `target`, and `date`. The `target` matches the public order ID.
- `marginPct` is gross profit as a percentage of completed sample sales in the requested range. It uses the saved transaction prices and costs and returns zero when there are no sample sales. The other detail fields are branch-wide. Dates use `YYYY-MM-DD`.

## Activity and history inspection

Manager-only Activity retains new events without the former 200-entry cap, with actor account/role, real timestamp, controlled business date, record reference and change details. Earlier records remain visible without invented attribution; already-discarded events cannot be recovered. Other staff and customers do not receive activity records.

`pnpm inspect:history` inspects the environment-selected backend with the relational read RPC or a SQLite file opened read-only. It reports monthly coverage, reference checks, dated stock warnings and reservations without logging customer details or secrets. It never calls a write RPC or seed initializer.

`pnpm inspect:history --rehearse-history` additionally prepares synthetic history against that catalog, stores and reloads it only in in-memory SQLite, and verifies duplicate-safe reruns and unchanged current stock. Stable HIST-V1 identifiers isolate generated records. The preparation rejects existing unmarked historical transactions instead of overwriting them. It retains current products, suppliers, orders, addresses, stock and reservations. No live apply command is supplied.

The generator’s category/position mapping, assumed catalog availability, fictional history, historical price scaling and dated stock-boundary adjustment are explicit internal assumptions in `scripts/history-import.ts`. Product introduction dates and this mapping require review before any live import. Actual central persistence still requires the teammate’s contract and verification.

Read-only inspection on 2026-11-24 found 20 products, 2 orders and 21 stock movements in configured Supabase, with 0/36 historical months containing completed sales. References and current stock/reservations passed inspection. Its catalog-mapped in-memory rehearsal produced 3,000 total orders across all 36 historical months while preserving existing current stock. No live history was imported.

Cloudflare’s checked-in configuration enables writes (`SZKC_READ_ONLY=false`). Full Worker/D1/Supabase mutation, free-runtime password hashing, persisted sessions and recovery remain unverified on an isolated deployment. Node/SQLite and Node-hosted tests do not prove those runtime properties. No publication is part of this implementation.

### Central Sales & Orders access

The public Sales Summary GET response includes up to 200 recent orders across sample and real customers. Live rows show the customer's display name, including pending orders as soon as checkout succeeds. The existing order rows carry an ID, customer name, date, amount, and status.

## Inventory and activity log APIs

Both GET endpoints are public and allow cross-origin requests, like the Sales Summary API.

| Route | JSON response |
| --- | --- |
| `GET /api/inventory` | `branchId`, UTC `asOf`, `products`, and `inventory` alerts. Each product has `productId`, `model`, `name`, `onHand`, `reserved`, `available`, and `reorderPoint`. Each alert has `sku` (model), `item`, `organization`, `department`, `stock`, `reorder`, and `status`. |
| `GET /api/activity-log?start=2026-12-01&end=2026-12-11&limit=50` | `branchId`, newest-first `entries`, and `nextCursor`. Each entry has `id`, Philippine business `date`, `occurredAt`, `entityType`, `entityId`, and `summary`. Older records can have null timestamp or entity fields. |

Activity dates are inclusive and default to November 1, 2023 through today's Philippine business date. `limit` defaults to 50 and accepts 1–100. Pass `nextCursor` as `cursor` with the same dates until it is null. Public summaries use fixed event labels and only include entity IDs for catalog products and their stock events.

Inventory alerts include active products whose available stock is at or below their reorder point. `stock` is available stock after reservations; `status` is `Critical` at zero or below and `Low stock` otherwise. The central dashboard must fetch this endpoint and use its `inventory` array separately from the sales summary.

## Source organization

`src/app` contains the entrypoint, providers, routing shell, and global styles. `src/features` groups admin, storefront, and reporting screens with their local helpers and styles. `src/shared/domain` holds browser/server business rules and types; `src/shared/ui` holds reusable UI and interactions. Tests live beside the modules they cover. Server adapters, operational scripts, and database migrations remain outside `src`.

Stock lists share a snapshot rebuilt when the selected workspace database changes; transaction validation still reads the database directly. Run `node scripts/benchmark-stock.ts` for an in-memory comparison of full scans and bulk lookups (no database access).
