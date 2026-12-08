'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { create } from 'zustand';
import { toDataURL } from 'qrcode';
import { z } from 'zod';
import * as s from '@repo/contracts/schemas';
import type { AuthSession, Coordinate, CursorPage, Identity, Resource, TracePoint, TravelMode } from '@repo/contracts';
import { accountRequest, ApiError, apiRequest, cookieRequest, setSession } from '@/lib/api';
import { IntegrationConsole } from './integration-console';
import styles from './reference.module.css';

type Entrance = Coordinate & { id: string; label: string; accuracy: number | null; notes: string | null; isPrimary: boolean };
type Address = {
  id?: string; code: string; label: string; building: Coordinate; addressText: string; accessNotes: string | null;
  postalCode: string | null; postalSource: string | null; version?: number; canEdit: boolean; visibility?: 'PUBLIC' | 'PRIVATE';
  entrances: Entrance[]; landmarks: { label: string; notes: string | null; coordinate?: Coordinate | null }[];
};
type Route = {
  status: string; entrance: Entrance; localTrace: { points: TracePoint[]; lowAccuracy: boolean } | null;
  segment: { provider: string; encodedPolyline: string; distanceMeters: number; durationSeconds: number;
    steps: { instruction: string | null }[] } | null;
  warnings: string[];
};
const modes: TravelMode[] = ['DRIVE', 'WALK', 'BICYCLE', 'TWO_WHEELER'];
const blank = { latitude: NaN, longitude: NaN };
const text = (data: FormData, key: string) => String(data.get(key) ?? '');
const json = (body: unknown, method = 'POST', headers?: Record<string, string>) => ({ body: JSON.stringify(body), method, headers });
const message = (error: unknown) => error instanceof Error ? error.message : 'Request failed.';
const request = <T,>(route: string, options?: RequestInit, guest = false) =>
  (guest ? apiRequest : accountRequest)<Resource<T>>(route, options).then(result => result.data);
const sessionSchema = s.register.partial({ handle: true, displayName: true }).extend({
  handle: z.union([s.handle, z.literal('')]).optional(),
  displayName: z.string().trim().max(120).optional(),
});
function coordinateValue(value: string) { return value.trim() ? Number(value) : NaN; }

function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <div className={styles.notice} role={error ? 'alert' : 'status'}>{children}</div>;
}

function AuthForm({ register }: { register: boolean }) {
  const router = useRouter();
  const next = useSearchParams().get('next');
  const cache = useQueryClient();
  const [error, setError] = useState('');
  const form = useForm<z.input<typeof sessionSchema>, unknown, z.output<typeof sessionSchema>>({
    resolver: zodResolver(sessionSchema), defaultValues: { email: '', password: '', handle: '', displayName: '', role: 'USER' },
  });
  return <form noValidate onSubmit={form.handleSubmit(async values => {
    setError('');
    try {
      const input = register ? s.register.parse(values) : s.login.parse({ email: values.email, password: values.password });
      const result = await cookieRequest<Resource<AuthSession>>(register ? 'auth/register' : 'auth/login', input);
      cache.clear();
      setSession(result.data);
      router.push(next && /^\/[a-zA-Z0-9][a-zA-Z0-9/._-]*$/.test(next) ? next : '/dashboard');
    } catch (error) {
      setError(error instanceof z.ZodError ? error.issues.map(issue => issue.path.join('.') + ' ' + issue.message).join('. ') : message(error));
    }
  })}>
    <label>Email<input type="email" autoComplete="email" {...form.register('email')}/>{form.formState.errors.email?.message}</label>
    <label>Password<input type="password" autoComplete={register ? 'new-password' : 'current-password'} {...form.register('password')}/>{form.formState.errors.password?.message}</label>
    {register && <>
      <label>Handle<input autoComplete="username" {...form.register('handle')}/>{form.formState.errors.handle?.message}</label>
      <label>Display name<input autoComplete="name" {...form.register('displayName')}/></label>
      <label>Account type<select {...form.register('role')}><option value="USER">Resident</option><option value="RIDER">Rider</option></select></label>
    </>}
    <button disabled={form.formState.isSubmitting}>{register ? 'Create account' : 'Sign in'}</button>
    {error && <Notice error>{error}</Notice>}
  </form>;
}

function usePage<T>(route: string) {
  const [cursor, setCursor] = useState<string | null>(null);
  const page = useQuery({
    queryKey: [route, cursor], retry: false,
    queryFn: ({signal}) => accountRequest<CursorPage<T>>(route + (cursor ? '?cursor=' + cursor : ''), { signal }),
  });
  return { page, cursor, setCursor };
}

function Dashboard({ inboxOnly = false }: { inboxOnly?: boolean }) {
  return <>{!inboxOnly && <AddressList />}<Inbox /></>;
}

function AddressList() {
  const { page, cursor, setCursor } = usePage<Address>('addresses');
  return <section className={styles.card}>
    <h2>Owned addresses</h2><Link href="/addresses/new">Create address</Link>
    {page.isPending && <Notice>Loading addresses…</Notice>}
    {page.error && <Notice error>{message(page.error)}</Notice>}
    {page.data?.data.length === 0 && <p>You have no saved addresses on this page.</p>}
    <ul>{page.data?.data.map(a => <li key={a.id}><Link href={'/addresses/' + a.id}>{a.label}</Link> · {a.visibility}</li>)}</ul>
    <div className={styles.actions}>
      {cursor && <button onClick={() => setCursor(null)}>First page</button>}
      {page.data?.meta.nextCursor && <button onClick={() => setCursor(page.data?.meta.nextCursor ?? null)}>Next page</button>}
    </div>
  </section>;
}

