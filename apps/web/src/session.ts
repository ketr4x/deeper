import {
  key,
  LIMIT,
  CHUNK,
  creditLabel,
  creditUnits,
  credits,
  MAX_BATCH,
  pixelUnits,
  strokeUnits,
  UNITS_PER_CREDIT,
  type Account,
  type Paint,
  type Region,
  type Edit,
  type Cursor,
} from '@deeper/shared';

export type Status = {
  account?: Account;
  paint?: Paint;
  online: number;
  connected: boolean;
  updateAvailable: boolean;
  busy: boolean;
  undo: boolean;
  redo: boolean;
};
type Action = 'draw' | 'undo' | 'redo';

export function post(url: string, data: unknown, artist?: string) {
  return fetch('/api/' + url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(artist ? { 'X-Deeper-Artist': artist } : {}) },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(10000),
  });
}

export class Session {
  pixels = new Map<string, Edit>();
  cursors = new Map<string, Cursor>();
  private token = Math.random().toString(36).slice(2);
  private timers = new Map<string, number>();
  private stream?: EventSource;
  private region?: Region;
  private history: Edit[][] = [];
  private future: Edit[][] = [];
  private outbox: Edit[][] = [];
  private online = 0;
  private updateAvailable = false;
  ready = false;
  private lastSent = 0;
  private account?: Account;
  private measured = 0;
  private generation = 0;
  private channel = new BroadcastChannel('deeper.account');
  private clock: number;
  private disposed = false;
  get artist() {
    return this.account?.artist;
  }
  private current(): Paint | undefined {
    const paint = this.artist?.paint;
    if (!paint) return;
    const { remaining, nextInMs, refillMs, capacity } = paint;
    const elapsed = Date.now() - this.measured;
    const gained =
      remaining === capacity || elapsed < nextInMs ? 0 : 1 + Math.floor((elapsed - nextInMs) / refillMs);
    const accrued = creditUnits(remaining) + BigInt(gained) * UNITS_PER_CREDIT;
    const total = accrued > creditUnits(capacity) ? creditUnits(capacity) : accrued;
    const reserved = this.outbox.reduce((sum, batch) => sum + strokeUnits(batch), 0n);
    return {
      ...paint,
      remaining: credits(total > reserved ? total - reserved : 0n),
      nextInMs: total === creditUnits(capacity) ? 0 : nextInMs + gained * refillMs - elapsed,
    };
  }
  affordablePixels(z: number) {
    const count = creditUnits(this.current()?.remaining ?? 0) / pixelUnits(z);
    return count >= MAX_BATCH ? MAX_BATCH : Number(count);
  }
  refresh = async () => {
    const version = ++this.generation;
    try {
      const response = await fetch('/api/me', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error();
      const account: Account = await response.json();
      if (this.disposed || version !== this.generation) return;
      if (account.artist?.id !== this.artist?.id) {
        this.redraw();
        this.history = [];
        this.future = [];
        this.outbox = [];
      }
      this.account = account;
      this.measured = Date.now();
      this.report();
    } catch {
      if (!this.disposed) this.toast('Could not check your account. Reconnect and try again.');
    }
  };
  async accountChanged() {
    this.channel.postMessage('refresh');
    await this.refresh();
  }

  constructor(
    private redraw: () => void,
    private status: (state: Status) => void,
    private toast: (msg: string) => void,
  ) {
    this.channel.onmessage = this.refresh;
    window.addEventListener('focus', this.refresh);
    void this.refresh();
    this.clock = window.setInterval(() => {
      if (this.artist && this.artist.paint.remaining !== this.artist.paint.capacity) this.report();
    }, 1000);
  }

  private report() {
    if (this.disposed) return;
    this.status({
      account: this.account,
      paint: this.current(),
      online: this.online,
      connected: this.ready,
      updateAvailable: this.updateAvailable,
      busy: !!this.outbox.length,
      undo: !!this.history.length,
      redo: !!this.future.length,
    });
  }

  watch(view: Region) {
    const r = this.region;
    if (
      r &&
      r.left <= view.left &&
      r.top <= view.top &&
      r.right >= view.right &&
      r.bottom >= view.bottom
    )
      return;
    this.stream?.close();
    const limit = LIMIT / CHUNK;
    this.region = {
      left: Math.max(-limit, view.left - 2),
      top: Math.max(-limit, view.top - 2),
      right: Math.min(limit - 1, view.right + 2),
      bottom: Math.min(limit - 1, view.bottom + 2),
    };
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(this.region)) qs.set(k, String(v));
    const s = (this.stream = new EventSource('/api/events?' + qs));
    s.addEventListener('snapshot', (e) => {
      this.pixels.clear();
      this.merge(JSON.parse(e.data));
      this.ready = true;
      this.report();
    });
    s.addEventListener('bundle', (e) => {
      const current = document
        .querySelector('script[type="module"][src^="/assets/"]')
        ?.getAttribute('src');
      if (!current) return; // Local development uses Vite's own reload mechanism.
      this.updateAvailable = current !== JSON.parse(e.data);
      this.report();
    });
    s.addEventListener('paint', (e) => this.merge(JSON.parse(e.data)));
    s.addEventListener('online', (e) => {
      this.online = Number(e.data);
      this.report();
    });
    s.addEventListener('cursor', (e) => {
      const cursor: Cursor = JSON.parse(e.data);
      const id = cursor.token;
      if (id === this.token) return;
      clearTimeout(this.timers.get(id));
      this.cursors.set(id, cursor);
      this.redraw();
      this.timers.set(
        id,
        window.setTimeout(() => {
          this.cursors.delete(id);
          this.timers.delete(id);
          this.redraw();
        }, 4000),
      );
    });
    s.onerror = () => {
      this.ready = false;
      this.report();
    };
  }

