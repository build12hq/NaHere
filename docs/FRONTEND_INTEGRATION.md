# NaHere frontend integration

Use `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1` against the local API and use localhost consistently in the browser. For deployed environments use HTTPS sibling domains with one exact frontend origin. The product reference screens are in `apps/web/components/reference-app.tsx`. Replace them incrementally with John's designs and use `/integration` to exercise the endpoints that have no dedicated form.

The [OpenAPI specification](openapi.json), [Postman collection](NaHere.postman_collection.json) and [fixture catalog](endpoint-examples.json) cover all registered operations. The OpenAPI exporter cross-checks paths and verbs against Nest and includes the Zod input schemas and synthetic output examples. Use this handbook for conditional response shapes. The Postman cookie jar handles the refresh cookie. Customize its base URL, origin, IDs and token with values from a disposable instance. The API console has a fixture response option only when both development mode and `NEXT_PUBLIC_NAHERE_FIXTURES=true` are set.

## Protocol and recovery

| Topic | Client behavior |
| --- | --- |
| Resources | Responses use `{data: ...}`. `GET /` keeps the scaffold's text response and health keeps its readiness shape. 204 responses have no body. |
| Lists | Pass `limit` from 1 to 100 (default 20). Use `meta.nextCursor` as the next `cursor`. A null cursor means the current list is exhausted. |
| Auth | Use a Bearer access token held in memory. Register/login/refresh/logout require credentials included, the exact browser Origin and `X-NaHere-CSRF: 1`. Logout-all also requires Bearer. The app issues an HttpOnly, same-site refresh cookie and adds Secure in production. Access token lifetime is 15 minutes. The refresh family expires seven days after sign-in. |
| Refresh | Share a single refresh promise per browser tab. Retry an authenticated request once after 401. The reference client allows one bounded retry for a concurrent refresh 409. Clear cached private data on logout and redirect to a safe local return path after login. |
| No-store | Keep access tokens and private UI data out of localStorage, analytics, service workers and persistent query cache. A guest token in a URL is a credential. Mask it and signed photo URLs from all telemetry and proxy access logs. Guest web routes set no-index and no-referrer. |
| Idempotency | Add an `Idempotency-Key` of 8–128 letters, digits, underscores or hyphens on address creates and link/direct shares. Reuse a key with the same logical request after a transport failure. Replaying returns the current active resource and fails if it was removed or revoked. |
| Permissions | `canEdit` controls owner affordances. Public-to-private removes code access and leaves explicit grants active. Archive and moderation hiding disable all audiences. Direct recipients can open an authorized address and report, and public guest links need no account. |
| Geospatial | Supply WGS84 latitude and longitude with named fields. Building and gate are distinct. Do not automatically overwrite the confirmed pin with provider output. Show map attribution where appropriate and retain a manual coordinate interface. |
| Postcodes | A six-digit string remains optional. `USER_ENTERED` means unverified. An address write with a nonempty code and `confirmPostalLookup:true` records `AUTHORIZED_LOOKUP`, dataset version and verified time only after the server confirms an authorized match. |
| Media | Use the returned PUT URL and content type, with the exact byte count. Let the browser compute Content-Length. Call complete after PUT. Mint read URLs through the appropriate account, code or guest media endpoint and refresh after 120 seconds. Browser and provider CORS settings both apply. |

Errors include a request ID for support and can include field errors.

```json
{"error":{"code":"VALIDATION_ERROR","message":"Check the request fields.","requestId":"00000000-0000-4000-8000-000000000009","fieldErrors":{"building.longitude":["Number must be less than or equal to 180"]}}}
```

| HTTP | What the UI should do |
| --- | --- |
| 400 | Keep inputs, show errors next to fields and focus the first affected input. |
| 401 | For account requests refresh, then retry once. If refresh fails, clear session state and offer sign-in. |
| 403 | Check exact Origin and CSRF on cookie operations, or operator permissions on moderation. |
| 404 | Conceal the difference between expired, revoked, private and missing. Remove a stale recipient payload on refetch. |
| 409 | Refetch optimistic versions, show the change, and let the user retry. Handle refresh collision separately. |
| 413 | Ask for a smaller request. Photo files go directly to storage. |
| 429 | Honor `Retry-After` and do not retry in parallel. |
| 503 | Show fallback and retry where possible. Readiness returns a service object rather than the error envelope. |
| Network/offline | Preserve drafts in memory and expose a retry. The browser cannot record in the background or provide offline navigation. |

Navigation returns 200 with `ROUTED`, `PROVIDER_UNAVAILABLE`, `NO_ROUTE` or `UNSUPPORTED_MODE`. `segment` is null unless routed. A routed provider segment carries Google attribution, meters, seconds, encoded polyline, steps and warnings. `localTrace` can be null or include point coordinates, timestamps, accuracy, version, publication date and length. It has no ETA. Render it separately from the provider segment. `providerDestination` is the trace start when a published matching gate/mode trace is usable and the entrance otherwise. Always show the selected gate, local notes, user landmarks and travel warnings. Google reverse geocoding, Places and authorized postcode lookup can return explicit provider unavailability without blocking manual entry.

## TypeScript integration

The reusable functions live in `apps/web/lib/api.ts`. Their RequestInit supports AbortSignal. The functions below can run inside the reference frontend.

