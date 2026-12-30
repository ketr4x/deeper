import { mkdirSync, existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ServerResponse } from 'node:http';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import {
  CHUNK,
  actions,
  type Edit,
  creditUnits,
  refillTicks,
  validCell,
  LIMIT,
  MAX_BATCH,
  key,
  contains,
  validEdit,
  validName,
  validView,
  MAX_BOOKMARKS,
  validColor,
  type Region,
  type Cursor,
} from '@deeper/shared';
import { registerAuth, type AuthOptions } from './auth.js';
import { CommunityError, validArea } from './community.js';
import { OutOfPaint, openBoard } from './board.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));

export async function createApp(
  file?: string,
  rate = Number(process.env.PIXELS_PER_MINUTE) || 6000,
  options: AuthOptions & { admins?: readonly string[]; capacity?: number; refillMs?: number } = {},
) {
  const dir = resolve(root, process.env.DATA_DIR || 'data');
  if (!file) mkdirSync(dir, { recursive: true });
  const path = file ?? resolve(dir, 'canvas.sqlite');
  const admins = options.admins ?? [];
  const board = openBoard(path, options.capacity, options.refillMs, Date.now, admins);
  const community = board.community;
  const app = Fastify({
    bodyLimit: 65536,
    trustProxy: process.env.TRUST_PROXY === '1' ? (_ip, hop) => hop === 0 : false,
  });
  const auth = await registerAuth(app, path, options);
  const web = resolve(root, 'apps/web/dist');
  const index = resolve(web, 'index.html');
  // A tab can reconnect to the map after a deploy while still running the old UI.
  const clients = new Map<ServerResponse, Region>();
  let bundle: string | undefined;
  async function loadPage() {
    const html = await readFile(index, 'utf8');
    const entry = html.match(/<script\b[^>]*\bsrc="(\/assets\/[^"]+\.js)"/)?.[1];
    if (entry && entry !== bundle) {
      bundle = entry;
      for (const res of clients.keys()) send(res, 'bundle', entry);
    }
    return html;
  }
  if (existsSync(index)) {
    await loadPage();
    for (const route of ['/', '/index.html']) {
      app.get(route, async (_request, reply) => {
        reply.header('Cache-Control', 'no-store');
        reply.header('Content-Type', 'text/html; charset=utf-8');
        return loadPage();
      });
    }
  }
  const initialBytes = new WeakMap<ServerResponse, number>();
  const buckets = new Map<string, number>();
  function allow(ip: string, count: number, limit: number) {
    const next = (buckets.get(ip) ?? 0) + count;
    if (next > limit) return false;
    buckets.set(ip, next);
    return true;
  }
  function send(res: ServerResponse, event: string, data: unknown) {
    // Allow the initial snapshot to drain before applying the incremental
    // backlog limit. Otherwise a dense neighborhood can reconnect forever.
    if (res.writableLength > (initialBytes.get(res) ?? 0) + 4_000_000) return res.destroy();
    const message = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
    if (event === 'snapshot') {
      initialBytes.set(res, Buffer.byteLength(message));
      res.write(message, () => initialBytes.delete(res));
    } else res.write(message);
  }
  function online() {
    for (const res of clients.keys()) send(res, 'online', clients.size);
  }
  const reset = setInterval(() => buckets.clear(), 60000);
  const ping = setInterval(() => {
    online();
    // In-place rebuilds can change the web bundle without restarting the API.
    // The index may briefly disappear while the static files are replaced.
    if (bundle && clients.size) void loadPage().catch(() => {});
  }, 15000);
  app.addHook('preClose', async () => {
    clearInterval(reset);
    clearInterval(ping);
    for (const res of clients.keys()) res.end();
  });
  app.addHook('onClose', async () => board.close());
  app.get('/api/health', async () => ({ ok: true }));
  let discovery: ReturnType<typeof board.discover> | undefined;
  let refreshAt = 0;
  function broadcast(pixels: Edit[]) {
    if (!pixels.length) return;
    discovery = undefined;
    for (const [res, region] of clients) {
      const edits = pixels.filter((p) => contains(region, p));
      if (edits.length) send(res, 'paint', edits);
    }
  }
  app.get<{ Querystring: { area?: string } }>('/api/history', async (req, reply) => {
    if (!validArea(req.query.area)) return reply.code(400).send({ error: 'Invalid area.' });
    if (!allow('history:' + req.ip, 1, 100))
      return reply.code(429).send({ error: 'Please wait a minute.' });
    reply.header('Cache-Control', 'private, no-store');
    const id = await auth.identity(req);
    return community.timeline(req.query.area, !!id && admins.includes(id));
  });
  app.get<{ Querystring: { name?: string } }>('/api/artist', async (req, reply) => {
    if (!validName(req.query.name)) return reply.code(400).send({ error: 'Enter an artist name.' });
    return community.profile(req.query.name) ?? reply.code(404).send({ error: 'Artist not found.' });
  });
  app.get('/api/challenge', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    return community.challenge(await auth.identity(req));
  });
  app.post('/api/reports', async (req, reply) => {
    const id = await auth.identity(req);
    if (!id) return reply.code(401).send({ error: 'Sign in to report artwork.' });
    const { area, reason, revision } = (req.body ?? {}) as Record<string, unknown>;
    if (
      !validArea(area) ||
      typeof reason !== 'string' ||
      !reason.trim() ||
      reason.length > 300 ||
      (revision !== null && (typeof revision !== 'number' || !Number.isSafeInteger(revision)))
    )
      return reply.code(400).send({ error: 'Invalid report.' });
    if (!allow('report:' + id, 1, 5))
      return reply.code(429).send({ error: 'Please wait before reporting again.' });
    try {
      board.artist(id);
      community.report(id, area, reason.trim(), revision);
      return { success: true };
    } catch (e) {
      if (e instanceof CommunityError) return reply.code(409).send({ error: e.message });
      throw e;
    }
  });
  app.route({
    method: ['GET', 'POST'],
    url: '/api/admin',
    async handler(req, reply) {
      reply.header('Cache-Control', 'private, no-store');
      const id = await auth.identity(req);
      if (!id || !admins.includes(id)) return reply.code(403).send({ error: 'Admin access required.' });
      if (req.method === 'GET') {
        const { search = '', offset = '0', area } = req.query as Record<string, string>;
        if (
          typeof search !== 'string' ||
          search.length > 40 ||
          typeof offset !== 'string' ||
          !/^\d{1,8}$/.test(offset) ||
          (area !== undefined && !validArea(area))
        )
          return reply.code(400).send({ error: 'Invalid filters.' });
        return community.dashboard(clients.size, search, Number(offset), area);
      }
      if (req.headers['x-deeper-artist'] !== id)
        return reply.code(409).send({ error: 'Account changed. Reopen the panel.' });
      const { action, target, reason } = (req.body ?? {}) as Record<string, unknown>;
      const kind = actions.find((a) => a === action);
      if (
        !kind ||
        typeof target !== 'string' ||
        !target ||
        target.length > 640 ||
        typeof reason !== 'string' ||
        !reason.trim() ||
        reason.length > 240
      )
        return reply.code(400).send({ error: 'Choose an action and give a reason.' });
      try {
        board.artist(id);
        const edits = community.moderate(id, kind, target, reason.trim());
        broadcast(edits);
        return { success: true, changed: edits.length };
      } catch (e) {
        if (e instanceof CommunityError) return reply.code(409).send({ error: e.message });
        throw e;
      }
    },
  });
  app.get('/api/discovery', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!discovery || Date.now() >= refreshAt) {
      discovery = board.discover();
      refreshAt = Date.now() + 10_000;
    }
    return discovery;
  });
  app.route({
    method: ['GET', 'POST'],
    url: '/api/bookmarks',
    async handler(request, reply) {
      reply.header('Cache-Control', 'private, no-store');
      const id = await auth.identity(request);
      if (!id) return reply.code(401).send({ error: 'Please sign in again.' });
      const expected = request.headers['x-deeper-artist'];
      if ((request.method === 'POST' || expected) && expected !== id)
        return reply.code(409).send({ error: 'Account changed. Reopen your bookmarks.' });
      if (request.method === 'GET') return board.bookmarks(id);
      if (!allow('bookmarks:' + request.ip, 1, 60))
        return reply.code(429).send({ error: 'Please wait a minute and try again.' });
      const { view, name } = (request.body ?? {}) as Record<string, unknown>;
      if (
        !validView(view) ||
        (name !== null && (typeof name !== 'string' || !name.trim() || name.length > 40))
      )
        return reply.code(400).send({ error: 'Invalid bookmark.' });
      return (
        board.changeBookmark(id, view, name?.trim() ?? null) ??
        reply.code(409).send({ error: 'You can save up to ' + MAX_BOOKMARKS + ' bookmarks.' })
      );
    },
  });
  // A snapshot and its subsequent commits share one ordered connection. Reconnect
  // always starts from a fresh snapshot, including deletions while disconnected.
  app.get<{ Querystring: Record<string, string> }>('/api/events', (request, reply) => {
    const [left, top, right, bottom] = ['left', 'top', 'right', 'bottom'].map((k) =>
      Number(request.query[k]),
    ) as [number, number, number, number];
    if (
      ![left, top, right, bottom].every((v) => Number.isInteger(v) && Math.abs(v) <= LIMIT / CHUNK) ||
      left > right ||
      top > bottom ||
      right - left > 28 ||
      bottom - top > 28
    )
      return reply.code(400).send({ error: 'Invalid viewport' });
    const region = { left, top, right, bottom };
    const pixels = board.snapshot(region);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });
    clients.set(res, region);
    res.on('close', () => {
      clients.delete(res);
      online();
    });
    send(res, 'snapshot', pixels);
    if (bundle) send(res, 'bundle', bundle);
    online();
  });
  app.get('/api/me', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const id = await auth.identity(request);
    return {
      providers: auth.enabled,
      local: auth.isLocal(request),
      artist: id
        ? { ...board.artist(id), admin: admins.includes(id), restricted: community.restricted(id) }
        : null,
    };
  });
  app.post('/api/profile', async (request, reply) => {
    const id = await auth.identity(request);
    if (!id) return reply.code(401).send({ error: 'Please sign in again.' });
    if (community.restricted(id)) return reply.code(403).send({ error: 'This account is restricted.' });
    const { name } = (request.body ?? {}) as { name: unknown };
    if (!validName(name))
      return reply.code(400).send({ error: 'Use 1–18 letters, digits, underscores or hyphens.' });
    if (!allow('profile:' + id, 1, 10))
      return reply.code(429).send({ error: 'Too many name changes. Try again in a minute.' });
    const artist = board.rename(id, name);
    if (!artist) return reply.code(409).send({ error: 'That name is taken. Try another one.' });
    return artist;
  });
  app.post('/api/pixels', { bodyLimit: MAX_BATCH * 768 }, async (request, reply) => {
    const id = await auth.identity(request);
    if (!id) return reply.code(401).send({ error: 'Sign in to draw.' });
    if (request.headers['x-deeper-artist'] && request.headers['x-deeper-artist'] !== id)
      return reply.code(409).send({ error: 'Account changed.' });
    const batch = request.body;
    if (
      !Array.isArray(batch) ||
      !batch.length ||
      batch.length > MAX_BATCH ||
      !batch.every(validEdit) ||
      new Set(batch.map(key)).size !== batch.length
    )
      return reply.code(400).send({ error: 'Invalid stroke' });
    if (!allow(request.ip, batch.length, rate))
      return reply.code(429).send({ error: 'Pixel limit reached. Try again in a minute.' });
    let result;
    try {
      result = board.commit(id, batch);
    } catch (error) {
      if (error instanceof CommunityError) return reply.code(403).send({ error: error.message });
      if (!(error instanceof OutOfPaint)) throw error;
      const { paint, cost } = error;
      const ticks = refillTicks(creditUnits(cost) - creditUnits(paint.remaining));
      const waitMs = paint.nextInMs + (ticks - 1) * paint.refillMs;
      if (creditUnits(cost) <= creditUnits(paint.capacity))
        reply.header('Retry-After', Math.ceil(waitMs / 1000));
      return reply.code(429).send({ error: 'Not enough paint for this stroke.', paint, cost });
    }
    broadcast(result.pixels);
    return { reverse: result.reverse, paint: result.paint };
  });
  app.post<{ Body: Cursor }>('/api/cursor', async (request, reply) => {
    const { x, y, z, token, color } = request.body ?? {};
    if (
      !validCell({ x, y, z }) ||
      typeof token !== 'string' ||
      !/^[a-z0-9-]{6,48}$/i.test(token) ||
      !validColor(color)
    )
      return reply.code(400).send();
    if (!allow('cursor:' + request.ip, 1, 1600)) return reply.code(429).send();
    const id = await auth.identity(request);
    if (!id) return reply.code(401).send();
    if (community.restricted(id)) return reply.code(403).send();
    const { name } = board.artist(id);
    for (const [res, r] of clients)
      if (contains(r, { x, y, z })) send(res, 'cursor', { x, y, z, token, name, color });
    return reply.code(204).send();
  });
  if (existsSync(web)) await app.register(fastifyStatic, { root: web });
  return app;
}
