# SZKC Appliance Branch Dashboard

React and TypeScript implementation based on the supplied Figma Make dashboard. Login is intentionally omitted: opening the app enters a simulated store manager workspace.

## Run locally

Requires Node.js 22.12+ or 24+, and pnpm.

```sh
pnpm install
pnpm dev
```

Open the local address printed by Vite. The initial page is the staff dashboard. Navigation is hash-based, so static hosting needs no server routing rules.

```sh
pnpm test
pnpm build
pnpm preview
```

## Included

- Figma-based dashboard layout, burgundy navigation, attention cards, green sales chart, summary metrics, recent orders, low-stock watchlist, category revenue, payment mix, category stock, and top sellers.
- Products, inventory, sales orders, customers, payments, installment review, purchasing, suppliers, returns and warranties, and historical reports.
- Product and contact forms, multi-item sales and supplier orders, stock reservations, simulated payment results, fulfillment, purchase approvals, verified full receipts, stock adjustments, and service requests.
- Reproducible sample transactions covering November 2023 through October 2026, plus current demo activity through November 17, 2026. Dashboard and reports calculate from those records.
- Date and year filtering, quarter shortcuts, CSV exports, branch-tagged JSON export, responsive layouts, native accessible dialogs, and keyboard navigation.

## Demo rules

The configured demo date is in `src/types.ts`. Returns use an illustrative seven-day policy; products use twelve-month warranty coverage. Installment examples show zero-interest indicative amounts and manual decisions only. They do not implement a lending service, collection schedule, or allow unpaid orders to be fulfilled. Purchase receipts are full-order receipts; partial receiving is a future extension.

Revenue is gross completed-order sales by order date. Collections use paid transactions by payment date. Retail stock value is not inventory acquisition cost. Historical stock balances are reconstructed from dated movements. Changing a product price does not change historical order-item prices.

## Storage and access boundary

This is a client-side school demo. Role selection, data validation, and transaction guards in React are not a security boundary. It has no real authentication server, payment gateway, shared database, or cross-browser concurrency protection. Do not enter real customer information or expose it as a live store system.

Sample data is generated locally; edits are saved in this browser’s local storage. The central super admin system belongs to another project member. The branch connection dialog explains that integration is pending and exports fictional branch records as JSON. Nothing is automatically transmitted to central storage. The team must supply its shared database or API contract before that integration can be implemented.

The customer storefront and existing external login integration are deferred while the current task focuses on recreating the staff dashboard.

## Checks

The domain tests cover all 36 historical months, reproducible data, stock reconciliation, overselling, transaction idempotency, purchase receiving, cancellation, simulated role guards, and safe CSV escaping. Run the production build for TypeScript and bundling checks.

The UI uses Inter and Manrope from Google Fonts, with local system-font fallbacks. Appliance thumbnails are original SVG illustrations. Icons use lucide-react.
