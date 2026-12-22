// What the extension and its page (the Workbench inside VS Code) say to each other.
import type { StudioProject } from '../src/circuit/project';

export type Chat = 'claude' | 'chatgpt';

/** `rev` counts what the page was shown. A change made on an older state is thrown away: the file has moved on. */
export type ToPage =
  | { type: 'project'; rev: number; project: StudioProject; by: 'open' | 'file' | 'undo' }
  | { type: 'broken'; rev: number; line: number; message: string };

export type FromPage =
  | { type: 'ready' }
  | { type: 'change'; rev: number; project: StudioProject }
  | { type: 'undo' }
  | { type: 'redo' }
  /** `fix`: ask the assistant to repair the file. */
  | { type: 'chat'; ai: Chat; fix?: boolean }
  | { type: 'text'; line?: number };