function Inbox() {
  const { page, cursor, setCursor } = usePage<{ id: string; address: {id: string; label: string}; expiresAt: string | null }>('shares/received');
  return <section className={styles.card}>
    <h2>Received shares</h2>
    {page.isPending && <Notice>Loading shared addresses…</Notice>}
    {page.error && <Notice error>{message(page.error)}</Notice>}
    {page.data?.data.length === 0 && <p>No shared addresses on this page.</p>}
    <ul>{page.data?.data.map(({ id, address }) => <li key={id}>
      <Link href={'/addresses/' + address.id}>{address.label}</Link>{' · '}<Link href={'/addresses/' + address.id + '/navigate'}>Navigate</Link>
    </li>)}</ul>
    <div className={styles.actions}>
      {cursor && <button onClick={() => setCursor(null)}>First page</button>}
      {page.data?.meta.nextCursor && <button onClick={() => setCursor(page.data?.meta.nextCursor ?? null)}>Next page</button>}
    </div>
  </section>;
}

function Profile() {
  const cache = useQueryClient();
  const router = useRouter();
  const user = useQuery({ queryKey: ['profile'], queryFn: () => request<Identity>('users/me'), retry: false });
  const [status, setStatus] = useState('');
  async function logout(all: boolean) {
    try {
      await cookieRequest('auth/' + (all ? 'logout-all' : 'logout'), undefined, all);
      setSession(null);
      cache.clear();
      router.push('/login');
    } catch (error) { setStatus(message(error)); }
  }
  if (user.isPending) return <Notice>Loading profile…</Notice>;
  if (user.error || !user.data) return <Notice error>{message(user.error)}</Notice>;
  return <><form onSubmit={async event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      await request('users/me', json({ displayName: text(data, 'name'), ...(user.data?.role !== 'ADMIN' && { role: text(data, 'role') }) }, 'PATCH'));
      await cache.invalidateQueries({ queryKey: ['profile'] });
      setStatus('Profile saved.');
    } catch (error) { setStatus(message(error)); }
  }}>
    <p>@{user.data.handle} · {user.data.email}</p>
    <label>Display name<input name="name" defaultValue={user.data.displayName} required /></label>
    {user.data.role !== 'ADMIN' && <label>Role<select name="role" defaultValue={user.data.role}><option>USER</option><option>RIDER</option></select></label>}
    <button>Save profile</button>
  </form><div className={styles.actions}>
    <button onClick={() => void logout(false)}>Sign out</button><button onClick={() => void logout(true)}>Sign out everywhere</button>
  </div>{status && <Notice>{status}</Notice>}</>;
}

function GeoFields({ title, point, change }: { title: string; point: Coordinate; change: (p: Coordinate, accuracy?: number) => void }) {
  const [status, setStatus] = useState('');
  return <fieldset className={styles.card}>
    <legend>{title}</legend>
    <div className={styles.grid}>
      <label>{title} latitude<input type="number" step="any" min="-90" max="90" required value={Number.isNaN(point.latitude) ? '' : point.latitude}
        onChange={event => change({ ...point, latitude: coordinateValue(event.target.value) })}/></label>
      <label>{title} longitude<input type="number" step="any" min="-180" max="180" required value={Number.isNaN(point.longitude) ? '' : point.longitude}
        onChange={event => change({ ...point, longitude: coordinateValue(event.target.value) })}/></label>
    </div>
    <button type="button" onClick={() => {
      if (!navigator.geolocation) return setStatus('GPS unavailable. Enter coordinates manually.');
      setStatus('Requesting location…');
      navigator.geolocation.getCurrentPosition(({coords}) => {
        change({ latitude: coords.latitude, longitude: coords.longitude }, coords.accuracy);
        setStatus(`GPS accuracy approximately ${Math.round(coords.accuracy)} m. Confirm the pin.`);
      }, () => setStatus('Could not read GPS. Enter coordinates manually.'), { enableHighAccuracy: true, timeout: 12000 });
    }}>Use GPS for {title.toLowerCase()}</button>
    {status && <Notice>{status}</Notice>}
  </fieldset>;
}

type MapPin = { getPosition: () => {lat: () => number; lng: () => number} | null; setPosition: (p: Coordinate | LatLng | null) => void; addListener: (event: string, cb: () => void) => void; setMap: (m: null) => void };
type LatLng = { lat: number; lng: number };
type GoogleMap = { addListener: (name: string, cb: (event: {latLng?: {lat: () => number; lng: () => number}}) => void) => void };
type Maps = { Map: new (node: HTMLElement, opts: unknown) => GoogleMap; Marker: new (opts: unknown) => MapPin };
let mapsPromise: Promise<Maps> | undefined;

function googleMaps(key: string) {
  if (!mapsPromise) {
    mapsPromise = new Promise<Maps>((resolve, reject) => {
      const browser = window as Window & { google?: {maps: Maps} };
      if (browser.google?.maps?.Map) return resolve(browser.google.maps);
      const script = document.createElement('script');
      script.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key);
      script.referrerPolicy = 'strict-origin';
      script.async = true;
      script.onload = () => browser.google?.maps?.Map ? resolve(browser.google.maps) : reject(new Error('Map unavailable.'));
      script.onerror = () => reject(new Error('Map unavailable.'));
      document.head.append(script);
    });
  }
  return mapsPromise;
}

