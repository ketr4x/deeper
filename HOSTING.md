# Hosting Deeper

Run one server per map. SQLite stores the pixels and accounts on disk. Live connections and request limits live in the Node process.

## Docker Compose

Copy [`.env.example`](.env.example) to `.env`. For a public site, set `BETTER_AUTH_URL` to the exact HTTPS origin visitors will use. Configure at least one sign-in provider to let visitors paint. With neither provider configured, the production server is read-only.

```sh
docker compose up -d --build
```

The [Compose file](docker-compose.yml) sets production mode, publishes port 3001, and mounts the `deeper_data` volume at `/app/data`. To use the optional [Caddy configuration](Caddyfile), set your domain, uncomment the Caddy service, and remove the host port mapping from the Deeper service. Enable `TRUST_PROXY=1` only when all traffic reaches Deeper through that single trusted proxy. Keep buffering disabled for `/api/events`.

## Without Docker

From the repository root, run `npm ci` and `npm run build`. Set `NODE_ENV=production` in `.env`, then run `npm start`. The app listens on `127.0.0.1:3001` by default. Change `HOST`, `PORT`, or `DATA_DIR` if needed. Process environment variables take precedence over `.env`.

## Sign-in

| Provider | Client credentials in `.env` | Redirect URI |
| --- | --- | --- |
| [Google](https://console.cloud.google.com/auth/clients) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `https://your.domain/api/auth/callback/google` |
| [Discord](https://discord.com/developers/applications) | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | `https://your.domain/api/auth/callback/discord` |

Replace `https://your.domain` with your `BETTER_AUTH_URL`. Register the matching callback with each provider and restart the server after changing credentials.

Sign in with a verified email and use the same provider when you return. Accounts are never linked automatically by email. Sessions last seven days. The public cursor uses a separate display name.

Local password accounts are for development on loopback with no providers configured. They have no email delivery or password recovery. Switching from local to social accounts keeps the map but uses a separate account database and paint balances.

## Paint and traffic limits

| Variable | Default | What it controls |
| --- | ---: | --- |
| `PAINT_CAPACITY` | 100 | Maximum credits per account across tabs and devices |
| `PAINT_REFILL_SECONDS` | 30 | Seconds to regain one credit, including time offline |
| `PIXELS_PER_MINUTE` | 6000 | Attempted cells per IP per minute, regardless of brush size |

A batch contains up to 512 cells. If it costs more than the available balance, the server rejects the entire batch with HTTP 429. Erasing, undo, and redo cost the same as drawing at that size. Undo skips cells whose color has changed since the stroke.

There are no protected zones or moderator roles. Anyone who can sign in can draw anywhere. Each account gets its own balance. Dense areas take more bandwidth because a snapshot includes all painted layers in the nearby 64 × 64 base-cell chunks.

## Backups

Stop the service before copying the whole data directory or Docker volume. Keep the backup private. Restore it before starting the server again.

- `canvas.sqlite` stores pixels, display names, and paint balances.
- `canvas.sqlite.social.sqlite` and `canvas.sqlite.local.sqlite` hold account and session data for their respective modes.
- `canvas.sqlite.key` holds the generated signing key. If you supply `BETTER_AUTH_SECRET` instead, keep a separate copy of that secret. Use a stable random value of at least 32 characters.
