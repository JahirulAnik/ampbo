import { useEffect, useRef } from 'react';

const STEPS = [
  { title: 'Pick your board', text: 'Choose the board you own from the cards at the top. Everything on the site follows that choice.' },
  { title: 'Explore it in 3D', text: 'Drag to turn the board. Tap a numbered marker or a single pin, and its description appears right under the board.' },
  { title: 'Build on the Workbench', text: 'Open the Workbench and start a 🎯 mission. Each step ticks itself off: place the parts, wire them, read the code, press ▶ Run.' },
  { title: 'Build your own idea', text: 'Add any parts from the list on the left, click a dot and then another dot to draw a wire, and write your code. Switch to 3D to see it on a desk.' },
  { title: 'Test it, then build it for real', text: 'The Checks tab warns about anything that could damage a real board. When it works here, copy the code into the Arduino IDE.' },
];

/** Short onboarding strip, shown until the user closes it. */
export function GuideStrip({ onOpen, onClose }: { onOpen: () => void; onClose: () => void }) {
  return (
    <section className="guide-strip" aria-label="Getting started">
      <ol>
        {STEPS.slice(0, 3).map((s, i) => (
          <li key={s.title}>
            <span className="gs-no">{i + 1}</span>
            <span>
              <strong>{s.title}.</strong>
              <span className="gs-text"> {s.text.split('.')[0]}.</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="gs-actions">
        <button className="ghost" onClick={onOpen}>Full guide</button>
        <button className="icon" onClick={onClose} aria-label="Hide the getting started tips">✕</button>
      </div>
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
          <h2 id="guide-title">How to use CircuitNest</h2>
          <button className="icon" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <ol className="guide-steps">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <span className="gs-no">{i + 1}</span>
              <div>
                <strong>{s.title}</strong>
                <p>{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <h3>The other pages</h3>
        <dl className="facts">
          <dt>Boards</dt>
          <dd>Every board in 3D: tap any part or pin to learn what it does. Below: strengths, safety notes and project ideas.</dd>
          <dt>Workbench</dt>
          <dd>Missions step by step, or your own project: easy modules, transistors, motors, sensors and screens, code that runs, real voltages and currents, in 2D or 3D.</dd>
          <dt>Learn</dt>
          <dd>Short lessons on pins, voltage, LEDs, buttons and sensors, using your board.</dd>
          <dt>Parts</dt>
          <dd>Every component: what it does, how to wire it, example code. Search with everyday words like "light" or "distance".</dd>
          <dt>Projects</dt>
          <dd>Finished example projects to study, run and copy, and all your own projects.</dd>
          <dt>Compare</dt>
          <dd>All boards side by side, to choose the right one for a project.</dd>
        </dl>
        <h3>Mouse and touch</h3>
        <dl className="facts">
          <dt>Turn</dt>
          <dd>Drag with one finger or the left mouse button</dd>
          <dt>Zoom</dt>
          <dd>Pinch, or hold Ctrl (⌘ on Mac) and scroll</dd>
          <dt>Move</dt>
          <dd>Drag with two fingers or the right mouse button</dd>
        </dl>
        <button className="primary" onClick={onClose}>Got it</button>
      </div>
    </dialog>
  );
}
