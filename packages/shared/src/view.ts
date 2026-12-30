import { MAX_DEPTH } from './paint.js';

export const LIMIT = 2048;

export type World = { x: bigint; y: bigint };
export type View = World & { zoom: number };
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
export const MAX_ZOOM = 2 ** MAX_DEPTH;
export const depth = (zoom: number) => clamp(Math.floor(Math.log2(zoom) + 1e-8), 0, MAX_DEPTH);

// Keep ten bits of panning precision inside the smallest cell. Only convert
// differences to screen numbers, after subtracting the camera position.
export const VIEW_BITS = MAX_DEPTH + 10;
const scale = 2 ** VIEW_BITS;
export const fixed = (n: number) => BigInt(Math.round(n * scale));
export const relative = (n: bigint) => Number(n) / scale;
const edge = fixed(LIMIT);
export const bound = (n: bigint) => (n < -edge ? -edge : n > edge ? edge : n);
export const cellWidth = (z: number) => 1n << BigInt(VIEW_BITS - z);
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

export type Bookmark = { name: string; view: string };
export const MAX_BOOKMARKS = 100;
export function validView(view: unknown): view is string {
  return (
    typeof view === 'string' &&
    view.length <= 800 &&
    viewParams(readView(new URLSearchParams(view))).toString() === view
  );
}

export type Area = {
  center: { x: string; y: string; z: number };
  artists: number;
  active: number;
  updated: number | null;
  preview: [number, string][];
};
export type Discovery = Record<'active' | 'popular' | 'recent', Area[]>;
