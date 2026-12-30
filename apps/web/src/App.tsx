import { useEffect, useRef, useState } from 'react';
import {
  Trophy,
  History,
  ShieldCheck,
  Check,
  ChevronDown,
  Bookmark,
  Map as MapIcon,
  CircleHelp,
  Copy,
  Crosshair,
  Eraser,
  Droplet,
  Grid3X3,
  Hand,
  Lock,
  LockOpen,
  LocateFixed,
  Minus,
  LogIn,
  Pencil,
  Pipette,
  Plus,
  Redo2,
  Share2,
  Undo2,
  X,
} from 'lucide-react';
import {
  areaAt,
  MAX_DEPTH,
  creditLabel,
  pixelPrice,
  formatCredits,
  validColor,
  type Cell,
  type View,
} from '@deeper/shared';
import { AccountDialog, loginError, PaintMeter } from './Account';
import { depth, MAX_ZOOM } from './geometry';
import { Engine, type Tool } from './engine';
import { face, stamp } from './art';
import { DiscoveryMap } from './Discovery';
import { Community, type Section } from './Community';
import { Bookmarks } from './Bookmarks';
import type { Status } from './session';

const colors = [
  ['Black', '#202036'],
  ['Gray', '#83869c'],
  ['White', '#ffffff'],
  ['Red', '#ff454b'],
  ['Orange', '#ff922b'],
  ['Yellow', '#ffdb39'],
  ['Lime', '#a1ea45'],
  ['Green', '#2ac66a'],
  ['Teal', '#10b6ab'],
  ['Sky', '#41d8ff'],
  ['Blue', '#3682ff'],
  ['Indigo', '#5148dd'],
  ['Purple', '#aa62f8'],
  ['Pink', '#ff76bc'],
  ['Peach', '#ffc59b'],
  ['Brown', '#955338'],
] as const;
const tools = [
  ['pencil', 'Pencil', 'B', Pencil],
  ['eraser', 'Eraser', 'E', Eraser],
  ['picker', 'Eyedropper', 'I', Pipette],
  ['hand', 'Pan', 'H', Hand],
] as const;
const shortCoord = (value: string | number) => {
  const digits = String(value);
  return digits.length <= 11 ? digits : digits.slice(0, 3) + '…' + digits.slice(-6);
};
type Dialog = Section | 'bookmarks' | 'discovery' | 'depth' | 'help' | 'profile' | 'share' | null;
const initialStatus: Status = {
  connected: false,
  updateAvailable: false,
  busy: false,
  online: 0,
  undo: false,
  redo: false,
};

