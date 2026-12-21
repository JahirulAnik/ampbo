import { useEffect, useRef, useState } from 'react';
import { closeAccount, deleteAccount, loginWithGitHub, logOut, openAccount, sendEmailLink, syncNow, useAccount, verifyCode, type AccountState } from '../account/account';
import { ConfirmButton } from './ConfirmButton';

const ago = (t?: number) => {
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

/** The button at the top right: "Log in", or the first letter of the account with a small saving light. */
export function AccountButton() {
  const a = useAccount();
  if (a.status === 'off') return null;
  if (a.status !== 'in')
    return (
      <button className="account-btn" onClick={openAccount} disabled={a.status === 'starting'}>
        {a.status === 'starting' ? 'Logging in…' : 'Log in'}
      </button>
    );
  const letter = (a.email ?? '?').trim()[0]?.toUpperCase() ?? '?';
  const light = a.sync === 'saving' ? 'saving' : a.sync === 'offline' || a.sync === 'error' ? 'problem' : 'ok';
  const title = a.sync === 'saving' ? 'Saving to your account…' : a.sync === 'offline' ? 'Offline: changes are kept in this browser' : a.sync === 'error' ? 'Could not save online' : 'Saved in your account';
  return (
    <button className="account-btn avatar" onClick={openAccount} aria-label={`Your account (${a.email ?? ''}). ${title}`} title={`${a.email ?? ''}\n${title}`}>
      <span className="av-letter">{letter}</span>
      <i className={`av-light ${light}`} aria-hidden />
    </button>
  );
}

/** The account window: log in, or see where projects are saved, log out and delete the account. */
export function AccountDialog() {
  const a = useAccount();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (a.open && !d.open) d.showModal();
    if (!a.open && d.open) d.close();
  }, [a.open]);
  if (a.status === 'off') return null;
  return (
    <dialog ref={ref} className="guide account" onClose={closeAccount} onClick={(e) => e.target === ref.current && closeAccount()} aria-labelledby="account-title">
      <div className="guide-body">
        <div className="row-between">
          <h2 id="account-title">{a.status === 'in' ? 'Your account' : 'Log in to CircuitNest'}</h2>
          <button className="icon" onClick={closeAccount} aria-label="Close">
            ✕
          </button>
        </div>
        {a.note && (
          <p className={`acc-note ${a.note.kind}`} role="status">
            {a.note.text}
          </p>
        )}
        {a.status === 'in' ? <SignedIn a={a} /> : a.status === 'starting' ? <p className="muted">Logging in…</p> : <SignIn />}
      </div>
    </dialog>
  );
}

function SignIn() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const send = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setProblem('Please check the email address.');
    setBusy(true);
    setProblem(null);
    const err = await sendEmailLink(email);
    setBusy(false);
    if (err) setProblem(err);
    else setSent(true);
  };
  const github = async () => {
    setBusy(true);
    setProblem(null);
    const err = await loginWithGitHub();
    // on success the browser goes to GitHub
    if (err) {
      setBusy(false);
      setProblem(err);
    }
  };

  if (sent)
    return (
      <div className="acc-sent">
        <p className="acc-big">📬 Check your email</p>
        <p>
          We sent a login link to <strong>{email.trim()}</strong>. Open it <strong>in this browser</strong> and you are logged in. It can take a minute; look in the spam folder too.
        </p>
        <form
          className="acc-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setProblem(null);
            const err = await verifyCode(email, code);
            setBusy(false);
            if (err) setProblem(err);
          }}
        >
          <label className="small" htmlFor="acc-code">
            Reading your email on another device? Type the code from the email instead:
          </label>
          <span className="row-gap">
            <input id="acc-code" className="acc-code" inputMode="numeric" autoComplete="one-time-code" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, '').slice(0, 10))} />
            <button type="submit" disabled={busy || code.length < 6}>
              Log in
            </button>
          </span>
        </form>
        {problem && (
          <p className="acc-note error" role="alert">
            {problem}
          </p>
        )}
        <p className="muted small">The link and the code work once and for one hour.</p>
        <button className="link" onClick={() => setSent(false)}>
          Use another email or send it again
        </button>
      </div>
    );

  return (
    <>
      <p>Keep your projects in your account and open them on any computer. Logging in is optional: everything works without it.</p>
      <button className="acc-github" onClick={() => void github()} disabled={busy}>
        <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden>
          <path
            fill="currentColor"
            d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.92-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.23.83 1.23.83.72 1.22 1.88.87 2.33.66.07-.52.28-.87.5-1.07-1.78-.2-3.65-.89-3.65-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.66 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 8 0Z"
          />
        </svg>
        Continue with GitHub
      </button>
      <div className="acc-or">
        <span>or with your email</span>
      </div>
      <form
        className="acc-form"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <input type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email address" required />
        <button className="primary" type="submit" disabled={busy}>
          {busy ? 'Sending…' : 'Email me a login link'}
        </button>
      </form>
      {problem && (
        <p className="acc-note error" role="alert">
          {problem}
        </p>
      )}
      <p className="muted small">
        No password needed. We store your email address and the projects you save; see <a href="#/about/privacy" onClick={closeAccount}>Privacy</a>.
      </p>
    </>
  );
}

function SignedIn({ a }: { a: AccountState }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 15000);
    return () => clearInterval(t);
  }, []);
  const status =
    a.sync === 'saving'
      ? { cls: 'saving', text: 'Saving your projects…' }
      : a.sync === 'offline'
        ? { cls: 'problem', text: 'You are offline. Your changes are kept in this browser and saved online when you are back.' }
        : a.sync === 'error'
          ? { cls: 'problem', text: a.syncError ?? 'Could not save online. It tries again by itself.' }
          : { cls: 'ok', text: `All your projects are saved in your account${a.syncedAt ? ` · ${ago(a.syncedAt)}` : ''}.` };

  return (
    <>
      <p>
        Logged in as <strong>{a.email}</strong>
        {a.provider === 'github' ? ' (with GitHub)' : ''}.
      </p>
      <p className={`acc-sync ${status.cls}`}>
        <i className={`av-light ${status.cls}`} aria-hidden /> {status.text}
      </p>
      <p className="muted small">Projects save by themselves a moment after each change. Log in on another computer to find them there.</p>
      <div className="row-gap">
        <button onClick={() => void syncNow()} disabled={a.sync === 'saving'}>
          ⟳ Save now
        </button>
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await logOut();
            setBusy(false);
          }}
        >
          {busy ? 'Logging out…' : 'Log out'}
        </button>
      </div>
      <p className="muted small">Logging out removes your projects from this browser. They stay safe in your account.</p>
      <details className="acc-danger">
        <summary>Delete my account</summary>
        <p className="small">This deletes your account and every project saved in it, right away. It cannot be undone. The copies in this browser stay until you delete them.</p>
        <ConfirmButton
          label="Delete my account"
          confirmText="Delete your account and all its projects?"
          yesText="Yes, delete my account"
          onConfirm={async () => {
            setProblem(null);
            const err = await deleteAccount();
            if (err) setProblem(err);
          }}
        >
          Delete my account
        </ConfirmButton>
        {problem && (
          <p className="acc-note error" role="alert">
            {problem}
          </p>
        )}
      </details>
    </>
  );
}
