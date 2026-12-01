# Production gate progress

Goal: a clean production gate on `main` — `test:smoke` then (after a 20-minute
wait) `test:e2e` against `https://vibechops.com` and the Render API. No feature
work; `work/paystack-completion` is untouched.

## Status

- Branch: `main`
- Last verified production smoke: `8b17021` → **92/95**
- Gate state: fixing the repeated failures below, then redeploy and rerun.

## Fixes in this gate

1. **Failed-refresh smoke check (harness).** The failed-refresh step reloaded
   `/cart` and sampled the address field after only 800 ms. On a cold load the
   form is not mounted yet, so the address stayed empty; `cart-pay` only renders
   when the address is complete and the quote has loaded, so the button never
   appeared and the click was silently skipped (no `/login` request at all).
   Now it waits for the address field, fills it, waits for `cart-pay` to be
   visible and enabled, then clicks and uses `waitForURL`.
2. **Paystack handoff race (harness).** The app assigns `window.location.href`
   after `payments/initialize` resolves. The smoke now waits for that handoff
   request to start before navigating back to `/cart`, so it cannot supersede
   the next navigation.
3. **Customer orders check (app + harness).** A stale `/auth/profile` 401 that
   started before a newer sign-in could call `expireSession()` and wipe the new
   session, leaving `/orders` signed out. `AuthContext.refreshSession` now
   ignores a 401 when a newer session (version bump or different stored token)
   appeared while the request was in flight. The smoke also clears the
   deliberately tampered tokens and signs in again only when it is not already
   signed in; the orders check waits for "No orders yet" / "Order #".
4. **Version check (harness).** `/version.json` fetch retries 3 times with a
   short delay before failing.
5. **Auth redirect (app).** `redirectToLogin` fires once per document and uses
   `location.replace` so a second 401 cannot abort the login navigation.

## Earlier production runs

- `3669bd1`: 92/95 — failed-refresh pair + orders page.
- `b1a345d`: 88/89 — Paystack button missing on a slow load (address/quote race).
- `8b17021`: 92/95 — failed-refresh pair + orders page (same root causes above).

## Next

Deploy the new `main` commit, confirm `/version.json` and `/health`, run
`test:smoke`; if green, wait 20 minutes, then run `test:e2e` with
`E2E_API_URL=https://vibechops.onrender.com/api/v2` and
`E2E_ORIGIN=https://vibechops.com`.
