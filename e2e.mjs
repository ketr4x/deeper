import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createApp } from './apps/server/dist/app.js';

const app = await createApp(':memory:');
const url = await app.listen({ host: '127.0.0.1', port: 0 });
const browser = await chromium.launch();
const errors = [];
const button = (page, name) => page.getByRole('button', { name, exact: true });
async function open(page, link = url) {
  page.on('pageerror', (err) => errors.push(err.message));
  page.setDefaultTimeout(5000);
  await page.goto(link);
  await page.getByText(/\d+ online/).waitFor();
}
async function register(page, email, trigger = true) {
  if (trigger) await button(page, 'Sign in').click();
  await button(page, 'New here? Create an account').click();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('only-for-browser-tests');
  await button(page, 'Create account').click();
  await button(page, 'Artist profile').waitFor();
  await button(page, 'Paint supply').waitFor();
}
async function stroke(page, action) {
  const request = page.waitForResponse((r) => r.url().endsWith('/api/pixels'));
  await action();
  const response = await request;
  assert.equal(response.status(), 200);
  return response.request().postDataJSON();
}
async function colorAt(page, x, y, color) {
  await page.waitForFunction(
    ([x, y, color]) => {
      const data = document.querySelector('.board').getContext('2d').getImageData(x, y, 1, 1).data;
      return data[0] * 65536 + data[1] * 256 + data[2] === color;
    },
    [x, y, color],
  );
}
try {
  const options = { viewport: { width: 1392, height: 888 } };
  const a = await browser.newPage(options);
  const b = await browser.newPage(options);
  await open(a);
  await open(b);
  await a.getByText('2 online').waitFor();
  const x = 696,
    y = 444;
  await colorAt(a, x + 4, y + 4, 0xfffee6);
  await a.keyboard.press('m');
  await button(a, 'Visit The Tidekeeper').click();
  await colorAt(a, x + 4, y + 4, 0x191831);
  await button(a, 'Island hubs').click();
  await button(a, 'Visit Midnight Arcade').click();
  await colorAt(a, x + 4, y + 4, 0xff56ab);
  await button(a, 'Share').click();
  const hubLink = new URL(await a.getByLabel('Map link').inputValue());
  assert.equal(hubLink.searchParams.get('x'), '273');
  assert.equal(hubLink.searchParams.get('y'), '-35');
  await button(a, 'Close').click();
  await button(a, 'Return to start').click();
  await colorAt(a, x + 4, y + 4, 0xfffee6);
  await a.mouse.click(x + 3, y + 3);
  await a.getByRole('heading', { name: 'Sign in to draw' }).waitFor();
  await register(a, 'first@example.test', false);
  await register(b, 'second@example.test');
  const paint = await stroke(a, () => a.mouse.click(x + 3, y + 3));
  assert.deepEqual(paint, [{ x: 0, y: 0, z: 0, color: '#ff454b' }]);
  await a.mouse.move(20, 20);
  await a.getByText('99', { exact: false }).first().waitFor();
  assert.ok((await button(b, 'Paint supply').textContent()).includes('100'));
  await colorAt(b, x + 4, y + 4, 0xff454b);
  await button(b, 'Zoom in').click();
  await button(b, 'Blue').click();
  const blue = await stroke(b, () => b.mouse.click(x + 3, y + 3));
  assert.deepEqual(blue, [{ x: 0, y: 0, z: 1, color: '#3682ff' }]);
  await b.getByText('99.75', { exact: false }).first().waitFor();
  await b.mouse.move(20, 20);
  await colorAt(a, x + 2, y + 2, 0x3682ff);
  await colorAt(a, x + 6, y + 6, 0xff454b);
  await stroke(b, () => button(b, 'Undo').click());
  await colorAt(a, x + 2, y + 2, 0xff454b);
  await stroke(b, () => button(b, 'Redo').click());
  await colorAt(a, x + 2, y + 2, 0x3682ff);
  await a.reload();
  await a.getByText('2 online').waitFor();
  await colorAt(a, x + 2, y + 2, 0x3682ff);
  await button(a, 'Eyedropper').click();
  await a.mouse.click(x + 2, y + 2);
  assert.equal(await button(a, 'Blue').getAttribute('aria-pressed'), 'true');
  await button(b, 'Eraser').click();
  await stroke(b, () => b.mouse.click(x + 3, y + 3));
  await b.mouse.move(100, 100);
  await a.mouse.move(50, 50);
  await colorAt(a, x + 2, y + 2, 0xff454b);
  const path = await stroke(a, async () => {
    await a.mouse.move(600, 540);
    await a.mouse.down();
    await a.mouse.move(760, 540);
    await a.mouse.up();
  });
  assert.equal(path.length, 21);
  await button(a, 'Pan').click();
  await a.mouse.move(600, 540);
  await a.mouse.down();
  await a.mouse.move(680, 580);
  await a.mouse.up();
  await button(a, 'Share').click();
  const link = new URL(await a.getByLabel('Map link').inputValue());
  assert.equal(link.searchParams.get('x'), '-10');
  assert.equal(link.searchParams.get('y'), '-5');
  await button(a, 'Close').click();
  await button(a, 'Artist profile').click();
  await a.getByLabel('Display name').fill('Studio_1');
  await button(a, 'Save name').click();
  await a.getByTitle('Studio_1').waitFor();
  await a.goto(url + '?x=2031&y=-2031&zoom=1048576');
  await a.getByText(/\d+ online/).waitFor();
  const tiny = await stroke(a, () => a.mouse.click(x + 4, y + 4));
  assert.equal(tiny[0].x, 2031 * 2 ** 20);
  assert.equal(tiny[0].z, 20);
  await a.mouse.move(0, 0);
  await a.reload();
  await colorAt(a, x + 4, y + 4, 0xff454b);
  await a.getByTitle('<0.001 credits per pixel').waitFor();
  await button(a, 'Return to start').click();
  await a.getByTitle('1 credit per pixel').waitFor();
  // A line longer than the current supply stops at the last available cell.
  const before = await a.request.get(url + '/api/me').then((r) => r.json());
  const long = await stroke(a, async () => {
    await a.mouse.move(150, 300);
    await a.mouse.down();
    await a.mouse.move(1250, 300);
    await a.mouse.up();
  });
  assert.equal(long.length, Math.floor(before.artist.paint.remaining));
  await a.getByText('Stroke stopped at your paint limit.').waitFor();
  const after = await a.request.get(url + '/api/me').then((r) => r.json());
  assert.equal(Number(after.artist.paint.remaining), 1 - 2 ** -40);
  await button(a, 'Zoom in').click();
  await a.getByTitle('0.25 credits per pixel').waitFor();
  const short = await stroke(a, async () => {
    await a.mouse.move(400, 200);
    await a.mouse.down();
    await a.mouse.move(520, 200);
    await a.mouse.up();
  });
  assert.equal(short.length, 3);
  await a.getByText('0.2499…', { exact: false }).first().waitFor();
  // Jump directly into the layer-20 red pixel, then move one layer-1000 cell.
  await a.goto(url + '?x=2031&y=-2031&depth=20');
  await a.getByText(/\d+ online/).waitFor();
  await button(a, 'Jump to layer').click();
  await a.getByRole('spinbutton').fill('591');
  await button(a, 'Go to layer').click();
  await a.getByText('Layer 591', { exact: true }).waitFor();
  assert.equal(await a.locator('.pixel-price').textContent(), '<0.001');
  await button(a, 'Jump to layer').click();
  await a.getByRole('spinbutton').fill('1001');
  await button(a, 'Go to layer').click();
  assert.ok(await a.getByRole('spinbutton').evaluate((input) => input.validity.rangeOverflow));
  await a.getByRole('spinbutton').fill('1000');
  await button(a, 'Go to layer').click();
  await a.getByTitle('<0.001 credits per pixel').waitFor();
  await a.getByText('Layer 1000', { exact: true }).waitFor();
  assert.ok(await button(a, 'Zoom in').isDisabled());
  await a.keyboard.press('=');
  await a.mouse.move(x, y);
  await a.mouse.wheel(0, -500);
  await button(a, 'Blue').click();
  const deep = await stroke(a, async () => {
    await a.mouse.move(x + 4, y + 4);
    await a.mouse.down();
    await a.mouse.move(x + 12, y + 4);
    await a.mouse.up();
  });
  assert.equal(deep.length, 2);
  assert.equal(deep[0].z, 1000);
  assert.equal(deep[0].x, String(2031n << 1000n));
  assert.equal(deep[1].x, String((2031n << 1000n) + 1n));
  await button(a, 'Pan').click();
  await a.mouse.move(x + 4, y + 4);
  await a.mouse.down();
  await a.mouse.move(x - 4, y + 4);
  await a.mouse.up();
  await button(a, 'Share').click();
  const deepLink = await a.getByLabel('Map link').inputValue();
  assert.ok(new URL(deepLink).searchParams.has('fx'));
  assert.equal(Number(new URL(deepLink).searchParams.get('zoom')), 2 ** 1000);
  await b.goto(deepLink);
  await b.getByText(/\d+ online/).waitFor();
  await colorAt(b, x - 4, y + 4, 0x3682ff);
  await colorAt(b, x + 4, y + 4, 0x3682ff);
  await colorAt(b, x + 12, y + 4, 0xff454b);
  await button(a, 'Close').click();
  await stroke(a, () => button(a, 'Undo').click());
  await colorAt(b, x + 4, y + 4, 0xff454b);
  // Simulate an old tab reconnecting to a new server after a deploy.
  const html = await b.request.get(url + '/?depth=591');
  assert.equal(html.headers()['cache-control'], 'no-store');
  const reload = b.getByRole('button', { name: /Update available/ });
  assert.equal(await reload.count(), 0);
  await b.evaluate(() => {
    document.querySelector('script[type=module][src^="/assets/"]').src = '/assets/previous.js';
  });
  await button(b, 'Return to start').click();
  await reload.waitFor();
  await button(b, 'Zoom in').click();
  await b.getByTitle('0.25 credits per pixel').waitFor();
  await reload.click();
  await b.waitForURL(/zoom=2$/);
  await b.getByText('2 online').waitFor();
  await b.getByTitle('0.25 credits per pixel').waitFor();
  assert.equal(await reload.count(), 0);
  await a.close();
  await b.close();
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await open(mobile);
  await register(mobile, 'mobile@example.test');
  await button(mobile, 'Island hubs').tap();
  await button(mobile, 'Visit Midnight Arcade').tap();
  await colorAt(mobile, 197, 424, 0xff56ab);
  await button(mobile, 'Island hubs').tap();
  await button(mobile, 'Visit The Deepwell').tap();
  // The earlier desktop stroke still covers the central pixel of the well.
  await colorAt(mobile, 197, 424, 0xff454b);
  await button(mobile, 'Green').tap();
  const tap = await stroke(mobile, () => mobile.touchscreen.tap(198, 425));
  assert.equal(tap[0].color, '#2ac66a');
  const cdp = await mobile.context().newCDPSession(mobile);
  const touch = (type, xs) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: xs.map((x, id) => ({ x, y: 400, id })) });
  let accidental = 0;
  mobile.on('request', (req) => {
    if (req.url().endsWith('/api/pixels')) accidental++;
  });
  await touch('touchStart', [165, 225]);
  await touch('touchMove', [120, 270]);
  await touch('touchEnd', []);
  await mobile.waitForFunction(() => parseFloat(document.querySelector('output').textContent) > 2);
  assert.equal(accidental, 0);
  await button(mobile, 'Lock pixel size').tap();
  await button(mobile, 'Zoom in').tap();
  await mobile.getByTitle('0.25 credits per pixel').waitFor();
  const locked = await stroke(mobile, () => mobile.touchscreen.tap(198, 425));
  assert.equal(locked[0].z, 1);
  await button(mobile, 'Lock pixel size').tap();
  await mobile.getByTitle('0.0625 credits per pixel').waitFor();
  const fine = await stroke(mobile, () => mobile.touchscreen.tap(198, 425));
  assert.equal(fine[0].z, 2);
  await mobile.getByText('98.6875', { exact: false }).first().waitFor();
  await button(mobile, 'Jump to layer').tap();
  await mobile.getByRole('spinbutton').fill('1000');
  await button(mobile, 'Go to layer').tap();
  await mobile.getByTitle('<0.001 credits per pixel').waitFor();
  const smallest = await stroke(mobile, () => mobile.touchscreen.tap(198, 425));
  assert.equal(smallest[0].z, 1000);
  await mobile.evaluate(() => document.fonts.ready);
  for (const width of [390, 320, 366, 375, 431, 521]) {
    await mobile.setViewportSize({ width, height: 844 });
    const supply = await button(mobile, 'Paint supply').boundingBox();
    const scale = await button(mobile, 'Lock pixel size').boundingBox();
    assert.ok(supply.x + supply.width <= scale.x, 'Paint controls overlap at ' + width + 'px');
  }
  await button(mobile, 'Artist profile').tap();
  await button(mobile, 'Sign out').tap();
  await button(mobile, 'Sign in').waitFor();
  await mobile.reload();
  await button(mobile, 'Sign in').waitFor();
  await mobile.close();
  assert.deepEqual(errors, []);
  console.log(
    'Passed hub travel, registration, per-artist limits, sign-out, desktop collaboration, scale layering, history, picker, eraser, drag, sharing, profile, layer 1000, reload, tap and pinch.',
  );
} finally {
  await browser.close();
  await app.close();
}
