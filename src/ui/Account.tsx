import { useEffect, useRef, useState } from 'react';
import { closeAccount, hideToast, loginWithGitHub, loginWithLink, logOut, openAccount, sendEmailLink, syncNow, useAccount, verifyCode, type AccountState, type LoginReason } from '../account/account';
import { allowFolder, connectFolder, useFolder } from '../account/folder';
import { isUntouchedStarter, loadProjects } from '../circuit/project';
import { SITE } from '../site';
import { ago } from './agoText';

/** Initials for the round avatar: from the name, else the email. */
export function initials(a: AccountState): string {
  const words = (a.name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length) return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase();
  return (a.email ?? a.username ?? '?').trim()[0]?.toUpperCase() ?? '?';
}

function syncInfo(a: AccountState): { cls: 'ok' | 'saving' | 'problem'; text: string } {
  if (a.sync === 'saving') return { cls: 'saving', text: 'Saving your projects…' };
  if (a.sync === 'offline') return { cls: 'problem', text: 'Offline: changes wait in this browser' };
  if (a.sync === 'error') return { cls: 'problem', text: a.syncError ?? 'Could not save online. It tries again by itself.' };
  const n = loadProjects().filter((p) => !isUntouchedStarter(p)).length;
  return { cls: 'ok', text: `${n === 1 ? '1 project' : `${n} projects`} saved online${a.syncedAt ? ` · ${ago(a.syncedAt)}` : ''}` };
}

/** The button at the top right: "Log in", or the account's initials, which open the account menu. */
export function AccountButton() {
  const a = useAccount();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => wrap.current && !wrap.current.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const nav = () => setOpen(false);
    window.addEventListener('pointerdown', down);
    window.addEventListener('keydown', key);
    window.addEventListener('hashchange', nav);
    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('keydown', key);
      window.removeEventListener('hashchange', nav);
    };
  }, [open]);
  useEffect(() => {
    if (a.status !== 'in') setOpen(false);
  }, [a.status]);

  if (a.status === 'off') return null;
  if (a.status !== 'in')
    return (
      <button className="account-btn" onClick={openAccount} disabled={a.status === 'starting'}>
        {a.status === 'starting' ? 'Logging in…' : 'Log in'}
      </button>
    );
  const s = syncInfo(a);
  return (
    <div className="acc-anchor" ref={wrap}>
      <button
        className={`account-btn avatar${open ? ' on' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Your account (${a.email ?? ''}). ${s.text}`}
        title={`${a.name ?? a.email ?? ''}\n${s.text}`}
      >
        <span className="av-letter">{initials(a)}</span>
        <i className={`av-light ${s.cls}`} aria-hidden />
      </button>
      {open && <AccountMenu a={a} onClose={() => setOpen(false)} />}
    </div>
  );
}

function AccountMenu({ a, onClose }: { a: AccountState; onClose: () => void }) {
  const f = useFolder();
  const s = syncInfo(a);
  const [busy, setBusy] = useState(false);
  return (
    <div className="acc-menu" role="menu" aria-label="Your account">
      <div className="am-head">
        <span className="am-avatar" aria-hidden>
          {initials(a)}
        </span>
        <span className="am-who">
          <strong>{a.name ?? a.email}</strong>
          <span className="muted small">
            {a.provider === 'github' && a.username ? (
              <>
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
                  <path fill="currentColor" d={GITHUB_PATH} />
                </svg>
                <span className="am-line">
                  {a.username}
                  {a.name && a.email ? ` · ${a.email}` : ''}
                </span>
              </>
            ) : (
              <span className="am-line">{a.email}</span>
            )}
          </span>
        </span>
      </div>
      <div className={`am-status ${s.cls}`}>
        <span className="am-ico" aria-hidden>
          ☁️
        </span>
        <span className="am-text">{s.text}</span>
        <button className="icon" onClick={() => void syncNow()} title="Save now" aria-label="Save now">
          ⟳
        </button>
      </div>
      {f.status !== 'unsupported' && (
        <div className={`am-status folder ${f.status === 'on' ? 'ok' : ''}`}>
          <span className="am-ico" aria-hidden>
            📁
          </span>
          {f.status === 'on' ? (
            <span className="am-text">
              Also saving in <strong>“{f.name}”</strong> on this PC
            </span>
          ) : f.status === 'ask' ? (
            <>
              <span className="am-text">
                Folder <strong>“{f.name}”</strong> needs your OK
              </span>
              <button className="small-btn" onClick={() => void allowFolder()}>
                Allow
              </button>
            </>
          ) : (
            <>
              <span className="am-text">Save projects in a folder on this PC</span>
              <button className="small-btn" onClick={() => void connectFolder()}>
                Choose
              </button>
            </>
          )}
        </div>
      )}
      <nav className="am-links">
        <a href="#/projects/mine" role="menuitem" onClick={onClose}>
          <span aria-hidden>▦</span> Your projects
        </a>
        <a href="#/account" role="menuitem" onClick={onClose}>
          <span aria-hidden>⚙</span> Account, folder and data
        </a>
      </nav>
      <div className="am-foot">
        <button
          className="am-logout"
          role="menuitem"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await logOut();
            setBusy(false);
            onClose();
          }}
        >
          <span aria-hidden>↪</span> {busy ? 'Logging out…' : 'Log out'}
        </button>
      </div>
    </div>
  );
}

