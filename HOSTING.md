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

For local development, copy [`.env.example`](.env.example) to `.env` in the repository root if it doesn't exist. Keep `BETTER_AUTH_URL=http://localhost:3001` and use these steps for either or both providers.

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), create a **Web application** client. Add `http://localhost:3001/api/auth/callback/google` under **Authorized redirect URIs**. If your app limits access to test users, include your Google account.
2. In the [Discord Developer Portal](https://discord.com/developers/applications), open your application’s **OAuth2** settings. Add `http://localhost:3001/api/auth/callback/discord` under **Redirects** and save. Use the OAuth2 client secret. Keep the bot token separate.
3. Fill in each configured pair in the root `.env`. Keep secrets out of the web app and version control. Restart the server and check the callback URLs printed at startup against the provider settings.
4. Open [localhost:5173](http://localhost:5173) with `npm run dev`, or [localhost:3001](http://localhost:3001) with a built server. Choose **Sign in**. Each configured provider gets its own button. After consent, check that your paint meter appears and stays after a reload.

For production, replace the local origin in each callback with your exact public HTTPS `BETTER_AUTH_URL`. Register those URLs with the providers and restart the server. If the buttons are missing, check `/api/me` for the list of providers the running server detected.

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

- `canvas.sqlite` stores pixels, display names, paint balances and private artist bookmarks. Each new pixel records its last painter and time for discovery rankings. The discovery API returns counts and artwork without painter IDs. Older paint appears in Popular without an assigned artist or timestamp.
- `canvas.sqlite.social.sqlite` and `canvas.sqlite.local.sqlite` hold account and session data for their respective modes.
- `canvas.sqlite.key` holds the generated signing key. If you supply `BETTER_AUTH_SECRET` instead, keep a separate copy of that secret. Use a stable random value of at least 32 characters.
