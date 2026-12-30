import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { creditUnits, pixelUnits, pixelPrice } from '@deeper/shared';
import { createApp } from './app.js';
import { openBoard, OutOfPaint } from './board.js';

type App = Awaited<ReturnType<typeof createApp>>;
async function signUp(app: App, email = 'one@example.com', login = false) {
  const res = await app.inject({
    method: 'POST',
    url: login ? '/api/auth/sign-in/email' : '/api/auth/sign-up/email',
    headers: { origin: 'http://localhost:3001' },
    payload: { email, name: 'Private Name', password: 'only-for-tests-123' },
  });
  assert.equal(res.statusCode, 200, res.body);
  const cookie = res.cookies.find((c) => c.name.includes('session_token'));
  assert.ok(cookie?.httpOnly);
  assert.ok(!res.body.includes('token'));
  return { cookie: cookie.name + '=' + cookie.value };
}
const red = { x: -1, y: 3, z: 0, color: '#ff0000' };
const blue = { ...red, color: '#0000ff' };
const region = { left: -1, right: 0, top: 0, bottom: 0 };

test('a later collaborative edit survives undo and the latest write wins', () => {
  const board = openBoard(':memory:');
  try {
    const undoRed = board.commit('alice', [red]).reverse;
    const undoBlue = board.commit('alice', [blue]).reverse;
    assert.equal(board.commit('alice', undoRed).pixels.length, 0);
    assert.equal(board.snapshot(region)[0]?.color, blue.color);
    const redo = board.commit('alice', undoBlue).reverse;
    assert.equal(board.snapshot(region)[0]?.color, red.color);
    board.commit('alice', redo);
    assert.equal(board.snapshot(region)[0]?.color, blue.color);
  } finally {
    board.close();
  }
});
test('a restart preserves pixels at all scales, erasing a child leaves its parent intact', () => {
  const dir = mkdtempSync(join(tmpdir(), 'deeper-test-'));
  const file = join(dir, 'pixels.sqlite');
  const child = { ...blue, x: -1, y: 6, z: 1 };
  const deep = { ...red, z: 20, x: -1048576, y: 3145728 };
  let board = openBoard(file);
  try {
    board.commit('alice', [red, child, deep, { ...blue, x: 1234 }]);
    board.close();
    board = openBoard(file);
    assert.equal(board.snapshot(region).length, 3);
    board.commit('alice', [{ ...child, color: null }]);
    assert.deepEqual(
      board
        .snapshot(region)
        .map((p) => p.z)
        .sort(),
      [0, 20],
    );
    assert.equal(board.snapshot({ ...region, left: 0 }).length, 0);
  } finally {
    board.close();
    rmSync(dir, { recursive: true });
  }
});
test('invalid or duplicate strokes are rejected atomically and edits are limited by IP', async (t) => {
  const app = await createApp(':memory:', 2);
  t.after(() => app.close());
  const headers = await signUp(app);
  function send(payload: unknown[]) {
    return app.inject({ method: 'POST', url: '/api/pixels', headers, payload });
  }
  for (const payload of [
    [],
    [red, red],
    [red, { ...blue, x: 3.5 }],
    [null],
    [{ ...red, z: 1001 }],
    [{ ...red, color: 'rgb(1 2 3)' }],
  ]) {
    assert.equal((await send(payload)).statusCode, 400);
  }
  assert.deepEqual((await send([red])).json().reverse, [{ ...red, color: null, expected: red.color }]);
  assert.equal((await send([blue])).statusCode, 200);
  assert.equal((await send([red])).statusCode, 429);
  assert.equal((await app.inject('/api/health')).statusCode, 200);
  assert.equal((await app.inject('/api/events?left=0&right=32&top=1&bottom=2')).statusCode, 400);
});
test('simultaneous writes never produce a partial stroke', async (t) => {
  const app = await createApp(':memory:');
  t.after(() => app.close());
  const headers = await signUp(app);
  await Promise.all(
    [red, blue].map((p) =>
      app.inject({ method: 'POST', url: '/api/pixels', headers, payload: [p, { ...p, x: 1 }] }),
    ),
  );
  const result = await app.inject({
    headers,
    method: 'POST',
    url: '/api/pixels',
    payload: [
      { ...red, color: null },
      { ...red, x: 1, color: null },
    ],
  });
  const previous = result.json().reverse;
  assert.equal(previous.length, 2);
  assert.equal(previous[0].color, previous[1].color);
});

