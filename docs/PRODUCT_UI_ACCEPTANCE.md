# NaHere pilot acceptance guide

Use synthetic addresses or places whose owners have agreed to the test. Run the release checks against a disposable or staging database. The source baseline for this update is `b3a2b37` on `build12hq/NaHere`.

## Install and review on Windows

1. Put `NaHere_Product_UI.patch` in Downloads. Open PowerShell in the existing NaHere Git checkout. Run `git status --short` and keep any existing edits safe. Start from a clean working tree.
2. Run each command in order. Continue after each command succeeds.

   ```powershell
   git switch main
   git pull --ff-only origin main
   git switch -c feat/nahere-product-ui
   $patch = Join-Path $env:USERPROFILE 'Downloads\NaHere_Product_UI.patch'
   git apply --check $patch
   git apply $patch
   git diff --check
   git status --short
   pnpm install --frozen-lockfile
   pnpm --filter api build
   pnpm --filter web lint
   pnpm --filter web check-types
   pnpm --filter web build
   ```

3. To run locally, use the existing [owner checklist](../OWNER_TODO.md) to set up a disposable PostGIS database, the API environment and `apps/web/.env.local`. Use `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1` for the local builds. Run `pnpm --filter api db:deploy` on the disposable database, then start `pnpm dev:api` and `pnpm dev:web` in separate terminals. Open [localhost:3000](http://localhost:3000).
4. After reviewing the diff, commit on this branch and open a PR. Review CI and exercise a preview with its own API, data and allowed Maps origin before approving a merge. Applying the patch changes your working tree. The deployed apps update through your existing deployment workflow after you authorize and merge the changes.

## Vercel configuration

| Project | Variable | Expected setup |
| --- | --- | --- |
| `nahere-api` | `GOOGLE_MAPS_SERVER_KEY` | Secret on the API. Allow Routes and Geocoding in the Google Cloud API restrictions. Keep Places API (New) in this list only if used. |
| `nahere-api` | `GOOGLE_PLACES_ENABLED` | Optional. Use `true` after enabling Places API (New) and checking the quota. |
| `na-here` | `NEXT_PUBLIC_GOOGLE_MAPS_KEY` | Config consumed at build time. Restrict it to Maps JavaScript API and the test or production frontend origin as applicable. |
| `na-here` | `NEXT_PUBLIC_API_BASE_URL` | Existing production value `/api/v1`. The Next rewrite in this repo points to the existing production API. For an isolated preview, use the staging API base and configure its cookie/CORS setup or use a staging rewrite. |
| `nahere-api` | `FRONTEND_URL`, `PUBLIC_WEB_URL` | Production web origin on the API. Use matching staging values for isolated previews. |

Verify the environment scope and exact deployed branch in each Vercel project. Redeploy the affected project after changing variables. Check `GET /api/v1/health` for `status: ok` and `database: connected`. No migration was added by this UI update.

## Screen-by-screen acceptance

| Screen | What to do | Expected |
| --- | --- | --- |
| Landing and find | Open on a phone. Follow **Find a NaHere address** and enter a public code. Repeat with a private code. | Public address opens without login. Private address yields an unavailable message. |
| Register, sign in and profile | Register a test resident, refresh, edit the display name, switch to Rider, then sign out. | Session stays active on refresh. Saved profile and role are visible. Signed-out routes offer sign-in. |
| Home, My places and Shared with me | Open each tab. From a second account, share directly to the first account’s handle and check the inbox. | Owned and received addresses appear separately. Recipient can navigate and has no edit controls. |
| New address and edit | Pick the building and gate as separate points. Try GPS, the map picker and manual coordinates. Save as private. Edit the place name and review the saved pins again. | Directions use the gate. Denied GPS and a failed map still allow manual input. Optional postcode can be blank, and an unavailable lookup keeps manual entry usable. |
| Manage gates and landmarks | Add a second gate, make it primary, and edit a landmark and its display order. Reload. | Changes persist. The primary gate is selected by default on the guest screen. |
| Share | Create a short-lived link, copy it, scan the QR on another phone and try WhatsApp. Revoke the link and reload it in the guest tab. | All methods open the same destination. The signed-out guest sees only shared details. Revoked link shows an unavailable message. |
| Guest maps and navigation | From a public road a few streets away, select the gate and choose Walking or Driving. Use GPS, tap **Find route**, then **Show interactive map**. | Route summary and turn-by-turn details appear with a route when Google returns one. B marks the building and G the gate. A published owner trace is drawn separately. |
| Guest fallback | Block GPS, open manual entry, then try the Google Maps gate shortcut. Check a provider failure and a route with no result in staging. | Saved notes remain readable, and Google Maps opens to the gate pin. The two backend outcomes have distinct messages. |
| Record the last stretch | Walk a short safe path to the gate, start recording, pause, resume, stop, trim and save a draft. Open the guest link before and after publishing. | Only the published trace is visible for the matching entrance and mode. The recording pauses when the tab goes into the background. |
| Photos and reports | With configured private storage, upload a test gate photo. In the signed-out guest view, report a closed gate. Review and resolve it in **Visitor feedback**. | Photo appears for an authorized viewer. Report reaches the owner without changing the pin. |
| Moderation | Use an existing staging operator to hide and restore a test address by ID. Try accessing the moderation screen as a standard account. | Operator can hide and restore. Standard account cannot moderate. |

## If Google Maps still doesn’t show a route

- **Map tiles fail to load.** Check browser DevTools for Maps JavaScript errors, the browser key’s website restriction and whether the web deployment was built after the variable was saved.
- **Online routing is temporarily unavailable.** Check the API project’s Runtime Logs immediately after trying. The adapter logs a missing credential, upstream HTTP status or unexpected response shape without emitting the key, share URL or coordinates. Check billing, enabled APIs, fine-grained restrictions and quotas in the Google Cloud project.
- **No route found from this starting point.** Try a known public road and a gate that is accessible from that road. Keep motorbike routing disabled unless tested for the pilot area.
- **Paid or approved providers.** Live photo storage, Places, authorized postcode matching, regional routing and a real rider trial require the relevant configuration. The automated map tests use synthetic data and intercepted Google responses.