function MapPicker({ building, gate, buildingChange, gateChange }: {
  building: Coordinate; gate: Coordinate; buildingChange: (point: Coordinate) => void; gateChange: (point: Coordinate) => void;
}) {
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
  const container = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<'building' | 'gate'>('building');
  const [loaded, setLoaded] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const mapState = useRef({ target, buildingChange, gateChange });
  const markers = useRef<{ building: MapPin; gate: MapPin } | null>(null);
  useEffect(() => { mapState.current = { target, buildingChange, gateChange }; }, [target, buildingChange, gateChange]);
  useEffect(() => {
    if (!key || !loaded) return;
    let canceled = false;
    void googleMaps(key).then(maps => {
      if (canceled || !container.current) return;
      const map = new maps.Map(container.current, { center: { lat: 6.5244, lng: 3.3792 }, zoom: 13, streetViewControl: false });
      const building = new maps.Marker({ map, draggable: true, label: 'B', title: 'Building pin' });
      const gate = new maps.Marker({ map, draggable: true, label: 'G', title: 'Entrance pin' });
      const update = (pin: MapPin, type: 'building' | 'gate') => {
        const p = pin.getPosition();
        if (p) (type === 'building' ? mapState.current.buildingChange : mapState.current.gateChange)({ latitude: p.lat(), longitude: p.lng() });
      };
      building.addListener('dragend', () => update(building, 'building'));
      gate.addListener('dragend', () => update(gate, 'gate'));
      map.addListener('click', event => {
        if (event.latLng) (mapState.current.target === 'building' ? mapState.current.buildingChange : mapState.current.gateChange)({
          latitude: event.latLng.lat(), longitude: event.latLng.lng(),
        });
      });
      markers.current = { building, gate };
      setError('');
      setReady(true);
    }).catch(() => setError('Map unavailable. Use manual coordinates.'));
    return () => {
      canceled = true;
      markers.current?.building.setMap(null);
      markers.current?.gate.setMap(null);
      markers.current = null;
    };
  }, [key, loaded]);
  useEffect(() => {
    const position = (p: Coordinate) => s.coordinate.safeParse(p).success ? { lat: p.latitude, lng: p.longitude } : null;
    markers.current?.building.setPosition(position(building));
    markers.current?.gate.setPosition(position(gate));
  }, [building, gate, ready]);
  if (!key) return <p>Use GPS or enter coordinates manually. Interactive map is disabled.</p>;
  return <div className={styles.card}>
    {!loaded && <button type="button" onClick={() => setLoaded(true)}>Load interactive map</button>}
    {loaded && <><label>Pin to place<select value={target} onChange={event => setTarget(event.target.value === 'gate' ? 'gate' : 'building')}>
      <option value="building">Building</option><option value="gate">Entrance</option>
    </select></label><div ref={container} className={styles.map} aria-label="Building and entrance map"/></>}
    {error && <Notice error>{error}</Notice>}
  </div>;
}