```ts
import type { AuthSession, Coordinate, CursorPage, Identity, Resource, TracePoint } from '@repo/contracts';
import { accountRequest, apiRequest, cookieRequest, setSession } from '@/lib/api';

const json = (body: unknown, method = 'POST', headers?: HeadersInit): RequestInit =>
  ({ method, headers, body: JSON.stringify(body) });
const own = <T>(path: string, init?: RequestInit) =>
  accountRequest<Resource<T>>(path, init).then(result => result.data);
const guest = <T>(path: string, init?: RequestInit) =>
  apiRequest<Resource<T>>(path, { ...init, credentials: 'omit' }).then(result => result.data);

export async function signIn(email: string, password: string) {
  const {data} = await cookieRequest<Resource<AuthSession>>('auth/login', {email, password});
  setSession(data);
  return data.user;
}
export async function register(email: string, handle: string, displayName: string, password: string) {
  const {data} = await cookieRequest<Resource<AuthSession>>('auth/register', {email, handle, displayName, password, role:'USER'});
  setSession(data);
  return data.user;
}
export async function signOut(clearCache: () => void, everywhere = false) {
  await cookieRequest(everywhere ? 'auth/logout-all' : 'auth/logout', undefined, everywhere);
  setSession(null);
  clearCache();
}
type Address = {id: string; code: string; version: number; entrances: {id: string}[]};
export async function createAndRename(building: Coordinate, gate: Coordinate, key: string) {
  const created = await own<Address>('addresses', json({
    label:'Home', building, primaryEntrance:{...gate, label:'Front gate'},
    addressText:'Synthetic demo road', postalCode:'', visibility:'PRIVATE',
  }, 'POST', {'Idempotency-Key':key}));
  return own<Address>('addresses/' + created.id, json({version:created.version, label:'Main entrance address'}, 'PATCH'));
}
export async function share(id: string, handle: string, linkKey: string, directKey: string) {
  await own<Pick<Identity,'id'|'handle'|'displayName'>>('users/lookup?handle=' + encodeURIComponent(handle));
  await own('addresses/' + id + '/shares/direct', json({recipientHandle:handle}, 'POST', {'Idempotency-Key':directKey}));
  return own<{id: string; url: string; qrPayload: string}>('addresses/' + id + '/shares/links',
    json({expiresInHours:24}, 'POST', {'Idempotency-Key':linkKey}));
  // Use qrcode.toDataURL(qrPayload). Retain the returned grant id for DELETE.
}
export function inbox(cursor?: string) {
  return accountRequest<CursorPage<{id: string; address: {id: string; label: string}}>>(
    'shares/received' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''));
}
export async function navigateGuest(token: string, origin: Coordinate) {
  const path = 'public/shares/' + encodeURIComponent(token);
  const view = await guest<Pick<Address,'entrances'>>(path);
  return guest(path + '/navigation/route', json({origin, entranceId:view.entrances[0]?.id, mode:'WALK'}));
}
export function recordDraft(id: string, entranceId: string, points: TracePoint[]) {
  return own<{id: string; version: number}>('addresses/' + id + '/traces', json({entranceId, points, mode:'WALK'}));
}
export function publishAfterPreview(id: string, draft: {id: string; version: number}) {
  return own('addresses/' + id + '/traces/' + draft.id + '/publish', json({version:draft.version}));
}
export function reportClosedGate(token: string, details: string) {
  return guest('public/shares/' + encodeURIComponent(token) + '/reports', json({category:'CLOSED_GATE', details}));
}
export async function addPhoto(id: string, subject: {entranceId: string} | {landmarkId: string}, file: File) {
  const path = 'addresses/' + id + '/media';
  const upload = await own<{id: string; uploadUrl: string; headers: HeadersInit}>(path + '/uploads',
    json({...subject, contentType:file.type, bytes:file.size}));
  const put = await fetch(upload.uploadUrl, {method:'PUT', body:file, headers:upload.headers, referrerPolicy:'no-referrer'});
  if (!put.ok) throw new Error('Storage rejected the photo. Restart the upload.');
  return own(path + '/' + upload.id + '/complete', {method:'POST'});
}
```

## User flows and query wiring

| Route | UI flow and query invalidation |
| --- | --- |
| `/`, `/login`, `/register`, `/profile` | Health badge; cookie auth; profile through `['profile']`. Clear all private queries on logout. |
| `/dashboard`, `/addresses`, `/rider`, `/shares` | Separate owned addresses and received inbox. Use `['addresses',cursor]` and `['shares/received',cursor]`. Select a rider inbox item to navigate. |
| `/addresses/new`, `/addresses/[id]/edit` | Capture or enter separate pins, optionally suggest locality, review notes and visibility, submit. Invalidate address list and `['view',endpoint]` after writes. |
| `/addresses/[id]` | Owner capability controls, QR/link/direct grants and archive. Invalidate `['grants',id]` after grant writes and refetch detail after nested changes. Use `/integration` for nested mutations and owner report review. |
| `/s/[token]`, `/a/[code]`, `/addresses/[id]/navigate` | Open view, select gate and mode, enter origin or opt into GPS, read provider/local/manual directions. Use `['view',endpoint]` and `['photos',endpoint]`, request again on focus, clear on revocation. Guest link can submit report. |
| `/addresses/[id]/trace` | Start after consent, pause in background, stop GPS, trim and preview, save draft, separately confirm publish by version. Refresh `['addresses/{id}/traces']`. Keep points in transient Zustand only. |
| `/admin` | Load account role and perform audited hide/restore. Invalidate detail and related public caches. |

John should carry the reference wizard into the product design, build styled nested entrance/landmark/report-management panels and finish rider and map polish. For screen migration, use RHF/Zod, TanStack Query for server resources, and Zustand only for transient steps. GPS and speech must be user-triggered. Retain written directions when speech is unsupported. For CORS errors, check API inbound Origin before changing browser code. The preflight should advertise the actual frontend origin, credentials and the custom request headers.

```sh
curl -sS http://localhost:4000/api/v1/health
curl -sS -c cookies.txt -H 'Origin: http://localhost:3000' -H 'X-NaHere-CSRF: 1' \
  -H 'Content-Type: application/json' -d '{"email":"resident@example.invalid","password":"EXAMPLE_PASSWORD"}' \
  http://localhost:4000/api/v1/auth/login
curl -sS -b cookies.txt -c cookies.txt -H 'Origin: http://localhost:3000' -H 'X-NaHere-CSRF: 1' \
  -X POST http://localhost:4000/api/v1/auth/refresh
curl -sS -H 'Authorization: Bearer ACCESS_TOKEN' http://localhost:4000/api/v1/users/me
```

Use `curl.exe` on Windows, or `Invoke-RestMethod http://localhost:4000/api/v1/health`. For auth with PowerShell use `-SessionVariable nh` on login and `-WebSession $nh` subsequently, with `-Headers @{Origin='http://localhost:3000'; 'X-NaHere-CSRF'='1'}`. Delete temporary cookie jars after testing.

## Endpoint reference

Replace sample IDs, timestamps and tokens with runtime values from the disposable environment. Every operation below can be exercised in Postman or the API console.

