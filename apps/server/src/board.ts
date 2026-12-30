import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { areaKey, openPlaces } from './places.js';
import {
  chunkOf,
  creditUnits,
  credits,
  refillTicks,
  type Credits,
  type Coordinate,
  strokeUnits,
  UNITS_PER_CREDIT,
  type Artist,
  type Paint,
  type Edit,
  type Region,
  type Result,
} from '@deeper/shared';

export class OutOfPaint extends Error {
  constructor(
    readonly paint: Paint,
    readonly cost: Credits,
  ) {
    super('Not enough paint');
  }
}

// INTEGER affinity would round long decimal coordinates to REAL. A text
// prefix keeps deep keys exact, without rewriting existing integer rows.
const dbCoord = (n: Coordinate) => (typeof n === 'number' ? n : '@' + n);
const wireCoord = (n: Coordinate) => (typeof n === 'number' ? n : n.slice(1));

export function openBoard(file: string, capacity = 100, refillMs = 30000, clock = Date.now) {
  if (
    !Number.isSafeInteger(capacity) ||
    capacity < 1 ||
    capacity > 10000 ||
    !Number.isSafeInteger(refillMs) ||
    refillMs < 1000 ||
    refillMs > 86400000
  )
    throw new Error(
      'Invalid paint settings. Use 1–10000 credits and a refill interval of 1–86400 seconds.',
    );
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS pixels (
      x INTEGER NOT NULL, y INTEGER NOT NULL, z INTEGER NOT NULL,
      cx INTEGER NOT NULL, cy INTEGER NOT NULL, color TEXT NOT NULL,
      PRIMARY KEY(z,x,y)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS by_chunk ON pixels(cx,cy);
    CREATE TABLE IF NOT EXISTS artists (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      fullAt INTEGER NOT NULL DEFAULT 0
    );
  `);
  const columns = db
    .prepare('PRAGMA table_info(artists)')
    .all()
    .map((row) => row.name);
  if (!columns.includes('fractionExact')) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec("ALTER TABLE artists ADD COLUMN fractionExact TEXT NOT NULL DEFAULT '0'");
      if (columns.includes('fraction'))
        db.exec("UPDATE artists SET fractionExact=printf('0.%02d',fraction)");
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const places = openPlaces(db);
  const select = db.prepare('SELECT color FROM pixels WHERE z=? AND x=? AND y=?');
  const paint = db.prepare(
    'INSERT OR REPLACE INTO pixels(x,y,z,cx,cy,color,area,painter,paintedAt) VALUES(?,?,?,?,?,?,?,?,?)',
  );
  const clear = db.prepare('DELETE FROM pixels WHERE z=? AND x=? AND y=?');
  const read = db.prepare(
    'SELECT x,y,z,color FROM pixels WHERE cx BETWEEN ? AND ? AND cy BETWEEN ? AND ?',
  );
  const lookup = db.prepare('SELECT name,fullAt,fractionExact FROM artists WHERE id=?');
  const create = db.prepare('INSERT OR IGNORE INTO artists (id,name) VALUES (?,?)');
  const spend = db.prepare('UPDATE artists SET fullAt=?,fractionExact=? WHERE id=?');
  const update = db.prepare('UPDATE OR IGNORE artists SET name=? WHERE id=?');

  // fullAt tracks whole refill ticks. The fraction is spendable until the last tick fills the bucket.
  function availableUnits(debtMs: number, fraction: bigint) {
    return creditUnits(capacity - Math.ceil(debtMs / refillMs)) + fraction;
  }
  function balance(debtMs: number, fraction: bigint): Paint {
    const missing = Math.ceil(debtMs / refillMs);
    return {
      capacity,
      refillMs,
      remaining: credits(availableUnits(debtMs, fraction)),
      nextInMs: missing ? debtMs - (missing - 1) * refillMs : 0,
    };
  }
  function profile(id: string) {
    let row = lookup.get(id);
    while (!row) {
      create.run(id, 'Artist_' + randomBytes(5).toString('hex'));
      row = lookup.get(id);
    }
    const now = clock();
    const debt = Math.max(0, Math.min(capacity * refillMs, Number(row.fullAt) - now));
    const fraction = debt ? creditUnits(String(row.fractionExact)) : 0n;
    return { name: String(row.name), debt, fraction, now };
  }
  function artist(id: string): Artist {
    const { name, debt, fraction } = profile(id);
    return { id, name, paint: balance(debt, fraction) };
  }
  return {
    close: () => db.close(),
    bookmarks: places.bookmarks,
    changeBookmark: places.changeBookmark,
    discover: () => places.discover(clock()),
    artist,
    rename(id: string, name: string) {
      profile(id);
      return update.run(name, id).changes ? artist(id) : null;
    },
    snapshot(r: Region) {
      return (read.all(r.left, r.right, r.top, r.bottom) as Edit[]).map(({ x, y, z, color }) => ({
        x: wireCoord(x),
        y: wireCoord(y),
        z,
        color,
      }));
    },
    commit(id: string, edits: Edit[]): Result {
      const pixels: Edit[] = [],
        reverse: Edit[] = [];
      db.exec('BEGIN IMMEDIATE');
      try {
        const { debt, fraction, now } = profile(id);
        for (const { x, y, z, color, expected } of edits) {
          const prior = (select.get(z, dbCoord(x), dbCoord(y))?.color ?? null) as string | null;
          if (prior === color || (expected !== undefined && prior !== expected)) continue;
          pixels.push({ x, y, z, color });
          reverse.push({ x, y, z, color: prior, expected: color });
        }
        const cost = strokeUnits(pixels);
        const left = availableUnits(debt, fraction) - cost;
        if (left < 0n) throw new OutOfPaint(balance(debt, fraction), credits(cost));
        // Spend the fractional balance first, borrowing whole credits only as needed.
        const ticks = refillTicks(cost - fraction);
        const next = debt + ticks * refillMs;
        const remainder = left % UNITS_PER_CREDIT;
        for (const { x, y, z, color } of pixels) {
          if (color === null) clear.run(z, dbCoord(x), dbCoord(y));
          else
            paint.run(
              dbCoord(x),
              dbCoord(y),
              z,
              chunkOf(x, z),
              chunkOf(y, z),
              color,
              areaKey(x, y, z),
              id,
              now,
            );
        }
        if (pixels.length) spend.run(now + next, String(credits(remainder)), id);
        db.exec('COMMIT');
        return { pixels, reverse, paint: balance(next, remainder) };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
