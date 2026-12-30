import { CHUNK, LIMIT, MAX_DEPTH, coordinate, type Cell, type Point, type Region } from '@deeper/shared';

export type World = { x: bigint; y: bigint };
export type View = World & { zoom: number };
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
export const MAX_ZOOM = 2 ** MAX_DEPTH;
export const depth = (zoom: number) => clamp(Math.floor(Math.log2(zoom) + 1e-8), 0, MAX_DEPTH);

// Keep ten bits of panning precision inside the smallest cell. Only convert
// differences to screen numbers, after subtracting the camera position.
const bits = MAX_DEPTH + 10;
const scale = 2 ** bits;
export const fixed = (n: number) => BigInt(Math.round(n * scale));
export const relative = (n: bigint) => Number(n) / scale;
const edge = fixed(LIMIT);
export const bound = (n: bigint) => (n < -edge ? -edge : n > edge ? edge : n);
export const cellWidth = (z: number) => 1n << BigInt(bits - z);
export function worldCell(p: World, z: number): Cell {
  const shift = BigInt(bits - z);
  return { x: coordinate(p.x >> shift), y: coordinate(p.y >> shift), z };
}
export function corner(cell: Cell): World {
  const shift = BigInt(bits - cell.z);
  return { x: BigInt(cell.x) << shift, y: BigInt(cell.y) << shift };
}

export function readView(params: URLSearchParams): View {
  const num = (key: string) => Number(params.get(key)) || 0;
  function axis(key: string) {
    const exact = params.get('f' + key);
    if (exact && /^-?\d{1,308}$/.test(exact)) return bound(BigInt(exact));
    return fixed(clamp(num(key), -LIMIT, LIMIT));
  }
  return {
    x: axis('x'),
    y: axis('y'),
    zoom: clamp(num('zoom') || 2 ** clamp(num('depth'), 0, MAX_DEPTH), 0.5, MAX_ZOOM),
  };
}
export function viewParams(view: View) {
  const params = new URLSearchParams();
  for (const key of ['x', 'y'] as const) {
    const approx = relative(view[key]);
    params.set(key, String(approx));
    if (fixed(approx) !== view[key]) params.set('f' + key, String(view[key]));
  }
  params.set('zoom', String(view.zoom));
  return params;
}
export function viewport(view: View, w: number, h: number): Region {
  const chunk = (n: bigint) =>
    clamp(Math.floor(Number(n >> BigInt(bits)) / CHUNK), -LIMIT / CHUNK, LIMIT / CHUNK - 1);
  return {
    left: chunk(view.x - fixed(w / 2)),
    top: chunk(view.y - fixed(h / 2)),
    right: chunk(view.x + fixed(w / 2)),
    bottom: chunk(view.y + fixed(h / 2)),
  };
}

// A pointer stroke only spans the viewport. Its origin may be hundreds of digits.
export function* line(a: Cell, b: Cell) {
  const x = BigInt(a.x),
    y = BigInt(a.y);
  const dx = Number(BigInt(b.x) - x),
    dy = Number(BigInt(b.y) - y);
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  for (let i = 0; i <= steps; i++) {
    const t = steps ? i / steps : 0;
    yield {
      x: coordinate(x + BigInt(Math.round(dx * t))),
      y: coordinate(y + BigInt(Math.round(dy * t))),
      z: a.z,
    };
  }
}
