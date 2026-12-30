import type { DatabaseSync } from 'node:sqlite';
import {
  actions,
  areaCell,
  areaKey,
  chunkOf,
  slotOf,
  MAX_DEPTH,
  LIMIT,
  type Edit,
  type Ink,
  type Coordinate,
  type Picture,
  type Timeline,
  type ArtistInfo,
  type Challenge,
  type Dashboard,
  type Revision,
  type AdminAction,
} from '@deeper/shared';

export class CommunityError extends Error {}
export const dbCoord = (n: Coordinate) => (typeof n === 'number' ? n : '@' + n);
export const wireCoord = (n: Coordinate) => (typeof n === 'number' ? n : n.slice(1));
export function validArea(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{1,4}\/-?\d{1,306}\/-?\d{1,306}$/.test(value)) return false;
  const { x, y, z } = areaCell(value);
  if (z > MAX_DEPTH || areaKey(x, y, z) !== value) return false;
  const edge = BigInt(LIMIT) << BigInt(z);
  return [x, y].every((n) => BigInt(n) >= -edge && BigInt(n) <= edge);
}

const day = 86400000;
const themes = [
  'Build a coral reef',
  'Grow a moon garden',
  'Light up a city skyline',
  'Draw a fleet of sky ships',
];
export function weekly(now: number) {
  const week = Math.floor((now + 3 * day) / (7 * day));
  const start = (week * 7 - 3) * day;
  // A fresh tile each week, away from the starter islands.
  const index = ((week % 1024) + 1024) % 1024;
  return {
    start,
    ends: start + 7 * day,
    title: themes[index % themes.length]!,
    goal: 256,
    area: '2/' + ((index % 32) - 16) + '/' + (Math.floor(index / 32) + 32),
  };
}

type Prior = { color: Ink; painter: string | null; paintedAt: number | null };
type Change = { edit: Edit; prior: Prior; owner: string | null; time: number | null };
const revisionSQL =
  'SELECT r.id,r.area,r.at,r.count,r.rollback, (SELECT id FROM revisions WHERE rollback=r.id) AS reversedBy,a.name FROM revisions r JOIN artists a ON a.id=r.artist ';
