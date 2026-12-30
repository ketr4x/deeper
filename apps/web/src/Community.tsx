import { useEffect, useState } from 'react';
import {
  History,
  Trophy,
  Users,
  ShieldCheck,
  Flag,
  Play,
  Pause,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import {
  areaView,
  type Artist,
  type ArtistInfo,
  type Challenge,
  type Timeline,
  type Picture,
  type View,
} from '@deeper/shared';
import { post } from './session';
import { Admin } from './Admin';
import './community.css';

export type Section = 'Weekly' | 'History' | 'Artists' | 'Admin';
type Props = {
  section: Section;
  artist?: Artist | null;
  area: string;
  visit: (view: View, challenge?: string) => void;
  login: () => void;
};

export function useData<T>(path: string, version = 0, interval = 0): { data?: T; error?: string } {
  const [result, setResult] = useState<{ path: string; data?: T; error?: string }>();
  useEffect(() => {
    let closed = false;
    async function load() {
      try {
        const res = await fetch('/api/' + path, {
          cache: 'no-store',
          signal: AbortSignal.timeout(10000),
        });
        const data = await res.json();
        if (!closed)
          setResult(res.ok ? { path, data } : { path, error: data.error || 'Unable to load.' });
      } catch {
        if (!closed) setResult({ path, error: 'Connection lost. Please try again.' });
      }
    }
    void load();
    const timer = interval ? window.setInterval(load, interval) : undefined;
    return () => {
      closed = true;
      clearInterval(timer);
    };
  }, [path, version, interval]);
  return result?.path === path ? result : {};
}
export function areaLabel(area: string) {
  const [z, x, y] = area.split('/');
  const short = (n: string) => (n.length > 9 ? n.slice(0, 3) + '…' + n.slice(-4) : n);
  return 'Layer ' + z + ' · Tile ' + short(x!) + ', ' + short(y!);
}
export function timeLabel(at: number) {
  return new Date(at).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
export function Artwork({ picture }: { picture: Picture }) {
  return (
    <canvas
      className="art-preview"
      width={32}
      height={32}
      aria-label="32 by 32 artwork"
      ref={(canvas) => {
        if (!canvas) return;
        const c = canvas.getContext('2d')!;
        c.clearRect(0, 0, 32, 32);
        for (const [slot, color] of picture) {
          c.fillStyle = color;
          c.fillRect(slot % 32, slot >> 5, 1, 1);
        }
      }}
    />
  );
}

type ShowArtist = (name: string) => void;
function Weekly({ visit, show }: { visit: Props['visit']; show: ShowArtist }) {
  const { data, error } = useData<Challenge>('challenge', 0, 15000);
  if (!data) return <p>{error || 'Loading challenge…'}</p>;
  const count = data.picture.length;
  return (
    <div className="weekly">
      <div className="mission">
        <Artwork picture={data.picture} />
        <div>
          <small>WEEKLY CHALLENGE</small>
          <h3>{data.title}</h3>
          <p>Fill {data.goal} different pixels together inside the yellow border on layer 2.</p>
          <small>Ends {timeLabel(data.ends)}</small>
        </div>
      </div>
      <div className="split">
        <strong>{count >= data.goal ? 'Goal reached!' : 'Team progress'}</strong>
        <b>
          {count} / {data.goal}
        </b>
      </div>
      <div className="progress">
        <div style={{ width: Math.min((count / data.goal) * 100, 100) + '%' }} />
      </div>
      <small>
        {data.contributors} contributors · {data.mine} of your pixels still on the canvas
      </small>
      <button className="primary" onClick={() => visit(areaView(data.area), data.area)}>
        Visit challenge <ArrowRight size={18} />
      </button>
      <h3>Contributors</h3>
      {!data.leaders.length && <p>No paint yet. Make the first mark!</p>}
      {data.leaders.map((p, i) => (
        <button className="leader split" key={p.name} onClick={() => show(p.name)}>
          <span>
            {i + 1}. {p.name}
          </span>
          <b>{p.pixels} px</b>
        </button>
      ))}
    </div>
  );
}

function Gallery({ name, visit }: { name: string; visit: Props['visit'] }) {
  const [search, setSearch] = useState(name);
  return (
    <>
      <form
        className="split lookup"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(String(new FormData(e.currentTarget).get('artist')).trim());
        }}
      >
        <input
          aria-label="Artist name"
          placeholder="Find an artist by name"
          name="artist"
          required
          maxLength={18}
          defaultValue={name}
        />
        <button className="minor">Find</button>
      </form>
      {search ? (
        <Profile name={search} visit={visit} />
      ) : (
        <p>Look up a display name or select a contributor in Weekly or History.</p>
      )}
    </>
  );
}
function Profile({ name, visit }: { name: string; visit: Props['visit'] }) {
  const { data, error } = useData<ArtistInfo>('artist?name=' + encodeURIComponent(name));
  if (!data) return <p>{error || 'Loading artist…'}</p>;
  return (
    <>
      <h3 className="artist-name">{data.name}</h3>
      <div className="stat-grid">
        <div>
          <b>{data.pixels}</b>Pixels on map
        </div>
        <div>
          <b>{data.edits}</b>Recorded edits
        </div>
        <div>
          <b>{data.pixels ? 'L' + data.deepest : '—'}</b>Deepest layer
        </div>
      </div>
      <h3>Artwork</h3>
      <small>Only this artist’s current pixels are shown. Select a piece to visit it.</small>
      <div className="gallery">
        {data.works.map((w) => (
          <button key={w.area} onClick={() => visit(areaView(w.area))}>
            <Artwork picture={w.picture} />
            <small>{areaLabel(w.area)}</small>
            <b>{w.picture.length} px</b>
          </button>
        ))}
      </div>
      {!data.works.length && <p>No visible paint yet.</p>}
    </>
  );
}

