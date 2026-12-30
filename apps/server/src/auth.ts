import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { getMigrations } from 'better-auth/db/migration';
import { fromNodeHeaders } from 'better-auth/node';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { providers, type Provider } from '@deeper/shared';

type Credentials = { clientId: string; clientSecret: string };
export type AuthOptions = {
  origin?: string;
  production?: boolean;
  secret?: string;
  social?: Partial<Record<Provider, Credentials>>;
};

export function authOptions(env: NodeJS.ProcessEnv): AuthOptions {
  const social: AuthOptions['social'] = {};
  for (const provider of providers) {
    const prefix = provider.toUpperCase();
    const clientId = env[prefix + '_CLIENT_ID']?.trim();
    const clientSecret = env[prefix + '_CLIENT_SECRET']?.trim();
    if (clientId && clientSecret) social[provider] = { clientId, clientSecret };
    else if (clientId || clientSecret)
      throw new Error('Both client ID and secret are required for ' + provider);
  }
  return {
    production: env.NODE_ENV === 'production',
    origin: env.BETTER_AUTH_URL || 'http://localhost:' + (env.PORT || 3001),
    secret: env.BETTER_AUTH_SECRET,
    social,
  };
}

function secretFor(file: string) {
  if (file === ':memory:') return randomBytes(48).toString('base64url');
  const path = file + '.key';
  if (!existsSync(path))
    writeFileSync(path, randomBytes(48).toString('base64url'), { flag: 'wx', mode: 0o600 });
  return readFileSync(path, 'utf8').trim();
}

