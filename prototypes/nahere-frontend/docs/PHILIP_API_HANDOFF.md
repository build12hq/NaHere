# NaHere frontend integration for Philip

The React prototype uses hash routes and local fixtures. The production target is the existing Next.js `apps/web` in the NaHere monorepo. Start with a frontend branch. Move the screen JSX into client components, the styles into scoped styles or your design system, the photo into the web public assets, and replace hash navigation with the Next.js router. The preview routes below describe screen intent, independent of the final URL shape. Leave the shipped API, migrations and contract packages in place.

Use [BACKEND_CONTRACT_REFERENCE.md](BACKEND_CONTRACT_REFERENCE.md) for request and response examples for all 51 operations, and compare it with `docs/openapi.json` and `docs/NaHere.postman_collection.json` from the API repo. Prefix paths in this guide with `/api/v1`. Keep `NEXT_PUBLIC_API_BASE_URL` configurable. Port the guest route first together with resident creation and sharing so you can prove the complete flow before adding the remaining screens.

## Integration sequence

1. **Session and shared client.** Reuse the API repo's existing auth/request clients and typed server state approach. Sign-in and register return an access token and a refresh cookie. Keep the JWT in memory, include credentials and the configured CSRF mechanism where the contract requires them, and coordinate one refresh on concurrent 401s. Replay each rejected authenticated request at most once. Public guest requests work without authorization and use their separate scope. Never record refresh tokens or guest tokens in application telemetry.
2. **Resident MVP.** Load the profile and owned list. Wire the five-step wizard to one address create. Display server-issued IDs and code. Wire guest link generation, the server QR payload, guest view and grant revocation. Verify revoked and expired grants after a fresh request.
3. **Operator and recipient workflows.** Add direct grants and inbox, guest and rider navigation, nested address editing, traces, reports, media and moderation. See the ordered request chains below.
4. **Release checks.** Replace browser-local entity state with queries and mutations. Keep in-progress form edits isolated. Verify against a disposable PostGIS database and staging credentials. Check behavior in mobile widths and on a real device with GPS denied.

## Screen to endpoint map

In rows with multiple verbs, read and mutate only in the context specified by the canonical contract.

| Prototype screen | API calls and wiring |
| --- | --- |
| Landing and how it works `/#/`, `/#/how` | Render locally. Health and greeting are operational GET helpers at `/health` and `/`, outside the user flow. |
| Registration, login, profile `/#/register`, `/#/login`, `/#/profile` | POST `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/logout-all`. GET/PATCH `/users/me`. Register with `email,password,handle,displayName,role`. Use the contract's profile update shape and clear private query state on sign-out. |
| Dashboard, owned addresses `/#/app`, `/#/addresses` | GET `/addresses` with cursor and limit. Dashboard fixtures count owned addresses and received shares. Use actual paged counts or omit counts when unknown. |
| Wizard, overview, detail editing `/#/addresses/new`, `/#/addresses/{id}`, `/#/addresses/{id}/edit` | POST `/addresses`, GET/PATCH/DELETE `/addresses/{id}`. POST `/geospatial/reverse-geocode` after a placed pin, GET `/geospatial/suggestions` for optional search, GET `/postcodes/lookup` for authorized postcode lookup. Manual entry remains usable whenever providers are unavailable. |
| Entrance management `/#/addresses/{id}/entrances` | POST `/addresses/{id}/entrances`, PATCH/DELETE `/addresses/{id}/entrances/{child}`, POST `/addresses/{id}/entrances/{child}/primary`. Re-fetch the address after changing the primary gate. Use API `isPrimary` where the fixture uses `primary`. |
| Landmark management `/#/addresses/{id}/landmarks` | POST `/addresses/{id}/landmarks`, PATCH/DELETE `/addresses/{id}/landmarks/{child}`. Send real `position` values when reordering. Read list from address response. |
| Share and revoke `/#/addresses/{id}/share` | GET `/addresses/{id}/shares`, POST `/addresses/{id}/shares/links`, GET `/users/lookup`, POST `/addresses/{id}/shares/direct`, DELETE `/addresses/{id}/shares/{shareId}`. Lists may page. |
| Find by code or link, guest directions `/#/find`, `/#/a/{code}`, `/#/s/{token}` | GET `/public/addresses/{code}` or `/public/shares/{token}`. Use the same scope prefix for POST `/navigation/route` and GET `/media`. Only valid guest share context supports POST `/public/shares/{token}/reports`. Display unavailable for expired, revoked or inaccessible links without exposing address details. |
| Rider or recipient detail `/#/inbox`, `/#/rider`, item views, owner preview `/#/addresses/{id}/navigate` | GET `/shares/received`, then GET `/addresses/{id}`. Bearer POST `/addresses/{id}/navigation/route`, GET `/addresses/{id}/media`, POST `/addresses/{id}/reports`. Use address ID from the inbox entry. |
| RouteTrace `/#/addresses/{id}/traces` | GET/POST `/addresses/{id}/traces`, PATCH/DELETE `/addresses/{id}/traces/{traceId}`, POST `/addresses/{id}/traces/{traceId}/publish`. Record only in foreground with user consent. |
| Owner photos `/#/addresses/{id}/photos` | GET `/addresses/{id}/media`, POST `/addresses/{id}/media/uploads`, upload bytes to presigned URL, POST `/addresses/{id}/media/{mediaId}/complete`, DELETE `/addresses/{id}/media/{mediaId}`. |
| Owner reports `/#/addresses/{id}/reports` | GET `/addresses/{id}/reports` and PATCH `/addresses/{id}/reports/{reportId}`. Map categories to backend enum values and send `details`. Resolve or dismiss using supported status values. |
| Moderation `/#/admin` | PATCH `/admin/addresses/{id}/status` using `HIDDEN` or `ACTIVE`. The preview list uses local addresses. There is no cross-account moderation queue endpoint in the supplied contract. Use the existing operator ID flow until queue work is specified. Gate visibility by server role. |