test('paint persists across restarts, preserves partial refill progress and only charges real changes', () => {
  let now = 1000;
  const dir = mkdtempSync(join(tmpdir(), 'paint-'));
  const path = join(dir, 'canvas.sqlite');
  const start = () => openBoard(path, 2, 10000, () => now);
  let board = start();
  try {
    board.commit('alice', [red]);
    now += 9000;
    assert.equal(board.commit('alice', [red]).paint.remaining, 1);
    assert.equal(board.commit('alice', [{ ...blue, expected: null }]).paint.remaining, 1);
    assert.equal(board.commit('alice', [{ ...red, color: null }]).paint.remaining, 0);
    board.close();
    board = start();
    assert.equal(board.artist('alice').paint.nextInMs, 1000);
    assert.throws(() => board.commit('alice', [blue]), OutOfPaint);
    now += 1000;
    assert.equal(board.artist('alice').paint.remaining, 1);
    assert.throws(() => board.commit('alice', [red, { ...blue, x: 0 }]), OutOfPaint);
    assert.equal(board.snapshot(region).length, 0);
    assert.equal(board.commit('alice', [red]).paint.remaining, 0);
    now += 100000;
    assert.equal(board.artist('alice').paint.remaining, 2);
  } finally {
    board.close();
    rmSync(dir, { recursive: true });
  }
});
test('signed sessions share quota across devices, isolate artists and revoke on logout', async (t) => {
  const app = await createApp(':memory:', 6000, { capacity: 2 });
  t.after(() => app.close());
  const a = await signUp(app);
  const second = await signUp(app, 'one@example.com', true);
  const b = await signUp(app, 'two@example.com');
  const profile = (headers: Record<string, string>) => app.inject({ headers, url: '/api/me' });
  const write = (headers: Record<string, string>, x: number) =>
    app.inject({ method: 'POST', headers, url: '/api/pixels', payload: [{ ...red, x }] });
  assert.equal((await write({}, 0)).statusCode, 401);
  assert.equal((await write({ cookie: 'artist=hello' }, 0)).statusCode, 401);
  assert.equal((await write({ ...a, origin: 'https://elsewhere.test' }, 0)).statusCode, 403);
  const me = (await profile(a)).json().artist;
  assert.ok(!me.name.includes('Private'));
  assert.equal((await profile(second)).json().artist.id, me.id);
  const response = await Promise.all([a, second, a, second].map((h, i) => write(h, i)));
  assert.deepEqual(response.map((r) => r.statusCode).sort(), [200, 200, 429, 429]);
  assert.ok(Number(response.find((r) => r.statusCode === 429)?.headers['retry-after']) > 0);
  assert.equal((await write(b, 9)).statusCode, 200);
  assert.equal((await profile(b)).json().artist.paint.remaining, 1);
  const rename = (headers: Record<string, string>, name: string) =>
    app.inject({ method: 'POST', url: '/api/profile', headers, payload: { name } });
  assert.equal((await rename(a, 'New_Name')).statusCode, 200);
  assert.equal((await rename(b, 'new_name')).statusCode, 409);
  assert.equal((await profile(second)).json().artist.paint.remaining, 0);
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: '/api/auth/sign-out',
        headers: { ...a, origin: 'http://localhost:3001' },
        payload: {},
      })
    ).statusCode,
    200,
  );
  assert.equal((await write(a, 7)).statusCode, 401);
  assert.equal((await write(second, 7)).statusCode, 429);
  await t.test(
    'the other artist can spend fractional credits and must wait for whole refills',
    async () => {
      const headers = b;
      const write = (payload: unknown[]) =>
        app.inject({ method: 'POST', url: '/api/pixels', headers, payload });
      const first = await write([
        { ...red, z: 1, cost: 0 },
        { ...red, z: 2 },
      ]);
      assert.equal(first.json().paint.remaining, 0.6875);
      const denied = await write([
        { ...blue, z: 1 },
        blue,
        { ...blue, x: 10, z: 1 },
        { ...blue, x: 11, z: 1 },
      ]);
      assert.equal(denied.statusCode, 429);
      assert.equal(denied.json().cost, 1.75);
      assert.ok(
        Number(denied.headers['retry-after']) > 30 && Number(denied.headers['retry-after']) <= 60,
      );
      const last = await write([
        { ...blue, z: 1, expected: blue.color },
        { ...blue, z: 2 },
        ...[1, 2].map((x) => ({ ...blue, z: 1, x })),
        ...[1, 2].map((x) => ({ ...blue, z: 2, x })),
      ]);
      assert.equal(last.json().paint.remaining, 0);
      assert.equal(last.json().reverse.length, 5);
      const tiny = await write([{ ...blue, z: 1000 }]);
      assert.equal(tiny.statusCode, 429);
      assert.equal(tiny.json().cost, pixelPrice(1000));
      assert.ok(Number(tiny.headers['retry-after']) > 0);
    },
  );
});
test('production disables local accounts and only offers configured OAuth providers', async (t) => {
  const social = Object.fromEntries(
    ['google', 'discord'].map((id) => [id, { clientId: 'test', clientSecret: 'test' }]),
  );
  const origin = 'https://deeper.example';
  const app = await createApp(':memory:', 100, { origin, production: true, social });
  t.after(() => app.close());
  const me = (await app.inject('/api/me')).json();
  assert.deepEqual(me, { providers: ['google', 'discord'], local: false, artist: null });
  const send = (path: string, payload: object) =>
    app.inject({ method: 'POST', url: '/api/auth/' + path, headers: { origin }, payload });
  assert.equal((await send('sign-up/email', {})).statusCode, 404);
  const hosts = { google: 'accounts.google.com', discord: 'discord.com' };
  for (const [provider, host] of Object.entries(hosts)) {
    const start = await send('sign-in/social', { provider, callbackURL: origin + '/?zoom=8' });
    assert.equal(start.statusCode, 200);
    const link = new URL(start.json().url);
    assert.equal(link.hostname, host);
    assert.equal(link.searchParams.get('redirect_uri'), origin + '/api/auth/callback/' + provider);
    assert.ok(link.searchParams.get('state'));
    assert.ok(start.cookies.some((cookie) => cookie.secure && cookie.httpOnly));
    if (provider === 'discord') {
      // Exercise Better Auth's real state, callback, session and cookie path
      // against fixture responses instead of contacting the provider.
      const native = globalThis.fetch;
      try {
        globalThis.fetch = async (input) => {
          const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
          if (url === 'https://discord.com/api/oauth2/token')
            return Response.json({
              access_token: 'fixture',
              token_type: 'Bearer',
              expires_in: 3600,
              scope: 'identify email',
            });
          if (decodeURIComponent(url) === 'https://discord.com/api/users/@me')
            return Response.json({
              id: '123456789012345',
              username: 'Private',
              email: 'private@example.test',
              verified: true,
              avatar: null,
              discriminator: '0',
            });
          throw new Error('Unexpected request in provider test ' + url);
        };
        const callback = await app.inject({
          url: '/api/auth/callback/discord?code=fixture&state=' + link.searchParams.get('state'),
          headers: { cookie: start.cookies.map((c) => c.name + '=' + c.value).join('; ') },
        });
        assert.equal(callback.headers.location, origin + '/?zoom=8');
        const token = callback.cookies.find((c) => c.name.includes('session_token'));
        assert.ok(token?.httpOnly && token.secure);
        const headers = { cookie: token.name + '=' + token.value };
        const me = await app.inject({ url: '/api/me', headers });
        assert.ok(me.json().artist);
        assert.ok(!me.body.toLowerCase().includes('private'));
        const result = await app.inject({ url: '/api/pixels', method: 'POST', headers, payload: [red] });
        assert.equal(result.json().paint.remaining, 99);
      } finally {
        globalThis.fetch = native;
      }
    }
  }
  assert.equal(
    (await send('sign-in/social', { provider: 'google', callbackURL: 'https://elsewhere.test' }))
      .statusCode,
    403,
  );
});

