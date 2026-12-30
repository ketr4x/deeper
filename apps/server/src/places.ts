import type { DatabaseSync } from 'node:sqlite';
import {
  MAX_BOOKMARKS,
  type Area,
  type Bookmark,
  type Coordinate,
  type Discovery,
} from '@deeper/shared';

// Center a 32 × 32 tile on the origin so the well isn't split across four previews.
// Coordinates stay integral even when two drawings are a layer-1000 pixel apart.
const tile = (n: Coordinate) => (BigInt(n) + 16n) >> 5n;
export const areaKey = (x: Coordinate, y: Coordinate, z: number) =>
  z + '/' + tile(x) + '/' + tile(y);
const coordinate = (n: Coordinate) => (typeof n === 'string' ? n.slice(1) : n);

export function openPlaces(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS bookmarks (
      artist TEXT NOT NULL, view TEXT NOT NULL, name TEXT NOT NULL,
      UNIQUE(artist,view)
    );
  `);
  if (!db.prepare("SELECT 1 FROM pragma_table_info('pixels') WHERE name='area'").get()) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`
        ALTER TABLE pixels ADD COLUMN area TEXT;
        ALTER TABLE pixels ADD COLUMN painter TEXT;
        ALTER TABLE pixels ADD COLUMN paintedAt INTEGER;
        CREATE INDEX by_area ON pixels(area);
      `);
      // Old paint belongs in Popular, without inventing timestamps or authors.
      const legacy = db.prepare('SELECT x,y,z FROM pixels WHERE area IS NULL LIMIT 512');
      const assign = db.prepare('UPDATE pixels SET area=? WHERE z=? AND x=? AND y=?');
      for (;;) {
        const rows = legacy.all();
        if (!rows.length) break;
        for (const { x, y, z } of rows as { x: Coordinate; y: Coordinate; z: number }[]) {
          assign.run(areaKey(coordinate(x), coordinate(y), z), z, x, y);
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  const list = db.prepare('SELECT name,view FROM bookmarks WHERE artist=? ORDER BY rowid DESC');
  const save = db.prepare('INSERT OR REPLACE INTO bookmarks(artist,view,name) VALUES(?,?,?)');
  const remove = db.prepare('DELETE FROM bookmarks WHERE artist=? AND view=?');
  const bookmarks = (id: string) => list.all(id) as Bookmark[];

  // Aggregate once, then return only the leaders from each ranking.
  const rankings = db.prepare(`
    WITH stats AS MATERIALIZED (
      SELECT area, count(DISTINCT painter) AS artists, count(*) AS pixels,
        count(*) FILTER (WHERE paintedAt >= ?) AS active, max(paintedAt) AS updated
      FROM pixels GROUP BY area
    )
    SELECT 'active' AS category, * FROM (
      SELECT * FROM stats WHERE active > 0 ORDER BY active DESC, updated DESC, area LIMIT 6
    )
    UNION ALL SELECT 'popular', * FROM (
      SELECT * FROM stats ORDER BY artists DESC, pixels DESC, updated DESC, area LIMIT 6
    )
    UNION ALL SELECT 'recent', * FROM (
      SELECT * FROM stats WHERE updated IS NOT NULL ORDER BY updated DESC, area LIMIT 6
    )
  `);
  const cells = db.prepare('SELECT x,y,z,color FROM pixels WHERE area=?');
  function preview(row: Record<string, unknown>): Area {
    const center = { x: '', y: '', z: 0 };
    const preview: Area['preview'] = [];
    let best = Infinity;
    for (const cell of cells.all(String(row.area))) {
      const x = BigInt(coordinate(cell.x as Coordinate));
      const y = BigInt(coordinate(cell.y as Coordinate));
      const dx = Number((x + 16n) & 31n),
        dy = Number((y + 16n) & 31n);
      preview.push([dy * 32 + dx, String(cell.color)]);
      const distance = (dx - 16) ** 2 + (dy - 16) ** 2;
      if (distance < best) {
        best = distance;
        center.x = String(x);
        center.y = String(y);
        center.z = Number(cell.z);
      }
    }
    return {
      center,
      preview,
      artists: Number(row.artists),
      active: Number(row.active),
      updated: row.updated === null ? null : Number(row.updated),
    };
  }
  return {
    bookmarks,
    changeBookmark(id: string, view: string, name: string | null) {
      if (name === null) remove.run(id, view);
      else {
        const saved = bookmarks(id);
        if (saved.length >= MAX_BOOKMARKS && !saved.some((item) => item.view === view)) return null;
        save.run(id, view, name);
      }
      return bookmarks(id);
    },
    discover(now: number): Discovery {
      const since = now - 15 * 60_000;
      const cache = new Map<string, Area>();
      const result: Discovery = { active: [], popular: [], recent: [] };
      for (const row of rankings.all(since)) {
        const key = String(row.area);
        if (!cache.has(key)) cache.set(key, preview(row));
        result[row.category as keyof Discovery].push(cache.get(key)!);
      }
      return result;
    },
  };
}
