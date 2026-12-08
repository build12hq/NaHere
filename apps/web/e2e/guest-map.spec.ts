import { expect, test } from '@playwright/test';

const building = { latitude: 6.5244, longitude: 3.3792 };
const entrance = { id: '1b5f6bfe-f56d-4a82-86a4-2b9f86f3a580', latitude: 6.5248, longitude: 3.3795, label: 'Yellow gate',
  notes: 'Turn in beside the blue kiosk.', isPrimary: true, accuracy: null };
const address = { code: 'NH-0123456789ABCDEF', label: 'Pilot shop', building, addressText: 'Test Market Road, Lagos',
  accessNotes: 'Ring once at the gate.', entrances: [entrance], canEdit: false, landmarks: [], postalCode: null };
const endpoint = '**/api/v1/public/addresses/' + address.code;
const view = '/a/' + address.code;

test.beforeEach(async ({page}) => {
  await page.route(endpoint, route => route.fulfill({ json: { data: address } }));
  await page.route(endpoint + '/media', route => route.fulfill({ json: { data: [] } }));
});

test('guest can find the selected gate and recover when Google has no route', async ({page}) => {
  await page.route(endpoint + '/navigation/route', async route => {
    expect(route.request().postDataJSON()).toEqual({
      entranceId: entrance.id, mode: 'WALK', origin: { latitude: 6.52, longitude: 3.37 },
    });
    await route.fulfill({ json: { data: { status: 'NO_ROUTE', entrance, localTrace: null, segment: null, warnings: [] } } });
  });
  await page.goto(view);
  await expect(page.getByRole('heading', {name: 'Pilot shop'})).toBeVisible();
  await expect(page.getByRole('link', {name: 'Sign in'})).toHaveCount(0);
  await expect(page.getByRole('link', {name: 'Open gate in Google Maps'})).toHaveAttribute('href', /destination=6\.5248%2C3\.3795/);
  await expect(page.getByRole('button', {name: 'Find route'})).toBeDisabled();
  await page.getByText('Enter coordinates manually').click();
  await page.getByLabel('Starting point latitude').fill('6.52');
  await page.getByLabel('Starting point longitude').fill('3.37');
  await page.getByLabel('Travel mode').selectOption('WALK');
  await page.getByRole('button', {name: 'Find route'}).click();
  await expect(page.getByText('No route found from this starting point.', {exact: false})).toBeVisible();
  await expect(page.getByText('Turn in beside the blue kiosk.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test('interactive map draws the gate and provider path without handing the share URL to Google', async ({page}) => {
  await page.route('https://maps.googleapis.com/maps/api/js?**', async route => {
    expect(route.request().headers().referer ?? '').not.toContain('/a/');
    await route.fulfill({ contentType: 'application/javascript', body: `
      window.google = { maps: {
        Map: class { constructor(node) { this.node = node; node.textContent = ''; } fitBounds() {} },
        LatLngBounds: class { extend() {} },
        Marker: class { constructor({title,map}) { map.node.append(title + ' '); } setMap() {} },
        Polyline: class { constructor({path,map}) { map.node.append(path.length + ' route points'); } setMap() {} }
      } };
      window.nahereMapsReady();
    ` });
  });
  await page.route(endpoint + '/navigation/route', route => route.fulfill({ json: { data: {
    status: 'ROUTED', entrance, localTrace: null, warnings: [],
    segment: { provider: 'Google Maps', encodedPolyline: '_p~iF~ps|U_ulLnnqC', distanceMeters: 750, durationSeconds: 120,
      steps: [{ instruction: 'Turn right at the junction.' }] },
  } } }));
  await page.goto(view);
  const showMap = page.getByRole('button', {name: 'Show interactive map'});
  // Builds without a browser key still exercise the guest fallback test above.
  await expect(page.getByRole('link', {name: 'Open gate in Google Maps'})).toBeVisible();
  test.skip(await showMap.count() === 0, 'Build with a synthetic NEXT_PUBLIC_GOOGLE_MAPS_KEY to exercise the map loader.');
  await showMap.click();
  const map = page.getByLabel('Map of the building, entrance and route');
  await expect(map).toContainText('Yellow gate');
  await page.getByText('Enter coordinates manually').click();
  await page.getByLabel('Starting point latitude').fill('6.52');
  await page.getByLabel('Starting point longitude').fill('3.37');
  await page.getByRole('button', {name: 'Find route'}).click();
  await expect(map).toContainText('2 route points');
  await page.getByText('See turn-by-turn directions').click();
  await expect(page.getByText('Turn right at the junction.')).toBeVisible();
});