| Method and path | Issue | Access | Success | Action |
| --- | --- | --- | --- | --- |
| `GET /` | BASE | public | 200 | Preserved API greeting |
| `GET /health` | K-08 | public | 200 | Read database readiness |
| `POST /auth/register` | K-01 | csrf | 201 | Create account and refresh cookie |
| `POST /auth/login` | K-01 | csrf | 200 | Sign in and receive refresh cookie |
| `POST /auth/refresh` | K-02 | cookie | 200 | Rotate the refresh cookie |
| `POST /auth/logout` | K-02 | cookie | 204 | Revoke current session and clear cookie |
| `POST /auth/logout-all` | K-02 | bearer+csrf | 204 | Revoke all sessions and clear cookie |
| `GET /users/me` | P-05 | bearer | 200 | Read current profile |
| `PATCH /users/me` | P-05 | bearer | 200 | Update current profile |
| `GET /users/lookup` | P-05 | bearer | 200 | Resolve exact normalized recipient handle |
| `POST /addresses` | P-01 | bearer | 201 | Save an owned address with a separate primary entrance |
| `GET /addresses` | P-01 | bearer | 200 | Page owned active addresses |
| `GET /addresses/{id}` | P-01 | bearer | 200 | Read an authorized active address |
| `PATCH /addresses/{id}` | P-01 | owner | 200 | Save current-version address fields |
| `DELETE /addresses/{id}` | P-01 | owner | 204 | Archive address and remove access |
| `POST /addresses/{id}/entrances` | P-02 | owner | 201 | Create secondary entrance |
| `PATCH /addresses/{id}/entrances/{child}` | P-02 | owner | 200 | Edit entrance fields |
| `DELETE /addresses/{id}/entrances/{child}` | P-02 | owner | 204 | Delete or replace a primary entrance |
| `POST /addresses/{id}/entrances/{child}/primary` | P-02 | owner | 200 | Switch primary entrance |
| `POST /addresses/{id}/landmarks` | P-03 | owner | 201 | Create an ordered landmark |
| `PATCH /addresses/{id}/landmarks/{child}` | P-03 | owner | 200 | Edit or reorder landmark |
| `DELETE /addresses/{id}/landmarks/{child}` | P-03 | owner | 204 | Remove landmark |
| `GET /postcodes/lookup` | P-04 | bearer | 200 | Check optional authorized postcode adapter |
| `POST /geospatial/reverse-geocode` | K-03 | bearer | 200 | Suggest display labels from a building pin |
| `GET /geospatial/suggestions` | K-03 | bearer | 200 | Get optional Places suggestions |
| `POST /addresses/{id}/shares/links` | P-06 | owner | 201 | Generate expiring guest link and QR text |
| `GET /addresses/{id}/shares` | P-06 | owner | 200 | List guest and direct grants |
| `DELETE /addresses/{id}/shares/{shareId}` | P-06 | owner | 204 | Revoke guest or direct grant |
| `GET /public/shares/{token}` | P-06 | public | 200 | Read address with valid guest token |
| `POST /addresses/{id}/shares/direct` | P-07 | owner | 201 | Grant access to an exact account handle |
| `GET /shares/received` | P-07 | bearer | 200 | Page direct grants in recipient inbox |
| `GET /public/addresses/{code}` | P-07 | public | 200 | Resolve an active public address code |
| `GET /addresses/{id}/traces` | K-05 | owner | 200 | Page drafts and published traces |
| `POST /addresses/{id}/traces` | K-05 | owner | 201 | Save a previewed trace draft |
| `PATCH /addresses/{id}/traces/{traceId}` | K-05 | owner | 200 | Replace the current draft version |
| `POST /addresses/{id}/traces/{traceId}/publish` | K-05 | owner | 200 | Publish the reviewed draft version |
| `DELETE /addresses/{id}/traces/{traceId}` | K-05 | owner | 204 | Remove draft or published trace |
| `POST /addresses/{id}/navigation/route` | K-06 | bearer | 200 | Route to a selected entrance or use manual fallback |
| `GET /addresses/{id}/media` | P-08 | bearer | 200 | Mint short-lived photo read URLs |
| `POST /public/shares/{token}/navigation/route` | K-06 | public | 200 | Route to a selected entrance or use manual fallback |
| `GET /public/shares/{token}/media` | P-08 | public | 200 | Mint short-lived photo read URLs |
| `POST /public/addresses/{code}/navigation/route` | K-06 | public | 200 | Route to a selected entrance or use manual fallback |
| `GET /public/addresses/{code}/media` | P-08 | public | 200 | Mint short-lived photo read URLs |
| `POST /addresses/{id}/reports` | P-09 | bearer | 201 | Submit a correction or abuse report |
| `POST /public/shares/{token}/reports` | P-09 | public | 201 | Submit report with valid guest link |
| `GET /addresses/{id}/reports` | P-09 | owner | 200 | Page reports for owner review |
| `PATCH /addresses/{id}/reports/{reportId}` | P-09 | owner | 200 | Set report review status |
| `PATCH /admin/addresses/{id}/status` | P-09 | admin | 200 | Hide or restore an address |
| `POST /addresses/{id}/media/uploads` | P-08 | owner | 201 | Presign a private staged image upload |
| `POST /addresses/{id}/media/{mediaId}/complete` | P-08 | owner | 200 | Validate and sanitize staged image |
| `DELETE /addresses/{id}/media/{mediaId}` | P-08 | owner | 204 | Remove a photo and queue object cleanup |

### `GET /`

Preserved API greeting. Access requires `public` context. Success returns HTTP 200. Expected failure responses include 429.

Response example

```text
Hello World!
```

### `GET /health`

Read database readiness. Access requires `public` context. Success returns HTTP 200. Expected failure responses include 429, 503.

Response example

```json
{
  "status": "ok",
  "service": "NaHere API",
  "database": "connected",
  "timestamp": "2026-01-01T13:00:00.000Z"
}
```

### `POST /auth/register`

Create account and refresh cookie. Access requires `csrf` context. Success returns HTTP 201. Expected failure responses include 400, 403, 409, 429.

Request body

```json
{
  "email": "resident@example.invalid",
  "password": "example-passphrase-only",
  "handle": "pilot_resident",
  "displayName": "Pilot Resident",
  "role": "USER"
}
```

Response example

```json
{
  "data": {
    "user": {
      "id": "00000000-0000-4000-8000-000000000001",
      "handle": "pilot_resident",
      "displayName": "Pilot Resident",
      "email": "resident@example.invalid",
      "role": "USER"
    },
    "accessToken": "ACCESS_TOKEN_FROM_RESPONSE"
  }
}
```

### `POST /auth/login`

Sign in and receive refresh cookie. Access requires `csrf` context. Success returns HTTP 200. Expected failure responses include 400, 401, 403, 429.

Request body

```json
{
  "email": "resident@example.invalid",
  "password": "example-passphrase-only"
}
```

Response example

