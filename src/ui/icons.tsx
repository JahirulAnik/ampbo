// The line icons of the interface: one grid (20 × 20), one stroke, always in the colour of the text beside them.
import type { ReactNode } from 'react';
import type { Severity } from '../engine';

const PATHS = {
  search: <><circle cx="8.75" cy="8.75" r="5.5" /><path d="m16.75 16.75-4.1-4.1" /></>,
  run: <path d="M6.5 4.2v11.6a.6.6 0 0 0 .92.5l9-5.8a.6.6 0 0 0 0-1l-9-5.8a.6.6 0 0 0-.92.5Z" fill="currentColor" />,
  stop: <rect x="5" y="5" width="10" height="10" rx="1.2" fill="currentColor" />,
  undo: <><path d="M7 4.5 3.5 8 7 11.5" /><path d="M3.8 8h7.7a4.25 4.25 0 0 1 0 8.5H8" /></>,
  redo: <><path d="M13 4.5 16.5 8 13 11.5" /><path d="M16.2 8H8.5a4.25 4.25 0 0 0 0 8.5H12" /></>,
  sound: <><path d="M9.5 4.5 6.2 7.5H3.5v5h2.7l3.3 3Z" /><path d="M12.75 7.75a3.2 3.2 0 0 1 0 4.5" /><path d="M15 5.5a6.4 6.4 0 0 1 0 9" /></>,
  mute: <><path d="M9.5 4.5 6.2 7.5H3.5v5h2.7l3.3 3Z" /><path d="m13 8 4 4" /><path d="m17 8-4 4" /></>,
  plug: <><path d="M7.5 2.75v4" /><path d="M12.5 2.75v4" /><path d="M5 6.75h10v2.5a5 5 0 0 1-10 0Z" /><path d="M10 14.25v3" /></>,
  menu: <><path d="M3.5 5.5h13" /><path d="M3.5 10h13" /><path d="M3.5 14.5h13" /></>,
  down: <path d="m5.5 8 4.5 4.5L14.5 8" />,
  right: <path d="M8 5.5 12.5 10 8 14.5" />,
  left: <path d="M12 5.5 7.5 10l4.5 4.5" />,
  close: <><path d="m5 5 10 10" /><path d="M15 5 5 15" /></>,
  plus: <><path d="M10 4v12" /><path d="M4 10h12" /></>,
  minus: <path d="M4 10h12" />,
  fit: <><path d="M3.5 7.5v-4h4" /><path d="M12.5 3.5h4v4" /><path d="M16.5 12.5v4h-4" /><path d="M7.5 16.5h-4v-4" /></>,
  full: <><path d="M12 3.5h4.5V8" /><path d="m16.25 3.75-5 5" /><path d="M8 16.5H3.5V12" /><path d="m3.75 16.25 5-5" /></>,
  help: <><circle cx="10" cy="10" r="7" /><path d="M7.9 7.9a2.15 2.15 0 1 1 3.2 1.9c-.7.4-1.1.9-1.1 1.7" /><path d="M10 14v.01" strokeWidth="2" /></>,
  user: <><circle cx="10" cy="7" r="3.25" /><path d="M3.75 16.5a6.3 6.3 0 0 1 12.5 0" /></>,
  folder: <path d="M3 5.75c0-.7.5-1.25 1.25-1.25h3.3l1.7 2h6.5c.7 0 1.25.550 1.25 1.25v6.5c0 .7-.55 1.25-1.25 1.25H4.25C3.5 15.5 3 14.95 3 14.25Z" />,
  download: <><path d="M10 3.5v8.5" /><path d="m6.25 8.5 3.75 3.75 3.75-3.75" /><path d="M3.75 16.25h12.5" /></>,
  upload: <><path d="M10 12.25v-8.5" /><path d="M6.25 7.25 10 3.5l3.75 3.75" /><path d="M3.75 16.25h12.5" /></>,
  trash: <><path d="M3.75 5.5h12.5" /><path d="M7.5 5.5V3.75h5V5.5" /><path d="m5.25 5.5.7 10.75h8.1l.7-10.75" /></>,
  copy: <><rect x="7" y="7" width="9.5" height="9.5" rx="1.5" /><path d="M13 7V5c0-.8-.7-1.5-1.5-1.5H5c-.8 0-1.5.7-1.5 1.5v6.5c0 .8.7 1.5 1.5 1.5h2" /></>,
  check: <path d="m4 10.5 4 4 8-9" />,
  warning: <><path d="M10 3.5 2.75 16h14.5Z" /><path d="M10 8.25v3.5" /><path d="M10 13.9v.01" strokeWidth="2" /></>,
  problem: <><circle cx="10" cy="10" r="7" /><path d="M10 6.25v4.5" /><path d="M10 13.5v.01" strokeWidth="2" /></>,
  info: <><circle cx="10" cy="10" r="7" /><path d="M10 9.25v4.5" /><path d="M10 6.5v.01" strokeWidth="2" /></>,
  build: <><rect x="5.25" y="5.25" width="9.5" height="9.5" rx="1.5" /><path d="M8 2.75v2.5M12 2.75v2.5M8 14.75v2.5M12 14.75v2.5M2.75 8h2.5M2.75 12h2.5M14.75 8h2.5M14.75 12h2.5" /></>,
  code: <><path d="M6.75 5.5 2.25 10l4.5 4.5" /><path d="M13.25 5.5 17.75 10l-4.5 4.5" /></>,
  lessons: <><path d="M10 5.5C8.5 4.3 6 4 3.25 4.25v10.5c2.75-.25 5.25.050 6.75 1.25 1.5-1.2 4-1.5 6.75-1.25V4.25C14 4 11.5 4.3 10 5.5Z" /><path d="M10 5.5V16" /></>,
  ask: <path d="M4.5 3.75h11c.7 0 1.25.550 1.25 1.25v7.5c0 .7-.55 1.25-1.25 1.25H9.75L6 17v-3.25H4.5c-.7 0-1.25-.55-1.25-1.25V5c0-.7.550-1.25 1.25-1.25Z" />,
  cloud: <path d="M6 15.5a3.5 3.5 0 0 1-.4-6.95 4.75 4.75 0 0 1 9.1 1.3A2.9 2.9 0 0 1 14.5 15.5Z" />,
  laptop: <><rect x="4" y="4.25" width="12" height="8.5" rx="1.25" /><path d="M2.25 15.75h15.5" /></>,
  link: <><path d="M8.5 11.5a3.25 3.25 0 0 0 4.6 0l2.45-2.45a3.25 3.25 0 0 0-4.6-4.6l-.9.9" /><path d="M11.5 8.5a3.25 3.25 0 0 0-4.6 0l-2.45 2.45a3.25 3.25 0 0 0 4.6 4.6l.9-.9" /></>,
  breadboard: <><rect x="2.75" y="4.75" width="14.5" height="10.5" rx="1.5" /><path d="M6 8v.01M9 8v.01M12 8v.01M15 8v.01M6 12v.01M9 12v.01M12 12v.01M15 12v.01" strokeWidth="1.9" /></>,
  turn: <><path d="M16.25 10a6.25 6.25 0 1 1-2-4.6" /><path d="M16.5 3v3.25h-3.25" /></>,
  move: <><path d="M10 2.75v14.5M2.75 10h14.5" /><path d="M8 4.75 10 2.75l2 2M8 15.25l2 2 2-2M4.75 8l-2 2 2 2M15.25 8l2 2-2 2" /></>,
  flip: <><path d="M6.5 16.25V3.75" /><path d="M3.5 6.75l3-3 3 3" /><path d="M13.5 3.75v12.5" /><path d="M10.5 13.25l3 3 3-3" /></>,
  label: <><path d="M3.5 4.75v5l6.9 6.9a1.25 1.25 0 0 0 1.8 0l4.45-4.45a1.25 1.25 0 0 0 0-1.8L9.75 3.5h-5c-.7 0-1.25.550-1.25 1.25Z" /><path d="M7 7v.01" strokeWidth="2" /></>,
  open: <><path d="M8 4.5H5c-.7 0-1.25.550-1.25 1.25V15c0 .7.550 1.25 1.25 1.25h9.25c.7 0 1.25-.55 1.25-1.25v-3" /><path d="M11.5 3.75h4.75V8.5" /><path d="M16 4 9.25 10.75" /></>,
  sun: <><circle cx="10" cy="10" r="3.25" /><path d="M10 2.5v1.75M10 15.75v1.75M2.5 10h1.75M15.75 10h1.75M4.7 4.7l1.2 1.2M14.1 14.1l1.2 1.2M4.7 15.3l1.2-1.2M14.1 5.9l1.2-1.2" /></>,
  moon: <path d="M16.5 11.75A7 7 0 0 1 8.25 3.5a7 7 0 1 0 8.25 8.25Z" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon-line" viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {PATHS[name]}
    </svg>
  );
}

/** The sign beside a message: a problem, a warning or a tip. */
export function SeverityIcon({ severity }: { severity: Severity }) {
  const [name, label] = ({ error: ['problem', 'Problem'], warning: ['warning', 'Warning'], info: ['info', 'Tip'] } as const)[severity];
  return (
    <span className={`sev ${severity}`} role="img" aria-label={label}>
      <Icon name={name} />
    </span>
  );
}