/** The login window (for people who are not logged in), and the short messages after logging out. */
export function AccountDialog() {
  const a = useAccount();
  const ref = useRef<HTMLDialogElement>(null);
  const show = a.open && a.status !== 'in';
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (show && !d.open) d.showModal();
    if (!show && d.open) d.close();
  }, [show]);
  if (a.status === 'off') return null;
  return (
    <>
      <dialog ref={ref} className="guide account" onClose={closeAccount} onClick={(e) => e.target === ref.current && closeAccount()} aria-labelledby="account-title">
        <div className="guide-body">
          <div className="row-between">
            <h2 id="account-title">{a.link ? 'Log in on this device?' : (a.why?.title ?? 'Log in to Diodebench')}</h2>
            <button className="icon" onClick={closeAccount} aria-label="Close">
              ✕
            </button>
          </div>
          {a.note && (
            <p className={`acc-note ${a.note.kind}`} role="status">
              {a.note.text}
            </p>
          )}
          {a.status === 'starting' ? <p className="muted">Logging in…</p> : a.link ? <LinkHere /> : <SignIn why={a.why} />}
          {a.why?.instead && a.status === 'guest' && (
            <div className="acc-instead">
              <p>{a.why.instead.text}</p>
              <button
                onClick={() => {
                  const go = a.why!.instead!.run;
                  closeAccount();
                  go();
                }}
              >
                {a.why.instead.label}
              </button>
            </div>
          )}
        </div>
      </dialog>
      {a.toast && (
        <div className="acc-toast" role="status">
          <span>{a.toast}</span>
          <button className="icon" onClick={hideToast} aria-label="Close">
            ✕
          </button>
        </div>
      )}
    </>
  );
}

const GITHUB_PATH =
  'M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.92-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.23.83 1.23.83.72 1.22 1.88.87 2.33.66.07-.52.28-.87.5-1.07-1.78-.2-3.65-.89-3.65-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.66 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 8 0Z';

/** They opened the link from the login email in another browser than the one where they asked for it. */
function LinkHere() {
  return (
    <>
      <p>The link from your email logs you in here. It works only once.</p>
      <button className="primary" onClick={() => void loginWithLink()}>
        Log in here
      </button>
      <p className="muted small">Do you want to log in on another computer? Close this window and type the code from the email there.</p>
    </>
  );
}

function SignIn({ why }: { why?: LoginReason }) {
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
          We sent an email to <strong>{email.trim()}</strong>. Open the link in it, or type the code from it here:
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
          <span className="row-gap">
            <input className="acc-code" aria-label="Code from the email" autoFocus inputMode="numeric" autoComplete="one-time-code" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, '').slice(0, 10))} />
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
        <p className="muted small">It can take a minute. Look in the spam folder too. The link and the code work once, for one hour.</p>
        <button className="link" onClick={() => setSent(false)}>
          Use another email or send it again
        </button>
      </div>
    );

  return (
    <>
      {why ? (
        <p>{why.text}</p>
      ) : (
        <>
          <p>You can look around and try one project without an account. With a free account you can:</p>
          <ul className="acc-why">
            <li>keep all your projects and open them on any computer</li>
            <li>copy the example projects and share yours with a link</li>
            <li>save projects as files, or in a folder on your PC</li>
            <li>keep your lesson progress</li>
          </ul>
        </>
      )}
      <button className="acc-github" onClick={() => void github()} disabled={busy}>
        <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden>
          <path fill="currentColor" d={GITHUB_PATH} />
        </svg>
        Continue with GitHub
      </button>
      {SITE.emailLogin ? (
        <>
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
        </>
      ) : (
        <p className="small">
          No GitHub account yet?{' '}
          <a href="https://github.com/signup" target="_blank" rel="noreferrer">
            Make one for free ↗
          </a>
          , then come back here.
        </p>
      )}
      {problem && (
        <p className="acc-note error" role="alert">
          {problem}
        </p>
      )}
      <p className="muted small">
        New here? This makes your account too: free, no password. We store your email address, your projects and your lesson progress; see{' '}
        <a href="#/about/privacy" onClick={closeAccount}>
          Privacy
        </a>
        .
      </p>
    </>
  );
}