```json
{
  "data": {
    "user": {
      "id": "00000000-0000-4000-8000-000000000001",
      "handle": "pilot_resident",
      "displayName": "Pilot Resident",
      "email": "resident@example.invalid",
      "role": "USER"
    },
    "accessToken": "ACCESS_TOKEN_FROM_RESPONSE"
  }
}
```

### `POST /auth/refresh`

Rotate the refresh cookie. Access requires `cookie` context. Success returns HTTP 200. Expected failure responses include 401, 403, 409, 429.

Response example

```json
{
  "data": {
    "user": {
      "id": "00000000-0000-4000-8000-000000000001",
      "handle": "pilot_resident",
      "displayName": "Pilot Resident",
      "email": "resident@example.invalid",
      "role": "USER"
    },
    "accessToken": "ACCESS_TOKEN_FROM_RESPONSE"
  }
}
```

### `POST /auth/logout`

Revoke current session and clear cookie. Access requires `cookie` context. Success returns HTTP 204. Expected failure responses include 403, 429.

### `POST /auth/logout-all`

Revoke all sessions and clear cookie. Access requires `bearer+csrf` context. Success returns HTTP 204. Expected failure responses include 401, 403, 429.

### `GET /users/me`

Read current profile. Access requires `bearer` context. Success returns HTTP 200. Expected failure responses include 401, 429.

Response example

```json
{
  "data": {
    "id": "00000000-0000-4000-8000-000000000001",
    "handle": "pilot_resident",
    "displayName": "Pilot Resident",
    "email": "resident@example.invalid",
    "role": "USER"
  }
}
```

### `PATCH /users/me`

Update current profile. Access requires `bearer` context. Success returns HTTP 200. Expected failure responses include 400, 401, 403, 429.

Request body

```json
{
  "displayName": "Pilot Rider",
  "role": "RIDER"
}
```

Response example

```json
{
  "data": {
    "id": "00000000-0000-4000-8000-000000000001",
    "handle": "pilot_resident",
    "displayName": "Pilot Rider",
    "email": "resident@example.invalid",
    "role": "RIDER"
  }
}
```

### `GET /users/lookup`

Resolve exact normalized recipient handle. Access requires `bearer` context. Success returns HTTP 200. Expected failure responses include 400, 401, 404, 429.

Sample query `?handle=pilot_resident`.

Response example

```json
{
  "data": {
    "id": "00000000-0000-4000-8000-000000000001",
    "handle": "pilot_resident",
    "displayName": "Pilot Resident"
  }
}
```

### `POST /addresses`

Save an owned address with a separate primary entrance. Access requires `bearer` context. Success returns HTTP 201. Expected failure responses include 400, 401, 409, 429, 503.

Request body

```json
{
  "label": "Pilot entrance",
  "building": {
    "latitude": 6.5244,
    "longitude": 3.3792
  },
  "addressText": "Synthetic demo location",
  "accessNotes": "Use the gate after the kiosk",
  "visibility": "PRIVATE",
  "primaryEntrance": {
    "latitude": 6.5248,
    "longitude": 3.3795,
    "label": "Main gate"
  },
  "postalCode": "",
  "landmarks": [
    {
      "label": "Blue kiosk",
      "notes": "Turn left after the kiosk",
      "position": 0
    }
  ]
}
```

Response example

```json
{
  "data": {
    "id": "00000000-0000-4000-8000-000000000002",
    "code": "NH-11223344AABBCCDD",
    "label": "Pilot entrance",
    "building": {
      "latitude": 6.5244,
      "longitude": 3.3792
    },
    "addressText": "Synthetic demo location",
    "accessNotes": "Use the gate after the kiosk",
    "postalCode": null,
    "postalSource": null,
    "datasetVersion": null,
    "verifiedAt": null,
    "version": 1,
    "visibility": "PRIVATE",
    "canEdit": true,
    "entrances": [
      {
        "latitude": 6.5248,
        "longitude": 3.3795,
        "label": "Main gate",
        "id": "00000000-0000-4000-8000-000000000003",
        "notes": null,
        "accuracy": null,
        "isPrimary": true
      }
    ],
    "landmarks": [
      {
        "label": "Blue kiosk",
        "notes": "Turn left after the kiosk",
        "position": 0,
        "id": "00000000-0000-4000-8000-000000000004",
        "coordinate": null
      }
    ]
  }
}
```

### `GET /addresses`

Page owned active addresses. Access requires `bearer` context. Success returns HTTP 200. Expected failure responses include 400, 401, 429.

Sample query `?limit=20`.

Response example

```json
{
  "data": [
    {
      "id": "00000000-0000-4000-8000-000000000002",
      "code": "NH-11223344AABBCCDD",
      "label": "Pilot entrance",
      "building": {
        "latitude": 6.5244,
        "longitude": 3.3792
      },
      "addressText": "Synthetic demo location",
      "accessNotes": "Use the gate after the kiosk",
      "postalCode": null,
      "postalSource": null,
      "datasetVersion": null,
      "verifiedAt": null,
      "version": 1,
      "visibility": "PRIVATE",
      "canEdit": true,
      "entrances": [
        {
          "latitude": 6.5248,
          "longitude": 3.3795,
          "label": "Main gate",
          "id": "00000000-0000-4000-8000-000000000003",
          "notes": null,
          "accuracy": null,
          "isPrimary": true
        }
      ],
      "landmarks": [
        {
          "label": "Blue kiosk",
          "notes": "Turn left after the kiosk",
          "position": 0,
          "id": "00000000-0000-4000-8000-000000000004",
          "coordinate": null
        }
      ]
    }
  ],
  "meta": {
    "nextCursor": null
  }
}
```

### `GET /addresses/{id}`

Read an authorized active address. Access requires `bearer` context. Success returns HTTP 200. Expected failure responses include 401, 404, 429.

Response example

```json
{
  "data": {
    "id": "00000000-0000-4000-8000-000000000002",
    "code": "NH-11223344AABBCCDD",
    "label": "Pilot entrance",
    "building": {
      "latitude": 6.5244,
      "longitude": 3.3792
    },
    "addressText": "Synthetic demo location",
    "accessNotes": "Use the gate after the kiosk",
    "postalCode": null,
    "postalSource": null,
    "datasetVersion": null,
    "verifiedAt": null,
    "version": 1,
    "visibility": "PRIVATE",
    "canEdit": true,
    "entrances": [
      {
        "latitude": 6.5248,
        "longitude": 3.3795,
        "label": "Main gate",
        "id": "00000000-0000-4000-8000-000000000003",
        "notes": null,
        "accuracy": null,
        "isPrimary": true
      }
    ],
    "landmarks": [
      {
        "label": "Blue kiosk",
        "notes": "Turn left after the kiosk",
        "position": 0,
        "id": "00000000-0000-4000-8000-000000000004",
        "coordinate": null
      }
    ]
  }
}
```