## Payload recipes and component seams

- **`Wizard`.** Submit `{label, addressText, building:{latitude,longitude}, primaryEntrance:{label,latitude,longitude,notes}, visibility, postalCode, landmarks:[{label,notes,position}]}`. Strip demo metadata, omit blank optional fields or send permitted empty values, validate coordinate range. Keep one idempotency key for retries of the same create intent. Address edits send the server's current `version` with changed address fields. If the edit flow includes entrance or landmark changes, use their separate mutation operations and surface partial failures. Offer reload on 409 instead of overwriting a newer version.
- **`Shares`.** Link create uses `{expiresInHours}`. Render the returned share link and QR payload. Direct share sends `{recipientHandle,expiresInHours}` after validating exact handle lookup. Revoke using the grant ID. Refresh the list and clear selected link/QR when it loses access.
- **`Destination`.** Select a real entrance ID and obtain a user-approved origin. Route requests send `{origin:{latitude,longitude},mode,entranceId}`. Keep a manual origin path when GPS is denied. Render the returned entrance and written directions first. Render route geometry or published trace only when present, matching the selected entrance and mode. Handle `PROVIDER_UNAVAILABLE` with the manual panel. Keep private fixtures and owner controls out of the guest route.
- **`Manage` with traces.** Send the endpoint's `entranceId`, mode and ordered `points` containing timestamps and accuracy. Preserve draft `version` for edit and publish, and use the canonical delete action for removal. The preview unpublish toggle is a UI state example, with no corresponding unpublish endpoint.
- **`Manage` with photos.** Presign using `contentType,bytes,entranceId`. PUT raw bytes to returned `uploadUrl` with the returned headers. Complete using the returned media ID, then re-read the list. Refresh expired signed read URLs. Use the actual backend size limits. The local preview has a smaller allowance to avoid filling browser storage.
- **`demo.js`.** Remove browser-local persistence from the production implementation. For each form submit in `main.jsx`, replace the mock state write with a mutation and map the returned `data` to the view. For lists read `data` with `meta.nextCursor` where provided. Do not manufacture production address IDs, share tokens, access flags, or admin status.

## Behavior to verify before merging

- Use field validation feedback for 400, sign-in recovery for 401, and owner or admin access feedback for 403.
- Handle 404 for guest links, 409 for version conflicts, 429 with retry timing, and 503 with a recoverable unavailable service state. Disable submits while pending and restore them on failure.
- Re-run private creation, share and QR, anonymous view in incognito, revoke, and fresh guest read. Test direct recipient access and an unrelated account.
- Confirm private/public changes, a secondary entrance, landmark order, GPS denial, no-route fallback, expired upload URLs, report completion, and address moderation. Preserve keyboard navigation and visible focus.
- Recovery, email verification, admin queue, and native/offline behaviors have no matching endpoints in the supplied release. Resolve their product scope before promising them.
