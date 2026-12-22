import { boards } from '../data';
import type { Board } from '../engine';
import { newProject, type ReadResult, type StudioProject } from './project';
import { projectFileText, readProjectText } from './projectFile';
// Saving projects as files on the learner's computer, and opening them again.
// A .diodebench file is the project as JSON (the same as the older .json exports, which still open).

// .circuitnest: files saved before the app was renamed
export const PROJECT_FILE_TYPES = '.diodebench,.circuitnest,.json,application/json';

const safeName = (name: string) => name.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'project';

interface PickerWindow {
  showSaveFilePicker?: (o: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<{
    createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }>;
  }>;
}

/**
 * Saves a file: in browsers that can (Chrome, Edge) the learner picks the folder and name; elsewhere it is downloaded.
 * Returns 'saved', 'downloaded' or 'cancelled'.
 */
async function saveFile(name: string, blob: Blob, description: string, ext: string): Promise<'saved' | 'downloaded' | 'cancelled'> {
  const w = window as unknown as PickerWindow;
  if (w.showSaveFilePicker && window.self === window.top) {
    try {
      const handle = await w.showSaveFilePicker({ suggestedName: name, types: [{ description, accept: { [blob.type || 'text/plain']: [ext] } }] });
      const out = await handle.createWritable();
      await out.write(blob);
      await out.close();
      return 'saved';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
      // not allowed here: download instead
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return 'downloaded';
}

/** Saves any data as a .json file (used for "Download all my data"). */
export function saveJsonToComputer(name: string, data: unknown) {
  return saveFile(name, new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), 'JSON file', '.json');
}

export function saveProjectToComputer(p: StudioProject) {
  return saveFile(`${safeName(p.name)}.diodebench`, new Blob([projectFileText(p)], { type: 'application/json' }), 'Diodebench project', '.diodebench');
}

/** Saves the code alone: a .ino sketch for the Arduino IDE, or a .py file for MicroPython boards. */
export function saveCodeToComputer(p: StudioProject, board?: Board) {
  const py = (board ?? boards.find((b) => b.id === p.boardId))?.language === 'python';
  const ext = py ? '.py' : '.ino';
  return saveFile(`${safeName(p.name)}${ext}`, new Blob([p.code], { type: 'text/plain' }), py ? 'MicroPython code' : 'Arduino sketch', ext);
}

/** Reads a project file. It gets a new id, so opening the same file twice gives two projects. */
export async function readProjectFile(file: File): Promise<ReadResult> {
  try {
    const { project, problem } = readProjectText(await file.text());
    if (!project) return { problem: problem ?? 'damaged' };
    const now = Date.now();
    return { project: { ...project, id: newProject('x').id, created: now, updated: now } };
  } catch {
    return { problem: 'damaged' };
  }
}