### `PATCH /addresses/{id}`

Save current-version address fields. Access requires `owner` context. Success returns HTTP 200. Expected failure responses include 400, 401, 404, 409, 429.

Request body

```json
{
  "version": 1,
  "label": "Updated pilot entrance"
}
```

Response example

```json
{
  "data": {
    "id": "00000000-0000-4000-8000-000000000002",
    "code": "NH-11223344AABBCCDD",
    "label": "Updated pilot entrance",
    "building": {
      "latitude": 6.5244,
      "longitude": 3.3792
    },
    "addressText": "Synthetic demo location",
    "accessNotes": "Use the gate after the kiosk",
    "postalCode": null,
    "postalSource": null,
    "datasetVersion": null,
    "verifiedAt": null,
    "version": 2,
    "visibility": "PRIVATE",
    "canEdit": true,
    "entrances": [
      {
        "latitude": 6.5248,
        "longitude": 3.3795,
        "label": "Main gate",
        "id": "00000000-0000-4000-8000-000000000003",
        "notes": null,
        "accuracy": null,
        "isPrimary": true
      }
    ],
    "landmarks": [
      {
        "label": "Blue kiosk",
        "notes": "Turn left after the kiosk",
        "position": 0,
        "id": "00000000-0000-4000-8000-000000000004",
        "coordinate": null
      }
    ]
  }
}
```

### `DELETE /addresses/{id}`

Archive address and remove access. Access requires `owner` context. Success returns HTTP 204. Expected failure responses include 401, 404, 429.

### `POST /addresses/{id}/entrances`

Create secondary entrance. Access requires `owner` context. Success returns HTTP 201. Expected failure responses include 400, 401, 404, 429.

Request body

```json
{
  "latitude": 6.5248,
  "longitude": 3.3795,
  "label": "Foot gate"
}
```

Response example

```json
{
  "data": {
    "latitude": 6.5248,
    "longitude": 3.3795,
    "label": "Foot gate",
    "id": "00000000-0000-4000-8000-000000000003",
    "notes": null,
    "accuracy": null,
    "isPrimary": false,
    "addressId": "00000000-0000-4000-8000-000000000002"
  }
}
```

### `PATCH /addresses/{id}/entrances/{child}`

Edit entrance fields. Access requires `owner` context. Success returns HTTP 200. Expected failure responses include 400, 401, 404, 429.

Request body

```json
{
  "notes": "Use the pedestrian opening"
}
```

Response example

```json
{
  "data": {
    "latitude": 6.5248,
    "longitude": 3.3795,
    "label": "Main gate",
    "id": "00000000-0000-4000-8000-000000000003",
    "notes": "Use the pedestrian opening",
    "accuracy": null,
    "isPrimary": true,
    "addressId": "00000000-0000-4000-8000-000000000002"
  }
}
```

### `DELETE /addresses/{id}/entrances/{child}`

Delete or replace a primary entrance. Access requires `owner` context. Success returns HTTP 204. Expected failure responses include 401, 404, 409, 429.

### `POST /addresses/{id}/entrances/{child}/primary`

Switch primary entrance. Access requires `owner` context. Success returns HTTP 200. Expected failure responses include 401, 404, 429.

Response example

```json
{
  "data": {
    "latitude": 6.5248,
    "longitude": 3.3795,
    "label": "Main gate",
    "id": "00000000-0000-4000-8000-000000000003",
    "notes": null,
    "accuracy": null,
    "isPrimary": true,
    "addressId": "00000000-0000-4000-8000-000000000002"
  }
}
```

### `POST /addresses/{id}/landmarks`

Create an ordered landmark. Access requires `owner` context. Success returns HTTP 201. Expected failure responses include 400, 401, 404, 429.

Request body

```json
{
  "label": "Blue kiosk",
  "notes": "Turn left after the kiosk",
  "position": 0
}
```

Response example

```json
{
  "data": {
    "label": "Blue kiosk",
    "notes": "Turn left after the kiosk",
    "position": 0,
    "id": "00000000-0000-4000-8000-000000000004",
    "addressId": "00000000-0000-4000-8000-000000000002",
    "latitude": null,
    "longitude": null
  }
}
```

### `PATCH /addresses/{id}/landmarks/{child}`

Edit or reorder landmark. Access requires `owner` context. Success returns HTTP 200. Expected failure responses include 400, 401, 404, 429.

Request body

```json
{
  "position": 2
}
```

Response example

```json
{
  "data": {
    "label": "Blue kiosk",
    "notes": "Turn left after the kiosk",
    "position": 2,
    "id": "00000000-0000-4000-8000-000000000004",
    "addressId": "00000000-0000-4000-8000-000000000002",
    "latitude": null,
    "longitude": null
  }
}
```

### `DELETE /addresses/{id}/landmarks/{child}`

Remove landmark. Access requires `owner` context. Success returns HTTP 204. Expected failure responses include 401, 404, 429.

### `GET /postcodes/lookup`

Check optional authorized postcode adapter. Access requires `bearer` context. Success returns HTTP 200. Expected failure responses include 400, 401, 429.

Sample query `?code=000001`.

Response example

```json
{
  "data": {
    "status": "UNAVAILABLE",
    "result": null
  }
}
```

### `POST /geospatial/reverse-geocode`

Suggest display labels from a building pin. Access requires `bearer` context. Success returns HTTP 200. Expected failure responses include 400, 401, 429.

Request body

```json
{
  "latitude": 6.5244,
  "longitude": 3.3792
}
```

Response example

```json
{
  "data": {
    "status": "UNAVAILABLE",
    "suggestion": null
  }
}
```

### `GET /geospatial/suggestions`

Get optional Places suggestions. Access requires `bearer` context. Success returns HTTP 200. Expected failure responses include 400, 401, 429.

Sample query `?q=Example%20Road`.

Response example

```json
{
  "data": {
    "status": "UNAVAILABLE",
    "suggestions": []
  }
}
```

### `POST /addresses/{id}/shares/links`

Generate expiring guest link and QR text. Access requires `owner` context. Success returns HTTP 201. Expected failure responses include 400, 401, 404, 409, 429.

Request body

```json
{
  "expiresInHours": 24
}
```

