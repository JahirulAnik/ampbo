import { useEffect, useState } from 'react';
import { deleteAccount, logOut, openAccount, syncNow, useAccount } from '../../account/account';
import { saveJsonToComputer } from '../../circuit/files';
import { PROJECTS_CHANGED, isUntouchedStarter, loadProjects, unreadableProjects } from '../../circuit/project';
import { getProgress } from '../../progress';
import { SITE } from '../../site';
import { Avatar } from '../Account';
import { ago } from '../agoText';
import { ConfirmButton } from '../ConfirmButton';
import { FolderControls } from '../FolderControls';
import { Icon } from '../icons';

const CAN_DO: [string, string, string][] = [
  ['Boards, parts, lessons, example projects', 'Yes', 'Yes'],
  ['Build and run projects', 'One at a time', 'Many'],
  ['Keep them and open them on any computer', 'No', 'Yes'],
  ['Your own copies of example projects', 'No', 'Yes'],
  ['Share links, files and a folder on your PC', 'No', 'Yes'],
  ['Lesson progress', 'In this browser', 'On any computer'],
];

/** #/account: who is logged in, where the projects are saved (browser, account, folder on this PC), and the learner's data. */
export function AccountPage() {
  const a = useAccount();
  const [count, setCount] = useState(() => loadProjects().filter((p) => !isUntouchedStarter(p)).length);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    const on = () => setCount(loadProjects().filter((p) => !isUntouchedStarter(p)).length);
    window.addEventListener(PROJECTS_CHANGED, on);
    window.addEventListener('storage', on);
    const t = setInterval(() => tick((n) => n + 1), 15000);
    return () => {
      window.removeEventListener(PROJECTS_CHANGED, on);
      window.removeEventListener('storage', on);
      clearInterval(t);
    };
  }, []);
  // #/account/folder scrolls to the folder
  useEffect(() => {
    if (location.hash.endsWith('/folder')) document.getElementById('folder')?.scrollIntoView({ block: 'start' });
  }, []);

  const loggedIn = a.status === 'in';
  const cloud =
    a.sync === 'saving'
      ? 'Saving…'
      : a.sync === 'offline'
        ? 'Offline. Changes wait in this browser and are saved when you are back online.'
        : a.sync === 'error'
          ? (a.syncError ?? 'Could not save online. It tries again by itself.')
          : `All saved${a.syncedAt ? `, ${ago(a.syncedAt)}` : ''}. Log in on another computer to find them there.`;

  const download = () => {
    const today = new Date().toISOString().slice(0, 10);
    void saveJsonToComputer(`ampbo-data-${today}.json`, {
      app: SITE.name,
      exported: new Date().toISOString(),
      account: loggedIn ? { email: a.email ?? null, name: a.name ?? null, username: a.username ?? null, loginWith: a.provider ?? null } : null,
      projects: [...loadProjects(), ...unreadableProjects().map((u) => u.raw)],
      finished: getProgress(),
    });
  };

  return (
    <div className="account-page">
      <h1>Account, folder and data</h1>
      <section className="save-row">
        {loggedIn ? (
          <>
            <Avatar a={a} />
            <div>
              <h2>{a.name ?? a.email}</h2>
              {a.name && a.email && <p>{a.email}</p>}
              <p className="muted">
                Logged in with {a.provider === 'github' ? 'GitHub' : 'an email link'}
                {a.username && ` as ${a.username}`}
              </p>
            </div>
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
          </>
        ) : a.status === 'off' ? (
          <div>
            <h2>No account needed</h2>
            <p className="muted">Your projects are saved in this browser.</p>
          </div>
        ) : (
          <>
            <div>
              <h2>You are not logged in</h2>
              <p className="muted">You can look around and try one project. Log in to keep what you build and open it on any computer.</p>
            </div>
            <button className="primary" onClick={openAccount}>
              Log in
            </button>
          </>
        )}
      </section>

      {a.status === 'guest' && (
        <section>
          <h2>What you can do</h2>
          <table className="rows">
            <thead>
              <tr>
                <td />
                <th scope="col">Without an account</th>
                <th scope="col">Logged in (free)</th>
              </tr>
            </thead>
            <tbody>
              {CAN_DO.map(([what, guest, member]) => (
                <tr key={what}>
                  <th scope="row">{what}</th>
                  <td className={guest === 'No' ? 'muted' : undefined}>{guest}</td>
                  <td>{member}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section>
        <h2>Where your projects are saved</h2>
        <div className="save-row">
          <Icon name="laptop" size={20} />
          <div>
            <h3>This browser</h3>
            <p className="muted">
              {!count
                ? 'No projects of your own yet.'
                : `${count === 1 ? '1 project' : `${count} projects`}. ${a.status !== 'guest' ? 'Always here, also without internet.' : count === 1 ? 'It stays until you clear your browser data.' : 'They stay until you clear your browser data.'}`}
            </p>
          </div>
        </div>
        {a.status !== 'off' && (
          <div className="save-row">
            <Icon name="cloud" size={20} />
            <div>
              <h3>Your account</h3>
              <p className={loggedIn && (a.sync === 'error' || a.sync === 'offline') ? 'warn-text' : 'muted'}>{loggedIn ? cloud : 'Not in use. Log in to save your projects online.'}</p>
            </div>
            {loggedIn ? (
              <button onClick={() => void syncNow()} disabled={a.sync === 'saving'}>
                Save now
              </button>
            ) : (
              <button onClick={openAccount}>Log in</button>
            )}
          </div>
        )}
        <div className="save-row" id="folder">
          <Icon name="folder" size={20} />
          <div>
            <h3>A folder on this PC</h3>
            <FolderControls />
          </div>
        </div>
      </section>

      <section>
        <h2>Your data</h2>
        <div className="save-row">
          <Icon name="download" size={20} />
          <div>
            <h3>Download all my data</h3>
            <p className="muted">All your projects and finished lessons{loggedIn ? ', and your account details,' : ''} in one file, as a backup or to take elsewhere.</p>
          </div>
          <button onClick={download}>Download</button>
        </div>
        {loggedIn && (
          <div className="save-row">
            <Icon name="trash" size={20} />
            <div>
              <h3>Delete my account</h3>
              <p className="muted">Deletes your account with every project and your lesson progress in it, right away. This cannot be undone. The copies in this browser and in your folder stay.</p>
            </div>
            <ConfirmButton
              className="danger"
              label="Delete my account"
              confirmText="Delete your account and all its projects?"
              yesText="Yes, delete it"
              onConfirm={async () => {
                setProblem(null);
                const err = await deleteAccount();
                if (err) setProblem(err);
              }}
            >
              Delete my account
            </ConfirmButton>
          </div>
        )}
        {problem && (
          <p className="note error" role="alert">
            {problem}
          </p>
        )}
        <p className="muted">
          What is stored and where: see <a href="#/about/privacy">Privacy</a>.
        </p>
      </section>
    </div>
  );
}