test('old balances migrate, fractional costs persist, and a partial refill keeps its schedule', () => {
  let now = 5000;
  const dir = mkdtempSync(join(tmpdir(), 'paint-migration-'));
  const file = join(dir, 'canvas.sqlite');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE artists(id TEXT PRIMARY KEY,name TEXT UNIQUE,fullAt INTEGER NOT NULL DEFAULT 0);
           INSERT INTO artists VALUES('alice','Ink',10000);`);
  db.close();
  const start = () => openBoard(file, 3, 10000, () => now);
  let board = start();
  try {
    assert.equal(board.artist('alice').paint.remaining, 2);
    const quarter = { ...red, z: 1 };
    const mixed = board.commit('alice', [red, { ...red, z: 1, x: 1 }, { ...red, z: 1, x: 2 }, quarter]);
    assert.equal(mixed.paint.remaining, 0.25);
    assert.equal(mixed.paint.nextInMs, 5000);
    board.close();
    board = start();
    assert.equal(board.artist('alice').name, 'Ink');
    assert.equal(board.artist('alice').paint.remaining, 0.25);
    assert.equal(board.commit('alice', [quarter]).paint.remaining, 0.25);
    assert.throws(() => board.commit('alice', [blue]), OutOfPaint);
    const erase = board.commit('alice', [{ ...quarter, color: null }]);
    assert.equal(erase.paint.remaining, 0);
    now += 5000;
    const restore = board.commit('alice', erase.reverse);
    assert.equal(restore.paint.remaining, 0.75);
    assert.equal(board.commit('alice', restore.reverse).paint.remaining, 0.5);
    now += 30000;
    assert.equal(board.artist('alice').paint.remaining, 3);
    const fine = Array.from({ length: 100 }, (_, x) => ({ ...blue, z: 20, x }));
    for (const cell of fine) board.commit('alice', [cell]);
    assert.equal(
      creditUnits(board.artist('alice').paint.remaining),
      creditUnits(3) - 100n * pixelUnits(20),
    );
  } finally {
    board.close();
    rmSync(dir, { recursive: true });
  }
});
test('legacy hundredths and adjacent layer 1000 cells survive restart exactly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'paint-precision-'));
  const file = join(dir, 'canvas.sqlite');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE artists(id TEXT PRIMARY KEY,name TEXT UNIQUE,fullAt INTEGER NOT NULL DEFAULT 0, fraction INTEGER NOT NULL DEFAULT 0);
           INSERT INTO artists VALUES('alice','Ink',10000,37);`);
  db.close();
  const start = () => openBoard(file, 1, 10000, () => 5000);
  let board = start();
  try {
    assert.equal(board.artist('alice').paint.remaining, 0.37);
    const x = -(1n << 1000n),
      y = 3n << 1000n;
    const cells = [0n, 1n, 2n, 3n].map((i) => ({
      ...red,
      x: String(x + (i % 2n)),
      y: String(y + i / 2n),
      z: 1000,
    }));
    for (const cell of cells) board.commit('alice', [cell]);
    board.close();
    board = start();
    const paint = board.artist('alice').paint;
    assert.equal(paint.nextInMs, 5000);
    assert.equal(creditUnits(paint.remaining), creditUnits(0.37) - pixelUnits(999));
    assert.equal(board.snapshot(region).length, 4);
    assert.equal(board.commit('alice', cells).pixels.length, 0);
    board.commit('alice', [{ ...cells[0]!, color: null }]);
    assert.equal(board.snapshot(region).length, 3);
  } finally {
    board.close();
    rmSync(dir, { recursive: true });
  }
});