function Avatar() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    stamp(ref.current!.getContext('2d')!, face, 1, 1);
  }, []);
  return <canvas ref={ref} className="avatar" width="15" height="13" aria-hidden="true" />;
}

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<Engine | null>(null);
  const [tool, setTool] = useState<Tool>('pencil');
  const [color, setColor] = useState<string>(() => {
    const ink = new URLSearchParams(location.search).get('ink');
    return validColor(ink) ? ink : colors[3][1];
  });
  const [status, setStatus] = useState(initialStatus);
  const artist = status.account?.artist;
  const name = artist?.name ?? '';
  const [locked, setLocked] = useState<number | null>(null);
  const [grid, setGrid] = useState(true);
  const [space, setSpace] = useState(false);
  const [pos, setPos] = useState<Cell & { zoom: number }>({ x: 0, y: 0, z: 0, zoom: 1 });
  const [modal, setModal] = useState<Dialog>(null);
  const [signInError, setSignInError] = useState('');
  const [message, setMessage] = useState('');
  const [url, setUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const shareInput = useRef<HTMLInputElement>(null);
  const settings = useRef({ tool, color, grid, locked });
  function notice(msg: string) {
    clearTimeout(timer.current);
    setMessage(msg);
    timer.current = window.setTimeout(() => setMessage(''), 2600);
  }
  function pick(value: string) {
    setColor(value);
    setTool('pencil');
  }
  useEffect(() => {
    const board = new Engine(canvas.current!, settings.current, {
      status: setStatus,
      signIn: () => setModal('profile'),
      notice,
      pick,
      position: (cell, zoom) =>
        setPos((p) =>
          p.x === cell.x && p.y === cell.y && p.z === cell.z && p.zoom === zoom ? p : { ...cell, zoom },
        ),
    });
    engine.current = board;
    const cleanup = window.setTimeout(() => {
      const here = new URL(location.href);
      const login = here.searchParams.get('login');
      if (login === 'failed' || login === 'retry') {
        if (login === 'failed') setSignInError(loginError(here.searchParams.get('error')));
        here.searchParams.delete('login');
        here.searchParams.delete('error');
        here.searchParams.delete('error_description');
        setModal('profile');
      }
      here.searchParams.delete('ink');
      if (here.href !== location.href) history.replaceState(null, '', here);
    }, 0);
    return () => {
      clearTimeout(cleanup);
      board.dispose();
      clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    const board = engine.current!;
    board.settings = { tool, color, grid, locked };
    board.space = space;
    board.draw();
  }, [tool, color, grid, space, locked]);
  useEffect(() => {
    if (modal !== 'profile') setSignInError('');
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
    const down = (e: KeyboardEvent) => {
      if (modal || e.target instanceof HTMLInputElement) return;
      const board = engine.current!,
        k = e.key.toLowerCase();
      if (e.metaKey || e.ctrlKey) {
        if (k === 'z' || k === 'y') {
          e.preventDefault();
          if (e.shiftKey || k === 'y') board.session.redo();
          else board.session.undo();
        }
        return;
      }
      if (
        e.code === 'Space' &&
        !(e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible'))
      ) {
        e.preventDefault();
        setSpace(true);
      }
      for (const [id, , key] of tools) if (k === key.toLowerCase()) setTool(id);
      if (k === 'c') setModal('Weekly');
      if (k === 't') setModal('History');
      if (k === 'a' && board.session.artist?.admin) setModal('Admin');
      if (k === 'm') setModal('discovery');
      if (k === 'k') setModal('bookmarks');
      if (k === 'g') setGrid((v) => !v);
      if (k === '+' || k === '=') board.step(1);
      if (k === '-') board.step(-1);
      if (k === '0') {
        board.home();
        setLocked(null);
      }
      if (k === '?') setModal('help');
    };
    const up = () => setSpace(false);
    const release = (e: KeyboardEvent) => {
      if (e.code === 'Space') up();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', release);
    window.addEventListener('blur', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', release);
      window.removeEventListener('blur', up);
    };
  }, [modal]);

  function visit(view: View, challenge?: string) {
    if (engine.current) engine.current.challenge = challenge;
    if (challenge) {
      setTool('pencil');
      notice('Paint inside the yellow border on layer 2.');
    }
    engine.current?.goTo(view);
    setLocked(null);
    setModal(null);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      shareInput.current?.select();
      setCopied(document.execCommand('copy'));
    }
  }
  const price = pixelPrice(pos.z);
  const level = depth(pos.zoom);
  const zoom = pos.zoom >= 1000 ? 'L' + level : Number(pos.zoom.toFixed(pos.zoom >= 100 ? 0 : 2)) + '×';
  const custom = !colors.some(([, hex]) => hex === color);
  return (
    <main>
      <canvas
        className="board"
        ref={canvas}
        data-tool={space ? 'hand' : tool}
        aria-label="Shared pixel map"
      />
      <header>
        <div className="panel brand">
          <img src="/icon.svg" width="37" height="39" alt="" />
          <h1>Deeper</h1>
          <span className={'online' + (status.connected ? '' : ' offline')} role="status">
            <i />
            {status.connected ? status.online + ' online' : 'Connecting…'}
          </span>
        </div>
        {status.paint && <PaintMeter paint={status.paint} open={() => setModal('profile')} />}
        <div className="actions">
          <button
            className="panel help"
            aria-label="How to draw"
            title="How to draw (?)"
            onClick={() => setModal('help')}
          >
            <CircleHelp />
          </button>
          <button
            className="panel share"
            aria-label="Share"
            onClick={() => {
              setCopied(false);
              setUrl(engine.current!.share());
              setModal('share');
            }}
          >
            <Share2 />
            <span>Share</span>
          </button>
          <button
            className={artist ? 'panel profile' : 'panel login'}
            title={name || 'Sign in'}
            aria-label={artist ? 'Artist profile' : 'Sign in'}
            onClick={() => setModal('profile')}
          >
            {artist ? (
              <>
                <Avatar />
                <ChevronDown size={17} />
              </>
            ) : (
              <>
                <LogIn size={19} />
                Sign in
              </>
            )}
          </button>
        </div>
      </header>
      <div className="left rail">
        <div className="panel tools" role="toolbar" aria-label="Drawing tools">
          {tools.map(([id, label, key, Icon]) => (
            <button
              key={id}
              title={label + ' (' + key + ')'}
              aria-label={label}
              aria-pressed={(space ? 'hand' : tool) === id}
              onClick={() => setTool(id)}
            >
              <Icon />
            </button>
          ))}
        </div>
        <div className="panel tools community-tools">
          <button
            aria-label="Community"
            title="Weekly challenge and artists (C)"
            onClick={() => setModal('Weekly')}
          >
            <Trophy />
          </button>
          <button
            aria-label="Artwork history"
            title="Artwork history and reports (T)"
            onClick={() => setModal('History')}
          >
            <History />
          </button>
          {artist?.admin && (
            <button aria-label="Admin panel" title="Admin panel (A)" onClick={() => setModal('Admin')}>
              <ShieldCheck />
            </button>
          )}
        </div>
        <div className="panel tools history">
          <button
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            disabled={!status.undo || status.busy || !status.connected}
            onClick={() => engine.current?.session.undo()}
          >
            <Undo2 />
          </button>
          <button
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
            disabled={!status.redo || status.busy || !status.connected}
            onClick={() => engine.current?.session.redo()}
          >
            <Redo2 />
          </button>
        </div>
      </div>
      <div className="right rail">
        <div className="panel tools zoom">
          <button
            aria-label="Zoom in"
            title={pos.zoom >= MAX_ZOOM ? 'Maximum layer reached' : 'Zoom in (+)'}
            disabled={pos.zoom >= MAX_ZOOM}
            onClick={() => engine.current?.step(1)}
          >
            <Plus />
          </button>
          <button
            className="jump"
            aria-label="Jump to layer"
            title="Jump to layer"
            onClick={() => setModal('depth')}
          >
            <output>{zoom}</output>
          </button>
          <button
            aria-label="Zoom out"
            title="Zoom out (-)"
            disabled={pos.zoom <= 0.5}
            onClick={() => engine.current?.step(-1)}
          >
            <Minus />
          </button>
        </div>
        <div className="panel tools">
          <button
            title="Discovery map (M)"
            aria-label="Discovery map"
            onClick={() => setModal('discovery')}
          >
            <MapIcon />
          </button>
          <button title="Bookmarks (K)" aria-label="Bookmarks" onClick={() => setModal('bookmarks')}>
            <Bookmark />
          </button>
          <button
            title="Return to start (0)"
            aria-label="Return to start"
            onClick={() => {
              engine.current?.home();
              setLocked(null);
            }}
          >
            <LocateFixed />
          </button>
          <button
            title="Toggle grid (G)"
            aria-label="Toggle grid"
            className="grid"
            aria-pressed={grid}
            onClick={() => setGrid(!grid)}
          >
            <Grid3X3 />
          </button>
        </div>
      </div>
      <div className="coords panel">
        <Crosshair size={16} />{' '}
        <span>
          {shortCoord(pos.x)}, {shortCoord(pos.y)}
        </span>
      </div>
      <button
        className="panel scale"
        aria-label="Lock pixel size"
        aria-pressed={locked !== null}
        title={
          locked === null
            ? 'Hold this pixel size while zooming in'
            : 'Automatically subdivide pixels again'
        }
        onClick={() => {
          setLocked(locked === null ? pos.z : null);
          notice(
            locked === null ? 'Size locked. Zoom in for a closer view.' : 'Pixel size follows zoom.',
          );
        }}
      >
        {locked === null ? <LockOpen size={16} /> : <Lock size={16} />}
        <span>{pos.z > 8 ? 'Layer ' + pos.z : pos.z === 0 ? '1 px' : '1/' + 2 ** pos.z + ' px'}</span>
        <span className="pixel-price" title={creditLabel(price) + ' per pixel'}>
          <Droplet size={15} fill="#41d8ff" />
          {formatCredits(price)}
        </span>
      </button>
      <div className="panel palette" role="toolbar" aria-label="Color palette">
        <div className="swatches">
          {colors.map(([label, hex], index) => (
            <button
              key={hex}
              title={label}
              aria-label={label}
              aria-pressed={color === hex}
              style={{ background: hex }}
              onClick={() => pick(hex)}
            >
              {color === hex && (
                <Check size={20} color={[2, 5, 6, 9, 14].includes(index) ? '#202036' : 'white'} />
              )}
            </button>
          ))}
        </div>
        <label
          className="custom"
          data-active={custom}
          style={custom ? { background: color } : undefined}
          title="Custom color"
        >
          {custom ? <Check color="white" /> : <Plus size={19} />}
          <input
            aria-label="Custom color"
            type="color"
            value={color}
            onChange={(e) => pick(e.target.value)}
          />
        </label>
      </div>
      {message ? (
        <div className="toast" role="status">
          {message}
        </div>
      ) : (
        status.updateAvailable &&
        status.connected &&
        !status.busy && (
          <button
            className="toast update"
            onClick={() => {
              history.replaceState(null, '', engine.current!.share());
              location.reload();
            }}
          >
            Update available · <u>Reload here</u>
          </button>
        )
      )}
      <dialog
        className={modal === 'discovery' ? 'discovery' : undefined}
        ref={dialog}
        onCancel={() => setModal(null)}
        onClick={(e) => {
          if (e.target === dialog.current) setModal(null);
        }}
        aria-labelledby="heading"
      >
        <article>
          <button className="close" aria-label="Close" onClick={() => setModal(null)}>
            <X />
          </button>
          {(modal === 'Weekly' || modal === 'Artists' || modal === 'History' || modal === 'Admin') &&
            engine.current && (
              <Community
                key={artist?.id ?? 'guest'}
                section={modal}
                artist={artist}
                area={areaAt(engine.current.currentView())}
                visit={visit}
                login={() => setModal('profile')}
              />
            )}
          {modal === 'discovery' && engine.current && (
            <DiscoveryMap engine={engine.current} visit={visit} />
          )}
          {modal === 'bookmarks' &&
            engine.current &&
            (status.account ? (
              <Bookmarks
                key={artist?.id ?? 'guest'}
                artist={artist?.id}
                here={engine.current.currentView()}
                visit={visit}
              />
            ) : (
              <h2 id="heading">Checking account…</h2>
            ))}
          {modal === 'depth' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const value = Number(new FormData(e.currentTarget).get('layer'));
                if (!Number.isInteger(value) || value < 0 || value > MAX_DEPTH) return;
                engine.current?.jump(value);
                setModal(null);
              }}
            >
              <h2 id="heading">Jump to layer</h2>
              <p>
                Keep this spot centered. Each layer doubles the zoom and divides each pixel into four.
              </p>
              <label>
                Layer (0–{MAX_DEPTH})
                <input
                  type="number"
                  inputMode="numeric"
                  name="layer"
                  min={0}
                  max={MAX_DEPTH}
                  required
                  defaultValue={Math.max(0, level)}
                  onFocus={(e) => e.target.select()}
                />
              </label>
              <button className="primary" type="submit">
                Go to layer
              </button>
            </form>
          )}
          {modal === 'help' && (
            <>
              <h2 id="heading">How to play</h2>
              <p>
                Sign in, pick a color and draw. Everyone on this map sees your strokes as soon as you
                lift your finger or mouse.
              </p>
              <p>
                <b>Zoom in for smaller pixels.</b> Scroll, pinch or press +. At 2×, one pixel becomes
                four. Tap the zoom number to jump to a layer. Finer details stay on top. Tap the lock to
                keep your current pixel size as you zoom closer.
              </p>
              <p>
                Drag with the hand tool, hold Space or right-drag to move. The eraser removes paint at
                your current scale and reveals the layer below.
              </p>
              <p>
                The drop shows the price per pixel. Halving the width and height divides the cost by
                four, all the way to layer 1,000. Below 0.001 credits, the badge shows &lt;0.001 and the
                price keeps shrinking. Locking the size also locks the price as you zoom in.
              </p>
              <div className="shortcuts">
                {tools.map(([id, label, key]) => (
                  <span key={id}>
                    <kbd>{key}</kbd>
                    {label}
                  </span>
                ))}
                <span>
                  <kbd>G</kbd>Grid
                </span>
                <span>
                  <kbd>C</kbd>Community
                </span>
                <span>
                  <kbd>T</kbd>History &amp; reports
                </span>
                <span>
                  <kbd>M</kbd>Discovery map
                </span>
                <span>
                  <kbd>K</kbd>Bookmarks
                </span>
                <span>
                  <kbd>0</kbd>Recenter
                </span>
              </div>
            </>
          )}
          {modal === 'profile' && engine.current && (
            <AccountDialog
              key={artist?.id ?? 'guest'}
              account={status.account}
              paint={status.paint}
              session={engine.current.session}
              busy={status.busy}
              spot={engine.current.share()}
              color={color}
              initialError={signInError}
              gallery={() => setModal('Artists')}
              close={(msg) => {
                setModal(null);
                if (msg) notice(msg);
              }}
            />
          )}
          {modal === 'share' && (
            <>
              <h2 id="heading">Share this spot</h2>
              <p>Invite someone to draw here at the same zoom level.</p>
              <input
                ref={shareInput}
                aria-label="Map link"
                value={url}
                readOnly
                onFocus={(e) => e.target.select()}
              />
              <button className="primary" onClick={copy}>
                {copied ? <Check /> : <Copy />}
                {copied ? 'Copied!' : 'Copy link'}
              </button>
            </>
          )}
        </article>
      </dialog>
    </main>
  );
}
