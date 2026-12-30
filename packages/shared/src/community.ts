import { cellWidth, depth, VIEW_BITS, type View } from './view.js';
import { coordinate, type Cell, type Ink } from './index.js';

// Every gallery, replay, and moderation target uses the same layer-specific 32×32 tile.
const tile = (n: number | string) => (BigInt(n) + 16n) >> 5n;
export const areaKey = (x: Cell['x'], y: Cell['y'], z: number) => z + '/' + tile(x) + '/' + tile(y);
export function areaAt(view: View) {
  const z = depth(view.zoom);
  const shift = BigInt(VIEW_BITS - z);
  return areaKey(String(view.x >> shift), String(view.y >> shift), z);
}
export function areaCell(area: string, slot = 528): Cell {
  const [z, x, y] = area.split('/');
  return {
    z: Number(z),
    x: coordinate(BigInt(x!) * 32n + BigInt((slot % 32) - 16)),
    y: coordinate(BigInt(y!) * 32n + BigInt((slot >> 5) - 16)),
  };
}
export function areaView(area: string): View {
  const { x, y, z } = areaCell(area);
  return { x: BigInt(x) * cellWidth(z), y: BigInt(y) * cellWidth(z), zoom: 2 ** z };
}
export const slotOf = (x: Cell['x'], y: Cell['y']) =>
  Number((BigInt(y) + 16n) & 31n) * 32 + Number((BigInt(x) + 16n) & 31n);

export type Picture = [number, string][];
export type Revision = {
  id: number;
  name: string;
  at: number;
  count: number;
  area: string;
  rollback: number | null;
  reversedBy: number | null;
};
export type Timeline = {
  picture: Picture;
  revisions: (Revision & { changes: [number, Ink, Ink][] })[];
};
export type ArtistInfo = {
  name: string;
  pixels: number;
  edits: number;
  deepest: number;
  works: { area: string; picture: Picture }[];
};
export type Challenge = {
  title: string;
  area: string;
  ends: number;
  goal: number;
  picture: Picture;
  leaders: { name: string; pixels: number }[];
  contributors: number;
  mine: number;
};
export type Report = {
  id: number;
  area: string;
  reason: string;
  name: string;
  at: number;
  revision: number | null;
  resolved: number | null;
};
export type Player = {
  id: string;
  name: string;
  pixels: number;
  edits: number;
  restricted: number;
  admin: boolean;
};
export type Audit = { at: number; name: string; action: string; target: string; reason: string };
export type Dashboard = {
  online: number;
  pixels: number;
  artists: number;
  active: number;
  open: number;
  changes: number;
  days: { day: string; edits: number }[];
  reports: Report[];
  players: Player[];
  revisions: Revision[];
  locks: { area: string; reason: string }[];
  audit: Audit[];
};
export const actions = [
  'resolve',
  'reopen',
  'restrict',
  'restore',
  'lock',
  'unlock',
  'rollback',
] as const;
export type AdminAction = (typeof actions)[number];