function AddressForm({ existing }: { existing?: Address }) {
  const router = useRouter();
  const cache = useQueryClient();
  const [step, setStep] = useState(0);
  const steps = ['Building pin', 'Entrance pin', 'Address details', 'Landmarks', 'Privacy review'];
  const [building, setBuilding] = useState(existing?.building ?? blank);
  const [gate, setGate] = useState<Coordinate>(existing?.entrances[0] ? {
    latitude: existing.entrances[0].latitude, longitude: existing.entrances[0].longitude,
  } : blank);
  const [accuracy, setAccuracy] = useState<number>();
  const [messageText, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [geocode, setGeocode] = useState('');
  const geocodeRequest = useRef<AbortController | null>(null);
  const retryKey = useRef<{ body: string; key: string } | null>(null);
  const buildingChange = (point: Coordinate) => {
    geocodeRequest.current?.abort();
    setGeocode('');
    setBuilding(point);
  };
  const gateChange = (point: Coordinate, gpsAccuracy?: number) => {
    setGate(point);
    setAccuracy(gpsAccuracy);
  };
  useEffect(() => () => geocodeRequest.current?.abort(), []);
  function advance(form: HTMLFormElement) {
    const fieldset = form.querySelector(`[data-step="${step}"]`);
    const fields = fieldset?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select') ?? [];
    if (Array.from(fields).every(field => field.reportValidity())) setStep(value => Math.min(value + 1, steps.length - 1));
  }
  return <form noValidate={!existing} onSubmit={async event => {
    event.preventDefault();
    if (!existing && step < steps.length - 1) {
      advance(event.currentTarget);
      return;
    }
    const data = new FormData(event.currentTarget);
    const common = {
      label: text(data, 'label'), building, addressText: text(data, 'addressText'),
      accessNotes: text(data, 'notes') || null, postalCode: text(data, 'postalCode'), visibility: text(data, 'visibility'),
    };
    setSaving(true);
    setMessage('');
    try {
      let address: Address;
      if (existing) {
        const body = s.editAddress.parse({ ...common, version: existing.version });
        address = await request<Address>('addresses/' + existing.id, json(body, 'PATCH'));
      } else {
        const landmark = text(data, 'landmark').trim();
        const body = s.createAddress.parse({ ...common, primaryEntrance: { ...gate, label: text(data, 'gate'), accuracy },
          landmarks: landmark ? [{ label: landmark, position: 0 }] : undefined });
        const serialized = JSON.stringify(body);
        if (retryKey.current?.body !== serialized) retryKey.current = { body: serialized, key: crypto.randomUUID() };
        address = await request<Address>('addresses', json(body, 'POST', { 'Idempotency-Key': retryKey.current.key }));
      }
      await cache.invalidateQueries({ queryKey: ['addresses'] });
      await cache.invalidateQueries({ queryKey: ['view', 'addresses/' + address.id] });
      router.push('/addresses/' + address.id);
    } catch (error) {
      const detail = error instanceof ApiError && error.status === 409 ? ' Reload the address before saving again.' : '';
      setMessage(message(error) + detail);
    } finally { setSaving(false); }
  }}>
    {!existing && <h2>{steps[step]}</h2>}
    <fieldset data-step="0" className={styles.wizardStep} hidden={!existing && step !== 0}>
      <GeoFields title="Building" point={building} change={buildingChange}/>
    <button type="button" onClick={async () => {
      geocodeRequest.current?.abort();
      const controller = new AbortController();
      geocodeRequest.current = controller;
      try {
        const response = await request<{suggestion: { formattedAddress: string } | null}>('geospatial/reverse-geocode', {
          ...json(s.coordinate.parse(building)), signal: controller.signal,
        });
        if (!controller.signal.aborted) setGeocode(response.suggestion ? 'Google Maps suggestion: ' + response.suggestion.formattedAddress : 'No suggestion available. Enter the address manually.');
      } catch (error) { if (!controller.signal.aborted) setGeocode(message(error)); }
    }}>Suggest street from building pin</button>
    {geocode && <Notice>{geocode}</Notice>}
    </fieldset>
    {!existing && <fieldset data-step="1" className={styles.wizardStep} hidden={step !== 1}>
      <GeoFields title="Entrance" point={gate} change={gateChange}/>
      <label>Primary entrance label<input name="gate" defaultValue="Main gate" required maxLength={120}/></label>
      <MapPicker building={building} gate={gate} buildingChange={buildingChange} gateChange={gateChange}/>
    </fieldset>}
    <fieldset data-step="2" className={styles.wizardStep} hidden={!existing && step !== 2}>
    <label>Address label<input name="label" defaultValue={existing?.label} required maxLength={120}/></label>
    <label>Address details<input name="addressText" defaultValue={existing?.addressText} required maxLength={300}/></label>
    <label>Access notes<textarea name="notes" defaultValue={existing?.accessNotes ?? ''} maxLength={1000}/></label>
    <label>Postcode, optional and unverified<input name="postalCode" defaultValue={existing?.postalCode ?? ''} inputMode="numeric" pattern="[0-9]{6}"/></label>
    </fieldset>
    {!existing && <fieldset data-step="3" className={styles.wizardStep} hidden={step !== 3}>
      <label>Landmark, optional<input name="landmark" maxLength={120}/></label>
    </fieldset>}
    <fieldset data-step="4" className={styles.wizardStep} hidden={!existing && step !== 4}>
    <label>Visibility<select name="visibility" defaultValue={existing?.visibility ?? 'PRIVATE'}><option value="PRIVATE">Private</option><option value="PUBLIC">Public</option></select></label>
    <p>Recipients can see the building coordinate, entrances, landmarks, notes, postcode, and attached photos. Direct and guest grants stay active when a public address changes to private.</p>
      {!existing && <p>Building {building.latitude}, {building.longitude} · Entrance {gate.latitude}, {gate.longitude}</p>}
    </fieldset>
    <div className={styles.actions}>
    {!existing && step > 0 && <button type="button" onClick={() => setStep(value => value - 1)}>Back</button>}
    {!existing && step < steps.length - 1 ? <button type="submit">Continue</button>
      : <button disabled={saving}>{saving ? 'Saving…' : 'Save address'}</button>}
    </div>
    {messageText && <Notice error>{messageText}</Notice>}
  </form>;
}

function SharePanel({ id }: { id: string }) {
  const cache = useQueryClient();
  const list = useQuery({
    queryKey: ['grants', id], queryFn: () => accountRequest<CursorPage<{ id: string; kind: string; revokedAt: string | null; expiresAt: string | null }>>('addresses/' + id + '/shares'),
    retry: false,
  });
  const [link, setLink] = useState('');
  const [qr, setQr] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = () => cache.invalidateQueries({ queryKey: ['grants', id] });
  const createLink = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    try {
      const input = { expiresInHours: Number(new FormData(event.currentTarget).get('hours')) };
      const value = await request<{ url: string; qrPayload: string }>('addresses/' + id + '/shares/links', json(input));
      setLink(value.url);
      setQr(await toDataURL(value.qrPayload, { width: 192 }));
      setStatus('Guest link created.');
      await refresh();
    } catch (error) { setStatus(message(error)); }
    finally { setBusy(false); }
  };
  return <section className={styles.card}>
    <h2>Share address</h2>
    <form onSubmit={createLink}>
      <label>Expiry in hours<input name="hours" type="number" defaultValue="24" min="1" max="168" required/></label>
      <button disabled={busy}>Create guest link</button>
    </form>
    {link && <><label>Guest link<input readOnly value={link}/></label><div className={styles.actions}>
      <button onClick={() => void navigator.clipboard.writeText(link).then(() => setStatus('Link copied.')).catch(() => setStatus('Select and copy the displayed link.'))}>Copy link</button>
      {qr && <a href={qr} download="nahere-address-qr.png">Download QR</a>}
    </div>{qr && /* eslint-disable-next-line @next/next/no-img-element */
      <img src={qr} width={192} height={192} alt="QR code for this guest link"/>}</>}
      <form onSubmit={async event => {
        event.preventDefault();

        const formElement = event.currentTarget;
        const form = new FormData(formElement);
        const recipientHandle = text(form, 'handle');
        const expiresInHours = Number(form.get('hours'));

        try {
          const user = await request<{ displayName: string }>(
            'users/lookup?handle=' + encodeURIComponent(recipientHandle)
          );

          if (!window.confirm(`Share with ${user.displayName} (@${recipientHandle})?`)) return;

          await request('addresses/' + id + '/shares/direct', json({
            recipientHandle,
            expiresInHours,
          }));

          setStatus('Shared with @' + recipientHandle);
          formElement.reset();
          await refresh();
        } catch (error) {
          setStatus(message(error));
        }
      }}>
        <label>
          Recipient handle
          <input name="handle" required />
        </label>

        <label>
          Access expires in hours
          <input
            name="hours"
            type="number"
            defaultValue="24"
            min="1"
            max="168"
            step="1"
            required
          />
        </label>

        <button>Find and share</button>
      </form>

    {list.isPending && <Notice>Loading grants…</Notice>}
    {list.error && <Notice error>{message(list.error)}</Notice>}
    <ul>{list.data?.data.map(grant => <li key={grant.id}>
      {grant.kind} · {grant.revokedAt ? 'Revoked' : grant.expiresAt ? new Date(grant.expiresAt).toLocaleString() : 'No expiry'}
      {!grant.revokedAt && <button onClick={async () => {
        if (!window.confirm('Revoke this share?')) return;
        try {
          await accountRequest('addresses/' + id + '/shares/' + grant.id, { method: 'DELETE' });
          setLink(''); setQr(''); setStatus('Share revoked.'); await refresh();
        } catch (error) { setStatus(message(error)); }
      }}>Revoke share</button>}
    </li>)}</ul>
    {status && <Notice>{status}</Notice>}
  </section>;
}