export async function registerAuth(app: FastifyInstance, file: string, options: AuthOptions) {
  const origin = new URL(options.origin || 'http://localhost:3001');
  const enabled = providers.filter((id) => options.social?.[id]);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  if (!loopback && origin.protocol !== 'https:')
    throw new Error('BETTER_AUTH_URL must be HTTPS outside localhost.');
  const local = !options.production && loopback && !enabled.length;
  const trusted = [origin.origin];
  if (!options.production && loopback) {
    for (const host of ['localhost', '127.0.0.1']) {
      trusted.push('http://' + host + ':5173', 'http://' + host + ':' + (origin.port || 80));
    }
  }
  const memory = file === ':memory:';
  if (memory && !options.production) trusted.push('http://127.0.0.1:*');
  const namespace = local ? 'local' : 'social';
  const database = new DatabaseSync(memory ? file : file + '.' + namespace + '.sqlite');
  const secret = options.secret || secretFor(file);
  if (secret.length < 32) throw new Error('BETTER_AUTH_SECRET must be at least 32 characters.');
  const auth = betterAuth({
    appName: 'Deeper',
    logger: { disabled: memory },
    baseURL: origin.origin,
    secret,
    database,
    trustedOrigins: trusted,
    socialProviders: {
      ...options.social,
      ...(options.social?.discord && { discord: { ...options.social.discord, prompt: 'consent' } }),
    },
    onAPIError: { errorURL: origin.origin + '/?login=failed' },
    emailAndPassword: { enabled: local, minPasswordLength: 12, maxPasswordLength: 128 },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (!local && !user.emailVerified)
              throw new APIError('FORBIDDEN', {
                code: 'email_not_verified',
                message: 'Verify your email first.',
              });
          },
        },
      },
    },
    session: { expiresIn: 7 * 86400, disableSessionRefresh: true },
    account: { encryptOAuthTokens: true, accountLinking: { enabled: false } },
    advanced: {
      cookiePrefix: 'deeper-' + namespace,
      useSecureCookies: origin.protocol === 'https:',
      ipAddress: { ipAddressHeaders: ['x-deeper-ip'] },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
      customRules: {
        '/sign-up/email': { window: 600, max: 4 },
        '/sign-in/email': { window: 60, max: 8 },
      },
    },
  });
  const migrations = await getMigrations(auth.options);
  await migrations.runMigrations();
  app.addHook('onClose', async () => database.close());
  function headers(req: FastifyRequest) {
    const headers = fromNodeHeaders(req.headers);
    for (const name of [
      'x-forwarded-host',
      'x-forwarded-proto',
      'x-forwarded-for',
      'content-length',
      'transfer-encoding',
    ])
      headers.delete(name);
    headers.set('x-deeper-ip', req.ip);
    headers.set('host', origin.host);
    return headers;
  }
  function isLocal(req: FastifyRequest) {
    return local && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip);
  }
  // Restrict all mutations, including the board API, to JSON from this site.
  app.addHook('onRequest', async (req, reply) => {
    if (req.method !== 'POST') return;
    const source = req.headers.origin;
    const ephemeral = memory && !options.production && /^http:\/\/127\.0\.0\.1:\d+$/.test(source ?? '');
    if (
      (source && !trusted.includes(source) && !ephemeral) ||
      req.headers['sec-fetch-site'] === 'cross-site'
    )
      return reply.code(403).send({ error: 'Invalid origin.' });
    if (req.headers['content-type']?.split(';')[0]?.trim() !== 'application/json')
      return reply.code(415).send({ error: 'JSON required.' });
  });
  app.route({
    url: '/api/auth/*',
    method: ['POST', 'GET'],
    async handler(req, reply) {
      reply.header('Cache-Control', 'no-store');
      const path = req.url.split('?')[0]!.slice('/api/auth/'.length);
      const allowed =
        req.method === 'POST'
          ? [
              'sign-out',
              ...(isLocal(req) ? ['sign-in/email', 'sign-up/email'] : []),
              ...(enabled.length ? ['sign-in/social'] : []),
            ]
          : enabled.map((id) => 'callback/' + id).concat('error');
      if (!allowed.includes(path)) return reply.code(404).send({ error: 'Login method unavailable.' });
      let body = req.body;
      if (path === 'sign-in/social') {
        const { provider, callbackURL, errorCallbackURL } = (body ?? {}) as Record<string, string>;
        if (!enabled.includes(provider as Provider))
          return reply.code(400).send({ error: 'Invalid provider.' });
        // A state cookie set on 127.0.0.1 won't follow a callback to localhost.
        // Switch hosts before starting OAuth, keeping the dev server port and map view.
        if (!options.production && loopback && req.headers.origin) {
          const site = new URL(req.headers.origin);
          if (site.hostname !== origin.hostname) {
            site.hostname = origin.hostname;
            const spot = typeof callbackURL === 'string' ? URL.parse(callbackURL) : null;
            if (spot?.origin !== req.headers.origin)
              return reply.code(403).send({ error: 'Invalid return URL.' });
            site.search = spot.search;
            site.searchParams.set('login', 'retry');
            return reply.send({ url: site.href });
          }
        }
        body = { provider, callbackURL, errorCallbackURL, disableRedirect: true };
      }
      const response = await auth.handler(
        new Request(new URL(req.url, origin), {
          method: req.method,
          headers: headers(req),
          body: req.method === 'POST' ? JSON.stringify(body) : undefined,
        }),
      );
      for (const cookie of response.headers.getSetCookie()) reply.header('set-cookie', cookie);
      const location = response.headers.get('location');
      if (location) reply.header('location', location);
      reply.code(response.status);
      // The session stays in the HttpOnly cookie. Do not send tokens or identity data to the app.
      if (path === 'sign-up/email' || path === 'sign-in/email' || path === 'sign-out') {
        return reply.send({ success: response.ok });
      }
      const type = response.headers.get('content-type');
      if (type) reply.header('content-type', type);
      return reply.send(await response.text());
    },
  });
  return {
    enabled,
    isLocal,
    async identity(req: FastifyRequest) {
      if ((!enabled.length && !isLocal(req)) || !req.headers.cookie) return null;
      const session = await auth.api.getSession({ headers: headers(req) });
      if (!session || (!local && !session.user.emailVerified)) return null;
      return namespace + ':' + session.user.id;
    },
  };
}
