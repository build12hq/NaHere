'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Compass, DoorOpen, Home, Inbox as InboxIcon, LocateFixed, MapPin, Plus, ShieldCheck, UserRound } from 'lucide-react';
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
  entrances: Entrance[]; landmarks: { id?: string; label: string; notes: string | null; position: number; coordinate?: Coordinate | null }[];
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
  return <>{!inboxOnly && <><AddressList /><FindByCode/></>}<Inbox /></>;
}

function FindByCode() {
  const router = useRouter();
  return <form onSubmit={event => {
    event.preventDefault();
    const code = text(new FormData(event.currentTarget), 'code').trim().toUpperCase();
    if (/^NH-[A-F0-9]{16}$/.test(code)) router.push('/a/' + code);
  }}>
    <h2><Compass size={21}/> Find a public address</h2>
    <label>NaHere code<input name="code" placeholder="NH-…" required pattern="[Nn][Hh]-[A-Fa-f0-9]{16}"
      autoCapitalize="characters" spellCheck={false}/></label>
    <button>Open address</button>
  </form>;
}

function AddressList() {
  const { page, cursor, setCursor } = usePage<Address>('addresses');
  return <section className={styles.card}>
    <div className={styles.sectionHeader}><h2>My saved places</h2><Link className={styles.cta} href="/addresses/new"><Plus size={18}/> Create address</Link></div>
    {page.isPending && <Notice>Loading addresses…</Notice>}
    {page.error && <Notice error>{message(page.error)}</Notice>}
    {page.data?.data.length === 0 && <p>Save your first place so visitors can find the right gate.</p>}
    <ul className={styles.placeList}>{page.data?.data.map(a => <li key={a.id}><Link href={'/addresses/' + a.id}>
      <span className={styles.iconTile}><MapPin size={20}/></span><span><strong>{a.label}</strong><small>{a.addressText}</small></span>
      <span className={styles.pill}>{a.visibility === 'PUBLIC' ? 'Public' : 'Private'}</span><ArrowUpRight size={16}/>
    </Link></li>)}</ul>
    <div className={styles.actions}>
      {cursor && <button onClick={() => setCursor(null)}>First page</button>}
      {page.data?.meta.nextCursor && <button onClick={() => setCursor(page.data?.meta.nextCursor ?? null)}>Next page</button>}
    </div>
  </section>;
}

function Inbox() {
  const { page, cursor, setCursor } = usePage<{ id: string; address: {id: string; label: string}; expiresAt: string | null }>('shares/received');
  return <section className={styles.card}>
    <h2>Shared with you</h2>
    {page.isPending && <Notice>Loading shared addresses…</Notice>}
    {page.error && <Notice error>{message(page.error)}</Notice>}
    {page.data?.data.length === 0 && <p>Addresses shared with your NaHere handle will appear here.</p>}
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
    {user.data.role !== 'ADMIN' && <label>Account type<select name="role" defaultValue={user.data.role}><option value="USER">Resident</option><option value="RIDER">Rider</option></select></label>}
    <button>Save profile</button>
  </form><div className={styles.actions}>
    <button onClick={() => void logout(false)}>Sign out</button><button onClick={() => void logout(true)}>Sign out everywhere</button>
  </div>{status && <Notice>{status}</Notice>}</>;
}

function GeoFields({ title, point, change, guest = false }: { title: string; point: Coordinate; change: (p: Coordinate, accuracy?: number) => void; guest?: boolean }) {
  const [status, setStatus] = useState('');
  const fields = <div className={styles.grid}>
      <label>{title} latitude<input type="number" step="any" min="-90" max="90" required value={Number.isNaN(point.latitude) ? '' : point.latitude}
        onChange={event => change({ ...point, latitude: coordinateValue(event.target.value) })}/></label>
      <label>{title} longitude<input type="number" step="any" min="-180" max="180" required value={Number.isNaN(point.longitude) ? '' : point.longitude}
        onChange={event => change({ ...point, longitude: coordinateValue(event.target.value) })}/></label>
    </div>;
  return <fieldset className={styles.geo}>
    <legend>{title}</legend>
    <button type="button" className={styles.secondary} onClick={() => {
      if (!navigator.geolocation) return setStatus('GPS unavailable. Enter coordinates manually.');
      setStatus('Requesting location…');
      navigator.geolocation.getCurrentPosition(({coords}) => {
        change({ latitude: coords.latitude, longitude: coords.longitude }, coords.accuracy);
        setStatus(`GPS accuracy approximately ${Math.round(coords.accuracy)} m. Confirm the pin.`);
      }, () => setStatus('Could not read GPS. Enter coordinates manually.'), { enableHighAccuracy: true, timeout: 12000 });
    }}><LocateFixed size={18}/> {guest ? 'Use my current location' : 'Use GPS for ' + title.toLowerCase()}</button>
    {guest ? <details><summary>Enter coordinates manually</summary>{fields}</details> : fields}
    {status && <Notice>{status}</Notice>}
  </fieldset>;
}

type MapPin = { getPosition: () => {lat: () => number; lng: () => number} | null; setPosition: (p: Coordinate | LatLng | null) => void; addListener: (event: string, cb: () => void) => void; setMap: (m: null) => void };
type LatLng = { lat: number; lng: number };
type GoogleMap = { fitBounds: (bounds: Bounds, padding: number) => void; setCenter: (point: LatLng) => void;
  setZoom: (zoom: number) => void; addListener: (name: string, cb: (event: {latLng?: {lat: () => number; lng: () => number}}) => void) => void };
