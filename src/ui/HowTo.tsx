import { useEffect, useRef } from 'react';
import { SITE } from '../site';
import { Icon } from './icons';

const STEPS = [
  { title: 'Pick your board', text: 'Choose the board you own on the Boards page. The lessons and the Workbench use it too.' },
  { title: 'Look at it in 3D', text: 'Drag to turn the board. Tap a number or a pin to read what it does.' },
  { title: 'Build a mission on the Workbench', text: 'Each mission shows you what to place and wire. A step gets its gold mark when it is done. Then press Run.' },
  { title: 'Build your own idea', text: 'Add parts from the list below the work area. Click a dot and then another dot to draw a wire, and write your code.' },
  { title: 'Test it, then build it for real', text: 'The Workbench warns you about anything that could damage a real board. When your project works, copy the code into the Arduino IDE.' },
];

/** Short onboarding strip, shown until the user closes it. */
export function GuideStrip({ onOpen, onClose }: { onOpen: () => void; onClose: () => void }) {
  return (
    <section className="guide-strip" aria-label="Getting started">
      <ol>
        {STEPS.slice(0, 3).map((s) => (
          <li key={s.title}>
            <i className="pad" />
            {s.title}
          </li>
        ))}
      </ol>
      <button className="small-btn" onClick={onOpen}>
        Read the guide
      </button>
      <button className="icon small-btn" onClick={onClose} aria-label="Hide the getting started tips">
        <Icon name="close" />
      </button>
    </section>
  );
}

/** The full "How to use" guide in a dialog. */
export function GuideDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="guide" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} aria-labelledby="guide-title">
      <div className="guide-body">
        <div className="row-between">
          <h2 id="guide-title">How to use Ampbo</h2>
          <button className="icon" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <ol className="guide-steps">
          {STEPS.map((s) => (
            <li key={s.title}>
              <i className="pad" />
              <div>
                <strong>{s.title}</strong>
                <p>{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <h3>The pages</h3>
        <dl className="facts">
          <dt>Boards</dt>
          <dd>Every board in 3D, with its strengths, safety notes and project ideas.</dd>
          <dt>Parts</dt>
          <dd>What each component does, how to wire it, and example code. You can search with everyday words like “light” or “distance”.</dd>
          <dt>Projects</dt>
          <dd>Finished examples to run and copy, and all your own projects.</dd>
          <dt>Workbench</dt>
          <dd>Build a circuit in 2D or 3D, write its code and run it with real voltages and currents.</dd>
          <dt>Learn</dt>
          <dd>Short lessons about pins, voltage, LEDs, buttons and sensors, on your board.</dd>
          <dt>Compare</dt>
          <dd>All boards side by side.</dd>
        </dl>
        <h3>Your account</h3>
        <p>
          You can look at everything and build one project without an account. Log in (free, with GitHub{SITE.emailLogin && ' or your email'}) to keep all your projects, open them on any computer,
          share them, and save them as files on your PC.
        </p>
        <h3>Mouse and touch in 3D</h3>
        <dl className="facts">
          <dt>Turn</dt>
          <dd>Drag with one finger or the left mouse button</dd>
          <dt>Zoom</dt>
          <dd>Pinch, or hold Ctrl (Cmd on a Mac) and scroll</dd>
          <dt>Move</dt>
          <dd>Drag with two fingers or the right mouse button</dd>
        </dl>
        <button className="primary" onClick={onClose}>
          Close
        </button>
      </div>
    </dialog>
  );
}
