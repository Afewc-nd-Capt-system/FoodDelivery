# Production gate progress

Goal: a clean production gate on `main` — `test:smoke` then (after a 20-minute
wait) `test:e2e` against `https://vibechops.com` and the Render API. No feature
work; `work/paystack-completion` is untouched.

## Status

- Branch: `main`
- Verified production smoke: `14d7d10` → **95/95** (all green).
- Verified production e2e: `14d7d10` → **75/75** (all green), with
  `E2E_API_URL=https://vibechops.onrender.com/api/v2` and
  `E2E_ORIGIN=https://vibechops.com`.
- `/version.json` and `/health` both reported `14d7d10`;
  `migrationsPending=0`, `emailProvider=resend`, `requireEmailVerification=true`.
- This commit only updates this note; application code is unchanged from the
  verified `14d7d10`.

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
   signed in. The assertion now waits for a real live-order marker
   (`Reorder`/`Receipt` + `₦`) or "No orders yet": the page never prints the
   literal "Order #", so the old pattern failed once the demo customer had
   orders.
4. **Version check (harness).** `/version.json` fetch retries 3 times with a
   short delay before failing.
5. **Auth redirect (app).** `redirectToLogin` fires once per document and uses
   `location.replace` so a second 401 cannot abort the login navigation.
6. **Transport resilience (harness).** The client network drops periodically
   (`ERR_NETWORK_CHANGED`, `ERR_NAME_NOT_RESOLVED`, connect timeouts). The smoke
   retries failed document navigations and DNS/connect failures 3 times; e2e
   retries DNS/connect failures (plus resets for idempotent requests). No
   assertion or timeout was relaxed. The "cart survives a failed refresh and
   login" check now also requires a valid session token: matching localStorage
   alone could pass when the re-login itself had failed.
7. **E2E readiness (harness).** The Render free instance spins down during the
   20-minute gap; the first `/health` can be a cold start with
   `migrationsPending=5`. The health step now polls for up to 3 minutes for a
   ready instance (pending=0) before asserting the rest. The runner also stops
   calling `process.exit()` while libuv is closing handles, which asserted on
   Windows and masked the result.
8. **Refresh-reuse assertion (harness).** `079a0ad` added a documented 30-second
   grace window: an immediate replay returns the just-rotated pair so two tabs
   racing one refresh are not signed out. The e2e still expected instant 401.
   It now asserts the real contract — immediate replay succeeds, then a replay
   after the grace window returns 401 `REFRESH_REUSE` and revokes the family.

## Earlier production runs

- `3669bd1`: 92/95 — failed-refresh pair + orders page.
- `b1a345d`: 88/89 — Paystack button missing on a slow load (address/quote race).
- `8b17021`: 92/95 — failed-refresh pair + orders page (same root causes above).
- `929c12a`: 94/95 — failed-refresh pair fixed; only the orders assertion
  failed (`chars=1755`, live cards rendered). Two earlier attempts on this
  commit were lost to local network outages (`ERR_NAME_NOT_RESOLVED` /
  `ERR_NETWORK_CHANGED`), not app errors.
- `a4f8dcc`: 86/91 — orders assertion fixed, failed-refresh pair green again;
  a mid-run network change broke the re-login and cascaded into the cart and
  orders checks.
- `3587fee`: **95/95** smoke (all green). E2E then failed its first check only:
  cold-start `migrationsPending=5` after Render spun down during the 20-minute
  wait; the process then asserted in libuv on exit.
- `afc8901`: **95/95** smoke. E2E reached 11/12 then hit the documented refresh
  grace window (`079a0ad`); after making the reuse assertion grace-aware,
  **75/75** e2e passed against the same production.
- `14d7d10`: **95/95** smoke and **75/75** e2e on the same deployment. The
  first e2e attempt after the 20-minute wait aborted at `admin/migrations`
  (cold start, 45s client timeout); the warm rerun passed every check.

## Next

None — the gate is green. Future changes should follow the same order:
`test:smoke`, wait 20 minutes for limiter windows, then `test:e2e` with
`E2E_API_URL=https://vibechops.onrender.com/api/v2` and
`E2E_ORIGIN=https://vibechops.com`.