function decodePolyline(encoded: string): Coordinate[] {
  let index = 0, latitude = 0, longitude = 0;
  const result: Coordinate[] = [];
  const delta = () => {
    let value = 0, shift = 0;
    while (index < encoded.length && shift < 30) {
      const symbol = encoded.charCodeAt(index++) - 63;
      value |= (symbol & 31) << shift;
      if (symbol < 32) return value & 1 ? ~(value >> 1) : value >> 1;
      shift += 5;
    }
    throw new Error('Invalid route geometry');
  };
  try {
    while (index < encoded.length) {
      latitude += delta(); longitude += delta();
      result.push({ latitude: latitude / 1e5, longitude: longitude / 1e5 });
    }
    return result;
  } catch { return []; }
}

function RouteDrawing({ paths, markers = [] }: {
  paths: {label: string; color: string; points: Coordinate[] }[];
  markers?: { label: string; point: Coordinate }[];
}) {
  const points = paths.flatMap(path => path.points).concat(markers.map(marker => marker.point));
  if (!points.length) return null;
  const minX = Math.min(...points.map(p => p.longitude));
  const minY = Math.min(...points.map(p => p.latitude));
  const scale = Math.min(270 / (Math.max(...points.map(p => p.longitude)) - minX || 1e-7),
    130 / (Math.max(...points.map(p => p.latitude)) - minY || 1e-7));
  const x = (p: Coordinate) => 30 + (p.longitude - minX) * scale;
  const y = (p: Coordinate) => 160 - (p.latitude - minY) * scale;
  return <figure className={styles.card}>
    <svg viewBox="0 0 330 190" width="100%" height="240" role="img" aria-label="Relative positions and route paths">
      {paths.map(path => <polyline key={path.label} points={path.points.map(p => `${x(p)},${y(p)}`).join(' ')}
        stroke={path.color} strokeWidth={3} fill="none"/>)}
      {markers.map(marker => <g key={marker.label}>
        <circle cx={x(marker.point)} cy={y(marker.point)} r={4} fill="currentColor"/>
        <text x={x(marker.point)} y={y(marker.point) - 8} fill="currentColor" textAnchor="middle" fontSize="9">{marker.label}</text>
      </g>)}
    </svg>
    <figcaption>Relative positions. {paths.map(path => path.label).join(' · ')}</figcaption>
  </figure>;
}