type Bounds = { extend: (point: LatLng) => void };
type Maps = { LatLngBounds: new () => Bounds; Polyline: new (opts: unknown) => { setMap: (map: null) => void }; Map: new (node: HTMLElement, opts: unknown) => GoogleMap; Marker: new (opts: unknown) => MapPin };
let mapsPromise: Promise<Maps> | undefined;

function googleMaps(key: string) {
  if (!mapsPromise) {
    mapsPromise = new Promise<Maps>((resolve, reject) => {
      const browser = window as Window & { google?: {maps: Maps} };
      if (browser.google?.maps?.Map) return resolve(browser.google.maps);
      const script = document.createElement('script');
      script.src = 'https://maps.googleapis.com/maps/api/js?loading=async&callback=nahereMapsReady&auth_referrer_policy=origin&region=NG&key=' + encodeURIComponent(key);
      script.referrerPolicy = 'strict-origin';
      script.async = true;
      const callbacks = browser as typeof browser & { nahereMapsReady?: () => void; gm_authFailure?: () => void };
      const fail = () => {
        window.clearTimeout(timeout);
        script.remove();
        reject(new Error('Map unavailable.'));
      };
      const timeout = window.setTimeout(fail, 12000);
      callbacks.nahereMapsReady = () => {
        window.clearTimeout(timeout);
        if (browser.google?.maps?.Map) resolve(browser.google.maps);
        else fail();
      };
      callbacks.gm_authFailure = () => {
        fail();
        window.dispatchEvent(new Event('nahere-map-auth-failed'));
      };
      script.onerror = fail;
      document.head.append(script);
    }).catch(error => { mapsPromise = undefined; throw error; });
  }
  return mapsPromise;
}

function MapPicker({ building, gate, buildingChange, gateChange, activePin = 'building', pinOnly = false }: {
  building: Coordinate; gate: Coordinate; buildingChange: (point: Coordinate) => void; gateChange: (point: Coordinate) => void; activePin?: 'building' | 'gate'; pinOnly?: boolean;
}) {
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
  const container = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<'building' | 'gate'>(activePin);
  const [loaded, setLoaded] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const mapState = useRef({ target, buildingChange, gateChange });
  const mapRef = useRef<GoogleMap | null>(null);
  const hasCentred = useRef(false);
  const markers = useRef<{ building: MapPin; gate: MapPin } | null>(null);
  useEffect(() => { mapState.current = { target, buildingChange, gateChange }; }, [target, buildingChange, gateChange]);
  useEffect(() => {
    if (!key || !loaded) return;
    let canceled = false;
    void googleMaps(key).then(maps => {
      if (canceled || !container.current) return;
      const map = new maps.Map(container.current, { center: { lat: 6.5244, lng: 3.3792 }, zoom: 13, streetViewControl: false });
      mapRef.current = map;
      const building = new maps.Marker({ map, draggable: !pinOnly || activePin === 'building', label: 'B', title: 'Building pin' });
      const gate = new maps.Marker({ map, draggable: !pinOnly || activePin === 'gate', label: 'G', title: 'Entrance pin' });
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
    }).catch(() => { if (!canceled) setError('The map could not load. You can still use GPS or enter the pin manually.'); });
    const authFailed = () => setError('The map could not load. You can still use GPS or enter the pin manually.');
    window.addEventListener('nahere-map-auth-failed', authFailed);
    return () => {
      canceled = true;
      window.removeEventListener('nahere-map-auth-failed', authFailed);
      mapRef.current = null;
      hasCentred.current = false;
      markers.current?.building.setMap(null);
      markers.current?.gate.setMap(null);
      markers.current = null;
    };
  }, [activePin, key, loaded, pinOnly]);
  useEffect(() => {
    const position = (p: Coordinate) => s.coordinate.safeParse(p).success ? { lat: p.latitude, lng: p.longitude } : null;
    markers.current?.building.setPosition(position(building));
    markers.current?.gate.setPosition(position(gate));
    const centre = position(building) ?? position(gate);
    if (mapRef.current && centre && !hasCentred.current) {
      mapRef.current.setCenter(centre);
      mapRef.current.setZoom(17);
      hasCentred.current = true;
    }
  }, [building, gate, ready]);
  if (!key) return <p>Use GPS or enter coordinates manually. Interactive map is disabled.</p>;
  return <div className={styles.card}>
    {!loaded && <button type="button" onClick={() => setLoaded(true)}>Load interactive map</button>}
    {loaded && <>{!pinOnly && <label>Pin to place<select value={target} onChange={event => setTarget(event.target.value === 'gate' ? 'gate' : 'building')}>
      <option value="building">Building</option><option value="gate">Entrance</option>
    </select></label>}<div ref={container} className={styles.map} aria-label="Building and entrance map"/></>}
    {error && <Notice error>{error} <button type="button" onClick={() => { setError(''); setLoaded(false); setReady(false); }}>Reset map</button></Notice>}
  </div>;
}

