# ApplianceStore production hosting

The school project uses [Cloudflare Workers Free](CLOUDFLARE.md). This guide documents the alternate Node server and database recovery.

## Hosting choice

| Option | Estimated compute cost | HTTPS and domain | Sleep and operations |
| --- | --- | --- | --- |
| Render Starter, native Node | US$7/month, 512 MB RAM and 0.5 CPU | Managed certificates and HTTPS redirects. Hobby includes two custom domains | Always on. Render runs Git builds, deploys, and health probes |
| Render Free, native Node | US$0 within 750 instance hours per workspace per month | Managed certificates and custom domains | Sleeps after 15 minutes idle. Waking takes about one minute. Ephemeral filesystem |
| DigitalOcean Basic Droplet | US$6/month for 1 GiB RAM, 1 vCPU and 1,000 GiB transfer. A 512 MiB option costs US$4/month | Point an A record at the VPS and configure a reverse proxy and Let's Encrypt | Always on while running. You maintain Linux, firewall, Node, restarts, TLS and deploys |

Use **Render Starter** for the public storefront. Its $1/month premium over the 1 GiB Droplet removes routine server maintenance and avoids idle sleep. The estimate covers app compute at current posted rates. Domain registration, existing Supabase billing, applicable taxes and Render usage overages are separate. [Render pricing](https://render.com/pricing) · [Render Free limits](https://render.com/docs/free) · [DigitalOcean pricing](https://www.digitalocean.com/pricing/droplets) · [DigitalOcean TLS](https://docs.digitalocean.com/support/how-do-i-install-an-ssl-certificate-on-a-droplet/)

You need a Render account, a linked GitHub/GitLab/Bitbucket repository, access to the existing Supabase project and its server key, and access to your DNS provider if you want a custom domain. The current local Git checkout has no remote configured. The existing `.openai/hosting.json` describes a static preview and cannot run the Node API.

## Render settings

| Setting | Value |
| --- | --- |
| Service | Web Service, Node runtime, Starter, one instance |
| Branch and root | Approved release branch. Leave Root Directory empty if the Git repository is the current `appliance-app` checkout. Set it to `appliance-app` if publishing a repository rooted at the parent directory |
| Node | `.node-version` pins `24.22.3`. Keep any Render `NODE_VERSION` override at the same version |
| Build command | `npm exec --yes --package=pnpm@11.25.0 -- pnpm install --frozen-lockfile --prod=false && npm exec --yes --package=pnpm@11.25.0 -- pnpm build` |
| Start command | `node server/start.ts` (the command behind `pnpm start`) |
| Health check path | `/healthz`, a process liveness check returning only `ok` |
| Persistent disk | None. Supabase persists business data. The in-memory SQLite auth store is recreated at every process start |

The build runs `tsc -b && vite build --configLoader runner`. Vite copies product photos from `public/products` into `dist/products`. The Node server binds Render's `PORT` on `0.0.0.0` and serves `dist` and the same-origin API. The storefront opens at `/`, the catalog at `/#shop/catalog`, and the dashboard at `/#admin/dashboard`. The client routes use URL fragments and can be opened or refreshed directly. Unauthenticated dashboard visitors are routed to `/#admin/login`. [Render Web Services](https://render.com/docs/web-services) · [Node version settings](https://render.com/docs/node-version)

### Environment

Enter the values in Render's Environment settings. Keep the app and API on the same HTTPS origin. The browser uses relative `/api/` paths and requires zero `VITE_*` values.

| Name | Value and visibility |
| --- | --- |
| `SUPABASE_URL` | Existing `https://<project-ref>.supabase.co` origin without a trailing slash. Server setting, non-secret |
| `SUPABASE_SECRET_KEY` | Existing server-only `sb_secret_…` key. Keep it out of Git, frontend variables and logs |
| `SZKC_STORE` | `relational`, required server setting |
| `SZKC_PUBLIC_ORIGIN` | Public canonical HTTPS origin without a trailing slash, e.g. `https://store.example.com` |
| `SZKC_MANAGER_PASSWORD`, `SZKC_SALES_PASSWORD`, `SZKC_WAREHOUSE_PASSWORD` | Manager password uses 6–20 characters. Sales and Warehouse passwords use 16–256. Staff emails are `appliance@szkc.test`, `sales@szkc.ph`, and `warehouse@szkc.ph` |
| `PORT` | Supplied by Render. Local default is `8080` |
| `SZKC_PREVIEW_PASSWORD` | Optional server-only HTTP Basic access password for a gated preview. Leave unset for the public storefront |
| `SZKC_DB_PATH` | Optional absolute path for durable SQLite session and staff-auth storage. Leave unset on the prepared Render service |

Staff and customer sessions use separate Secure, HttpOnly, SameSite=Strict cookies with an eight-hour server-side expiry. Application writes require the configured Origin and JSON. TLS terminates at Render and the app does not trust forwarded headers for access decisions. Production checks the Supabase relational read RPC before listening. SQLite never supplies production catalog data or receives production seeds. Users must sign in again after deploys and restarts with the default in-memory auth store. Keep a single instance with this session configuration.

The application retains its existing sample prices and stock, internally simulated, staff-recorded payments after pending checkout, and fixed business date. This deployment is for a publicly hosted demonstration. For actual commercial use, replace payment simulation and validate the business date, catalog and photo publication rights first. Source attribution is in `public/products/catalog/SOURCES.md`.

## Go live after approval

1. Review and commit the intended app files, including the catalog photos, to your Git provider. Confirm `.env.local`, SQLite files and backups are excluded. Link the reviewed branch in a Render Web Service using the settings above. Set the environment before the first deploy. Disable auto-deploy for a manually controlled launch, or enable it for the reviewed release branch.
2. Use the provided HTTPS Render URL as the origin if you intend to keep it. For a custom domain, set the final HTTPS origin in Render, add `store.example.com` under **Custom Domains**, and create a **CNAME** named `store` targeting the exact `<service>.onrender.com` hostname shown by Render. For Cloudflare, begin with DNS only. Select **Verify** and wait for the certificate. Disable the Render subdomain once the custom hostname works to keep a single browser origin. [Render custom domains](https://render.com/docs/custom-domains)
3. From the final HTTPS URL, confirm `/healthz` returns `ok`, the storefront and catalog load with photos, and the dashboard opens at sign-in in a private browser window. Check `/api/branch-export` returns `403` while signed out. Sign in as staff and confirm the dashboard loads. These checks require no order or stock writes.

## Database migration and recovery

The required schema is `supabase/migrations/202611220002_empty_relational_store.sql`. The live read RPC returned 20 products, 5 suppliers and 20 opening movements totaling 139 units. Supabase REST metadata lists the write RPC, and a request to the read RPC using the publishable key received HTTP 401. No migration is scheduled for this launch. The legacy snapshot table from `202611220001_appliance_branch_state.sql` also exists. The production service uses only the relational store. The API key cannot inspect the SQL migration ledger. Migrations run through the SQL Editor may be absent from that ledger.

To inspect the current state in the Supabase SQL Editor, use read-only metadata queries. The write function's existence can be checked without executing it.

```sql
select to_regclass('public.appliance_store_revision') as relational_revision,
       to_regclass('public.appliance_branch_state') as legacy_snapshot,
       to_regprocedure('public.appliance_read_store(text)') as read_rpc,
       to_regprocedure('public.appliance_write_store(text,bigint,jsonb)') as write_rpc,
       to_regclass('supabase_migrations.schema_migrations') as migration_ledger;
```

If the ledger exists, inspect it with `select version from supabase_migrations.schema_migrations order by version;`. If a future project genuinely lacks the relational schema, back it up, rehearse the exact migration against an isolated clone, then apply the reviewed SQL transaction in the approved project. The migration creates an empty relational store alongside the legacy snapshot. If the live relational schema is unexpectedly missing, stop and identify the intended project or restore its data before deploying. Avoid dropping relational tables as a rollback.

- **Before a future migration**, confirm the project has a recent recoverable backup in Supabase. For a downloadable logical backup, use the Supabase CLI v3 linked to the correct project and run `supabase db dump --remote --role-only -f roles.sql`, `supabase db dump --remote -f schema.sql`, and `supabase db dump --remote --data-only --use-copy -f data.sql`. Keep all three files encrypted and out of the repository. Practice restoring them in a separate project using the official restore guide, then compare product, supplier, inventory and order counts and verify permissions. [Supabase backups](https://supabase.com/docs/guides/platform/backups) · [Supabase backup and restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
- **App rollback** uses Render's deploy history to roll back to the last known-good, schema-compatible deploy. Verify the origin, health, catalog and staff access afterward. This leaves all Supabase records as they are. [Render rollbacks](https://render.com/docs/rollbacks)
- **Database recovery** is a separate action for data damage or an incompatible migration. Pause application writes, take a backup of the current state, and prefer a reviewed forward fix or a tested reversal for schema-only problems. If a restore is required, restore the selected backup to an isolated project first, validate it, and reconcile changes made after the backup before approving a production restore or cutover.