Response example

```json
{
  "data": {
    "id": "00000000-0000-4000-8000-000000000005",
    "kind": "LINK",
    "recipientId": null,
    "expiresAt": "2026-01-02T13:00:00.000Z",
    "revokedAt": null,
    "createdAt": "2026-01-01T13:00:00.000Z",
    "url": "http://localhost:3000/s/SYNTHETIC_TOKEN_PLACEHOLDER_123456789012345",
    "qrPayload": "http://localhost:3000/s/SYNTHETIC_TOKEN_PLACEHOLDER_123456789012345"
  }
}
```

### `GET /addresses/{id}/shares`

List guest and direct grants. Access requires `owner` context. Success returns HTTP 200. Expected failure responses include 400, 401, 404, 429.

Sample query `?limit=20`.

Response example

```json
{
  "data": [
    {
      "id": "00000000-0000-4000-8000-000000000005",
      "kind": "LINK",
      "recipientId": null,
      "expiresAt": "2026-01-02T13:00:00.000Z",
      "revokedAt": null,
      "createdAt": "2026-01-01T13:00:00.000Z"
    }
  ],
  "meta": {
    "nextCursor": null
  }
}
```

### `DELETE /addresses/{id}/shares/{shareId}`

Revoke guest or direct grant. Access requires `owner` context. Success returns HTTP 204. Expected failure responses include 401, 404, 429.

### `GET /public/shares/{token}`

Read address with valid guest token. Access requires `public` context. Success returns HTTP 200. Expected failure responses include 404, 429.

Response example

```json
{
  "data": {
    "code": "NH-11223344AABBCCDD",
    "label": "Pilot entrance",
    "building": {
      "latitude": 6.5244,
      "longitude": 3.3792
    },
    "addressText": "Synthetic demo location",
    "accessNotes": "Use the gate after the kiosk",
    "postalCode": null,
    "postalSource": null,
    "datasetVersion": null,
    "verifiedAt": null,
    "canEdit": false,
    "entrances": [
      {
        "latitude": 6.5248,
        "longitude": 3.3795,
        "label": "Main gate",
        "id": "00000000-0000-4000-8000-000000000003",
        "notes": null,
        "accuracy": null,
        "isPrimary": true
      }
    ],
    "landmarks": [
      {
        "label": "Blue kiosk",
        "notes": "Turn left after the kiosk",
        "position": 0,
        "coordinate": null
      }
    ]
  }
}
```

### `POST /addresses/{id}/shares/direct`

Grant access to an exact account handle. Access requires `owner` context. Success returns HTTP 201. Expected failure responses include 400, 401, 404, 409, 429.

Request body

```json
{
  "recipientHandle": "pilot_rider",
  "expiresInHours": 24
}
```

Response example

```json
{
  "data": {
    "id": "00000000-0000-4000-8000-000000000005",
    "kind": "DIRECT",
    "recipientId": "00000000-0000-4000-8000-000000000001",
    "expiresAt": "2026-01-02T13:00:00.000Z",
    "revokedAt": null,
    "createdAt": "2026-01-01T13:00:00.000Z"
  }
}
```

### `GET /shares/received`

Page direct grants in recipient inbox. Access requires `bearer` context. Success returns HTTP 200. Expected failure responses include 400, 401, 429.

Sample query `?limit=20`.

Response example

```json
{
  "data": [
    {
      "id": "00000000-0000-4000-8000-000000000005",
      "expiresAt": "2026-01-02T13:00:00.000Z",
      "address": {
        "id": "00000000-0000-4000-8000-000000000002",
        "label": "Pilot entrance",
        "code": "NH-11223344AABBCCDD"
      }
    }
  ],
  "meta": {
    "nextCursor": null
  }
}
```

### `GET /public/addresses/{code}`

Resolve an active public address code. Access requires `public` context. Success returns HTTP 200. Expected failure responses include 404, 429.

Response example

```json
{
  "data": {
    "code": "NH-11223344AABBCCDD",
    "label": "Pilot entrance",
    "building": {
      "latitude": 6.5244,
      "longitude": 3.3792
    },
    "addressText": "Synthetic demo location",
    "accessNotes": "Use the gate after the kiosk",
    "postalCode": null,
    "postalSource": null,
    "datasetVersion": null,
    "verifiedAt": null,
    "canEdit": false,
    "entrances": [
      {
        "latitude": 6.5248,
        "longitude": 3.3795,
        "label": "Main gate",
        "id": "00000000-0000-4000-8000-000000000003",
        "notes": null,
        "accuracy": null,
        "isPrimary": true
      }
    ],
    "landmarks": [
      {
        "label": "Blue kiosk",
        "notes": "Turn left after the kiosk",
        "position": 0,
        "coordinate": null
      }
    ]
  }
}
```

### `GET /addresses/{id}/traces`

Page drafts and published traces. Access requires `owner` context. Success returns HTTP 200. Expected failure responses include 400, 401, 404, 429.

Sample query `?limit=20`.

Response example

```json
{
  "data": [
    {
      "entranceId": "00000000-0000-4000-8000-000000000003",
      "mode": "WALK",
      "points": [
        {
          "latitude": 6.52465,
          "longitude": 3.3794,
          "accuracy": 12,
          "timestamp": "2026-01-01T12:59:00.000Z"
        },
        {
          "latitude": 6.5248,
          "longitude": 3.3795,
          "accuracy": 10,
          "timestamp": "2026-01-01T12:59:16.000Z"
        }
      ],
      "id": "00000000-0000-4000-8000-000000000006",
      "addressId": "00000000-0000-4000-8000-000000000002",
      "version": 1,
      "lengthMeters": 20.0,
      "publishedAt": null,
      "updatedAt": "2026-01-01T13:00:00.000Z"
    }
  ],
  "meta": {
    "nextCursor": null
  }
}
```

### `POST /addresses/{id}/traces`

Save a previewed trace draft. Access requires `owner` context. Success returns HTTP 201. Expected failure responses include 400, 401, 404, 429.

Request body

```json
{
  "entranceId": "00000000-0000-4000-8000-000000000003",
  "mode": "WALK",
  "points": [
    {
      "latitude": 6.52465,
      "longitude": 3.3794,
      "accuracy": 12,
      "timestamp": "2026-01-01T12:59:00.000Z"
    },
    {
      "latitude": 6.5248,
      "longitude": 3.3795,
      "accuracy": 10,
      "timestamp": "2026-01-01T12:59:16.000Z"
    }
  ]
}
```

