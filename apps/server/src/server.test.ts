import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { areaCell, creditUnits, pixelUnits, pixelPrice } from '@deeper/shared';
import { createApp } from './app.js';
import { authOptions } from './auth.js';
import { openBoard, OutOfPaint } from './board.js';

type App = Awaited<ReturnType<typeof createApp>>;
async function signUp(app: App, email = 'one@example.com', login = false, remoteAddress = '127.0.0.1') {
  const res = await app.inject({
    method: 'POST',
    remoteAddress,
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
test('social sign-in uses the configured callback host before setting state cookies', async (t) => {
  const env = { GOOGLE_CLIENT_ID: 'web-client', GOOGLE_CLIENT_SECRET: 'test-secret' };
  assert.throws(() => authOptions({ GOOGLE_CLIENT_ID: 'web-client' }), /ID and secret/);
  const app = await createApp(':memory:', 100, authOptions(env));
  t.after(() => app.close());
  assert.deepEqual((await app.inject('/api/me')).json(), {
    providers: ['google'],
    local: false,
    artist: null,
  });
  const start = (origin: string, callbackURL = origin + '/?x=3&zoom=8') =>
    app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/social',
      remoteAddress: '127.0.0.2',
      headers: { origin },
      payload: { provider: 'google', callbackURL },
    });
  const alias = 'http://127.0.0.1:5173';
  const redirect = await start(alias);
  assert.equal(redirect.json().url, 'http://localhost:5173/?x=3&zoom=8&login=retry');
  assert.equal(redirect.cookies.length, 0);
  assert.equal((await start(alias, 'https://other.example')).statusCode, 403);
  const google = await start('http://localhost:5173');
  const params = new URL(google.json().url).searchParams;
  assert.equal(params.get('client_id'), env.GOOGLE_CLIENT_ID);
  assert.equal(params.get('redirect_uri'), 'http://localhost:3001/api/auth/callback/google');
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.ok(!google.body.includes(env.GOOGLE_CLIENT_SECRET));
  const expired = await app.inject('/api/auth/callback/google?code=unused&state=expired');
  assert.equal(expired.headers.location, 'http://localhost:3001/?login=failed&error=state_mismatch');
  assert.ok(!expired.cookies.some((c) => c.name.includes('session_token')));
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
      assert.equal(link.searchParams.get('prompt'), 'consent');
      // Exercise Better Auth's real state, callback, session and cookie path
      // against fixture responses instead of contacting the provider.
      const native = globalThis.fetch;
      try {
        let verified = false;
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
              verified,
              avatar: null,
              discriminator: '0',
            });
          throw new Error('Unexpected request in provider test ' + url);
        };
        const unverified = await app.inject({
          method: 'POST',
          url: '/api/auth/sign-in/social',
          remoteAddress: '192.0.2.1',
          headers: { origin },
          payload: { provider, callbackURL: origin, errorCallbackURL: origin + '/?login=failed' },
        });
        const state = new URL(unverified.json().url).searchParams.get('state');
        const denied = await app.inject({
          url: '/api/auth/callback/discord?code=fixture&state=' + state,
          headers: { cookie: unverified.cookies.map((c) => c.name + '=' + c.value).join('; ') },
        });
        assert.equal(
          new URL(String(denied.headers.location)).searchParams.get('error'),
          'email_not_verified',
        );
        assert.ok(!denied.cookies.some((c) => c.name.includes('session_token')));
        verified = true;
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
        const result = await app.inject({
          url: '/api/pixels',
          method: 'POST',
          headers,
          payload: [red],
        });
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

test('discovery ranks real paint, expires activity and omits erased and unchanged cells', () => {
  let now = 1000;
  const board = openBoard(':memory:', 100, 30000, () => now);
  try {
    assert.deepEqual(board.discover(), { active: [], popular: [], recent: [] });
    board.commit('alice', [red]);
    board.commit('bob', [{ ...blue, x: 2 }]);
    now += 1000;
    board.commit(
      'alice',
      [80, 81, 82].map((x) => ({ ...red, x })),
    );
    now += 1000;
    const deep = { ...blue, x: String(-(2031n << 1000n) + 1n), z: 1000 };
    board.commit('alice', [deep]);
    const map = board.discover();
    assert.equal(map.active[0]?.active, 3);
    assert.equal(map.popular[0]?.artists, 2);
    assert.equal(map.popular[0]?.preview.length, 2);
    assert.equal(map.recent[0]?.center.x, deep.x);
    assert.equal(map.recent[0]?.center.z, 1000);
    assert.ok(!JSON.stringify(map).includes('alice'));
    now += 16 * 60_000;
    board.commit('bob', [red]);
    assert.deepEqual(board.discover().active, []);
    board.commit('alice', [{ ...deep, color: null }]);
    assert.equal(board.discover().recent.length, 2);
    assert.equal(board.discover().popular[0]?.artists, 2);
  } finally {
    board.close();
  }
});

test('legacy paint is discoverable without inventing timestamps or artists', () => {
  const dir = mkdtempSync(join(tmpdir(), 'deeper-legacy-'));
  const file = join(dir, 'canvas.sqlite');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE pixels(x INTEGER,y INTEGER,z INTEGER,cx INTEGER,cy INTEGER,color TEXT,
    PRIMARY KEY(z,x,y)) WITHOUT ROWID;
    INSERT INTO pixels VALUES(-1,3,0,-1,0,'#ff0000');`);
  db.close();
  let board = openBoard(file);
  try {
    const map = board.discover();
    assert.deepEqual(map.recent, []);
    assert.deepEqual(map.active, []);
    assert.equal(map.popular[0]?.artists, 0);
    assert.equal(map.popular[0]?.center.x, '-1');
    board.changeBookmark('alice', 'x=0&y=0&zoom=1', 'Home');
    board.close();
    board = openBoard(file);
    assert.deepEqual(board.discover(), map);
    assert.equal(board.bookmarks('alice')[0]?.name, 'Home');
  } finally {
    board.close();
    rmSync(dir, { recursive: true });
  }
});

test('bookmarks are private, validate views and follow the signed-in artist', async (t) => {
  const app = await createApp(':memory:');
  t.after(() => app.close());
  const url = '/api/bookmarks';
  assert.equal((await app.inject(url)).statusCode, 401);
  const a = await signUp(app, 'map-a@example.test', false, '::1');
  const b = await signUp(app, 'map-b@example.test', false, '::1');
  const id = (await app.inject({ url: '/api/me', headers: a })).json().artist.id;
  const save = (name: string | null, view = 'x=0&y=0&zoom=1', headers = a) =>
    app.inject({
      method: 'POST',
      url,
      headers: { ...headers, 'x-deeper-artist': id },
      payload: { name, view },
    });
  assert.equal((await save('  ')).statusCode, 400);
  assert.equal((await save('Test', 'x=0&y=0&zoom=Infinity')).statusCode, 400);
  assert.equal((await save('Test', 'https://other.example')).statusCode, 400);
  assert.equal((await save('Home')).json().length, 1);
  assert.equal((await save('Renamed')).json()[0].name, 'Renamed');
  assert.equal((await save(null, undefined, b)).statusCode, 409);
  assert.deepEqual((await app.inject({ url, headers: b })).json(), []);
  const second = await signUp(app, 'map-a@example.test', true);
  assert.equal((await app.inject({ url, headers: second })).json()[0].name, 'Renamed');
  assert.deepEqual((await save(null)).json(), []);
});

test('rollback preserves subsequent work even when repainted to the same color', () => {
  let now = 100;
  const board = openBoard(':memory:', 100, 30000, () => now, ['mod']);
  const c = board.community;
  try {
    board.artist('mod');
    const other = { ...red, x: 1 };
    board.commit('alice', [red, other]);
    now++;
    board.commit('bob', [blue, { ...other, color: blue.color }]);
    board.commit('alice', [red]);
    board.commit('alice', [blue]);
    const area = '0/0/0';
    const frames = c.timeline(area).revisions;
    assert.equal(frames.length, 4);
    assert.deepEqual(frames[1]!.changes[0]!.slice(1), [red.color, blue.color]);
    const edits = c.moderate('mod', 'rollback', String(frames[1]!.id), 'undo vandalism');
    assert.deepEqual(edits, [other]);
    assert.deepEqual(
      board.snapshot(region).sort((a, b) => Number(a.x) - Number(b.x)),
      [blue, other],
    );
    assert.equal(c.profile(board.artist('alice').name)?.pixels, 2);
    assert.equal(c.profile(board.artist('bob').name)?.pixels, 0);
    assert.equal(c.timeline(area, true).revisions.at(-1)?.rollback, frames[1]!.id);
    assert.deepEqual(c.timeline(area).revisions, []);
    assert.throws(() => c.moderate('mod', 'rollback', String(frames[1]!.id), 'again'));
    board.commit('bob', [{ ...blue, color: null }]);
    const erase = c.timeline(area).revisions.at(-1)!;
    assert.deepEqual(c.moderate('mod', 'rollback', String(erase.id), 'restore erasure'), [blue]);
    assert.equal(c.dashboard(0, '', 0).audit.length, 2);
  } finally {
    board.close();
  }
});

test('challenge counts current contributions and rotates at Monday UTC', () => {
  let now = Date.parse('2026-12-27T23:59:59Z');
  const board = openBoard(':memory:', 100, 30000, () => now);
  try {
    const current = board.community.challenge(null);
    const cell = areaCell(current.area);
    board.commit('alice', [{ ...cell, color: red.color }]);
    board.commit('bob', [{ ...cell, color: blue.color }]);
    assert.equal(board.community.challenge('alice').mine, 0);
    assert.equal(board.community.challenge('bob').mine, 1);
    assert.equal(board.community.challenge(null).contributors, 1);
    assert.equal(current.ends, now + 1000);
    now += 1000;
    assert.notEqual(board.community.challenge(null).area, current.area);
    assert.equal(board.community.challenge(null).picture.length, 0);
  } finally {
    board.close();
  }
});

test('moderation gates, reports, audit, area locks and restrictions are enforced server-side', async (t) => {
  const admins: string[] = [];
  const app = await createApp(':memory:', 100, { admins });
  t.after(() => app.close());
  const a = await signUp(app, 'mod@example.test', false, '::1');
  const b = await signUp(app, 'participant@example.test', false, '::1');
  const me = async (headers: typeof a) => (await app.inject({ url: '/api/me', headers })).json().artist;
  const admin = (await me(a)).id;
  const player = (await me(b)).id;
  admins.push(admin);
  const post = (path: string, body: object, headers: Record<string, string> = b) =>
    app.inject({ method: 'POST', url: '/api/' + path, headers, payload: body });
  const moderate = (action: string, target: string) =>
    post('admin', { action, target, reason: 'reviewed' }, { ...a, 'x-deeper-artist': admin });
  const dashboard = async () => (await app.inject({ url: '/api/admin', headers: a })).json();
  assert.equal((await me(a)).admin, true);
  assert.equal((await me(b)).admin, false);
  assert.equal((await app.inject('/api/admin')).statusCode, 403);
  assert.equal((await app.inject({ url: '/api/admin', headers: b })).statusCode, 403);
  assert.equal(
    (
      await post(
        'admin',
        { action: 'restrict', target: admin, reason: 'test' },
        { ...b, 'x-deeper-artist': admin },
      )
    ).statusCode,
    403,
  );
  assert.equal((await moderate('restrict', admin)).statusCode, 409);
  assert.equal((await moderate('lock', '999999/0/0')).statusCode, 409);
  assert.equal((await post('pixels', [red])).statusCode, 200);
  const history = await app.inject('/api/history?area=0/0/0');
  assert.equal(history.json().revisions.length, 1);
  assert.ok(!history.body.includes(player));
  const report = {
    area: '0/0/0',
    revision: history.json().revisions[0].id,
    reason: 'offensive artwork',
  };
  assert.equal((await post('reports', report)).statusCode, 200);
  assert.equal((await post('reports', report)).statusCode, 409);
  assert.equal((await dashboard()).open, 1);
  assert.equal((await moderate('resolve', '1')).statusCode, 200);
  assert.equal((await dashboard()).open, 0);
  assert.equal((await moderate('reopen', '1')).statusCode, 200);
  assert.equal((await moderate('lock', '0/0/0')).statusCode, 200);
  assert.equal(
    (
      await post('pixels', [
        { ...blue, x: 50 },
        { ...blue, z: 1000 },
      ])
    ).statusCode,
    403,
  );
  assert.equal((await dashboard()).pixels, 1);
  assert.equal((await moderate('unlock', '0/0/0')).statusCode, 200);
  assert.equal((await moderate('restrict', player)).statusCode, 200);
  assert.equal((await post('pixels', [blue])).statusCode, 403);
  assert.equal((await post('profile', { name: 'new' })).statusCode, 403);
  assert.equal((await moderate('restore', player)).statusCode, 200);
  assert.equal((await moderate('rollback', String(report.revision))).json().changed, 1);
  assert.equal((await dashboard()).pixels, 0);
  assert.equal((await dashboard()).audit.length, 7);
  assert.equal((await post('pixels', [blue])).statusCode, 200);
});