  matches(k: string, color: string | null) {
    for (let i = this.outbox.length - 1; i >= 0; i--) {
      const edit = this.outbox[i]!.find((e) => key(e) === k);
      if (edit) return edit.color === color;
    }
    return (this.pixels.get(k)?.color ?? null) === color;
  }
  move(cursor: Omit<Cursor, 'token' | 'name'>) {
    if (!this.artist || !this.ready || this.online < 2 || Date.now() - this.lastSent < 100) return;
    this.lastSent = Date.now();
    void post('cursor', { ...cursor, token: this.token }).catch(() => {});
  }

  private merge(edits: Edit[]) {
    for (const edit of edits) {
      if (edit.color === null) this.pixels.delete(key(edit));
      else this.pixels.set(key(edit), edit);
    }
    this.redraw();
  }
  *visible(draft: Map<string, Edit>) {
    if (!this.outbox.length && !draft.size) {
      yield* this.pixels.values();
      return;
    }
    // Overlay only the changed cells, avoiding a full map copy per pointer move.
    const overlay = new Map<string, Edit>();
    for (const batch of this.outbox) for (const edit of batch) overlay.set(key(edit), edit);
    for (const [k, v] of draft) overlay.set(k, v);
    for (const [k, v] of this.pixels) if (!overlay.has(k)) yield v;
    yield* overlay.values();
  }

  undo() {
    this.replay('undo');
  }
  redo() {
    this.replay('redo');
  }
  private replay(action: 'undo' | 'redo') {
    if (this.outbox.length || !this.ready) return;
    const edits = (action === 'undo' ? this.history : this.future).pop();
    if (edits) this.save(edits, action);
  }
  save(edits: Edit[], action: Action = 'draw') {
    if (!edits.length || !this.artist) return;
    this.outbox.push(edits);
    if (this.outbox.length === 1) void this.flush(action);
    this.report();
    this.redraw();
  }
  // Serialize writes so a fast second stroke cannot overtake the first one.
  private async flush(action: Action) {
    const batch = this.outbox[0]!;
    const actor = this.artist!;
    let message = 'Save failed. Check your connection.';
    try {
      const response = await post('pixels', batch, actor.id);
      const data = await response.json();
      if (this.outbox[0] !== batch) return;
      if (data.paint && this.artist?.id === actor.id) {
        this.generation++;
        this.artist.paint = data.paint;
        this.measured = Date.now();
      }
      if (!response.ok) {
        if (response.status === 401 || response.status === 409) {
          this.outbox = [];
          this.history = [];
          this.future = [];
          this.redraw();
          await this.refresh();
          this.toast('Account changed. Please try again.');
          return;
        }
        message = data.cost
          ? 'You need ' + creditLabel(data.cost) + ' for this edit.'
          : data.error || message;
        throw new Error();
      }
      if (!this.disposed) this.channel.postMessage('refresh');
      const reverse: Edit[] = data.reverse;
      if (reverse.length) {
        const stack = action === 'undo' ? this.future : this.history;
        stack.push(reverse);
        if (stack.length > 100) stack.shift();
        if (action === 'draw') this.future = [];
      } else if (action !== 'draw') this.toast('These pixels were already changed.');
      else if (batch[0]?.color === null) this.toast('No paint here at this scale.');
    } catch {
      if (this.outbox[0] !== batch) return;
      if (action === 'undo') this.history.push(batch);
      if (action === 'redo') this.future.push(batch);
      this.toast(message);
    } finally {
      if (this.outbox[0] !== batch) return;
      this.outbox.shift();
      this.report();
      this.redraw();
      if (this.outbox.length) void this.flush('draw');
    }
  }

  dispose() {
    this.disposed = true;
    clearInterval(this.clock);
    this.channel.close();
    window.removeEventListener('focus', this.refresh);
    this.stream?.close();
    for (const timer of this.timers.values()) clearTimeout(timer);
  }
}
