// Loads every board and part at build time. Adding a file is enough: no code change.
import type { Board, PartDef } from './engine';

const boardFiles = import.meta.glob<Board>('../data/boards/*.json', { eager: true, import: 'default' });
const partFiles = import.meta.glob<PartDef>('../data/parts/*.json', { eager: true, import: 'default' });

export const boards: Board[] = Object.values(boardFiles).sort((a, b) => a.name.localeCompare(b.name));
export const partDefs: PartDef[] = Object.values(partFiles).sort((a, b) => a.shortName.localeCompare(b.shortName));
