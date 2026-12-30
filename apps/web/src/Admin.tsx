import { useState } from 'react';
import {
  Activity,
  Flag,
  Users,
  History,
  ShieldCheck,
  ScrollText,
  RefreshCw,
  ArrowLeft,
} from 'lucide-react';
import { areaView, type Artist, type AdminAction, type Dashboard, type View } from '@deeper/shared';
import { areaLabel, Replay, timeLabel, useData } from './Community';
import { post } from './session';

const sections = [
  ['Overview', Activity],
  ['Reports', Flag],
  ['Artists', Users],
  ['Edits', History],
  ['Protection', ShieldCheck],
  ['Audit log', ScrollText],
] as const;
type Page = (typeof sections)[number][0];
const verbs = {
  restrict: 'Restrict',
  restore: 'Restore access',
  resolve: 'Resolve',
  reopen: 'Reopen',
  lock: 'Protect',
  unlock: 'Unprotect',
  rollback: 'Roll back',
};
type Pending = { action: AdminAction; target: string; label: string };
type Props = {
  artist: Artist;
  area: string;
  visit: (view: View) => void;
  show: (name: string) => void;
  back: () => void;
};

function Overview({ data, go }: { data: Dashboard; go: (page: Page) => void }) {
  const max = Math.max(1, ...data.days.map((d) => d.edits));
  return (
    <>
      <div className="stat-grid">
        <div>
          <b>{data.online}</b>Connected tabs
        </div>
        <div>
          <b>{data.pixels.toLocaleString()}</b>Painted pixels
        </div>
        <div>
          <b>{data.artists}</b>Total artists
        </div>
        <div>
          <b>{data.active}</b>Artists · 24h
        </div>
        <div>
          <b>{data.changes.toLocaleString()}</b>Pixel edits · 24h
        </div>
        <button onClick={() => go('Reports')}>
          <b>{data.open}</b>Open reports →
        </button>
      </div>
      <div className="chart-card">
        <div className="split">
          <h3>Pixel edits</h3>
          <small>7 days · UTC</small>
        </div>
        <div className="bars">
          {data.days.map((d) => (
            <div key={d.day} title={d.day + ' · ' + d.edits + ' edits'}>
              <b>{d.edits.toLocaleString()}</b>
              <i style={{ height: Math.max(3, (95 * d.edits) / max) }} />
              <small>{d.day.slice(5).replace('-', '/')}</small>
            </div>
          ))}
        </div>
      </div>
      <div className="split">
        <h3>Recent activity</h3>
        <button className="minor" onClick={() => go('Edits')}>
          View edits
        </button>
      </div>
      {data.revisions.slice(0, 4).map((r) => (
        <div className="activity split" key={r.id}>
          <b>{r.name}</b>
          <small>
            {r.rollback ? 'Rollback' : r.count + ' px'} · {timeLabel(r.at)}
          </small>
        </div>
      ))}
      {!data.revisions.length && <p>No edits recorded yet.</p>}
    </>
  );
}

