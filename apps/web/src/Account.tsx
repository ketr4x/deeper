import { useState } from 'react';
import { LogOut, Droplet, Timer } from 'lucide-react';
import { formatCredits, type Account, type Paint, type Provider } from '@deeper/shared';
import { post, type Session } from './session';

const labels = { google: 'Google', discord: 'Discord' };
export function loginError(code: string | null) {
  switch (code) {
    case 'access_denied':
      return 'Sign-in canceled. Choose a provider to try again.';
    case 'account_not_linked':
      return 'This email already has an account. Sign in with the provider you used first.';
    case 'email_not_verified':
    case 'email_not_found':
      return 'Verify your email with your provider, then sign in again.';
    case 'state_mismatch':
    case 'state_not_found':
      return 'Sign-in expired or cookies were blocked. Allow cookies and try again.';
    default:
      return 'Couldn’t sign in. Please try again.';
  }
}
function time(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return seconds < 60 ? seconds + 's' : Math.floor(seconds / 60) + 'm ' + (seconds % 60) + 's';
}
export function PaintMeter({ paint, open }: { paint: Paint; open: () => void }) {
  const { remaining, capacity, nextInMs } = paint;
  return (
    <button className="panel meter" aria-label="Paint supply" title="Paint supply" onClick={open}>
      <Droplet size={23} fill={remaining ? '#41d8ff' : '#e5e9f2'} />
      <span>
        <strong>
          {formatCredits(remaining)} <small>/ {capacity}</small>
        </strong>
        <span className="tank">
          <i style={{ width: (Number(remaining) * 100) / capacity + '%' }} />
        </span>
      </span>
      {!!nextInMs && (
        <span className="refill">
          <Timer size={15} />
          {time(nextInMs)}
        </span>
      )}
    </button>
  );
}

type Props = {
  account?: Account;
  paint?: Paint;
  session: Session;
  busy: boolean;
  spot: string;
  color: string;
  initialError: string;
  gallery: () => void;
  close: (message?: string) => void;
};
export function AccountDialog({
  account,
  paint,
  session,
  busy,
  spot,
  color,
  initialError,
  gallery,
  close,
}: Props) {
  const [signup, setSignup] = useState(false);
  const [working, setWorking] = useState(false);
  const artist = account?.artist;
  const [error, setError] = useState(artist ? '' : initialError);

  async function submit(action: string, body: unknown, success?: string) {
    if (working) return;
    setError('');
    setWorking(true);
    try {
      const response = await post(action, body);
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 429) setError('Too many tries. Please wait a minute and try again.');
        else if (action === 'profile') setError(data.error || 'Unable to change your name.');
        else if (action === 'auth/sign-in/email')
          setError('Check your email and password and try again.');
        else if (action === 'auth/sign-up/email')
          setError('Could not create an account. If you already have one, sign in.');
        else setError('Something went wrong. Please try again.');
        if (response.status === 401 && artist) await session.refresh();
        return;
      }
      if (action === 'auth/sign-in/social') {
        if (!data.url) throw new Error();
        location.assign(data.url);
        return;
      }
      await session.accountChanged();
      if ((action === 'auth/sign-out') === !!session.artist) throw new Error();
      close(success);
    } catch {
      setError('Could not finish. Check your connection and try again.');
    } finally {
      setWorking(false);
    }
  }
  function social(provider: Provider) {
    const back = new URL(spot);
    back.searchParams.set('ink', color);
    const callbackURL = back.href;
    back.searchParams.set('login', 'failed');
    void submit('auth/sign-in/social', { provider, callbackURL, errorCallbackURL: back.href });
  }

  return (
    <>
      <h2 id="heading">{artist ? 'Artist profile' : signup ? 'Create account' : 'Sign in to draw'}</h2>
      {!account ? (
        <p>Checking your account…</p>
      ) : artist && paint ? (
        <>
          <button className="switch" onClick={gallery}>
            View my artwork and stats
          </button>
          {artist.restricted && (
            <p role="alert">Drawing and profile changes are restricted on this account.</p>
          )}
          <div className="supply">
            <b>
              <Droplet fill="#41d8ff" size={20} />
              {formatCredits(paint.remaining)} of {paint.capacity} credits
            </b>
            <span className="tank">
              <i style={{ width: (Number(paint.remaining) * 100) / paint.capacity + '%' }} />
            </span>
            <small>
              {paint.nextInMs ? 'Next refill in ' + time(paint.nextInMs) : 'Full supply'} · +1 every{' '}
              {time(paint.refillMs)}
            </small>
          </div>
          <p>
            Smaller pixels cost less. A full-size pixel costs 1 credit, half-width costs 0.25, and
            quarter-width costs 0.0625. Erasing, undo and redo use the same prices.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit(
                'profile',
                { name: new FormData(e.currentTarget).get('name') },
                'Display name saved',
              );
            }}
          >
            <label>
              Display name
              <input
                key={artist.name}
                name="name"
                defaultValue={artist.name}
                pattern="[a-zA-Z0-9_\-]{1,18}"
                maxLength={18}
                required
                title="Use letters, numbers, underscores or hyphens"
              />
            </label>
            <small>Only your display name appears next to your cursor.</small>
            <button className="primary" disabled={working}>
              Save name
            </button>
          </form>
          <button
            className="sign-out"
            disabled={working || busy}
            onClick={() => submit('auth/sign-out', {}, 'Signed out')}
          >
            <LogOut size={17} />
            Sign out
          </button>
        </>
      ) : account.local ? (
        <>
          <p>Use a local account to draw on this server. Your email stays private.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const fields = new FormData(e.currentTarget);
              void submit(
                signup ? 'auth/sign-up/email' : 'auth/sign-in/email',
                {
                  email: fields.get('email'),
                  password: fields.get('password'),
                  ...(signup ? { name: 'Artist' } : {}),
                },
                signup ? 'Account created. Pick a color and draw!' : 'Welcome back!',
              );
            }}
          >
            <label>
              Email
              <input
                type="email"
                name="email"
                autoComplete="email"
                required
                placeholder="you@example.com"
              />
            </label>
            <label>
              Password
              <input
                type="password"
                autoComplete={signup ? 'new-password' : 'current-password'}
                name="password"
                minLength={signup ? 12 : 1}
                maxLength={128}
                required
                placeholder={signup ? 'At least 12 characters' : 'Enter your password'}
              />
            </label>
            <button className="primary" disabled={working}>
              {working ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
            </button>
          </form>
          <button
            className="switch"
            disabled={working}
            onClick={() => {
              setSignup(!signup);
              setError('');
            }}
          >
            {signup ? 'Have an account? Sign in' : 'New here? Create an account'}
          </button>
        </>
      ) : account.providers.length ? (
        <>
          <p>Explore freely. Sign in to paint and keep your pixel supply across devices.</p>
          {account.providers.map((id) => (
            <button key={id} className={'provider ' + id} disabled={working} onClick={() => social(id)}>
              <img src={id === 'google' ? '/google.png' : '/discord.svg'} width="21" alt="" />
              Continue with {labels[id]}
            </button>
          ))}
          <small>We’ll give you a public artist name. Your email and real name stay private.</small>
        </>
      ) : (
        <p>This map is read-only until the host connects a sign-in provider.</p>
      )}
      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
