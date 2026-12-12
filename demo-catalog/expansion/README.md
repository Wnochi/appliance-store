# 100-product catalog update

Prepared locally on November 25, 2026. Not applied to hosted data.

Open `review.html` to review 20 existing products plus 80 additions across 20 brands. Category totals are 16 air conditioners, 16 refrigerators/freezers, 16 washing machines/dryers, 16 televisions, and 36 small appliances. New types include kettles, blenders, fans, garment steamers, water dispensers, a dehumidifier, bread/oven toasters, a juicer and a hair dryer.

The original `../catalog.json` remains the historical 20-product baseline. Do not use the legacy `import-catalog.ts` or `verify-catalog.ts` for this expansion.

From `appliance-app`, reproduce and validate offline:

```powershell
node scripts/prepare-catalog-expansion.mjs
node scripts/import-catalog-expansion.ts
node --experimental-strip-types --test scripts/catalog-expansion.test.ts
```

The public retailer snapshot in `../retailer-feed.json` contains only listing identity, type, first price and matching image URL; generation makes no network requests when photos are present. `sources.json` records the selected 80 listings. Missing images can be retrieved from those exact URLs with `node scripts/prepare-catalog-expansion.mjs --download`. Photos and attribution are bundled under `public/products/catalog/expanded/`. Copyright remains with its owner; no reuse license is asserted.

All additions start with **zero physical and available stock**, represented by no movements. No opening balances are added. Existing movements, reservations, transactions, payments, addresses, prices, costs, photos, warranties and other product metadata remain intact. Only existing supplier links change.

New purchase costs, reorder points, warranty months and supplier lead days use 0 as an unconfirmed value. Contacts are blank. Confirm costs and terms before creating/receiving purchase orders; retail prices are rounded reference listing prices. Unrecorded warranties display honestly and do not automatically grant coverage. Brand suppliers are catalog groupings, not evidence of a trade relationship.

The five placeholder supplier IDs are reused for LG, Panasonic, TCL, Samsung and Skyworth; the remaining brand records receive stable brand IDs. This is intentional: the relational write RPC upserts suppliers and does not delete omitted supplier rows. Before renaming, the importer rechecks the exact placeholder details and rejects **any** purchase reference, including rejected purchases. It also rejects missing/extra products, changed original model/brand identities and supplier collisions. Unrelated supplier records are retained. A changed live state requires manual review, never a reset or forced overwrite.

After catalog review and a user-run release of the updated frontend/photos using the existing hosting instructions, the deliberate data-update command is:

```powershell
node scripts/import-catalog-expansion.ts --apply
```

This command targets the configured relational Supabase database. It is an operational import, **never a test**. The default command above is offline only. The apply path backs up each candidate revision to ignored `private-backups/`, uses the existing optimistic transaction/retry mechanism, updates catalog/supplier records and one audit marker, then verifies saved identity/mapping. It does not initialize a store, create stock, change hosting settings, publish, or resume history/central work. Backups contain private business data: keep them local; they are excluded from Git, development serving and the production assets directory. Recovery is a reviewed merge, not an automatic full-database restore over subsequent transactions.

A repeat import leaves subsequent staff edits and verified receipts intact; partial imports or a changed total require review. Current verification covers in-memory SQLite and the pure update logic, not a live mutation or a full isolated Supabase runtime rehearsal.