function Navigation({ address, endpoint, guest, refresh }: { address: Address; endpoint: string; guest: boolean; refresh: () => void }) {
  const [origin, setOrigin] = useState(blank);
  const [route, setRoute] = useState<Route | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [gate, setGate] = useState(address.entrances[0]?.id ?? '');
  const [mode, setMode] = useState<TravelMode>('DRIVE');
  const [speech, setSpeech] = useState(false);
  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  const selected = address.entrances.find(e => e.id === gate) ?? address.entrances[0];
  const instructions = [
    ...(route?.segment?.steps.map(step => step.instruction) ?? []), selected?.notes, address.accessNotes,
    ...address.landmarks.map(item => [item.label, item.notes].filter(Boolean).join('. ')),
  ].filter(Boolean);
  const paths = [
    ...(route?.segment ? [{ label: 'Blue: Google Maps route', color: '#307bd1', points: decodePolyline(route.segment.encodedPolyline) }] : []),
    ...(route?.localTrace ? [{ label: 'Green: owner-recorded local trace', color: '#248a70', points: route.localTrace.points }] : []),
  ];
  return <section className={styles.card}>
    <h2>Directions to entrance</h2>
    <form onSubmit={async event => {
      event.preventDefault();
      setStatus(''); setRoute(null); setBusy(true);
      try {
        setRoute(await request<Route>(endpoint + '/navigation/route', json(s.navigation.parse({ origin, mode, entranceId: gate })), guest));
      } catch (error) {
        setStatus(message(error));
        if (error instanceof ApiError && error.status === 404) refresh();
      } finally { setBusy(false); }
    }}>
      <GeoFields title="Starting point" point={origin} change={setOrigin} />
      <label>Entrance<select value={gate} onChange={event => { setGate(event.target.value); setRoute(null); }}>
        {address.entrances.map(e => <option key={e.id} value={e.id}>{e.label}</option>)}
      </select></label>
      <label>Travel mode<select value={mode} onChange={event => { setMode(event.target.value as TravelMode); setRoute(null); }}>
        {modes.map(mode => <option key={mode} value={mode}>{mode}</option>)}
      </select></label>
      <button disabled={busy}>{busy ? 'Calculating…' : 'Find route'}</button>
    </form>
    {status && <Notice error>{status}</Notice>}
    {route && <>
      {route.status === 'ROUTED' && route.segment
        ? <Notice>Google Maps · {(route.segment.distanceMeters / 1000).toFixed(2)} km · about {Math.ceil(route.segment.durationSeconds / 60)} minutes for the provider segment.</Notice>
        : <Notice>{route.status === 'UNSUPPORTED_MODE' ? 'Selected travel mode unavailable. Choose another mode or follow the manual directions.' : 'Route provider unavailable or no route found. Use the entrance pin and manual directions.'}</Notice>}
      <ul>{route.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
    </>}
    <RouteDrawing paths={paths} markers={[
      { label: 'Building', point: address.building }, ...(selected ? [{ label: 'Entrance', point: selected }] : []),
    ]}/>
    <h3>Access instructions</h3>
    {selected && <p>Entrance pin {selected.latitude}, {selected.longitude}</p>}
    {instructions.length ? <ol>{instructions.map((instruction, index) => <li key={index}>{instruction}</li>)}</ol>
      : <p>No additional instructions have been supplied.</p>}
    <div className={styles.actions}>
      <button disabled={!instructions.length} onClick={() => {
        if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return setStatus('Speech playback is unavailable. Use the written directions.');
        window.speechSynthesis.cancel();
        const spoken = new SpeechSynthesisUtterance(instructions.join('. '));
        spoken.lang = 'en-NG';
        spoken.onend = () => setSpeech(false);
        spoken.onerror = () => { setSpeech(false); setStatus('Speech playback could not start.'); };
        window.speechSynthesis.speak(spoken);
        setSpeech(true);
      }}>Read directions aloud</button>
      <button disabled={!speech} onClick={() => { window.speechSynthesis?.cancel(); setSpeech(false); }}>Stop speech</button>
    </div>
  </section>;
}

const useTrace = create<{ points: TracePoint[]; setPoints: (points: TracePoint[]) => void }>(set => ({
  points: [], setPoints: points => set({ points }),
}));

function TraceRecorder({ address }: { address: Address }) {
  const cache = useQueryClient();
  const route = 'addresses/' + address.id + '/traces';
  const list = useQuery({
    queryKey: [route], queryFn: () => accountRequest<CursorPage<{
      id: string; version: number; mode: string; points: TracePoint[]; lengthMeters: number; publishedAt: string | null;
    }>>(route), retry: false,
  });
  const points = useTrace(state => state.points);
  const setPoints = useTrace(state => state.setPoints);
  const [mode, setMode] = useState<TravelMode>('WALK');
  const [gate, setGate] = useState(address.entrances[0]?.id ?? '');
  const [recording, setRecording] = useState(false);
  const [finished, setFinished] = useState(false);
  const [status, setStatus] = useState('');
  const watch = useRef<number | null>(null);
  function clear() {
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
    watch.current = null;
    setRecording(false);
  }
  useEffect(() => {
    const visibility = () => {
      if (document.hidden && watch.current !== null) {
        navigator.geolocation.clearWatch(watch.current);
        watch.current = null; setRecording(false); setStatus('Paused while the page was in the background.');
      }
    };
    document.addEventListener('visibilitychange', visibility);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
      useTrace.getState().setPoints([]);
    };
  }, []);
  const refresh = () => cache.invalidateQueries({ queryKey: [route] });
  return <section className={styles.card}>
    <h2>Record a local trace</h2>
    <p>Start only when you consent to recording your location. Keep this page visible. Check the route is safe and permitted before publishing.</p>
    <div className={styles.actions}>
      <button disabled={recording || finished} onClick={() => {
        if (watch.current !== null || document.hidden || !navigator.geolocation) return setStatus('Foreground GPS is unavailable.');
        setStatus('Waiting for GPS…');
        setRecording(true);
        watch.current = navigator.geolocation.watchPosition(({ coords, timestamp }) => {
          if (watch.current === null || document.hidden) return;
          const current = useTrace.getState().points;
          if (current.length >= 2000) { clear(); return setFinished(true); }
          if (timestamp <= Date.parse(current.at(-1)?.timestamp ?? '')) return;
          setPoints([...current, { latitude: coords.latitude, longitude: coords.longitude,
            accuracy: coords.accuracy, timestamp: new Date(timestamp).toISOString() }]);
          setStatus(`GPS accuracy approximately ${Math.round(coords.accuracy)} m.`);
        }, () => { clear(); setStatus('GPS is denied or temporarily unavailable.'); }, { enableHighAccuracy: true, timeout: 12000 });
      }}>{points.length ? 'Resume recording' : 'Start recording'}</button>
      <button disabled={!recording} onClick={() => { clear(); setStatus('Recording paused.'); }}>Pause</button>
      <button disabled={finished || (!recording && !points.length)} onClick={() => { clear(); setFinished(true); setStatus('Recording stopped. Preview and trim before saving.'); }}>Stop</button>
      <button disabled={recording} onClick={() => { setPoints([]); setFinished(false); setStatus('Recorder reset.'); }}>Reset</button>
    </div>
    <p>{points.length} points</p>
    <RouteDrawing paths={[{ label: 'Draft trace', color: '#248a70', points }]} />
    <div className={styles.actions}>
      <button disabled={!finished || points.length < 3} onClick={() => setPoints(points.slice(1))}>Trim first point</button>
      <button disabled={!finished || points.length < 3} onClick={() => setPoints(points.slice(0, -1))}>Trim last point</button>
    </div>
    <form onSubmit={async event => {
      event.preventDefault();
      try {
        await request(route, json(s.trace.parse({ entranceId: gate, mode, points })));
        setPoints([]); setFinished(false); setStatus('Draft saved. Review before publishing.'); await refresh();
      } catch (error) { setStatus(message(error)); }
    }}>
      <label>Trace entrance<select value={gate} onChange={event => setGate(event.target.value)}>
        {address.entrances.map(e => <option value={e.id} key={e.id}>{e.label}</option>)}
      </select></label>
      <label>Trace mode<select value={mode} onChange={event => setMode(event.target.value as TravelMode)}>
        {modes.map(mode => <option key={mode}>{mode}</option>)}
      </select></label>
      <button disabled={!finished || points.length < 2}>Save trace draft</button>
    </form>
    {status && <Notice>{status}</Notice>}
    {list.isPending && <Notice>Loading traces…</Notice>}
    {list.error && <Notice error>{message(list.error)}</Notice>}
    {list.data?.data.map(trace => <details key={trace.id} className={styles.card}>
      <summary>{trace.publishedAt ? 'Published' : 'Draft'} · {trace.mode} · {Math.round(trace.lengthMeters)} m</summary>
      <RouteDrawing paths={[{ label: 'Saved trace', color: '#248a70', points: trace.points }]} />
      <div className={styles.actions}>
        {!trace.publishedAt && <button onClick={async () => {
          if (!window.confirm('Publish this trace for authorized recipients?')) return;
          try { await request(route + '/' + trace.id + '/publish', json({ version: trace.version })); await refresh(); }
          catch (error) { setStatus(message(error)); }
        }}>Publish trace</button>}
        <button onClick={async () => {
          if (!window.confirm('Remove this trace?')) return;
          try { await accountRequest(route + '/' + trace.id, { method: 'DELETE' }); await refresh(); }
          catch (error) { setStatus(message(error)); }
        }}>Remove trace</button>
      </div>
    </details>)}
  </section>;
}

