# Appliance superadmin single sign-on

The central portal signs in the designated verified superadmin. Its appliance SSO route issues an appliance-only token valid for 60 seconds. The appliance Worker redeems it once, sets its usual Manager session, and opens `/#admin/dashboard`. All other central accounts keep their existing destinations.

## Central maintainer

Apply these changes to the branch actually deployed to the [central Vercel app](https://szkc-final.vercel.app/). The examples use the imports and libraries in [commission-feature](https://github.com/VinCoder2004/szkcFinal/tree/commission-feature).

The [central-only patch](central-appliance-sso.patch) contains the two code edits below. From the central repository root, run `git apply --check central-appliance-sso.patch` and then `git apply central-appliance-sso.patch`. If the deployed branch has diverged, apply the code below to its corresponding files.

1. Verify that the intended account is marked `verified` and has department `super` in production. Use its MongoDB account ID for `APPLIANCE_SSO_SUPERADMIN_ID`. An account with department `appliance` is ineligible for this handoff.
2. Add the following server-only Vercel environment variables. Configure the same ID and secret on the appliance Worker. Generate a separate random secret of at least 32 bytes, for example with `openssl rand -hex 32`, and exchange it privately.

   | Variable | Value |
   | --- | --- |
   | `APPLIANCE_SSO_SUPERADMIN_ID` | MongoDB ID of the designated verified central superadmin |
   | `APPLIANCE_SSO_SECRET` | Dedicated appliance SSO secret |
   | `APPLIANCE_SSO_ORIGIN` | `https://appliance-store.wnochi.workers.dev` |

3. Add `app/appliances/sso/route.ts`. This adapts the [central music route](https://github.com/VinCoder2004/szkcFinal/blob/commission-feature/app/musical/route.ts).

   ```ts
   import { getAdmin } from "@/lib/auth";
   import { SignJWT } from "jose";
   import { NextRequest, NextResponse } from "next/server";

   export async function GET(req: NextRequest) {
     const admin = await getAdmin(req);
     const accountId = process.env.APPLIANCE_SSO_SUPERADMIN_ID?.trim();
     if (!admin || admin.dept !== "super" || !accountId || String(admin._id) !== accountId) {
       return new NextResponse("Appliance Manager access is unavailable.", { status: 403 });
     }

     const secret = new TextEncoder().encode(process.env.APPLIANCE_SSO_SECRET ?? "");
     const origin = process.env.APPLIANCE_SSO_ORIGIN ?? "";
     const target = URL.canParse(origin) ? new URL(origin) : null;
     if (!target || target.protocol !== "https:" || target.origin !== origin || secret.length < 32) {
       return new NextResponse("Appliance sign-in is unavailable.", { status: 503 });
     }

     const token = await new SignJWT({ dept: "super" })
       .setProtectedHeader({ alg: "HS256" })
       .setSubject(accountId)
       .setIssuer("szkc-portal")
       .setAudience("szkc-appliance")
       .setIssuedAt()
       .setExpirationTime("60s")
       .setJti(crypto.randomUUID())
       .sign(secret);
     target.pathname = "/api/sso";
     target.searchParams.set("token", token);
     const response = NextResponse.redirect(target, 303);
     response.headers.set("Cache-Control", "no-store");
     response.headers.set("Referrer-Policy", "no-referrer");
     return response;
   }
   ```

4. In `app/api/v1/auth/login/route.ts`, immediately after the existing status check and before building the successful JSON response, add:

   ```ts
   const applianceSsoId = process.env.APPLIANCE_SSO_SUPERADMIN_ID?.trim();
   const openApplianceDashboard = user.status === "verified" &&
     user.dept === "super" &&
     Boolean(applianceSsoId) &&
     String(user._id) === applianceSsoId;
   ```

   In that response, use this value for `redirect`. Keep the existing JWT and cookie issuance. The browser already follows the response’s redirect after it receives the cookie.

   ```ts
   redirect: openApplianceDashboard
     ? "/appliances/sso"
     : user.dept in DEPT_HOME
       ? DEPT_HOME[user.dept as keyof typeof DEPT_HOME]
       : "/",
   ```

5. Deploy the central change after the Worker is ready. The branch's existing `proxy.ts` permits central superadmins under `/appliances`. Check that production retains that behavior.

## Appliance Worker

The Worker is deployed at `https://appliance-store.wnochi.workers.dev`. Set the matching Worker secrets from `appliance-app` using the existing [Cloudflare deployment guide](CLOUDFLARE.md). Verify that the existing `SZKC_PUBLIC_ORIGIN` also uses this hostname.

```sh
pnpm exec wrangler secret put APPLIANCE_SSO_SUPERADMIN_ID
pnpm exec wrangler secret put APPLIANCE_SSO_SECRET
pnpm build
pnpm exec wrangler deploy --keep-vars
```

The Worker uses the existing `AUTH_DB` binding and session table. No new migration is needed. Keep the normal Manager password configured for the existing sign-in flow. The Worker records SSO activity under the existing appliance Manager account. Central and appliance sign-out are separate.

## Verify the deployment

- In a fresh browser profile, sign in at the central Vercel app with the intended superadmin. Verify that it opens the appliance dashboard without a second prompt and that Manager features are available.
- Sign in with another central account and confirm its usual destination. Open the appliance dashboard directly in a fresh profile and confirm it requires sign-in.
- In a controlled test environment, verify that an expired or already redeemed handoff cannot issue another session. Avoid recording handoff URLs in shared logs or screenshots.

To disable new SSO sign-ins, remove the central redirect override or unset `APPLIANCE_SSO_SUPERADMIN_ID` and redeploy. Existing appliance sessions follow the standard session expiry.