Response example

```json
{
  "data": {
    "entranceId": "00000000-0000-4000-8000-000000000003",
    "mode": "WALK",
    "points": [
      {
        "latitude": 6.52465,
        "longitude": 3.3794,
        "accuracy": 12,
        "timestamp": "2026-01-01T12:59:00.000Z"
      },
      {
        "latitude": 6.5248,
        "longitude": 3.3795,
        "accuracy": 10,
        "timestamp": "2026-01-01T12:59:16.000Z"
      }
    ],
    "id": "00000000-0000-4000-8000-000000000006",
    "addressId": "00000000-0000-4000-8000-000000000002",
    "version": 1,
    "lengthMeters": 20.0,
    "publishedAt": null,
    "updatedAt": "2026-01-01T13:00:00.000Z"
  }
}
```

### `PATCH /addresses/{id}/traces/{traceId}`

Replace the current draft version. Access requires `owner` context. Success returns HTTP 200. Expected failure responses include 400, 401, 404, 409, 429.

Request body

```json
{
  "entranceId": "00000000-0000-4000-8000-000000000003",
  "mode": "WALK",
  "points": [
    {
      "latitude": 6.52465,
      "longitude": 3.3794,
      "accuracy": 12,
      "timestamp": "2026-01-01T12:59:00.000Z"
    },
    {
      "latitude": 6.5248,
      "longitude": 3.3795,
      "accuracy": 10,
      "timestamp": "2026-01-01T12:59:16.000Z"
    }
  ],
  "version": 1
}
```

Response example

```json
{
  "data": {
    "entranceId": "00000000-0000-4000-8000-000000000003",
    "mode": "WALK",
    "points": [
      {
        "latitude": 6.52465,
        "longitude": 3.3794,
        "accuracy": 12,
        "timestamp": "2026-01-01T12:59:00.000Z"
      },
      {
        "latitude": 6.5248,
        "longitude": 3.3795,
        "accuracy": 10,
        "timestamp": "2026-01-01T12:59:16.000Z"
      }
    ],
    "id": "00000000-0000-4000-8000-000000000006",
    "addressId": "00000000-0000-4000-8000-000000000002",
    "version": 2,
    "lengthMeters": 20.0,
    "publishedAt": null,
    "updatedAt": "2026-01-01T13:00:00.000Z"
  }
}
```

### `POST /addresses/{id}/traces/{traceId}/publish`

Publish the reviewed draft version. Access requires `owner` context. Success returns HTTP 200. Expected failure responses include 400, 401, 404, 409, 429.

Request body

```json
{
  "version": 1
}
```

Response example

```json
{
  "data": {
    "entranceId": "00000000-0000-4000-8000-000000000003",
    "mode": "WALK",
    "points": [
      {
        "latitude": 6.52465,
        "longitude": 3.3794,
        "accuracy": 12,
        "timestamp": "2026-01-01T12:59:00.000Z"
      },
      {
        "latitude": 6.5248,
        "longitude": 3.3795,
        "accuracy": 10,
        "timestamp": "2026-01-01T12:59:16.000Z"
      }
    ],
    "id": "00000000-0000-4000-8000-000000000006",
    "addressId": "00000000-0000-4000-8000-000000000002",
    "version": 2,
    "lengthMeters": 20.0,
    "publishedAt": "2026-01-01T13:00:00.000Z",
    "updatedAt": "2026-01-01T13:00:00.000Z"
  }
}
```

### `DELETE /addresses/{id}/traces/{traceId}`

Remove draft or published trace. Access requires `owner` context. Success returns HTTP 204. Expected failure responses include 401, 404, 429.

### `POST /addresses/{id}/navigation/route`

Route to a selected entrance or use manual fallback. Access requires `bearer` context. Success returns HTTP 200. Expected failure responses include 400, 401, 404, 429.

Request body

```json
{
  "origin": {
    "latitude": 6.5244,
    "longitude": 3.3792
  },
  "mode": "WALK",
  "entranceId": "00000000-0000-4000-8000-000000000003"
}
```

Response example

```json
{
  "data": {
    "status": "PROVIDER_UNAVAILABLE",
    "entrance": {
      "id": "00000000-0000-4000-8000-000000000003",
      "label": "Main gate",
      "latitude": 6.5248,
      "longitude": 3.3795,
      "notes": null,
      "accuracy": null
    },
    "mode": "WALK",
    "segment": null,
    "providerDestination": {
      "latitude": 6.5248,
      "longitude": 3.3795
    },
    "localTrace": null,
    "instructions": {
      "accessNotes": "Use the gate after the kiosk",
      "entranceNotes": null,
      "landmarks": [
        {
          "label": "Blue kiosk",
          "notes": "Turn left after the kiosk"
        }
      ]
    },
    "warnings": [
      "Confirm that the selected entrance is open and accessible before proceeding."
    ]
  }
}
```

### `GET /addresses/{id}/media`

Mint short-lived photo read URLs. Access requires `bearer` context. Success returns HTTP 200. Expected failure responses include 401, 404, 429.

Response example

```json
{
  "data": [
    {
      "id": "00000000-0000-4000-8000-000000000008",
      "entranceId": "00000000-0000-4000-8000-000000000003",
      "landmarkId": null,
      "expiresInSeconds": 120,
      "url": "https://storage.example.invalid/presigned-get"
    }
  ]
}
```

### `POST /public/shares/{token}/navigation/route`

Route to a selected entrance or use manual fallback. Access requires `public` context. Success returns HTTP 200. Expected failure responses include 400, 404, 429.

Request body

```json
{
  "origin": {
    "latitude": 6.5244,
    "longitude": 3.3792
  },
  "mode": "WALK",
  "entranceId": "00000000-0000-4000-8000-000000000003"
}
```

Response example

```json
{
  "data": {
    "status": "PROVIDER_UNAVAILABLE",
    "entrance": {
      "id": "00000000-0000-4000-8000-000000000003",
      "label": "Main gate",
      "latitude": 6.5248,
      "longitude": 3.3795,
      "notes": null,
      "accuracy": null
    },
    "mode": "WALK",
    "segment": null,
    "providerDestination": {
      "latitude": 6.5248,
      "longitude": 3.3795
    },
    "localTrace": null,
    "instructions": {
      "accessNotes": "Use the gate after the kiosk",
      "entranceNotes": null,
      "landmarks": [
        {
          "label": "Blue kiosk",
          "notes": "Turn left after the kiosk"
        }
      ]
    },
    "warnings": [
      "Confirm that the selected entrance is open and accessible before proceeding."
    ]
  }
}
```

