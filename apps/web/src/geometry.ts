import {
  CHUNK,
  LIMIT,
  coordinate,
  clamp,
  fixed,
  VIEW_BITS,
  type Cell,
  type Point,
  type Region,
  type View,
  type World,
} from '@deeper/shared';
export {
  bound,
  cellWidth,
  clamp,
  depth,
  fixed,
  MAX_ZOOM,
  readView,
  relative,
  viewParams,
  type View,
  type World,
} from '@deeper/shared';

export function worldCell(p: World, z: number): Cell {
  const shift = BigInt(VIEW_BITS - z);
  return { x: coordinate(p.x >> shift), y: coordinate(p.y >> shift), z };
}
export function corner(cell: Cell): World {
  const shift = BigInt(VIEW_BITS - cell.z);
  return { x: BigInt(cell.x) << shift, y: BigInt(cell.y) << shift };
}

export function viewport(view: View, w: number, h: number): Region {
  const chunk = (n: bigint) =>
    clamp(Math.floor(Number(n >> BigInt(VIEW_BITS)) / CHUNK), -LIMIT / CHUNK, LIMIT / CHUNK - 1);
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
