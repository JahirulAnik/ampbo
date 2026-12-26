import { useEffect, useState, type ReactNode } from 'react';
import { boards } from '../../data';
import { LEVELS, MISSIONS } from '../../circuit/missions';
import { lessons as LESSONS } from '../../learn/lessons';
import { useProgress } from '../../progress';
import { useGuest } from '../../account/guest';
import { BoardPicture } from '../BoardArt';
import { Icon } from '../icons';
import { PartPic } from '../PartPic';
import { ProjectPicture, useBuilt, usePlay } from '../pictures';
import unoPicture from '../../../assets/start/uno.webp';
import ledOnPicture from '../../../assets/start/led-on.webp';

const uno = boards.find((b) => b.id === 'arduino-uno-r3')!;

/** The start page: what Ampbo is, with a program that runs, then the ways in. */
export function Home({ onBoard }: { onBoard: (id: string) => void }) {
  const { missions: done, lessons } = useProgress();
  const guest = useGuest();
  const nextMission = MISSIONS.find((m) => !done.includes(m.id)) ?? MISSIONS[0];
  const started = done.length > 0 || lessons.length > 0;

  return (
    <div className="home">
      <section className="hero">
        <div className="hero-text">
          <h1>Learn electronics by building</h1>
          <p>Wire LEDs, buttons, sensors and motors to real boards, write Arduino code and run it on your screen, before you touch real hardware.</p>
          <div className="hero-go">
            <a className="btn primary big-btn" href={`#/workbench/m-${nextMission.id}`}>
              {started ? `Continue with ${nextMission.title}` : 'Start your first mission'}
            </a>
            <a className="btn big-btn" href="#/workbench/new">
              Build your own idea
            </a>
          </div>
          <p className="hero-note">{guest ? 'Free. The first mission takes 2 minutes and needs no account.' : 'Everything you build is saved.'}</p>
        </div>
        <Blink />
      </section>

      <section className="ways" aria-label="Where to start">
        <MissionWay done={done.length} />
        <div>
          <a className="way" href="#/boards">
            <span className="pic">
              <BoardPicture board={uno} />
            </span>
            <span>
              <h2>Meet a board</h2>
              <p>Turn it in 3D and tap any part or pin to learn what it does.</p>
            </span>
          </a>
          <a className="way" href="#/learn">
            <span className="pic way-parts">
              <PartPic type="resistor" />
              <PartPic type="led" />
            </span>
            <span>
              <h2>Learn the basics</h2>
              <p>{lessons.length ? `${lessons.length} of ${LESSONS.length} lessons done.` : `${LESSONS.length} short lessons: pins, LEDs and resistors, analog input, PWM, voltages.`}</p>
            </span>
          </a>
        </div>
      </section>

      <section className="missions">
        <h2>Missions</h2>
        <div className="levels">
          {LEVELS.map((level) => (
            <div key={level}>
              <h3>{level}</h3>
              <ul>
                {MISSIONS.filter((m) => m.level === level).map((m) => (
                  <li key={m.id}>
                    <a href={`#/workbench/m-${m.id}`}>
                      <i className={`pad${done.includes(m.id) ? ' on' : ''}`} role="img" aria-label={done.includes(m.id) ? 'Done' : 'Not done yet'} />
                      <span>
                        <strong>{m.title}</strong>
                        <span className="small">{m.summary}</span>
                      </span>
                      <span className="small">{m.minutes} min</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="lineup">
        <h2>{boards.length} boards, drawn to the same scale</h2>
        <div>
          {boards.map((b) => (
            <button key={b.id} onClick={() => onBoard(b.id)}>
              <BoardPicture board={b} real />
              {b.name}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

function MissionWay({ done }: { done: number }) {
  const project = useBuilt(MISSIONS.find((m) => m.id === 'traffic')!.build, uno);
  const [play, card] = usePlay();
  return (
    <a className="way big" href={`#/workbench/m-${(MISSIONS[done] ?? MISSIONS[0]).id}`} {...card}>
      <ProjectPicture project={project} board={uno} shape={1.75} play={play} />
      <h2>Build with missions</h2>
      <p>{done ? `${done} of ${MISSIONS.length} missions done.` : 'Wire parts on the Workbench, press Run and watch your circuit work.'}</p>
    </a>
  );
}

const Line = ({ now, children }: { now?: boolean; children: ReactNode }) => (
  <span className={`hero-line${now ? ' now' : ''}`}>
    <i className="pad on" />
    {children}
    {'\n'}
  </span>
);

/** The Blink sketch on our own 3D desk. Its two times can be changed, and the LED follows. */
function Blink() {
  const [run, setRun] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [lit, setLit] = useState(true);
  const [ms, setMs] = useState({ on: '500', off: '500' });
  useEffect(() => {
    if (!run) return;
    // like the board: a delay of nothing is a very fast blink
    const t = setTimeout(() => setLit((v) => !v), Math.max(40, Number(lit ? ms.on : ms.off) || 0));
    return () => clearTimeout(t);
  }, [run, lit, ms]);
  const time = (key: 'on' | 'off', label: string) => (
    <input type="number" min={50} max={5000} step={50} value={ms[key]} onChange={(e) => setMs((m) => ({ ...m, [key]: e.target.value.slice(0, 4) }))} aria-label={label} />
  );
  return (
    <div className="hero-scene">
      <div className="hero-pic">
        <img src={unoPicture} width={1620} height={1044} alt="An Arduino Uno, wired to a red LED and its resistor on a breadboard" />
        <img className={lit ? 'lit on' : 'lit'} src={ledOnPicture} width={396} height={462} alt="" />
      </div>
      <div className="hero-code">
        <div>
          Change a number, the LED follows
          <button className="small-btn" onClick={() => setRun(!run)}>
            <Icon name={run ? 'stop' : 'run'} size={14} />
            {run ? 'Stop' : 'Run'}
          </button>
        </div>
        <pre>
          <Line>{'void loop() {'}</Line>
          <Line now={run && lit}>{'  digitalWrite(13, HIGH);'}</Line>
          <Line>
            {'  delay('}
            {time('on', 'How long the LED is on, in milliseconds')}
            {');'}
          </Line>
          <Line now={run && !lit}>{'  digitalWrite(13, LOW);'}</Line>
          <Line>
            {'  delay('}
            {time('off', 'How long the LED is off, in milliseconds')}
            {');'}
          </Line>
          <Line>{'}'}</Line>
        </pre>
      </div>
    </div>
  );
}
