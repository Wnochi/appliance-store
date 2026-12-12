# ApplianceStore on Cloudflare Workers Free

Workers serve the Vite build and product photos and run the API on the same address. D1 stores login sessions. Supabase holds the existing catalog, stock and orders. The checked-in wrangler.jsonc sets SZKC_READ_ONLY=false, enabling business writes. Local Wrangler can also use a remote Supabase project: --local alone does not isolate business data. For a read-only inspection, explicitly set SZKC_READ_ONLY=true. Rehearse writes only against an isolated Supabase database and local D1 sessions. Staff can sign in and view the dashboard.

## Local test

From the `appliance-app` directory, use Node 24 and the pinned pnpm version.

```powershell
pnpm install --frozen-lockfile
pnpm test
pnpm build
Copy-Item .dev.vars.example .dev.vars
node -e "console.log(Array.from({length:3},()=>require('node:crypto').randomBytes(32).toString('hex')).join('\n'))"
```

Edit the ignored `.dev.vars` file. Use an isolated Supabase project HTTPS origin and its server-only key for write testing. Set three separate generated passwords, one per staff role. Keep the local origin as `https://localhost:8787`.

```powershell
pnpm exec wrangler d1 migrations apply appliance-auth --local
pnpm exec wrangler dev --local-protocol https
```

Open `https://localhost:8787` and check the catalog, photos and `/healthz`. At `/#admin/dashboard`, sign in using `appliance@szkc.test` and the generated manager password. In a private window, confirm `/api/branch-export` returns HTTP 403 and the dashboard requires login. A generated local HTTPS certificate may need to be trusted in your browser. The staff passwords invalidate staff sessions when rotated.

## Deploy after approval

1. In Cloudflare, keep the **Workers Free** plan. From the app folder, run `pnpm exec wrangler login` and `pnpm exec wrangler d1 create appliance-auth`. Copy the returned database ID into `wrangler.jsonc`. Run `pnpm exec wrangler d1 migrations apply appliance-auth --remote` to create only the D1 authentication tables.
2. Set `SUPABASE_URL` to the existing project origin and `SZKC_PUBLIC_ORIGIN` to `https://appliance-store.nightmare52506.workers.dev`. Enter `SUPABASE_SECRET_KEY`, `SZKC_MANAGER_PASSWORD`, `SZKC_SALES_PASSWORD` and `SZKC_WAREHOUSE_PASSWORD` as Worker secrets. Use new generated passwords for the public site.
3. Run `pnpm build` and deploy using Wrangler. For the first deploy you can supply the runtime settings and secrets together using `pnpm exec wrangler deploy --secrets-file .dev.vars.production`. Create that ignored file using the same fields as `.dev.vars.example`, with the public origin and deployed values. Delete the local deployment secrets file once it is no longer needed. Later secret rotation can use `pnpm exec wrangler secret put KEY_NAME`.
4. Verify the HTTPS URL, health, products, photos, staff sign-in, and signed-out export rejection. Keep the initial evaluation read-only. Enable catalog edits and simulated checkout only after reviewing the write paths and testing them with an isolated backend. The write switch is `SZKC_READ_ONLY=false`.

The Worker Free API limit is 100,000 requests per day and 10 ms of CPU per request. Assets served directly by Workers Static Assets have separate limits. Validate customer password hashing on the hosted free runtime before enabling simulated transactions. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)
