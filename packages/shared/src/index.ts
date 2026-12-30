import { MAX_DEPTH, type Credits } from './paint.js';
import { LIMIT } from './view.js';
export * from './paint.js';
export * from './view.js';
export * from './community.js';
export const CHUNK = 64;
export const MAX_BATCH = 512;
export type Point = { x: number; y: number };
export type Coordinate = number | string;
export type Cell = { x: Coordinate; y: Coordinate; z: number };
export function coordinate(n: bigint): Coordinate {
  const value = Number(n);
  return Number.isSafeInteger(value) ? value : n.toString();
}
function validCoordinate(n: Coordinate, limit: bigint) {
  if (typeof n === 'number') return Number.isSafeInteger(n) && n >= -limit && n < limit;
  if (typeof n !== 'string' || n.length > 306 || !/^-?[1-9]\d*$/.test(n)) return false;
  const value = BigInt(n);
  return coordinate(value) === n && value >= -limit && value < limit;
}
export function validCell({ x, y, z }: Cell) {
  if (!Number.isInteger(z) || z < 0 || z > MAX_DEPTH) return false;
  const limit = BigInt(LIMIT) << BigInt(z);
  return validCoordinate(x, limit) && validCoordinate(y, limit);
}
export type Ink = string | null;
export type Edit = Cell & { color: Ink; expected?: Ink };
export type Paint = { capacity: number; refillMs: number; remaining: Credits; nextInMs: number };
export type Artist = { id: string; name: string; paint: Paint; admin?: boolean; restricted?: boolean };
export const providers = ['google', 'discord'] as const;
export type Provider = (typeof providers)[number];
export type Account = { providers: Provider[]; local: boolean; artist: Artist | null };
export type Result = { pixels: Edit[]; reverse: Edit[]; paint: Paint };
export const validName = (name: unknown): name is string =>
  typeof name === 'string' && /^[a-zA-Z0-9_-]{1,18}$/.test(name);

export type Region = { left: number; top: number; right: number; bottom: number };
export type Cursor = Cell & { name: string; token: string; color: string };

export function cellAt({ x, y }: Point, z: number): Cell {
  const scale = 2 ** z;
  return {
    x: coordinate(BigInt(Math.floor(x * scale))),
    y: coordinate(BigInt(Math.floor(y * scale))),
    z,
  };
}
export function chunkOf(n: Coordinate, z: number) {
  if (typeof n === 'string') return Math.floor(Number(BigInt(n) >> BigInt(z)) / CHUNK);
  return Math.floor(n / (CHUNK * 2 ** z));
}
export function contains(r: Region, { x, y, z }: Cell) {
  const a = chunkOf(x, z),
    b = chunkOf(y, z);
  return a >= r.left && a <= r.right && b >= r.top && b <= r.bottom;
}
export function key({ x, y, z }: Cell) {
  return z + '/' + x + '/' + y;
}
export function validColor(color: unknown): color is string {
  return typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
}
export function validEdit(value: unknown): value is Edit {
  if (!value || typeof value !== 'object') return false;
  const { x, y, z, color, expected } = value as Edit;
  return (
    validCell({ x, y, z }) &&
    (color === null || validColor(color)) &&
    (expected === undefined || expected === null || validColor(expected))
  );
}
