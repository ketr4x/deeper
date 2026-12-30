import {
  areaCell,
  creditLabel,
  pixelPrice,
  key,
  MAX_BATCH,
  MAX_DEPTH,
  LIMIT,
  validEdit,
  type Edit,
  type Cell,
  type Point,
} from '@deeper/shared';
import {
  clamp,
  MAX_ZOOM,
  depth,
  line,
  readView,
  viewport,
  bound,
  fixed,
  relative,
  corner,
  worldCell,
  cellWidth,
  viewParams,
  type View,
  type World,
} from './geometry';
import { makeMap, SEA } from './art';
import { Session, type Status } from './session';

export type Tool = 'pencil' | 'eraser' | 'picker' | 'hand';
export type Settings = { tool: Tool; color: string; grid: boolean; locked: number | null };
type Callbacks = {
  signIn: () => void;
  status: (s: Status) => void;
  notice: (msg: string) => void;
  pick: (color: string) => void;
  position: (cell: Cell, zoom: number) => void;
};
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export class Engine {
  readonly session: Session;
  private view = readView(new URLSearchParams(location.search));
  private ctx: CanvasRenderingContext2D;
  private map = makeMap();
  private pointers = new Map<number, Point>();
  private draft = new Map<string, Edit>();
  private prev?: Cell;
  private painter?: string;
  private limited = false;
  private mode?: Tool | 'pinch';
  private hover?: Point;
  private width = 0;
  private height = 0;
  private base = 8;
  private frame = 0;
  private listeners = new AbortController();
  space = false;
  challenge?: string;
  constructor(
    private canvas: HTMLCanvasElement,
    public settings: Settings,
    private cb: Callbacks,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.session = new Session(this.draw, cb.status, cb.notice);
    const options = { signal: this.listeners.signal };
    window.addEventListener('resize', this.resize, options);
    window.addEventListener('blur', this.cancel, options);
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 500 : 1);
        this.zoom(2 ** clamp(-delta * (e.ctrlKey ? 0.014 : 0.004), -1, 1), this.point(e));
      },
      { ...options, passive: false },
    );
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), options);
    canvas.addEventListener('pointerdown', this.down, options);
    canvas.addEventListener('pointermove', this.move, options);
    canvas.addEventListener('pointerup', this.up, options);
    canvas.addEventListener('pointercancel', this.cancel, options);
    canvas.addEventListener(
      'lostpointercapture',
      (e) => {
        if (this.pointers.has(e.pointerId)) this.cancel();
      },
      options,
    );
    canvas.addEventListener(
      'pointerleave',
      () => {
        this.hover = undefined;
        this.draw();
      },
      options,
    );
    this.resize();
  }
  dispose() {
    this.listeners.abort();
    this.session.dispose();
    cancelAnimationFrame(this.frame);
  }
  private resize = () => {
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    const dpr = Math.min(devicePixelRatio, 3);
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.base = Math.max(
      4,
      Math.min(this.width / 174, this.height / 111),
      Math.max(this.width, this.height) / 720,
    );
    this.refresh();
  };
  private get scale() {
    return this.base * this.view.zoom;
  }
  private get level() {
    return Math.min(depth(this.view.zoom), this.settings.locked ?? MAX_DEPTH);
  }
  private get center() {
    return { x: this.width / 2, y: this.height / 2 };
  }
  private point(e: MouseEvent) {
    return { x: e.clientX, y: e.clientY };
  }
  private world(p: Point) {
    return {
      x: this.view.x + fixed((p.x - this.width / 2) / this.scale),
      y: this.view.y + fixed((p.y - this.height / 2) / this.scale),
    };
  }
  private screen(p: World) {
    return {
      x: this.width / 2 + relative(p.x - this.view.x) * this.scale,
      y: this.height / 2 + relative(p.y - this.view.y) * this.scale,
    };
  }
  private refresh() {
    this.view.x = bound(this.view.x);
    this.view.y = bound(this.view.y);
    this.session.watch(viewport(this.view, this.width / this.scale, this.height / this.scale));
    this.draw();
  }
  private pan(from: Point, to: Point) {
    this.view.x += fixed((from.x - to.x) / this.scale);
    this.view.y += fixed((from.y - to.y) / this.scale);
    this.refresh();
  }
  zoom(factor: number, anchor = this.center) {
    if (this.prev) return;
    const at = this.world(anchor);
    this.view.zoom = clamp(this.view.zoom * factor, 0.5, MAX_ZOOM);
    const after = this.world(anchor);
    this.view.x += at.x - after.x;
    this.view.y += at.y - after.y;
    this.refresh();
  }
  step(direction: number) {
    const current = Math.log2(this.view.zoom);
    const target = direction > 0 ? Math.floor(current + 1e-8) + 1 : Math.ceil(current - 1e-8) - 1;
    this.zoom(2 ** target / this.view.zoom);
  }
  jump(z: number) {
    this.cancel();
    this.view.zoom = 2 ** clamp(z, 0, MAX_DEPTH);
    this.refresh();
  }
  goTo(view: View) {
    this.cancel();
    this.view = { ...view };
    this.hover = undefined;
    this.refresh();
  }
  currentView() {
    return { ...this.view };
  }
  home() {
    this.goTo({ x: 0n, y: 0n, zoom: 1 });
  }
  previewHub(canvas: HTMLCanvasElement, { x, y }: Point) {
    const { islands } = this.map;
    canvas
      .getContext('2d')!
      .drawImage(
        islands,
        (canvas.width - islands.width) / 2 - x,
        (canvas.height - islands.height) / 2 - y,
      );
  }
  overview(canvas: HTMLCanvasElement, center: Point, scale: number) {
    const ctx = canvas.getContext('2d')!;
    const { islands, sea } = this.map;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = ctx.createPattern(sea, 'repeat') ?? SEA;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      islands,
      canvas.width / 2 - (islands.width / 2 + center.x) * scale,
      canvas.height / 2 - (islands.height / 2 + center.y) * scale,
      islands.width * scale,
      islands.height * scale,
    );
  }
  share() {
    const url = new URL(location.href);
    url.search = viewParams(this.view).toString();
    return url.href;
  }
  private down = (e: PointerEvent) => {
    e.preventDefault();
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.point(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size > 1) {
      this.mode = 'pinch';
      this.draft.clear();
      this.prev = undefined;
      this.hover = undefined;
      this.draw();
      return;
    }
    this.mode =
      this.space || e.button === 1 || e.button === 2
        ? 'hand'
        : e.altKey
          ? 'picker'
          : this.settings.tool;
    if (this.mode === 'hand') {
      this.canvas.style.cursor = 'grabbing';
      return;
    }
    if (this.mode === 'picker') {
      this.hover = undefined;
      this.render(false);
      const ratio = this.canvas.width / this.width;
      const data = this.ctx.getImageData(Math.floor(p.x * ratio), Math.floor(p.y * ratio), 1, 1).data;
      this.cb.pick(
        '#' +
          Array.from(data.slice(0, 3))
            .map((v) => v.toString(16).padStart(2, '0'))
            .join(''),
      );
      this.draw();
      return;
    }
    if (!this.session.artist) {
      this.mode = undefined;
      this.cb.signIn();
      return;
    }
    if (!this.session.affordablePixels(this.level)) {
      this.mode = undefined;
      const price = creditLabel(pixelPrice(this.level));
      this.cb.notice(
        'This pixel costs ' +
          price +
          '. ' +
          (this.level < MAX_DEPTH ? 'Use a smaller pixel or wait for a refill.' : 'Wait for a refill.'),
      );
      return;
    }
    this.painter = this.session.artist.id;
    if (!this.session.ready) {
      this.cb.notice('Waiting for the map to reconnect…');
      this.mode = undefined;
      return;
    }
    this.stroke(p);
  };
  private move = (e: PointerEvent) => {
    const p = this.point(e),
      last = this.pointers.get(e.pointerId);
    if (last && this.pointers.size > 1) {
      const other = Array.from(this.pointers.entries()).find(([id]) => id !== e.pointerId)![1];
      const mid = midpoint(last, other);
      this.zoom(distance(p, other) / Math.max(1, distance(last, other)), mid);
      this.pan(mid, midpoint(p, other));
      this.pointers.set(e.pointerId, p);
      return;
    }
    if (last) {
      this.pointers.set(e.pointerId, p);
      if (this.mode === 'hand' || this.mode === 'pinch') this.pan(last, p);
      else if (this.prev) this.stroke(p);
    }
    if (e.pointerType !== 'touch') this.hover = p;
    if (this.mode !== 'hand' && this.mode !== 'pinch')
      this.session.move({
        ...worldCell(this.world(p), Math.min(MAX_DEPTH, depth(this.view.zoom) + 10)),
        color: this.settings.color,
      });
    this.draw();
  };
  private stroke(p: Point) {
    const here = worldCell(this.world(p), this.prev?.z ?? this.level);
    const color = this.mode === 'eraser' ? null : this.settings.color;
    if (this.painter !== this.session.artist?.id) {
      this.cancel();
      return;
    }
    let left = this.session.affordablePixels(here.z);
    for (const cell of line(this.prev ?? here, here)) {
      const edit = { ...cell, color };
      if (!validEdit(edit)) continue;
      const k = key(cell);
      if (this.draft.has(k) || this.session.matches(k, color)) continue;
      if (this.draft.size >= left) {
        this.limited = true;
        break;
      }
      this.draft.set(k, edit);
      if (this.draft.size >= MAX_BATCH) {
        this.commit();
        left = this.session.affordablePixels(here.z);
      }
    }
    this.prev = here;
    this.draw();
  }
  private commit() {
    this.session.save([...this.draft.values()]);
    this.draft.clear();
  }
  private up = (e: PointerEvent) => {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.pointers.size) return;
    if (this.prev) {
      this.stroke(this.point(e));
      if (!this.prev) return;
      if (!validEdit({ ...this.prev, color: null })) this.cb.notice('Outside the map');
      this.commit();
      if (this.limited) this.cb.notice('Stroke stopped at your paint limit.');
    }
    this.cancel();
  };
  private cancel = () => {
    this.limited = false;
    this.painter = undefined;
    this.pointers.clear();
    this.mode = undefined;
    this.prev = undefined;
    this.draft.clear();
    this.canvas.style.cursor = '';
    this.draw();
  };
  draw = () => {
    if (!this.frame)
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.render(true);
      });
  };

  private render(overlay: boolean) {
    const { width: w, height: h, scale: s, ctx: c } = this;
    const z = this.level;
    const cell = worldCell(this.world(this.hover ?? this.center), z);
    this.cb.position(cell, this.view.zoom);
    const topLeft = this.world({ x: 0, y: 0 }),
      bottomRight = this.world({ x: w, y: h });
    const dpr = this.canvas.width / w;
    const snap = (n: number) => Math.round(n * dpr) / dpr;
    // Project each edge separately. Adding a huge projected width to the
    // left edge would lose the last visible pixels of a coarse parent.
    const rectangle = (origin: World, side: bigint, margin = 0) => {
      const a = this.screen(origin);
      const b = this.screen({ x: origin.x + side, y: origin.y + side });
      const x = snap(clamp(a.x, -margin, w + margin)),
        y = snap(clamp(a.y, -margin, h + margin));
      return {
        x,
        y,
        width: snap(clamp(b.x, -margin, w + margin)) - x,
        height: snap(clamp(b.y, -margin, h + margin)) - y,
      };
    };
    c.imageSmoothingEnabled = false;
    c.fillStyle = SEA;
    c.fillRect(0, 0, w, h);
    if (s >= Math.max(w, h)) {
      // At most four starter pixels are visible. Sample them individually so
      // the source crop never collapses to zero at extreme magnification.
      const first = worldCell(topLeft, 0);
      for (let x = Number(first.x); x <= Number(first.x) + 1; x++) {
        for (let y = Number(first.y); y <= Number(first.y) + 1; y++) {
          const rect = rectangle({ x: fixed(x), y: fixed(y) }, cellWidth(0));
          if (!rect.width || !rect.height) continue;
          const central = x >= -336 && x < 336 && y >= -216 && y < 216;
          c.drawImage(
            central ? this.map.islands : this.map.sea,
            central ? x + 336 : (((x + 112) % 224) + 224) % 224,
            central ? y + 216 : (((y + 72) % 144) + 144) % 144,
            1,
            1,
            rect.x,
            rect.y,
            rect.width,
            rect.height,
          );
        }
      }
    } else {
      const start = { x: relative(topLeft.x), y: relative(topLeft.y) },
        end = { x: relative(bottomRight.x), y: relative(bottomRight.y) };
      for (let i = Math.floor((start.x + 112) / 224); i <= Math.floor((end.x + 112) / 224); i++) {
        for (let j = Math.floor((start.y + 72) / 144); j <= Math.floor((end.y + 72) / 144); j++) {
          const x = i * 224 - 112,
            y = j * 144 - 72;
          const x1 = Math.max(x, start.x),
            y1 = Math.max(y, start.y);
          const x2 = Math.min(x + 224, end.x),
            y2 = Math.min(y + 144, end.y);
          const p = this.screen({ x: fixed(x1), y: fixed(y1) });
          const central = Math.abs(i) <= 1 && Math.abs(j) <= 1;
          c.drawImage(
            central ? this.map.islands : this.map.sea,
            central ? x1 + 336 : x1 - x,
            central ? y1 + 216 : y1 - y,
            x2 - x1,
            y2 - y1,
            p.x,
            p.y,
            (x2 - x1) * s,
            (y2 - y1) * s,
          );
        }
      }
    }
    const layers: { origin: World; side: bigint; color: string }[][] = [];
    for (const pixel of this.session.visible(this.draft)) {
      if (!pixel.color) continue;
      const origin = corner(pixel),
        side = cellWidth(pixel.z);
      if (
        origin.x >= bottomRight.x ||
        origin.y >= bottomRight.y ||
        origin.x + side <= topLeft.x ||
        origin.y + side <= topLeft.y
      )
        continue;
      (layers[pixel.z] ??= []).push({ origin, side, color: pixel.color });
    }
    layers.forEach((layer) => {
      for (const { origin, side, color } of layer) {
        const rect = rectangle(origin, side);
        c.fillStyle = color;
        c.fillRect(rect.x, rect.y, rect.width, rect.height);
      }
    });
    const map = rectangle({ x: fixed(-LIMIT), y: fixed(-LIMIT) }, fixed(2 * LIMIT));
    c.fillStyle = '#b8c2d0';
    c.fillRect(0, 0, map.x, h);
    c.fillRect(0, 0, w, map.y);
    c.fillRect(map.x + map.width, 0, w - map.x - map.width, h);
    c.fillRect(0, map.y + map.height, w, h - map.y - map.height);
    if (!overlay) return;
    const size = s / 2 ** z;
    if (this.settings.grid && size >= 4) {
      const first = corner(worldCell(topLeft, z));
      const origin = this.screen({ x: first.x + cellWidth(z), y: first.y + cellWidth(z) });
      c.beginPath();
      for (let x = origin.x; x < w; x += size) {
        c.moveTo(Math.floor(x) + 0.5, 0);
        c.lineTo(Math.floor(x) + 0.5, h);
      }
      for (let y = origin.y; y < h; y += size) {
        c.moveTo(0, Math.floor(y) + 0.5);
        c.lineTo(w, Math.floor(y) + 0.5);
      }
      c.strokeStyle = 'rgba(20,52,84,' + (size < 7 ? 0.04 : 0.06) + ')';
      c.lineWidth = 1;
      c.stroke();
    }
    if (this.challenge) {
      const start = areaCell(this.challenge, 0);
      const rect = rectangle(corner(start), 32n * cellWidth(start.z), 6);
      if (rect.width > 0 && rect.height > 0) {
        c.strokeStyle = '#192136';
        c.lineWidth = 5;
        c.strokeRect(rect.x, rect.y, rect.width, rect.height);
        c.strokeStyle = '#ffdb39';
        c.lineWidth = 3;
        c.strokeRect(rect.x, rect.y, rect.width, rect.height);
      }
    }
    if (this.hover && !this.space && !this.mode && this.settings.tool !== 'hand') {
      const { x, y, width, height } = rectangle(corner(cell), cellWidth(z), 4);
      if (this.settings.tool === 'pencil') {
        c.fillStyle = this.settings.color + '88';
        c.fillRect(x, y, width, height);
      }
      c.strokeStyle = '#fff';
      c.lineWidth = 3;
      c.strokeRect(x, y, width, height);
      c.strokeStyle = '#16202b';
      c.lineWidth = 1.5;
      c.strokeRect(x, y, width, height);
    }
    for (const cursor of this.session.cursors.values()) {
      const { x, y } = this.screen(corner(cursor));
      if (x < -200 || x > w || y < -50 || y > h) continue;
      c.fillStyle = cursor.color;
      c.strokeStyle = '#182234';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + 7, y + 20);
      c.lineTo(x + 11, y + 11);
      c.lineTo(x + 20, y + 7);
      c.closePath();
      c.fill();
      c.stroke();
      c.fillStyle = '#182234';
      c.font = 'bold 13px sans-serif';
      c.fillRect(x + 14, y + 16, c.measureText(cursor.name).width + 14, 24);
      c.fillStyle = 'white';
      c.fillText(cursor.name, x + 21, y + 32);
    }
  }
}