function ReportsForm({ endpoint, guest }: { endpoint: string; guest: boolean }) {
  const [status, setStatus] = useState('');
  return <form onSubmit={async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await request(endpoint + '/reports', json({ category: text(data, 'category'), details: text(data, 'details') }), guest);
      form.reset();
      setStatus('Report sent for review.');
    } catch (error) { setStatus(message(error)); }
  }}>
    <h2>Report a problem</h2>
    <label>Category<select name="category"><option value="WRONG_PIN">Wrong pin</option><option value="CLOSED_GATE">Closed gate</option>
      <option value="UNSAFE_ROUTE">Unsafe route</option><option value="ABUSE">Abuse</option></select></label>
    <label>Details<textarea name="details" required maxLength={1000}/></label>
    <button>Send report</button>
    {status && <Notice>{status}</Notice>}
  </form>;
}

function Photos({ endpoint, guest, address }: { endpoint: string; guest: boolean; address: Address }) {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const photos = useQuery({
    queryKey: ['photos', endpoint], queryFn: () => request<{ id: string; url: string }[]>(endpoint + '/media', undefined, guest),
    retry: false, refetchOnWindowFocus: true,
  });
  if (!address.canEdit && !photos.data?.length) return null;
  return <section className={styles.card}>
    <h2>Photos</h2>
    {(photos.error || status) && <Notice error={Boolean(photos.error)}>{status || message(photos.error)}</Notice>}
    <ul>{photos.data?.map(photo => <li key={photo.id}>
      <a href={photo.url} target="_blank" rel="noreferrer">Open photo</a>
      {address.canEdit && <button onClick={async () => {
        if (!window.confirm('Remove this photo?')) return;
        try { await accountRequest(endpoint + '/media/' + photo.id, { method: 'DELETE' }); await photos.refetch(); }
        catch (error) { setStatus(message(error)); }
      }}>Remove photo</button>}
    </li>)}</ul>
    {address.canEdit && <form onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      const file = data.get('photo');
      if (!(file instanceof File) || !file.size) return setStatus('Select a photo.');
      try {
        const body = s.upload.parse({ contentType: file.type, bytes: file.size, entranceId: text(data, 'entrance') });
        setBusy(true); setStatus('Uploading and checking photo…');
        const upload = await request<{ id: string; uploadUrl: string; headers: Record<string,string> }>(endpoint + '/media/uploads', json(body));
        const put = await fetch(upload.uploadUrl, { method: 'PUT', headers: upload.headers, body: file, referrerPolicy: 'no-referrer' });
        if (!put.ok) throw new Error('Storage rejected the upload. Check photo size and try again.');
        await request(endpoint + '/media/' + upload.id + '/complete', { method: 'POST' });
        form.reset(); setStatus('Photo added.'); await photos.refetch();
      } catch (error) { setStatus(message(error)); }
      finally { setBusy(false); }
    }}>
      <label>Photo entrance<select name="entrance">{address.entrances.map(gate => <option key={gate.id} value={gate.id}>{gate.label}</option>)}</select></label>
      <label>Photo<input name="photo" type="file" required accept="image/jpeg,image/png,image/webp"/></label>
      <button disabled={busy}>Upload entrance photo</button>
    </form>}
    {!address.canEdit && <button onClick={() => void photos.refetch()}>Refresh photo links</button>}
  </section>;
}

