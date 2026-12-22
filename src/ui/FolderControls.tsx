import { useEffect, useState } from 'react';
import { allowFolder, checkFolder, connectFolder, disconnectFolder, useFolder } from '../account/folder';
import { forMembers, useGuest } from '../account/guest';
import { ago } from './agoText';

/** The project folder on this PC: choose it, allow it again, check it, change it. "bar" is the short form for Your projects. */
export function FolderControls({ variant = 'full' }: { variant?: 'full' | 'bar' }) {
  const f = useFolder();
  const guest = useGuest();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 20000);
    return () => clearInterval(t);
  }, []);

  if (f.status === 'unsupported')
    return variant === 'bar' ? null : (
      <p className="muted small">
        This browser cannot connect to a folder. Use Chrome or Edge on a computer, or save single projects with <strong>💾 Save to computer</strong> and open them with{' '}
        <strong>📂 Open from computer</strong> in Your projects.
      </p>
    );

  if (guest)
    return variant === 'bar' ? null : (
      <p className="muted small">
        Every project as files in a folder on this PC, ready for the Arduino IDE.{' '}
        <button className="link" onClick={() => forMembers('folder', () => undefined)}>
          Log in
        </button>{' '}
        to use it.
      </p>
    );

  const messages = (
    <>
      {f.error && (
        <p className="acc-note error" role="alert">
          {f.error}
        </p>
      )}
      {f.note && !f.error && (
        <p className="acc-note ok" role="status">
          {f.note}
        </p>
      )}
    </>
  );

  if (f.status === 'none')
    return variant === 'bar' ? (
      <div className="folder-bar">
        <span className="fb-icon" aria-hidden>
          📁
        </span>
        <span className="fb-text">Keep your projects as files in a folder on this PC, ready for the Arduino IDE.</span>
        <button className="small-btn" onClick={() => void connectFolder()}>
          Choose a folder
        </button>
        {f.error && <span className="fb-error">{f.error}</span>}
      </div>
    ) : (
      <div className="folder-ctl">
        <p>
          Choose a folder, for example <strong>Documents\Diodebench</strong>. Every project is saved there by itself, in its own folder with a <code>.diodebench</code>{' '}
          file and a <code>.ino</code> file that opens in the Arduino IDE. Projects you put into the folder, and code you change in another program, show up here.
        </p>
        <div className="row-gap">
          <button className="primary" onClick={() => void connectFolder()}>
            📁 Choose a folder
          </button>
        </div>
        {messages}
      </div>
    );

  if (f.status === 'ask')
    return (
      <div className={variant === 'bar' ? 'folder-bar ask' : 'folder-ctl'}>
        {variant === 'bar' && (
          <span className="fb-icon" aria-hidden>
            📁
          </span>
        )}
        <span className="fb-text">
          Allow Diodebench to use your folder <strong>“{f.name}”</strong> again. The browser asks once after it was closed.
        </span>
        <span className="row-gap">
          <button className={variant === 'bar' ? 'small-btn primary' : 'primary'} onClick={() => void allowFolder()}>
            Allow
          </button>
          {variant === 'full' && <button onClick={() => void disconnectFolder()}>Stop using it</button>}
        </span>
      </div>
    );

  // on
  if (variant === 'bar')
    return (
      <div className="folder-bar on">
        <span className="fb-icon" aria-hidden>
          📁
        </span>
        <span className="fb-text">
          Also saved as files in <strong>“{f.name}”</strong> on this PC{f.savedAt ? ` · ${ago(f.savedAt)}` : ''}.
          {f.note && <span className="fb-note"> {f.note}</span>}
        </span>
        <button className="small-btn" onClick={() => void checkFolder()} title="Open projects put into the folder and code changed in another program">
          ⟳ Check the folder
        </button>
        {f.error && <span className="fb-error">{f.error}</span>}
      </div>
    );
  return (
    <div className="folder-ctl">
      <p>
        Saving in <strong>“{f.name}”</strong>
        {f.savedAt ? ` · last saved ${ago(f.savedAt)}` : ''}. Each project has its own folder there; open its <code>.ino</code> file in the Arduino IDE. Diodebench never
        deletes your files.
      </p>
      <div className="row-gap">
        <button onClick={() => void checkFolder()}>⟳ Check for new files</button>
        <button onClick={() => void connectFolder()}>Change folder</button>
        <button onClick={() => void disconnectFolder()}>Stop using it</button>
      </div>
      {messages}
    </div>
  );
}
