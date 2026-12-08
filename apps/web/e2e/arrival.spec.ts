import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('resident creates a manual pin, shares QR, guest routes without an account, owner revokes', async ({ page, browser }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const suffix = randomUUID().slice(0, 10).replace('-', '');
  await page.goto('/register');
  await page.getByLabel('Email', { exact: true }).fill('browser_' + suffix + '@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('fixture-example-password');
  await page.getByLabel('Handle', { exact: true }).fill('browser_' + suffix);
  await page.getByLabel('Display name', { exact: true }).fill('Browser Resident');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole('link', { name: 'Create address' }).click();
  await page.getByRole('button', { name: 'Use GPS for building' }).click();
  await expect(page.getByText('Could not read GPS. Enter coordinates manually.')).toBeVisible();
  await page.getByLabel('Building latitude').fill('6.5244');
  await page.getByLabel('Building longitude').fill('3.3792');
  await page.getByRole('button', {name:'Continue'}).click();
  await page.getByLabel('Entrance latitude').fill('6.5248');
  await page.getByLabel('Entrance longitude').fill('3.3795');
  await page.getByRole('button', {name:'Continue'}).click();
  await page.getByLabel('Address label').fill('Synthetic browser address');
  await page.getByLabel('Address details').fill('Synthetic fixture lane');
  await page.getByLabel('Access notes').fill('Use the entrance after the kiosk.');
  await page.getByRole('button', {name:'Continue'}).click();
  await page.getByRole('button', {name:'Continue'}).click();
  await page.getByRole('button', { name: 'Save address' }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic browser address' })).toBeVisible();
  const addressPath = new URL(page.url()).pathname;
  await page.getByText('Add another gate', {exact:true}).click();
  await page.getByRole('textbox', {name:'Gate name'}).fill('Side gate');
  await page.getByRole('spinbutton', {name:'Gate pin latitude'}).fill('6.5249');
  await page.getByRole('spinbutton', {name:'Gate pin longitude'}).fill('3.3796');
  await page.getByRole('button', {name:'Add gate', exact:true}).click();
  await expect(page.getByText('Gate added.', {exact:true})).toBeVisible();
  await page.getByText('Add a landmark', {exact:true}).click();
  await page.getByLabel('Landmark name').fill('Blue kiosk');
  await page.getByRole('button', {name:'Add landmark', exact:true}).click();
  await expect(page.getByText('Landmark added.', {exact:true})).toBeVisible();
  await page.getByRole('button', { name: 'Create guest link' }).click();
  await expect(page.getByAltText('QR code for this guest link')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download QR' })).toHaveAttribute('href', /^data:image\/png/);
  const link = await page.getByLabel('Guest link', {exact:true}).inputValue();
  const guest = await browser.newPage({
    viewport: page.viewportSize() ?? undefined, isMobile: testInfo.project.use.isMobile,
    hasTouch: testInfo.project.use.hasTouch,
  });
  guest.on('pageerror', error => errors.push(error.message));
  await guest.goto(link);
  await expect(guest.getByRole('heading', { name: 'Synthetic browser address' })).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Sign in' })).toHaveCount(0);
  await guest.getByText('Enter coordinates manually').click();
  await guest.getByLabel('Starting point latitude').fill('6.5244');
  await guest.getByLabel('Starting point longitude').fill('3.3792');
  await guest.getByRole('button', { name: 'Find route' }).click();
  await expect(guest.getByText('Online routing is temporarily unavailable.')).toBeVisible();
  await expect(guest.getByText('Entrance pin 6.5248, 3.3795')).toBeVisible();
  await expect(guest.getByLabel('Entrance')).toContainText('Side gate');
  await expect(guest.getByText('Blue kiosk', {exact:true})).toBeVisible();
  await guest.getByLabel('Details').fill('The sign is hard to see.');
  await guest.getByRole('button', {name:'Send report'}).click();
  await expect(guest.getByText('Report sent for review.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('The sign is hard to see.')).toBeVisible();
  await page.getByLabel('Report status').selectOption('RESOLVED');
  const savedReport = page.waitForResponse(response => response.request().method() === 'PATCH' && response.url().includes('/reports/'));
  await page.getByRole('button', {name:'Update report'}).click();
  expect((await savedReport).ok()).toBe(true);
  await page.reload();
  await expect(page.getByLabel('Report status')).toHaveValue('RESOLVED');
  await guest.screenshot({path:testInfo.outputPath("guest-route.png"), fullPage:true});
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Revoke share' }).click();
  await expect(page.getByText('Share revoked.')).toBeVisible();
  await guest.reload();
  await expect(guest.getByText('This address or guest link is unavailable, expired, or revoked.')).toBeVisible();
  await guest.close();
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByLabel('Email').fill('browser_' + suffix + '@example.invalid');
  await page.getByLabel('Password').fill('fixture-example-password');
  await page.getByRole('button', {name:'Sign in', exact:true}).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto(addressPath);
  await expect(page.getByRole('heading', { name: 'Synthetic browser address' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('foreground recording requires a user action, stops and trims before draft save', async ({page, request}) => {
  const suffix = randomUUID().slice(0, 8);
  const password = 'fixture-example-password';
  const account = await request.post('http://localhost:4000/api/v1/auth/register', {
    headers: {Origin:'http://localhost:3000', 'X-NaHere-CSRF':'1'},
    data: {email:'trace_' + suffix + '@example.invalid', handle:'trace_' + suffix, displayName:'Trace Pilot', password},
  });
  expect(account.status()).toBe(201);
  const {data} = await account.json();
  const created = await request.post('http://localhost:4000/api/v1/addresses', {
    headers: {Authorization:'Bearer ' + data.accessToken},
    data: {
      label:'Trace fixture', addressText:'Synthetic trace road', building:{latitude:6.5244,longitude:3.3792},
      primaryEntrance:{label:'Trace gate',latitude:6.5248,longitude:3.3795},
    },
  });
  expect(created.status()).toBe(201);
  const createdAddress = await created.json();
  await page.addInitScript(() => {
    let starts = 0, stops = 0;
    Object.defineProperty(window, 'nahereRecordingFixture', { get: () => ({starts, stops}) });
    Object.defineProperty(navigator.geolocation, 'watchPosition', {
      value: (accept: PositionCallback) => {
        starts++;
        const now = Date.now();
        setTimeout(() => {
          for (let i = 0; i < 3; i++) {
            accept({
              coords: {latitude:6.5244 + 0.0002*i,longitude:3.3792 + 0.00015*i,accuracy:10,
                altitude:null, altitudeAccuracy:null, heading:null, speed:null},
              timestamp:now - 60_000 + i*15000,
            } as GeolocationPosition);
          }
        }, 50);
        return 42;
      },
    });
    Object.defineProperty(navigator.geolocation, 'clearWatch', {value: () => { stops++; }});
  });
  await page.goto('/addresses/' + createdAddress.data.id + '/trace');
  await page.getByRole('link',{name:'Sign in to continue'}).click();
  await page.getByLabel('Email').fill('trace_' + suffix + '@example.invalid');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Record a local trace'})).toBeVisible();
  const calls = () => page.evaluate(() =>
    (window as unknown as {nahereRecordingFixture: {starts: number; stops: number}}).nahereRecordingFixture);
  expect(await calls()).toEqual({ starts:0, stops:0 });
  await page.getByRole('button',{name:'Start recording'}).click();
  await expect(page.getByText('3 points',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Stop',exact:true}).click();
  expect(await calls()).toEqual({ starts:1, stops:1 });
  await page.getByRole('button',{name:'Trim first point'}).click();
  await expect(page.getByText('2 points',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Save trace draft'}).click();
  await expect(page.getByText('Draft saved. Review before publishing.')).toBeVisible();
  await page.getByText(/^Draft · WALK/).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button',{name:'Publish trace'}).click();
  await expect(page.getByText(/^Published · WALK/)).toBeVisible();
});