export function Admin({ artist, area, visit, show, back }: Props) {
  const [page, setPage] = useState<Page>('Overview');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState('');
  const [inspect, setInspect] = useState<{ area: string; seq?: number }>();
  const [pending, setPending] = useState<Pending>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [version, setVersion] = useState(0);
  const params = new URLSearchParams({ search, offset: String(offset) });
  if (filter) params.set('area', filter);
  const { data, error } = useData<Dashboard>(
    'admin?' + params,
    version,
    page === 'Overview' ? 20000 : 0,
  );
  function go(p: Page) {
    setPage(p);
    setOffset(0);
    setSearch('');
    setFilter('');
    setInspect(undefined);
    setPending(undefined);
    setMessage('');
  }
  function ask(action: AdminAction, target: string, label: string) {
    setPending({ action, target, label });
    setMessage('');
  }
  async function submit(reason: string) {
    if (!pending || busy) return;
    const { action, target } = pending;
    setBusy(true);
    try {
      const response = await post('admin', { action, target, reason }, artist.id);
      const result = await response.json();
      if (!response.ok) {
        setMessage(result.error || 'Action failed.');
        return;
      }
      setPending(undefined);
      setMessage(
        action === 'rollback'
          ? result.changed + ' pixels restored. Later edits were preserved.'
          : 'Saved to the audit log.',
      );
      setVersion((n) => n + 1);
    } catch {
      setMessage('Could not confirm the action. Refresh to check the audit log.');
    } finally {
      setBusy(false);
    }
  }
  const rows =
    data &&
    {
      Reports: data.reports,
      Artists: data.players,
      Edits: data.revisions,
      Protection: data.locks,
      'Audit log': data.audit,
      Overview: undefined,
    }[page];
  function inspectArea(key: string, seq?: number) {
    setInspect({ area: key, seq });
    setMessage('');
  }
  return (
    <section className="admin community">
      <aside>
        <h2 id="heading">
          <ShieldCheck />
          Admin
        </h2>
        <nav>
          {sections.map(([key, Icon]) => (
            <button
              key={key}
              aria-label={key}
              disabled={busy}
              aria-pressed={page === key}
              onClick={() => go(key)}
            >
              <Icon size={17} />
              {key}
              {key === 'Reports' && !!data?.open && <b>{data.open}</b>}
            </button>
          ))}
        </nav>
        <button aria-label="Back to community" onClick={back} disabled={busy}>
          <ArrowLeft size={16} />
          Community
        </button>
      </aside>
      <div className="admin-body" key={page + offset + String(!!pending) + String(!!inspect)}>
        <div className="split admin-heading">
          <h3>{pending ? 'Confirm action' : inspect ? 'Review area' : page}</h3>
          <button
            className="minor"
            aria-label="Refresh admin data"
            disabled={busy}
            onClick={() => setVersion((n) => n + 1)}
          >
            <RefreshCw size={17} />
          </button>
        </div>
        {message && (
          <p role="status" className="feedback">
            {message}
          </p>
        )}
        {error ? (
          <p role="alert">{error}</p>
        ) : !data ? (
          <p>Loading…</p>
        ) : pending ? (
          <form
            className="confirm"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(String(new FormData(e.currentTarget).get('reason')));
            }}
          >
            <h3>
              {verbs[pending.action]} · {pending.label}
            </h3>
            {pending.action === 'rollback' && (
              <p>
                Restore the previous colors and authors for this edit. Pixels changed since then will be
                skipped. This action cannot be undone.
              </p>
            )}
            {pending.action === 'restrict' && (
              <p>Block drawing, cursor sharing, name changes and reports until access is restored.</p>
            )}
            {pending.action === 'lock' && (
              <p>Only admins can edit this 32 × 32 area at this layer and deeper.</p>
            )}
            <label>
              Reason for the audit log
              <input required maxLength={240} name="reason" placeholder="Explain this action" />
            </label>
            <div className="split">
              <button
                type="button"
                className="minor"
                disabled={busy}
                onClick={() => {
                  setPending(undefined);
                  setMessage('');
                }}
              >
                Cancel
              </button>
              <button className="minor danger" disabled={busy}>
                Confirm {verbs[pending.action].toLowerCase()}
              </button>
            </div>
          </form>
        ) : inspect ? (
          <>
            <div className="row-actions">
              <button onClick={() => setInspect(undefined)}>← Back</button>
              <button onClick={() => visit(areaView(inspect.area))}>Visit</button>
              <button onClick={() => ask('lock', inspect.area, areaLabel(inspect.area))}>
                Protect
              </button>
              <button
                onClick={() => {
                  go('Edits');
                  setFilter(inspect.area);
                }}
              >
                Area edits
              </button>
            </div>
            <Replay
              key={version}
              area={inspect.area}
              focus={inspect.seq}
              show={show}
              login={back}
              review={(seq) => ask('rollback', String(seq), 'Edit #' + seq)}
            />
          </>
        ) : (
          <>
            {page === 'Overview' && <Overview data={data} go={go} />}
            {page === 'Reports' &&
              data.reports.slice(0, 50).map((r) => (
                <div className="mod-row" key={r.id}>
                  <div className="split">
                    <b>
                      Report #{r.id} · {r.name}
                    </b>
                    <small>
                      {r.resolved ? 'Resolved' : 'Open'} · {timeLabel(r.at)}
                    </small>
                  </div>
                  <p>{r.reason}</p>
                  <small>
                    {areaLabel(r.area)} {r.revision ? '· Edit #' + r.revision : ''}
                  </small>
                  <div className="row-actions">
                    <button onClick={() => inspectArea(r.area, r.revision ?? undefined)}>Review</button>
                    <button
                      onClick={() =>
                        ask(r.resolved ? 'reopen' : 'resolve', String(r.id), 'Report #' + r.id)
                      }
                    >
                      {r.resolved ? 'Reopen' : 'Resolve'}
                    </button>
                  </div>
                </div>
              ))}
            {page === 'Artists' && (
              <>
                <form
                  className="split lookup"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setOffset(0);
                    setSearch(String(new FormData(e.currentTarget).get('search')).trim());
                  }}
                >
                  <input
                    aria-label="Search artists"
                    name="search"
                    defaultValue={search}
                    maxLength={40}
                    placeholder="Search display names"
                  />
                  <button className="minor">Search</button>
                </form>
                {data.players.slice(0, 50).map((p) => (
                  <div className="mod-row split" key={p.id}>
                    <div>
                      <button className="artist-link" onClick={() => show(p.name)}>
                        {p.name}
                      </button>
                      <small>
                        {p.pixels} pixels · {p.edits} edits
                      </small>
                    </div>
                    {p.admin ? (
                      <b>Admin</b>
                    ) : (
                      <button
                        className="minor"
                        onClick={() => ask(p.restricted ? 'restore' : 'restrict', p.id, p.name)}
                      >
                        {p.restricted ? 'Restore access' : 'Restrict'}
                      </button>
                    )}
                  </div>
                ))}
              </>
            )}
            {page === 'Edits' && (
              <>
                <button
                  className="minor"
                  onClick={() => {
                    setFilter(filter ? '' : area);
                    setOffset(0);
                  }}
                >
                  {filter ? 'Show all areas' : 'Current area only'}
                </button>
                {data.revisions.slice(0, 50).map((r) => (
                  <div className="mod-row" key={r.id}>
                    <div className="split">
                      <b>
                        #{r.id} · {r.name}
                      </b>
                      <small>
                        {r.count} px · {timeLabel(r.at)}
                      </small>
                    </div>
                    <small>
                      {areaLabel(r.area)}{' '}
                      {r.rollback
                        ? ' · Reversed #' + r.rollback
                        : r.reversedBy
                          ? ' · Reversed by #' + r.reversedBy
                          : ''}
                    </small>
                    <div className="row-actions">
                      <button onClick={() => inspectArea(r.area, r.id)}>Review</button>
                      {!r.rollback && !r.reversedBy && (
                        <button
                          onClick={() =>
                            ask('rollback', String(r.id), 'Edit #' + r.id + ' by ' + r.name)
                          }
                        >
                          Roll back
                        </button>
                      )}
                      <button
                        onClick={() => {
                          go('Artists');
                          setSearch(r.name);
                        }}
                      >
                        Artist
                      </button>
                    </div>
                  </div>
                ))}
              </>
            )}
            {page === 'Protection' && (
              <>
                <div className="zone-card">
                  <b>Current area</b>
                  <small>{areaLabel(area)}</small>
                  <div className="row-actions">
                    <button onClick={() => inspectArea(area)}>Review</button>
                    <button onClick={() => ask('lock', area, areaLabel(area))}>
                      Protect this area
                    </button>
                  </div>
                </div>
                {data.locks.slice(0, 50).map((l) => (
                  <div key={l.area} className="mod-row">
                    <b>{areaLabel(l.area)}</b>
                    <p>{l.reason}</p>
                    <div className="row-actions">
                      <button onClick={() => visit(areaView(l.area))}>Visit</button>
                      <button onClick={() => ask('unlock', l.area, areaLabel(l.area))}>
                        Unprotect
                      </button>
                    </div>
                  </div>
                ))}
              </>
            )}
            {page === 'Audit log' &&
              data.audit.slice(0, 50).map((entry, i) => (
                <div className="mod-row" key={i}>
                  <b>
                    {verbs[entry.action as AdminAction]} ·{' '}
                    {entry.action === 'lock' || entry.action === 'unlock'
                      ? areaLabel(entry.target)
                      : entry.target}
                  </b>
                  <p>{entry.reason}</p>
                  <small>
                    {entry.name} · {timeLabel(entry.at)}
                  </small>
                </div>
              ))}
            {rows && !rows.length && <p className="map-empty">No entries here.</p>}
            {rows && (offset > 0 || rows.length > 50) && (
              <div className="split">
                <button className="minor" disabled={!offset} onClick={() => setOffset(offset - 50)}>
                  Previous
                </button>
                <button
                  className="minor"
                  disabled={rows.length <= 50}
                  onClick={() => setOffset(offset + 50)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
