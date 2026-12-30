import { useEffect, useRef, useState } from 'react';
import { Bookmark as Ribbon, Pencil, Trash2 } from 'lucide-react';
import {
  MAX_BOOKMARKS,
  depth,
  readView,
  relative,
  validView,
  viewParams,
  type Bookmark,
  type View,
} from '@deeper/shared';
import { post } from './session';

const storageKey = 'deeper.guest.bookmarks';
function localBookmarks(): Bookmark[] {
  const saved = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  if (!Array.isArray(saved)) throw new Error();
  return saved.filter((item) => typeof item?.name === 'string' && validView(item.view));
}
function describe(view: View) {
  return (
    Math.floor(relative(view.x)) +
    ', ' +
    Math.floor(relative(view.y)) +
    ' · Layer ' +
    depth(view.zoom)
  );
}
type Props = {
  artist?: string;
  here: View;
  visit: (view: View) => void;
};
export function Bookmarks({ artist, here, visit }: Props) {
  const [items, setItems] = useState<Bookmark[]>();
  const input = useRef<HTMLInputElement>(null);
  const [edit, setEdit] = useState<Bookmark>();
  const [removing, setRemoving] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = viewParams(here).toString();
  const saved = items?.find((item) => item.view === current);
  useEffect(() => {
    let closed = false;
    async function load() {
      try {
        if (!artist) return setItems(localBookmarks());
        const response = await fetch('/api/bookmarks', {
          headers: { 'X-Deeper-Artist': artist },
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!closed) setItems(data);
      } catch {
        if (!closed) setError('Couldn’t load bookmarks. Reopen this panel to try again.');
      }
    }
    void load();
    return () => {
      closed = true;
    };
  }, [artist]);

  useEffect(() => {
    if (edit) {
      input.current?.focus();
      input.current?.select();
    }
  }, [edit]);

  async function change(view: string, name: string | null) {
    if (busy) return;
    if (name === '') return setError('Enter a bookmark name.');
    setBusy(true);
    setError('');
    try {
      if (artist) {
        const response = await post('bookmarks', { name, view }, artist);
        const data = await response.json();
        if (!response.ok) return setError(data.error || 'Couldn’t update your bookmarks.');
        setItems(data);
      } else {
        const next = localBookmarks().filter((item) => item.view !== view);
        if (name !== null) next.unshift({ view, name });
        if (next.length > MAX_BOOKMARKS)
          return setError('You can save up to ' + MAX_BOOKMARKS + ' bookmarks.');
        localStorage.setItem(storageKey, JSON.stringify(next));
        setItems(next);
      }
      setEdit(undefined);
      setRemoving(undefined);
    } catch {
      setError('Couldn’t update your bookmarks. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h2 id="heading">Bookmarks</h2>
      <p className="map-caption">
        {artist
          ? 'Private to your artist account, on all your devices.'
          : 'Guest bookmarks stay in this browser. Signed-in artists have a separate list.'}
      </p>
      {items && (
        <form
          className="save-spot"
          key={edit ? 'edit-' + edit.view : (saved?.view ?? 'new')}
          onSubmit={(event) => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get('name')).trim();
            void change(edit?.view ?? current, name);
          }}
        >
          <label>
            {edit ? 'Rename bookmark' : saved ? 'Saved here' : 'Save this spot'}
            <small>{describe(edit ? readView(new URLSearchParams(edit.view)) : here)}</small>
            <input
              ref={input}
              aria-label="Bookmark name"
              name="name"
              placeholder="Bookmark name"
              required
              maxLength={40}
              defaultValue={edit?.name ?? saved?.name ?? ''}
            />
          </label>
          <div>
            {edit && (
              <button type="button" disabled={busy} onClick={() => setEdit(undefined)}>
                Cancel
              </button>
            )}
            <button type="submit" className="primary" disabled={busy}>
              <Ribbon size={17} />
              {edit || saved ? 'Update bookmark' : 'Save bookmark'}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="auth-error">
          {error}
        </p>
      )}
      {!items && !error && <p>Loading bookmarks…</p>}
      {items?.length === 0 && (
        <p className="map-empty">Save your first spot to return at the same zoom.</p>
      )}
      <div className="bookmark-list">
        {items?.map((item) => {
          const view = readView(new URLSearchParams(item.view));
          return (
            <div key={item.view}>
              <button
                className="visit"
                aria-label={'Visit ' + item.name}
                onClick={() => visit(view)}
              >
                <Ribbon size={20} fill={item.view === current ? 'var(--green)' : '#9adfff'} />
                <span>
                  {item.name}
                  <small>{describe(view)}</small>
                </span>
              </button>
              {removing === item.view ? (
                <>
                  <button disabled={busy} onClick={() => setRemoving(undefined)}>
                    Cancel
                  </button>
                  <button
                    disabled={busy}
                    className="remove"
                    onClick={() => change(item.view, null)}
                  >
                    Remove
                  </button>
                </>
              ) : (
                <>
                  <button
                    disabled={busy}
                    aria-label={'Rename ' + item.name}
                    onClick={() => {
                      setEdit(item);
                      setRemoving(undefined);
                      setError('');
                    }}
                  >
                    <Pencil size={17} />
                  </button>
                  <button
                    disabled={busy}
                    aria-label={'Remove ' + item.name}
                    onClick={() => {
                      setRemoving(item.view);
                      setEdit(undefined);
                    }}
                  >
                    <Trash2 size={17} />
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
