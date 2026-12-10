# SZKC Appliance Branch Dashboard and Storefront

React and TypeScript customer storefront and staff dashboard for the SZKC Appliance Store.

## Run locally

Use Node.js 24 and pnpm. From the repository root:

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
