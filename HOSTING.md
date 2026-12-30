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

Each account gets its own balance. Dense areas take more bandwidth because a snapshot includes all painted layers in the nearby 64 × 64 base-cell chunks.

## Administration

Sign in with the intended admin account. Copy the full `artist.id` from `/api/me`, including the `social:` or `local:` prefix. Set `ADMIN_ARTIST_IDS` in the server environment to a comma-separated list of those IDs and restart. Leave it empty to disable admin access. Display names can change and never grant privileges.

Open the shield or press **A**. The dashboard counts connected tabs, all stored artist profiles, current paint, open reports and edits over the previous 24 hours. The chart uses UTC days. Edit counts include erasures and undo, exclude unchanged pixels and moderator rollbacks, and start when history is installed.

- **Reports** lets admins inspect a reported tile and edit, then resolve or reopen the case. Report notes and reporter identities are visible to admins.
- **Artists** supports display-name search. Restricting an artist prevents drawing, cursor sharing, renaming and reporting until restored. Admins cannot be restricted.
- **Edits** lists changes in batches per 32 × 32 tile per layer. Rollback restores the previous color, owner and paint time of cells whose latest revision still matches. It skips newer changes and never adjusts balances. A rollback is final.
- **Protection** blocks non-admin paint and erasure in the selected tile and all finer layers inside it. Changes to coarser layers remain possible. A stroke crossing a protected boundary is rejected as a whole.
- **Audit log** records the moderator, target, time and required reason for each action.

The public history and galleries show display names. After a rollback the public replay for that tile starts at the restored state. Admins can still inspect the previous frames. The database keeps the full history, reports and audit entries. Monitor disk usage as these grow.

## Backups

Stop the service before copying the whole data directory or Docker volume. Keep the backup private. Restore it before starting the server again.

- `canvas.sqlite` stores pixels, display names, paint balances and private artist bookmarks. Each new pixel records its last painter and time for discovery rankings. The discovery API returns counts and artwork without painter IDs. Older paint appears in Popular without an assigned artist or timestamp.
- `canvas.sqlite.social.sqlite` and `canvas.sqlite.local.sqlite` hold account and session data for their respective modes.
- `canvas.sqlite.key` holds the generated signing key. If you supply `BETTER_AUTH_SECRET` instead, keep a separate copy of that secret. Use a stable random value of at least 32 characters.