function AddressView({ path }: { path: string }) {
  const cache = useQueryClient();
  const router = useRouter();
  const [, section, id = "", action] = path.split('/');
  const guest = section === 's' || section === 'a';
  const endpoint = (section === 's' ? 'public/shares/' : section === 'a' ? 'public/addresses/' : 'addresses/') + id;
  const address = useQuery({
    queryKey: ['view', endpoint], queryFn: ({signal}) => request<Address>(endpoint, {signal}, guest), retry: false, staleTime: 0,
  });
  const [status, setStatus] = useState('');
  if (address.isPending) return <Notice>Loading address…</Notice>;
  if (address.error || !address.data) return <Notice error>{address.error instanceof ApiError && address.error.status === 404
    ? 'This address or guest link is unavailable, expired, or revoked.' : message(address.error)}</Notice>;
  const value = address.data;
  if (action === 'edit') return value.canEdit ? <AddressForm key={value.version} existing={value}/> : <Notice error>Owner access is required.</Notice>;
  if (action === 'trace') return value.canEdit ? <TraceRecorder address={value}/> : <Notice error>Owner access is required.</Notice>;
  return <>
    <section className={styles.card}>
      <h2>{value.label}</h2><p>{value.addressText}</p><p>NaHere code <strong>{value.code}</strong></p>
      {value.postalCode && <p>Postcode {value.postalCode}{value.postalSource !== 'AUTHORIZED_LOOKUP' && ' (unverified)'}</p>}
      <ul>{value.entrances.map(entrance => <li key={entrance.id}>{entrance.label}{entrance.isPrimary ? ' (primary)' : ''} · {entrance.latitude}, {entrance.longitude}</li>)}</ul>
      {value.canEdit && <div className={styles.actions}>
        <Link href={'/addresses/' + value.id + '/edit'}>Edit address</Link>
        <Link href={'/addresses/' + value.id + '/trace'}>Record trace</Link>
        <Link href={'/integration?address=' + value.id}>Manage entrances, landmarks and reports in the API console</Link>
        <button onClick={async () => {
          if (!window.confirm('Archive the address and disable every share?')) return;
          try {
            await accountRequest(endpoint, { method: 'DELETE' });
            cache.removeQueries({ queryKey: ['view', endpoint] });
            await cache.invalidateQueries({ queryKey: ['addresses'] });
            router.push('/addresses');
          } catch (error) { setStatus(message(error)); }
        }}>Archive address</button>
      </div>}
      {status && <Notice error>{status}</Notice>}
    </section>
    {value.canEdit && !action && <SharePanel id={id}/>}
    <Navigation address={value} endpoint={endpoint} guest={guest} refresh={() => void address.refetch()}/>
    <Photos address={value} endpoint={endpoint} guest={guest}/>
    {section !== 'a' && <ReportsForm endpoint={endpoint} guest={guest}/>}
  </>;
}

function Moderation() {
  const [status, setStatus] = useState('');
  return <form onSubmit={async event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (!window.confirm('Apply moderation to this address?')) return;
    try {
      await request('admin/addresses/' + s.uuid.parse(text(data, 'id')) + '/status', json({ status: text(data, 'status') }, 'PATCH'));
      setStatus('Moderation saved.');
    } catch (error) { setStatus(message(error)); }
  }}>
    <label>Address UUID<input name="id" required/></label>
    <label>Moderation status<select name="status"><option>HIDDEN</option><option>ACTIVE</option></select></label>
    <button>Apply moderation</button>
    {status && <Notice>{status}</Notice>}
  </form>;
}

const titles: Record<string, string> = {
  '/login': 'Sign in', '/register': 'Create an account', '/dashboard': 'Dashboard', '/rider': 'Rider dashboard',
  '/addresses': 'Addresses', '/addresses/new': 'Create an address', '/shares': 'Received shares',
  '/profile': 'Profile', '/admin': 'Address moderation', '/integration': 'API integration console',
};

export function ReferenceApp({ path }: { path: string }) {
  const guest = path.startsWith('/s/') || path.startsWith('/a/');
  const unrestricted = guest || ['/login','/register','/integration'].includes(path);
  const profile = useQuery({
    queryKey: ['profile'], queryFn: () => request<Identity>('users/me'), enabled: !unrestricted, retry: false,
  });
  let content: ReactNode;
  if (!unrestricted && profile.isPending) content = <Notice>Checking session…</Notice>;
  else if (!unrestricted && profile.error) content = <Notice error>
    {profile.error instanceof ApiError && profile.error.status === 401
      ? <Link href={'/login?next=' + encodeURIComponent(path)}>Sign in to continue</Link>
      : <>{message(profile.error)} <button onClick={() => void profile.refetch()}>Retry</button></>}
  </Notice>;
  else if (path === '/login' || path === '/register') content = <AuthForm register={path === '/register'}/>;
  else if (path === '/profile') content = <Profile/>;
  else if (path === '/dashboard' || path === '/rider') content = <Dashboard inboxOnly={path === '/rider'}/>;
  else if (path === '/addresses') content = <AddressList/>;
  else if (path === '/shares') content = <Inbox/>;
  else if (path === '/addresses/new') content = <AddressForm/>;
  else if (path === '/admin') content = profile.data?.role === 'ADMIN' ? <Moderation/> : <Notice error>Operator access is required.</Notice>;
  else if (path === '/integration') content = <IntegrationConsole/>;
  else content = <AddressView key={path} path={path}/>;
  return <main className={styles.shell}>
    {!guest && <nav aria-label="Main navigation">
      <Link href="/">NaHere</Link><Link href="/dashboard">Dashboard</Link><Link href="/addresses">Addresses</Link>
      <Link href="/shares">Shares</Link><Link href="/profile">Profile</Link>
      {profile.data?.role === 'RIDER' && <Link href="/rider">Rider dashboard</Link>}
      {profile.data?.role === 'ADMIN' && <Link href="/admin">Moderation</Link>}
      {(unrestricted || profile.error) && <><Link href="/login">Sign in</Link><Link href="/register">Register</Link></>}
    </nav>}
    <h1>{titles[path] ?? (guest ? 'Shared NaHere address' : 'Address details')}</h1>
    {content}
  </main>;
}