### `GET /public/shares/{token}/media`

Mint short-lived photo read URLs. Access requires `public` context. Success returns HTTP 200. Expected failure responses include 404, 429.

Response example

```json
{
  "data": [
    {
      "id": "00000000-0000-4000-8000-000000000008",
      "entranceId": "00000000-0000-4000-8000-000000000003",
      "landmarkId": null,
      "expiresInSeconds": 120,
      "url": "https://storage.example.invalid/presigned-get"
    }
  ]
}
```

### `POST /public/addresses/{code}/navigation/route`

Route to a selected entrance or use manual fallback. Access requires `public` context. Success returns HTTP 200. Expected failure responses include 400, 404, 429.

Request body

```json
{
  "origin": {
    "latitude": 6.5244,
    "longitude": 3.3792
  },
  "mode": "WALK",
  "entranceId": "00000000-0000-4000-8000-000000000003"
}
```

Response example

```json
{
  "data": {
    "status": "PROVIDER_UNAVAILABLE",
    "entrance": {
      "id": "00000000-0000-4000-8000-000000000003",
      "label": "Main gate",
      "latitude": 6.5248,
      "longitude": 3.3795,
      "notes": null,
      "accuracy": null
    },
    "mode": "WALK",
    "segment": null,
    "providerDestination": {
      "latitude": 6.5248,
      "longitude": 3.3795
    },
    "localTrace": null,
    "instructions": {
      "accessNotes": "Use the gate after the kiosk",
      "entranceNotes": null,
      "landmarks": [
        {
          "label": "Blue kiosk",
          "notes": "Turn left after the kiosk"
        }
      ]
    },
    "warnings": [
      "Confirm that the selected entrance is open and accessible before proceeding."
    ]
  }
}
```

### `GET /public/addresses/{code}/media`

Mint short-lived photo read URLs. Access requires `public` context. Success returns HTTP 200. Expected failure responses include 404, 429.

Response example

```json
{
  "data": [
    {
      "id": "00000000-0000-4000-8000-000000000008",
      "entranceId": "00000000-0000-4000-8000-000000000003",
      "landmarkId": null,
      "expiresInSeconds": 120,
      "url": "https://storage.example.invalid/presigned-get"
    }
  ]
}
```

### `POST /addresses/{id}/reports`

Submit a correction or abuse report. Access requires `bearer` context. Success returns HTTP 201. Expected failure responses include 400, 401, 404, 429.

Request body

```json
{
  "category": "CLOSED_GATE",
  "details": "The primary gate was closed during the synthetic trial."
}
```

Response example

```json
{
  "data": {
    "id": "00000000-0000-4000-8000-000000000007",
    "category": "CLOSED_GATE",
    "status": "OPEN",
    "createdAt": "2026-01-01T13:00:00.000Z"
  }
}
```

### `POST /public/shares/{token}/reports`

Submit report with valid guest link. Access requires `public` context. Success returns HTTP 201. Expected failure responses include 400, 404, 429.

Request body

```json
{
  "category": "CLOSED_GATE",
  "details": "The primary gate was closed during the synthetic trial."
}
```

Response example

```json
{
  "data": {
    "id": "00000000-0000-4000-8000-000000000007",
    "category": "CLOSED_GATE",
    "status": "OPEN",
    "createdAt": "2026-01-01T13:00:00.000Z"
  }
}
```

### `GET /addresses/{id}/reports`

Page reports for owner review. Access requires `owner` context. Success returns HTTP 200. Expected failure responses include 400, 401, 404, 429.

Sample query `?limit=20`.

Response example

```json
{
  "data": [
    {
      "id": "00000000-0000-4000-8000-000000000007",
      "category": "CLOSED_GATE",
      "status": "OPEN",
      "createdAt": "2026-01-01T13:00:00.000Z",
      "details": "The primary gate was closed during the synthetic trial."
    }
  ],
  "meta": {
    "nextCursor": null
  }
}
```

### `PATCH /addresses/{id}/reports/{reportId}`

Set report review status. Access requires `owner` context. Success returns HTTP 200. Expected failure responses include 400, 401, 404, 429.

Request body

```json
{
  "status": "RESOLVED"
}
```

Response example

```json
{
  "data": {
    "id": "00000000-0000-4000-8000-000000000007",
    "status": "RESOLVED"
  }
}
```

### `PATCH /admin/addresses/{id}/status`

Hide or restore an address. Access requires `admin` context. Success returns HTTP 200. Expected failure responses include 400, 401, 403, 404, 429.

Request body

```json
{
  "status": "HIDDEN"
}
```

Response example

```json
{
  "data": {
    "id": "00000000-0000-4000-8000-000000000002",
    "status": "HIDDEN"
  }
}
```

### `POST /addresses/{id}/media/uploads`

Presign a private staged image upload. Access requires `owner` context. Success returns HTTP 201. Expected failure responses include 400, 401, 404, 429, 503.

Request body

```json
{
  "contentType": "image/webp",
  "bytes": 2048,
  "entranceId": "00000000-0000-4000-8000-000000000003"
}
```

Response example

```json
{
  "data": {
    "id": "00000000-0000-4000-8000-000000000008",
    "uploadUrl": "https://storage.example.invalid/presigned-put",
    "method": "PUT",
    "headers": {
      "Content-Type": "image/webp"
    },
    "expiresAt": "2026-01-01T13:00:00.000Z"
  }
}
```

### `POST /addresses/{id}/media/{mediaId}/complete`

Validate and sanitize staged image. Access requires `owner` context. Success returns HTTP 200. Expected failure responses include 401, 404, 409, 429, 503.

Response example

```json
{
  "data": {
    "id": "00000000-0000-4000-8000-000000000008",
    "status": "READY"
  }
}
```

### `DELETE /addresses/{id}/media/{mediaId}`

Remove a photo and queue object cleanup. Access requires `owner` context. Success returns HTTP 204. Expected failure responses include 401, 404, 429.

## Product UI update

The integrated Next.js workspace lives under `apps/web`. The owner address detail screen now uses the entrance, landmark and report endpoints directly. The guest map uses `NEXT_PUBLIC_GOOGLE_MAPS_KEY` on demand, while the navigation request still goes through the existing NaHere API. `/find` opens public codes without sign-in. See the [screen-by-screen pilot guide](PRODUCT_UI_ACCEPTANCE.md) for Vercel and field acceptance.