function StreetSuggestions({ onSelect }: { onSelect: (address: string) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ placeId: string; text: string }[]>([]);
  const [status, setStatus] = useState('');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  return <details className={styles.subcard}>
    <summary>Look up a street or place</summary>
    <div className={styles.geo}>
      <label>Place search<input value={query} maxLength={120} placeholder="e.g. Rumuola Junction, Port Harcourt"
        onChange={event => {
          controller.current?.abort();
          setQuery(event.target.value); setResults([]); setStatus('');
        }}/></label>
      <button type="button" disabled={query.trim().length < 3} onClick={async () => {
        controller.current?.abort();
        const requestController = new AbortController();
        controller.current = requestController;
        setStatus('Looking for suggestions…');
        setResults([]);
        try {
          const response = await request<{ status: string; suggestions: typeof results }>(
            'geospatial/suggestions?q=' + encodeURIComponent(query.trim()), {signal: requestController.signal});
          if (requestController.signal.aborted) return;
          setResults(response.suggestions);
          setStatus(response.status !== 'AVAILABLE' ? 'Street search is unavailable. You can enter the address yourself.'
            : response.suggestions.length ? 'Suggestions from Google Maps' : 'No matching places found.');
        } catch {
          if (!requestController.signal.aborted) setStatus('Street search is unavailable. You can enter the address yourself.');
        }
      }}>Search Google Maps</button>
      {status && <Notice>{status}</Notice>}
      {results.map(result => <button key={result.placeId} type="button" onClick={() => {
        onSelect(result.text);
        setResults([]);
        setStatus('Address text updated. Check that it matches the pins you placed.');
      }}>{result.text}</button>)}
    </div>
  </details>;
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
  const [suggestedAddress, setSuggestedAddress] = useState('');
  const [addressText, setAddressText] = useState(existing?.addressText ?? '');
  const [postcode, setPostcode] = useState(existing?.postalCode ?? '');
  const [postcodeResult, setPostcodeResult] = useState<{code: string; locality: string} | null>(null);
  const [postcodeStatus, setPostcodeStatus] = useState('');
  const [confirmPostalLookup, setConfirmPostalLookup] = useState(false);
  const postalRequest = useRef<AbortController | null>(null);
  const geocodeRequest = useRef<AbortController | null>(null);
  const retryKey = useRef<{ body: string; key: string } | null>(null);
  const buildingChange = (point: Coordinate) => {
    geocodeRequest.current?.abort();
    setGeocode('');
    setSuggestedAddress('');
    setBuilding(point);
  };
  const gateChange = (point: Coordinate, gpsAccuracy?: number) => {
    setGate(point);
    setAccuracy(gpsAccuracy);
  };
  useEffect(() => () => {
    geocodeRequest.current?.abort();
    postalRequest.current?.abort();
  }, []);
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
      accessNotes: text(data, 'notes') || null, postalCode: postcode, ...(confirmPostalLookup && {confirmPostalLookup: true}), visibility: text(data, 'visibility'),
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
    {!existing && <header className={styles.progress}>
      <span>Step {step + 1} of {steps.length}</span><progress aria-label="Address setup progress" max={steps.length} value={step + 1}/>
      <h2>{steps[step]}</h2>
    </header>}
    <fieldset data-step="0" className={styles.wizardStep} hidden={!existing && step !== 0}>
      <p className={styles.muted}>Pin the building first. You’ll mark where visitors should enter separately.</p>
      <MapPicker building={building} gate={blank} buildingChange={buildingChange} gateChange={gateChange} pinOnly/>
      <GeoFields title="Building" point={building} change={buildingChange}/>
    <button type="button" onClick={async () => {
      geocodeRequest.current?.abort();
      const controller = new AbortController();
      geocodeRequest.current = controller;
      try {
        const response = await request<{suggestion: { formattedAddress: string } | null}>('geospatial/reverse-geocode', {
          ...json(s.coordinate.parse(building)), signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setSuggestedAddress(response.suggestion?.formattedAddress ?? '');
          setGeocode(response.suggestion ? 'Google Maps suggestion: ' + response.suggestion.formattedAddress : 'No suggestion available. Enter the address manually.');
        }
      } catch (error) { if (!controller.signal.aborted) setGeocode(message(error)); }
    }}>Suggest street from building pin</button>
    {geocode && <Notice>{geocode}</Notice>}
    {suggestedAddress && <button type="button" onClick={() => {
      setAddressText(suggestedAddress);
      setGeocode('Suggestion added to address details. You can edit it before saving.');
      setSuggestedAddress('');
    }}>Use this address suggestion</button>}
    </fieldset>
    {!existing && <fieldset data-step="1" className={styles.wizardStep} hidden={step !== 1}>
      <GeoFields title="Entrance" point={gate} change={gateChange}/>
      <label>Primary entrance label<input name="gate" defaultValue="Main gate" required maxLength={120}/></label>
      <MapPicker building={building} gate={gate} buildingChange={buildingChange} gateChange={gateChange} activePin="gate"/>
    </fieldset>}
    <fieldset data-step="2" className={styles.wizardStep} hidden={!existing && step !== 2}>
    <label>Address label<input placeholder="e.g. Home or the shop" name="label" defaultValue={existing?.label} required maxLength={120}/></label>
    <StreetSuggestions onSelect={setAddressText}/>
    <label>Address details<input placeholder="e.g. 12 Market Road, Rumuola" name="addressText" value={addressText} onChange={event => setAddressText(event.target.value)} required maxLength={300}/></label>
    <label>Access notes<textarea placeholder="e.g. Turn right after the pharmacy and use the yellow gate." name="notes" defaultValue={existing?.accessNotes ?? ''} maxLength={1000}/></label>
    <label>Postcode (optional)<input name="postalCode" value={postcode} inputMode="numeric" pattern="[0-9]{6}" maxLength={6}
      onChange={event => {
        postalRequest.current?.abort();
        setPostcode(event.target.value); setPostcodeResult(null); setPostcodeStatus(''); setConfirmPostalLookup(false);
      }}/></label>
    <button type="button" disabled={!s.postcode.safeParse(postcode).success} onClick={async () => {
      postalRequest.current?.abort();
      const controller = new AbortController();
      postalRequest.current = controller;
      setPostcodeStatus('Checking postcode…');
      setConfirmPostalLookup(false);
      setPostcodeResult(null);
      try {
        const lookup = await request<{status: string; result: {code: string; locality: string} | null}>('postcodes/lookup?code=' + postcode, {signal: controller.signal});
        if (controller.signal.aborted) return;
        setPostcodeResult(lookup.result);
        setPostcodeStatus(lookup.result ? 'Postcode matched ' + lookup.result.locality + '.' : lookup.status === 'NO_MATCH'
          ? 'No postcode match found. You can still save it as unverified.' : 'Postcode lookup is unavailable. You can still save it as unverified.');
      } catch {
        if (!controller.signal.aborted) setPostcodeStatus('Postcode lookup is unavailable. You can still save it as unverified.');
      }
    }}>Check postcode</button>
    {postcodeStatus && <Notice>{postcodeStatus}</Notice>}
    {postcodeResult?.code === postcode && <label><input type="checkbox" checked={confirmPostalLookup}
      onChange={event => setConfirmPostalLookup(event.target.checked)}/> Use the verified postcode match</label>}
    </fieldset>
    {!existing && <fieldset data-step="3" className={styles.wizardStep} hidden={step !== 3}>
      <label>Landmark, optional<input placeholder="e.g. Pharmacy at the junction" name="landmark" maxLength={120}/></label>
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
    <h2>Share this place</h2>
    <p className={styles.muted}>Send a link or QR code to someone coming over. Anyone with an active link can open it.</p>
    <form onSubmit={createLink}>
      <label>Expiry in hours<input name="hours" type="number" defaultValue="24" min="1" max="168" required/></label>
      <button disabled={busy}>Create guest link</button>
    </form>
    {link && <><label>Guest link<input readOnly value={link}/></label><div className={styles.actions}>
      <button onClick={() => void navigator.clipboard.writeText(link).then(() => setStatus('Link copied.')).catch(() => setStatus('Select and copy the displayed link.'))}>Copy link</button>
      <a className={styles.secondary} href={'https://wa.me/?text=' + encodeURIComponent('Here’s the gate and directions on NaHere: ' + link)}
        target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
      {qr && <a className={styles.secondary} href={qr} download="nahere-address-qr.png">Download QR</a>}
    </div>{qr && /* eslint-disable-next-line @next/next/no-img-element */
      <img src={qr} width={192} height={192} alt="QR code for this guest link"/>}</>}
      <form onSubmit={async event => {
        event.preventDefault();

        const formElement = event.currentTarget;
        const form = new FormData(formElement);
        const recipientHandle = text(form, 'handle').trim().replace(/^@/, '').toLowerCase();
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

const modeNames: Record<TravelMode, string> = {
  DRIVE: 'Driving', WALK: 'Walking', BICYCLE: 'Cycling', TWO_WHEELER: 'Motorbike',
};
type MapPath = { label: string; color: string; points: Coordinate[] };

function ArrivalMap({ building, gate, paths }: { building: Coordinate; gate: Entrance; paths: MapPath[] }) {
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
  const container = useRef<HTMLDivElement>(null);
  const [load, setLoad] = useState(false);
  const mapInstance = useRef<GoogleMap | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!key || !load) return;
    let active = true;
    const layers: { setMap: (map: null) => void }[] = [];
    const authFailed = () => setFailed(true);
    window.addEventListener('nahere-map-auth-failed', authFailed);
    void googleMaps(key).then(maps => {
      if (!active || !container.current) return;
      const point = ({ latitude, longitude }: Coordinate) => ({ lat: latitude, lng: longitude });
      if (!mapInstance.current) {
        const map = new maps.Map(container.current, {
          center: point(gate), zoom: 17, streetViewControl: false, mapTypeControl: false, fullscreenControl: false,
        });
        mapInstance.current = map;
      }
      const map = mapInstance.current;
      const bounds = new maps.LatLngBounds();
      for (const [label, pin] of [['B', building], ['G', gate]] as const) {
        bounds.extend(point(pin));
        layers.push(new maps.Marker({ map, position: point(pin), label, title: label === 'G' ? gate.label : 'Building' }));
      }
      for (const path of paths) {
        const coordinates = path.points.map(point);
        for (const coordinate of coordinates) bounds.extend(coordinate);
        layers.push(new maps.Polyline({ map, path: coordinates, strokeColor: path.color, strokeWeight: 5 }));
      }
      if (paths.some(path => path.points.length > 1) ||
        Math.abs(building.latitude - gate.latitude) + Math.abs(building.longitude - gate.longitude) > 0.0005) {
        map.fitBounds(bounds, 48);
      }
    }).catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      window.removeEventListener('nahere-map-auth-failed', authFailed);
      layers.forEach(layer => layer.setMap(null));
    };
  }, [key, load, building, gate, paths]);
  const external = new URLSearchParams({ api: '1', destination: gate.latitude + ',' + gate.longitude });
  return <div className={styles.mapPanel}>
    <div className={styles.actions}>
      <a className={styles.secondary} href={'https://www.google.com/maps/dir/?' + external}
        target="_blank" rel="noopener noreferrer">Open gate in Google Maps <ArrowUpRight size={16}/></a>
      {key && !load && <button type="button" onClick={() => setLoad(true)}>Show interactive map</button>}
    </div>
    {load && <div ref={container} className={styles.map} aria-label="Map of the building, entrance and route" hidden={failed}/>}
    {failed && <Notice>Interactive map unavailable. You can open the gate pin in Google Maps.</Notice>}
    {load && !failed && <p className={styles.muted}>B · Building / G · Gate {paths.map(path => ' / ' + path.label).join('')}</p>}
    {(!load || failed) && paths.length > 0 && <RouteDrawing paths={paths} markers={[{label: 'Building', point: building}, {label: 'Gate', point: gate}]}/>}
  </div>;
}

function Navigation({ address, endpoint, guest, refresh }: { address: Address; endpoint: string; guest: boolean; refresh: () => void }) {
  const [origin, setOrigin] = useState(blank);
  const [route, setRoute] = useState<Route | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [gate, setGate] = useState(address.entrances.find(entrance => entrance.isPrimary)?.id ?? address.entrances[0]?.id ?? '');
  const [mode, setMode] = useState<TravelMode>('DRIVE');
  const [speech, setSpeech] = useState(false);
  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  const selected = address.entrances.find(e => e.id === gate) ?? address.entrances.find(e => e.isPrimary) ?? address.entrances[0];
  const instructions = [
    selected?.notes, address.accessNotes,
    ...address.landmarks.map(item => [item.label, item.notes].filter(Boolean).join('. ')),
  ].filter(Boolean);
  const paths = useMemo(() => [
    ...(route?.segment ? [{ label: 'Blue: Google Maps route', color: '#307bd1', points: decodePolyline(route.segment.encodedPolyline) }] : []),
    ...(route?.localTrace ? [{ label: 'Green: owner-recorded local trace', color: '#248a70', points: route.localTrace.points }] : []),
  ], [route]);
  return <section className={styles.card}>
    <h2><Compass size={22}/> Directions to entrance</h2>
    <p className={styles.muted}>Choose your gate and how you’re travelling. Use your current location when you’re ready.</p>
    {selected && <ArrivalMap key={selected.id} building={address.building} gate={selected} paths={paths}/>}
    <form onSubmit={async event => {
      event.preventDefault();
      setStatus(''); setRoute(null); setBusy(true);
      try {
        setRoute(await request<Route>(endpoint + '/navigation/route', json(s.navigation.parse({ origin, mode, entranceId: selected?.id })), guest));
      } catch (error) {
        setStatus(message(error));
        if (error instanceof ApiError && error.status === 404) refresh();
      } finally { setBusy(false); }
    }}>
      <fieldset disabled={busy} className={styles.routeFields}><GeoFields title="Starting point" point={origin} change={point => { setOrigin(point); setRoute(null); }} guest />
      <label>Entrance<select value={selected?.id ?? ''} onChange={event => { setGate(event.target.value); setRoute(null); }}>
        {address.entrances.map(e => <option key={e.id} value={e.id}>{e.label}</option>)}
      </select></label>
      <label>Travel mode<select value={mode} onChange={event => { setMode(event.target.value as TravelMode); setRoute(null); }}>
        {modes.map(mode => <option key={mode} value={mode}>{modeNames[mode]}</option>)}
      </select></label>
      </fieldset><button disabled={busy || !s.coordinate.safeParse(origin).success}>{busy ? 'Finding your route…' : 'Find route'}</button>
    </form>
    {status && <Notice error>{status}</Notice>}
    {route && <>
      {route.status === 'ROUTED' && route.segment
        ? <Notice>Google Maps · {(route.segment.distanceMeters / 1000).toFixed(2)} km · about {Math.ceil(route.segment.durationSeconds / 60)} minutes for the provider segment.</Notice>
        : <Notice>{route.status === 'UNSUPPORTED_MODE' ? 'Selected travel mode unavailable. Choose another mode or follow the manual directions.' : route.status === 'NO_ROUTE' ? 'No route found from this starting point. Try a nearby public road or another travel mode.' : 'Online routing is temporarily unavailable. Use the gate pin and access instructions below.'}</Notice>}
      <ul>{route.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
    </>}
    <h3>Access instructions</h3>
    {route?.segment && <details><summary>See turn-by-turn directions</summary><ol>
      {route.segment.steps.flatMap((step, index) => step.instruction ? [<li key={index}>{step.instruction}</li>] : [])}
    </ol></details>}
    {selected && <p>Entrance pin {selected.latitude}, {selected.longitude}</p>}
    {instructions.length ? <ol>{instructions.map((instruction, index) => <li key={index}>{instruction}</li>)}</ol>
      : <p>No additional instructions have been supplied.</p>}
    <div className={styles.actions}>
      <button disabled={!instructions.length && !route?.segment?.steps.some(step => step.instruction)} onClick={() => {
        if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return setStatus('Speech playback is unavailable. Use the written directions.');
        window.speechSynthesis.cancel();
        const spoken = new SpeechSynthesisUtterance([...(route?.segment?.steps.map(step => step.instruction).filter(Boolean) ?? []), ...instructions].join('. '));
        spoken.lang = 'en-NG';
        spoken.onend = () => setSpeech(false);
        spoken.onerror = () => { setSpeech(false); setStatus('Speech playback could not start.'); };
        window.speechSynthesis.speak(spoken);
        setSpeech(true);
      }}>Read directions aloud</button>
      {speech && <button type="button" onClick={() => { window.speechSynthesis?.cancel(); setSpeech(false); }}>Stop speech</button>}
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
  const [sending, setSending] = useState(false);
  return <form onSubmit={async event => {
    event.preventDefault();
    if (sending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setSending(true);
    try {
      await request(endpoint + '/reports', json({ category: text(data, 'category'), details: text(data, 'details') }), guest);
      form.reset();
      setStatus('Report sent for review.');
    } catch (error) { setStatus(message(error)); }
    finally { setSending(false); }
  }}>
    <h2>Report a problem</h2>
    <label>Category<select name="category"><option value="WRONG_PIN">Wrong pin</option><option value="CLOSED_GATE">Closed gate</option>
      <option value="UNSAFE_ROUTE">Unsafe route</option><option value="ABUSE">Abuse</option></select></label>
    <label>Details<textarea name="details" required maxLength={1000}/></label>
    <button disabled={sending}>{sending ? 'Sending report…' : 'Send report'}</button>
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
    <h2>Photos to help you recognise the place</h2>
    {(photos.error || status) && <Notice error={Boolean(photos.error)}>{status || message(photos.error)}</Notice>}
    <ul className={styles.photoGrid}>{photos.data?.map(photo => <li key={photo.id}>
      <a href={photo.url} target="_blank" rel="noreferrer">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={styles.gatePhoto} src={photo.url} alt="Photo shared by the address owner" loading="lazy" referrerPolicy="no-referrer"/>
      </a>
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
        const [kind, id] = text(data, 'subject').split(':');
        const subject = kind === 'gate' ? {entranceId: id} : {landmarkId: id};
        const body = s.upload.parse({ contentType: file.type, bytes: file.size, ...subject });
        setBusy(true); setStatus('Uploading and checking photo…');
        const upload = await request<{ id: string; uploadUrl: string; headers: Record<string,string> }>(endpoint + '/media/uploads', json(body));
        const put = await fetch(upload.uploadUrl, { method: 'PUT', headers: upload.headers, body: file, referrerPolicy: 'no-referrer' });
        if (!put.ok) throw new Error('Storage rejected the upload. Check photo size and try again.');
        await request(endpoint + '/media/' + upload.id + '/complete', { method: 'POST' });
        form.reset(); setStatus('Photo added.'); await photos.refetch();
      } catch (error) { setStatus(message(error)); }
      finally { setBusy(false); }
    }}>
      <label>What does this photo show?<select name="subject" required>
        <optgroup label="Entrances">{address.entrances.map(gate => <option key={gate.id} value={'gate:' + gate.id}>{gate.label}</option>)}</optgroup>
        <optgroup label="Landmarks">{address.landmarks.map(landmark => landmark.id && <option key={landmark.id}
          value={'landmark:' + landmark.id}>{landmark.label}</option>)}</optgroup>
      </select></label>
      <label>Photo<input name="photo" type="file" required accept="image/jpeg,image/png,image/webp"/></label>
      <button disabled={busy}>Upload photo</button>
    </form>}
    {!address.canEdit && <button onClick={() => void photos.refetch()}>Refresh photo links</button>}
  </section>;
}

function GateEditor({ gate, building, save }: { gate?: Entrance; building: Coordinate; save: (input: z.output<typeof s.entrance>) => Promise<void> }) {
  const [point, setPoint] = useState<Coordinate>(gate ? {latitude: gate.latitude, longitude: gate.longitude} : blank);
  const [accuracy, setAccuracy] = useState<number | null>(gate?.accuracy ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <form onSubmit={async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError('');
    try {
      await save(s.entrance.parse({...point, accuracy, label: text(fields, 'label'), notes: text(fields, 'notes') || null}));
      if (!gate) { form.reset(); setPoint(blank); setAccuracy(null); }
    } catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }}>
    <label>Gate name<input required maxLength={120} name="label" defaultValue={gate?.label} placeholder="e.g. Back gate"/></label>
    <MapPicker building={building} gate={point} buildingChange={() => undefined} gateChange={position => {
      setPoint(position); setAccuracy(null);
    }} activePin="gate" pinOnly/>
    <GeoFields title="Gate pin" point={point} change={(position, gpsAccuracy) => { setPoint(position); setAccuracy(gpsAccuracy ?? null); }}/>
    <label>Gate instructions<textarea name="notes" maxLength={1000} defaultValue={gate?.notes ?? ''} placeholder="What should someone look for when they arrive?"/></label>
    <button disabled={busy}>{gate ? 'Save gate' : 'Add gate'}</button>
    {error && <Notice error>{error}</Notice>}
  </form>;
}

function LandmarkEditor({ landmark, save }: { landmark?: Address['landmarks'][number]; save: (input: z.output<typeof s.landmark>) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <form onSubmit={async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError('');
    try {
      const latitude = text(fields, 'latitude').trim();
      const longitude = text(fields, 'longitude').trim();
      const coordinate = latitude || longitude ? {latitude: coordinateValue(latitude), longitude: coordinateValue(longitude)} : null;
      await save(s.landmark.parse({
        label: text(fields, 'label'), notes: text(fields, 'notes') || null, coordinate,
        position: text(fields, 'position') ? Number(text(fields, 'position')) : undefined,
      }));
      if (!landmark) form.reset();
    } catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }}>
    <label>Landmark name<input required maxLength={120} name="label" defaultValue={landmark?.label} placeholder="e.g. Pharmacy by the junction"/></label>
    <label>Directions from this landmark<textarea name="notes" maxLength={1000} defaultValue={landmark?.notes ?? ''}/></label>
    <details><summary>Set position and order</summary><div className={styles.grid}>
      <label>Latitude<input type="number" name="latitude" step="any" min={-90} max={90} defaultValue={landmark?.coordinate?.latitude}/></label>
      <label>Longitude<input type="number" name="longitude" step="any" min={-180} max={180} defaultValue={landmark?.coordinate?.longitude}/></label>
      <label>Display order<input type="number" name="position" min={0} max={10000} defaultValue={landmark?.position}/></label>
    </div></details>
    <button disabled={busy}>{landmark ? 'Save landmark' : 'Add landmark'}</button>
    {error && <Notice error>{error}</Notice>}
  </form>;
}

function ManagePlace({ address, endpoint, reload }: { address: Address; endpoint: string; reload: () => Promise<void> }) {
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(path: string, options: RequestInit, success: string) {
    await accountRequest(endpoint + '/' + path, options);
    setError('');
    setStatus(success);
    await reload();
  }
  async function action(path: string, method: string, success: string) {
    setBusy(true);
    try { await save(path, {method}, success); }
    catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }
  return <section id="manage-place" className={styles.card}>
    <h2><DoorOpen size={22}/> Gates and landmarks</h2>
    <p className={styles.muted}>Add the details people can recognise when they reach your street.</p>
    {address.entrances.map(gate => <details key={gate.id} className={styles.subcard}>
      <summary>{gate.label}{gate.isPrimary ? ' · Main entrance' : ''}</summary>
      <GateEditor key={gate.latitude + ':' + gate.longitude + ':' + gate.label + ':' + gate.notes}
        gate={gate} building={address.building} save={input => save('entrances/' + gate.id, json(input, 'PATCH'), 'Gate updated.')}/>
      <div className={styles.actions}>
        {!gate.isPrimary && <button disabled={busy} type="button" onClick={() => void action('entrances/' + gate.id + '/primary', 'POST', 'Main entrance updated.')}>Make main entrance</button>}
        {address.entrances.length > 1 && <button disabled={busy} type="button" onClick={() => {
          if (window.confirm('Remove this gate and its linked traces?')) void action('entrances/' + gate.id, 'DELETE', 'Gate removed.');
        }}>Remove gate</button>}
      </div>
    </details>)}
    <details className={styles.subcard}><summary>Add another gate</summary>
      <GateEditor building={address.building} save={input => save('entrances', json(input), 'Gate added.')}/>
    </details>
    {address.landmarks.map(landmark => landmark.id && <details key={landmark.id} className={styles.subcard}>
      <summary>{landmark.label} · Landmark</summary>
      <LandmarkEditor landmark={landmark} save={input => save('landmarks/' + landmark.id, json(input, 'PATCH'), 'Landmark updated.')}/>
      <button disabled={busy} type="button" onClick={() => {
        if (window.confirm('Remove this landmark?')) void action('landmarks/' + landmark.id, 'DELETE', 'Landmark removed.');
      }}>Remove landmark</button>
    </details>)}
    <details className={styles.subcard}><summary>Add a landmark</summary>
      <LandmarkEditor save={input => save('landmarks', json({...input, position: input.position ?? address.landmarks.length}), 'Landmark added.')}/>
    </details>
    {status && <Notice>{status}</Notice>}
    {error && <Notice error>{error}</Notice>}
  </section>;
}

const problemNames: Record<string, string> = { WRONG_PIN: 'Wrong pin', CLOSED_GATE: 'Closed gate', UNSAFE_ROUTE: 'Unsafe route', ABUSE: 'Abuse' };
function OwnerReports({ endpoint }: { endpoint: string }) {
  const { page, cursor, setCursor } = usePage<{id: string; category: string; details: string; status: string}>(endpoint + '/reports');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <section className={styles.card}>
    <h2>Visitor feedback</h2>
    {page.isPending && <Notice>Loading feedback…</Notice>}
    {(error || page.error) && <Notice error>{error || message(page.error)}</Notice>}
    {page.data?.data.length === 0 && <p className={styles.muted}>Reports about this place will appear here.</p>}
    {page.data?.data.map(report => <article key={report.id} className={styles.subcard}>
      <h3>{problemNames[report.category] ?? report.category}</h3><p>{report.details}</p>
      <form onSubmit={async event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        setBusy(true);
        setError('');
        try {
          await request(endpoint + '/reports/' + report.id, json(s.reportStatus.parse({ status: text(fields, 'status') }), 'PATCH'));
          await page.refetch();
        } catch (error) { setError(message(error)); }
        finally { setBusy(false); }
      }}><label>Report status<select key={report.status} name="status" defaultValue={report.status}>
        <option value="OPEN">Open</option><option value="RESOLVED">Resolved</option><option value="DISMISSED">Dismissed</option>
      </select></label><button disabled={busy}>Update report</button></form>
    </article>)}
    <div className={styles.actions}>
      {cursor && <button onClick={() => setCursor(null)}>First page</button>}
      {page.data?.meta.nextCursor && <button onClick={() => setCursor(page.data?.meta.nextCursor ?? null)}>Next page</button>}
    </div>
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
    <section className={styles.addressHero}>
      <span className={styles.iconTile}><MapPin size={25}/></span>
      <div>{guest && <p className={styles.pill}>Shared address</p>}
      {guest ? <h1>{value.label}</h1> : <h2>{value.label}</h2>}<p>{value.addressText}</p><p className={styles.muted}>NaHere code <strong>{value.code}</strong></p></div>
      {value.postalCode && <p>Postcode {value.postalCode}{value.postalSource !== 'AUTHORIZED_LOOKUP' && ' (unverified)'}</p>}
      {!guest && <ul>{value.entrances.map(entrance => <li key={entrance.id}><DoorOpen size={16}/> {entrance.label}{entrance.isPrimary ? ' · Main entrance' : ''}</li>)}</ul>}
      {value.canEdit && <div className={styles.actions}>
        <Link href={'/addresses/' + value.id + '/edit'}>Edit address</Link>
        <Link href={'/addresses/' + value.id + '/trace'}>Record trace</Link>
        <a href="#manage-place">Manage gates and landmarks</a>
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
    {value.canEdit && !action && <ManagePlace address={value} endpoint={endpoint} reload={async () => { await address.refetch(); }}/>}
    {value.canEdit && !action && <OwnerReports endpoint={endpoint}/>}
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
  '/login': 'Sign in', '/register': 'Create an account', '/dashboard': 'Your NaHere home', '/rider': 'Rider workspace',
  '/addresses': 'Addresses', '/addresses/new': 'Create an address', '/shares': 'Received shares',
  '/profile': 'Your profile', '/find': 'Find a NaHere address', '/admin': 'Address moderation', '/integration': 'API integration console',
};

export function ReferenceApp({ path }: { path: string }) {
  const guest = path.startsWith('/s/') || path.startsWith('/a/');
  const addressAction = path.split('/')[3];
  const pageTitle = titles[path] ?? ({edit: 'Edit address', navigate: 'Plan your trip', trace: 'Record the last stretch'}[addressAction ?? ''] ?? 'Address details');
  const unrestricted = guest || ['/login','/register','/integration','/find'].includes(path);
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
  else if (path === '/find') content = <FindByCode/>;
  else if (path === '/profile') content = <Profile/>;
  else if (path === '/dashboard') content = <Dashboard/>;
  else if (path === '/rider') content = <><FindByCode/><Dashboard inboxOnly/></>;
  else if (path === '/addresses') content = <AddressList/>;
  else if (path === '/shares') content = <Inbox/>;
  else if (path === '/addresses/new') content = <AddressForm/>;
  else if (path === '/admin') content = profile.data?.role === 'ADMIN' ? <Moderation/> : <Notice error>Operator access is required.</Notice>;
  else if (path === '/integration') content = <IntegrationConsole/>;
  else content = <AddressView key={path} path={path}/>;
  const auth = path === '/login' || path === '/register';
  const tabs = [
    { href: '/dashboard', label: 'Home', icon: Home },
    { href: '/addresses', label: 'My places', icon: MapPin },
    { href: '/shares', label: 'Shared with me', icon: InboxIcon },
    { href: '/profile', label: 'Profile', icon: UserRound },
    ...(profile.data?.role === 'RIDER' ? [{ href: '/rider', label: 'Rider', icon: Compass }] : []),
    ...(profile.data?.role === 'ADMIN' ? [{ href: '/admin', label: 'Moderation', icon: ShieldCheck }] : []),
  ];
  return <div className={styles.shell} data-guest={guest} data-auth={auth}>
    <header className={styles.topBar}>
      <div className={styles.topInner}>
        <Link href="/" className={styles.brand}><span><MapPin size={22}/></span>NaHere.</Link>
        {!guest && !auth && path !== '/find' && <nav aria-label="Main navigation">
          {tabs.map(({ href, label, icon: Icon }) => {
            const active = path === href || path.startsWith(href + '/');
            return <Link key={href} href={href} aria-current={active ? 'page' : undefined}><Icon size={19}/>{label}</Link>;
          })}
        </nav>}
        {auth && <Link className={styles.secondary} href={path === '/login' ? '/register' : '/login'}>{path === '/login' ? 'Create an account' : 'Sign in'}</Link>}
        {!guest && !auth && profile.data && <Link className={styles.cta} href="/addresses/new"><Plus size={18}/> New address</Link>}
      </div>
    </header>
    <main className={styles.content}>
      {auth ? <div className={styles.authGrid}>
        <div className={styles.authIntro}><h1>{path === '/login' ? 'Welcome back.' : 'Make your place easy to find.'}</h1>
          <p>Save your gate, add a familiar landmark, and share one link when someone is coming over.</p>
        </div>
        <section><h2>{titles[path]}</h2>{content}</section>
      </div> : <>
        {!guest && <h1>{pageTitle}</h1>}
        {content}
      </>}
    </main>
  </div>;
}