export function Replay({
  area,
  show,
  artist,
  login,
  focus,
  review,
}: {
  area: string;
  show: ShowArtist;
  artist?: Artist | null;
  login: () => void;
  focus?: number;
  review?: (seq: number) => void;
}) {
  const [version, setVersion] = useState(0);
  const { data, error } = useData<Timeline>('history?area=' + encodeURIComponent(area), version);
  const [index, setIndex] = useState<number>();
  const [playing, setPlaying] = useState(false);
  const [report, setReport] = useState(false);
  const [sent, setSent] = useState('');
  const [sending, setSending] = useState(false);
  const length = data?.revisions.length ?? 0;
  const selected = focus ? (data?.revisions.findIndex((r) => r.id === focus) ?? -1) : -1;
  const cursor = Math.min(index ?? (selected >= 0 ? selected + 1 : length), length);
  useEffect(() => {
    if (!playing) return;
    if (cursor >= length) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(
      () => setIndex(cursor + 1),
      Math.max(125, Math.min(700, 12000 / length)),
    );
    return () => clearTimeout(timer);
  }, [playing, cursor, length]);
  if (!data) return <p>{error || 'Loading history…'}</p>;
  const cells = new Map(data.picture);
  for (let i = length - 1; i >= cursor; i--)
    for (const [slot, before] of data.revisions[i]!.changes) {
      if (before === null) cells.delete(slot);
      else cells.set(slot, before);
    }
  const current = data.revisions[cursor - 1];
  async function submit(form: HTMLFormElement) {
    setSending(true);
    try {
      const response = await post('reports', {
        area,
        revision: current?.id ?? null,
        reason: new FormData(form).get('reason'),
      });
      const result = await response.json();
      setSent(response.ok ? 'Report sent for review.' : result.error);
      if (response.ok) setReport(false);
    } catch {
      setSent('Could not send your report. Try again.');
    } finally {
      setSending(false);
    }
  }
  return (
    <div className="replay">
      <div className="split">
        <b>{areaLabel(area)}</b>
        <button
          aria-label="Refresh history"
          className="minor"
          disabled={report}
          onClick={() => {
            setIndex(undefined);
            setPlaying(false);
            setVersion(version + 1);
          }}
        >
          <RefreshCw size={16} />
        </button>
      </div>
      <Artwork picture={[...cells]} />
      {!!length && (
        <div className="transport">
          <button
            className="minor"
            aria-label={playing ? 'Pause history' : 'Play history'}
            disabled={report}
            onClick={() => {
              if (cursor === length) setIndex(0);
              setPlaying(!playing);
            }}
          >
            {playing ? <Pause size={17} /> : <Play size={17} />}
          </button>
          <input
            type="range"
            aria-label="History frame"
            min={0}
            max={length}
            disabled={report}
            value={cursor}
            onChange={(e) => {
              setPlaying(false);
              setIndex(Number(e.target.value));
            }}
          />
          <b>
            {cursor} / {length}
          </b>
        </div>
      )}
      {current ? (
        <div className="split">
          <button className="artist-link" onClick={() => show(current.name)}>
            {current.name}
          </button>
          <small>
            #{current.id} · {current.rollback ? 'Rollback' : current.count + ' px'} ·{' '}
            {timeLabel(current.at)}
          </small>
        </div>
      ) : (
        <small>
          {length
            ? 'Starting view before the recorded edits.'
            : 'No recorded edits yet. Showing current paint.'}
        </small>
      )}
      {current?.reversedBy && <small>Rolled back in edit #{current.reversedBy}.</small>}
      {focus && selected < 0 && (
        <p>This edit is outside the latest 120 frames. Open Area edits to find it by number.</p>
      )}
      <small>32 × 32 pixels on this layer · Up to 120 recent edits</small>
      {review ? (
        (!focus || selected >= 0) &&
        current &&
        !current.rollback &&
        !current.reversedBy && (
          <button className="minor danger" onClick={() => review(current.id)}>
            Roll back edit #{current.id}
          </button>
        )
      ) : !report ? (
        <button
          className="minor"
          onClick={() => {
            setPlaying(false);
            setSent('');
            if (!artist) login();
            else setReport(true);
          }}
        >
          <Flag size={16} /> {artist ? 'Report artwork' : 'Sign in to report'}
        </button>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit(e.currentTarget);
          }}
        >
          <label>
            {current ? 'Report edit #' + current.id : 'Report this area'}
            <input name="reason" placeholder="What happened?" required maxLength={300} />
          </label>
          <div className="split">
            <button type="button" onClick={() => setReport(false)}>
              Cancel
            </button>
            <button className="minor" disabled={sending}>
              Send report
            </button>
          </div>
        </form>
      )}
      {sent && <p role="status">{sent}</p>}
    </div>
  );
}

export function Community({ section, artist, area, visit, login }: Props) {
  const [tab, setTab] = useState<Section>(section);
  const [name, setName] = useState(artist?.name ?? '');
  const show = (name: string) => {
    setName(name);
    setTab('Artists');
  };
  const tabs = [
    ['Weekly', Trophy],
    ['History', History],
    ['Artists', Users],
    ['Admin', ShieldCheck],
  ] as const;
  if (tab === 'Admin' && artist?.admin)
    return (
      <Admin artist={artist} area={area} visit={visit} show={show} back={() => setTab('Weekly')} />
    );
  return (
    <section className="community">
      <h2 id="heading">Community</h2>
      <div className="map-filters">
        {tabs.map(([label, Icon]) =>
          label === 'Admin' && !artist?.admin ? null : (
            <button key={label} aria-pressed={tab === label} onClick={() => setTab(label)}>
              <Icon size={16} />
              {label}
            </button>
          ),
        )}
      </div>
      {tab === 'Weekly' && <Weekly visit={visit} show={show} />}
      {tab === 'Artists' && <Gallery name={name} visit={visit} />}
      {tab === 'History' && <Replay artist={artist} area={area} show={show} login={login} />}
    </section>
  );
}