export function openCommunity(db: DatabaseSync, clock: () => number, admins: readonly string[]) {
  db.exec(`
    CREATE INDEX IF NOT EXISTS by_painter ON pixels(painter,area);
    CREATE TABLE IF NOT EXISTS revisions(id INTEGER PRIMARY KEY, area TEXT NOT NULL, artist TEXT NOT NULL,
      at INTEGER NOT NULL, count INTEGER NOT NULL, rollback INTEGER UNIQUE);
    CREATE INDEX IF NOT EXISTS area_history ON revisions(area,id);
    CREATE INDEX IF NOT EXISTS artist_history ON revisions(artist,at);
    CREATE INDEX IF NOT EXISTS by_time ON revisions(at);
    CREATE TABLE IF NOT EXISTS changes(revision INTEGER,slot INTEGER, prior TEXT, color TEXT, owner TEXT, paintedAt INTEGER,
      PRIMARY KEY(revision,slot)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS heads(area TEXT,slot INTEGER,revision INTEGER,PRIMARY KEY(area,slot)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY,artist TEXT,at INTEGER,area TEXT,revision INTEGER,reason TEXT,resolved INTEGER);
    CREATE TABLE IF NOT EXISTS restrictions(artist TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS locks(area TEXT PRIMARY KEY,reason TEXT);
    CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,artist TEXT,at INTEGER,action TEXT,target TEXT,reason TEXT);
  `);
  const select = db.prepare('SELECT color,painter,paintedAt FROM pixels WHERE z=? AND x=? AND y=?');
  const paint = db.prepare(
    'INSERT OR REPLACE INTO pixels(x,y,z,cx,cy,color,area,painter,paintedAt) VALUES(?,?,?,?,?,?,?,?,?)',
  );
  const clear = db.prepare('DELETE FROM pixels WHERE z=? AND x=? AND y=?');
  const revision = db.prepare('INSERT INTO revisions(area,artist,at,count,rollback) VALUES(?,?,?,?,?)');
  const change = db.prepare('INSERT INTO changes VALUES(?,?,?,?,?,?)');
  const head = db.prepare('INSERT OR REPLACE INTO heads VALUES(?,?,?)');
  const locks = db.prepare('SELECT area FROM locks');
  const banned = db.prepare('SELECT 1 FROM restrictions WHERE artist=?');
  const restricted = (id: string) => !admins.includes(id) && !!banned.get(id);
  const prior = ({ x, y, z }: Edit): Prior =>
    (select.get(z, dbCoord(x), dbCoord(y)) as Prior | undefined) ?? {
      color: null,
      painter: null,
      paintedAt: null,
    };
  // Called inside the same transaction as the paint charge or moderation audit entry.
  function write(id: string, now: number, changes: Change[], rollback: number | null = null) {
    const groups = new Map<string, Change[]>();
    for (const entry of changes) {
      const { x, y, z } = entry.edit;
      const area = areaKey(x, y, z);
      if (!groups.has(area)) groups.set(area, []);
      groups.get(area)!.push(entry);
    }
    for (const [area, rows] of groups) {
      const seq = revision.run(area, id, now, rows.length, rollback).lastInsertRowid;
      for (const {
        edit: { x, y, z, color },
        prior,
        owner,
        time,
      } of rows) {
        const slot = slotOf(x, y);
        change.run(seq, slot, prior.color, color, prior.painter, prior.paintedAt);
        head.run(area, slot, seq);
        if (color === null) clear.run(z, dbCoord(x), dbCoord(y));
        else
          paint.run(dbCoord(x), dbCoord(y), z, chunkOf(x, z), chunkOf(y, z), color, area, owner, time);
      }
    }
  }
  function guard(id: string, edits: Edit[]) {
    if (admins.includes(id)) return;
    if (restricted(id)) throw new CommunityError('This account is restricted from drawing.');
    for (const row of locks.all()) {
      const zone = areaCell(String(row.area));
      for (const { x, y, z } of edits) {
        if (z < zone.z) continue;
        const dx = (BigInt(x) >> BigInt(z - zone.z)) - BigInt(zone.x);
        const dy = (BigInt(y) >> BigInt(z - zone.z)) - BigInt(zone.y);
        if (dx >= -16n && dx < 16n && dy >= -16n && dy < 16n)
          throw new CommunityError('This area is protected. Your stroke was not saved.');
      }
    }
  }
  const image = db.prepare('SELECT x,y,color,painter,paintedAt FROM pixels WHERE area=?');
  function picture(area: string, artist?: string, since?: number): Picture {
    return image
      .all(area)
      .filter(
        (c) =>
          (!artist || c.painter === artist) && (since === undefined || Number(c.paintedAt) >= since),
      )
      .map((c) => [
        slotOf(wireCoord(c.x as Coordinate), wireCoord(c.y as Coordinate)),
        String(c.color),
      ]);
  }
  const frames = db.prepare('SELECT slot,prior,color FROM changes WHERE revision=?');
  function timeline(area: string, admin = false): Timeline {
    // Replaying older frames could reveal artwork that moderation removed.
    const cutoff = admin
      ? 0
      : Number(
          db
            .prepare('SELECT max(id) last FROM revisions WHERE area=? AND rollback IS NOT NULL')
            .get(area)!.last,
        );
    const rows = db
      .prepare(revisionSQL + 'WHERE r.area=? AND r.id>? ORDER BY r.id DESC LIMIT 120')
      .all(area, cutoff) as Revision[];
    return {
      picture: picture(area),
      revisions: rows
        .reverse()
        .map((r) => ({
          ...r,
          changes: frames
            .all(r.id)
            .map((c) => [Number(c.slot), c.prior as Ink, c.color as Ink] as [number, Ink, Ink]),
        })),
    };
  }
  function profile(name: string): ArtistInfo | null {
    const user = db.prepare('SELECT id,name FROM artists WHERE name=?').get(name);
    if (!user) return null;
    const id = String(user.id);
    const stats = db
      .prepare('SELECT count(*) pixels,max(z) deepest FROM pixels WHERE painter=?')
      .get(id)!;
    const edits = db
      .prepare('SELECT sum(count) edits FROM revisions WHERE artist=? AND rollback IS NULL')
      .get(id)!;
    const works = db
      .prepare(
        'SELECT area FROM pixels WHERE painter=? GROUP BY area ORDER BY count(*) DESC,max(paintedAt) DESC LIMIT 6',
      )
      .all(id);
    return {
      name: String(user.name),
      pixels: Number(stats.pixels),
      deepest: Number(stats.deepest),
      edits: Number(edits.edits),
      works: works.map((row) => ({ area: String(row.area), picture: picture(String(row.area), id) })),
    };
  }
  function challenge(id: string | null): Challenge {
    const { start, ...info } = weekly(clock());
    const rows = db
      .prepare(
        `SELECT a.name,a.id,count(*) pixels FROM pixels p JOIN artists a ON p.painter=a.id
      WHERE p.area=? AND p.paintedAt>=? GROUP BY a.id ORDER BY pixels DESC,a.name`,
      )
      .all(info.area, start);
    return {
      ...info,
      picture: picture(info.area, undefined, start),
      contributors: rows.length,
      mine: Number(rows.find((row) => row.id === id)?.pixels ?? 0),
      leaders: rows.slice(0, 8).map((r) => ({ name: String(r.name), pixels: Number(r.pixels) })),
    };
  }
  function report(id: string, area: string, reason: string, revision: number | null) {
    if (restricted(id)) throw new CommunityError('This account is restricted.');
    if (
      revision !== null &&
      !db.prepare('SELECT 1 FROM revisions WHERE id=? AND area=?').get(revision, area)
    )
      throw new CommunityError('Unknown edit.');
    if (
      db.prepare('SELECT 1 FROM reports WHERE artist=? AND area=? AND resolved IS NULL').get(id, area)
    )
      throw new CommunityError('You already have an open report for this area.');
    db.prepare('INSERT INTO reports(artist,at,area,revision,reason) VALUES(?,?,?,?,?)').run(
      id,
      clock(),
      area,
      revision,
      reason,
    );
  }
  function dashboard(online: number, search: string, offset: number, area?: string): Dashboard {
    const now = clock(),
      today = Math.floor(now / day) * day;
    const totals = db
      .prepare(
        `SELECT (SELECT count(*) FROM pixels) pixels,(SELECT count(*) FROM artists) artists,
      (SELECT count(*) FROM reports WHERE resolved IS NULL) open,
      count(DISTINCT artist) active,coalesce(sum(count),0) changes FROM revisions WHERE at>=? AND rollback IS NULL`,
      )
      .get(now - day)!;
    const series = db.prepare(
      'SELECT sum(count) edits FROM revisions WHERE at>=? AND at<? AND rollback IS NULL',
    );
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = today - (6 - i) * day;
      return {
        day: new Date(date).toISOString().slice(0, 10),
        edits: Number(series.get(date, date + day)!.edits),
      };
    });
    const players = db
      .prepare(
        `SELECT a.id,a.name,(SELECT count(*) FROM pixels WHERE painter=a.id) pixels,
      coalesce((SELECT sum(count) FROM revisions WHERE artist=a.id AND rollback IS NULL),0) edits,
      EXISTS(SELECT 1 FROM restrictions WHERE artist=a.id) restricted FROM artists a
      WHERE instr(lower(a.name),lower(?)) ORDER BY restricted DESC,a.name LIMIT 51 OFFSET ?`,
      )
      .all(search, offset)
      .map((row) => ({ ...row, admin: admins.includes(String(row.id)) }));
    const reports = db
      .prepare(
        `SELECT r.id,r.area,r.at,r.reason,r.revision,r.resolved,a.name FROM reports r JOIN artists a ON a.id=r.artist
      ORDER BY r.resolved IS NOT NULL,r.id DESC LIMIT 51 OFFSET ?`,
      )
      .all(offset);
    const revisions = area
      ? db
          .prepare(revisionSQL + 'WHERE r.area=? ORDER BY r.id DESC LIMIT 51 OFFSET ?')
          .all(area, offset)
      : db.prepare(revisionSQL + 'ORDER BY r.id DESC LIMIT 51 OFFSET ?').all(offset);
    const locks = db
      .prepare('SELECT area,reason FROM locks ORDER BY rowid DESC LIMIT 51 OFFSET ?')
      .all(offset);
    const audit = db
      .prepare(
        'SELECT a.name,l.at,l.action,l.target,l.reason FROM audit l JOIN artists a ON a.id=l.artist ORDER BY l.id DESC LIMIT 51 OFFSET ?',
      )
      .all(offset);
    return {
      online,
      ...totals,
      days,
      players,
      reports,
      revisions,
      locks,
      audit,
    } as unknown as Dashboard;
  }

  function rollback(id: string, seq: number, now: number) {
    const row = db.prepare('SELECT area FROM revisions WHERE id=? AND rollback IS NULL').get(seq);
    if (!row || db.prepare('SELECT 1 FROM revisions WHERE rollback=?').get(seq))
      throw new CommunityError('This edit cannot be rolled back.');
    const area = String(row.area);
    // Compare revision IDs, not colors. Another artist can repaint the same color later.
    const cells = db
      .prepare(
        `SELECT c.* FROM changes c JOIN heads h ON h.revision=c.revision AND h.slot=c.slot
      WHERE c.revision=? AND h.area=?`,
      )
      .all(seq, area);
    if (!cells.length) throw new CommunityError('All affected pixels have newer edits.');
    const changes = cells.map((c) => {
      const edit = { ...areaCell(area, Number(c.slot)), color: c.prior as Ink };
      return {
        edit,
        prior: prior(edit),
        owner: c.owner as string | null,
        time: c.paintedAt as number | null,
      };
    });
    write(id, now, changes, seq);
    return changes.map((c) => c.edit);
  }
  function moderate(id: string, action: AdminAction, target: string, reason: string) {
    if (!admins.includes(id) || !actions.includes(action))
      throw new CommunityError('Unauthorized action.');
    const now = clock();
    let edits: Edit[] = [];
    let label = target;
    db.exec('BEGIN IMMEDIATE');
    try {
      if (action === 'lock' || action === 'unlock') {
        if (!validArea(target)) throw new CommunityError('Invalid area.');
        const result =
          action === 'lock'
            ? db.prepare('INSERT OR IGNORE INTO locks VALUES(?,?)').run(target, reason)
            : db.prepare('DELETE FROM locks WHERE area=?').run(target);
        if (!result.changes) throw new CommunityError('Protection has already changed.');
      } else if (action === 'restrict' || action === 'restore') {
        const user = db.prepare('SELECT name FROM artists WHERE id=?').get(target);
        if (!user || admins.includes(target))
          throw new CommunityError('This artist cannot be restricted.');
        label = String(user.name);
        const result =
          action === 'restrict'
            ? db.prepare('INSERT OR IGNORE INTO restrictions VALUES(?)').run(target)
            : db.prepare('DELETE FROM restrictions WHERE artist=?').run(target);
        if (!result.changes) throw new CommunityError('Artist status already changed.');
      } else {
        const seq = Number(target);
        if (!Number.isSafeInteger(seq) || seq < 1) throw new CommunityError('Invalid selection.');
        if (action === 'rollback') edits = rollback(id, seq, now);
        else {
          const result =
            action === 'resolve'
              ? db
                  .prepare('UPDATE reports SET resolved=? WHERE id=? AND resolved IS NULL')
                  .run(now, seq)
              : db
                  .prepare('UPDATE reports SET resolved=NULL WHERE id=? AND resolved IS NOT NULL')
                  .run(seq);
          if (!result.changes) throw new CommunityError('Report status already changed.');
        }
      }
      db.prepare('INSERT INTO audit(artist,at,action,target,reason) VALUES(?,?,?,?,?)').run(
        id,
        now,
        action,
        label,
        reason,
      );
      db.exec('COMMIT');
      return edits;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  return { prior, guard, write, restricted, timeline, profile, challenge, report, dashboard, moderate };
}
