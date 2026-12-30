# Deeper

Deeper is a shared pixel canvas. You can draw inside any pixel, including one someone else painted.

The white dot in the middle of the Deepwell is one pixel. Zoom in six times and there's room inside it for a 64 × 64 drawing. Filling that whole square costs the same as painting the original dot.

![Deeper at 1× zoom, with the Deepwell in the center and the drawing tools and color palette around the map](assets/deepwell.png)

## Run it locally

You'll need Node.js 22.13 or newer and npm.

```sh
git clone https://github.com/ketr4x/deeper.git
cd deeper
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173). You can look around immediately. To draw, choose **Sign in → New here? Create an account**. Local accounts work without any API keys. For **Continue with Google** or **Continue with Discord**, [configure OAuth](HOSTING.md#sign-in) and restart the server.

Try opening a second tab at a different zoom level. Paint a big square in one tab and add a small detail inside it in the other. Repainting the square leaves the detail intact. Erase the detail and the new background shows through.

## Getting around

- Scroll or pinch to zoom. Click the zoom number to jump to a layer between 0 and 1,000. Lock the brush size to zoom in without shrinking your brush.
- Hold **Space** and drag to pan. Press **M** for the discovery map. Choose an island or select a numbered pin to visit player art at its original layer. **0** takes you home.
- **B** draws, **E** erases at the current layer, and **I** samples a color. **G** toggles the grid.
- **Active** ranks areas by the number of pixels painted in the last 15 minutes. **Popular** ranks them by distinct artists, then pixel count. **Recent** shows the newest paint. Each list shows up to six 32 × 32 areas per map, with separate previews for different layers. Only paint still on the map counts.
- Press **K** or tap the bookmark icon to save, rename or remove a spot. You can save up to 100 exact views. Artist bookmarks sync across devices. Guest bookmarks stay in the current browser and are separate from your artist account.
- **Share** copies a link to the center of your view at the same zoom level.

## Community

- Press **C** for the weekly challenge. Visit the yellow square and paint on layer 2. The group goal is 256 distinct pixels. Only pixels that are still there count. A new theme and location arrive every Monday at 00:00 UTC.
- Open **Artists** to look up a display name, or select a contributor from the weekly standings or timeline. Profiles show current artwork, the deepest occupied layer and recorded edit counts. Open your own gallery from your account.
- Press **T** to watch the latest 120 edits to the 32 × 32 tile at the center of the screen on your current zoom layer. Scrub to a specific edit to report it. Sign-in is required to send a report. Paint that predates history appears in the starting frame.
- Admins can press **A** to view stats, review reports, roll back edits, restrict accounts and protect areas. See [admin setup](HOSTING.md#administration).

## How it works

The map starts as a 4,096 × 4,096 grid. Each layer splits every cell into four. The browser draws the [islands](apps/web/src/hubs.ts) first, then paints the occupied cells from coarsest to finest. The [camera](apps/web/src/geometry.ts) uses integer coordinates so two adjacent pixels stay distinct even at layer 1,000.

Each artist gets 100 credits and earns one back every 30 seconds. The [price of a pixel](packages/shared/src/paint.ts) is its area, or 1/4 of its parent's price. The server [saves the stroke and charges the artist](apps/server/src/board.ts) in one SQLite transaction. Unchanged pixels are free.

One Node process serves the map. Browsers subscribe to nearby chunks over Server-Sent Events. When a tab reconnects, it gets a fresh snapshot of that area.

## Self-hosting

See [Hosting Deeper](HOSTING.md) for Docker, Google and Discord sign-in, paint limits, and backups. Each installation has its own map.

## Tests

```sh
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
```

The [browser tests](e2e.mjs) use a separate in-memory map. They cover shared drawing, undo, paint limits, touch gestures, and links to neighboring pixels at layer 1,000.

## License

[MIT](LICENSE)
