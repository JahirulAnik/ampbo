// The guide that teaches Claude and ChatGPT to work with .ampbo files: a "skill", a folder with a SKILL.md that both
// load by themselves when it fits. Claude looks in ~/.claude/skills, ChatGPT (Codex) in ~/.agents/skills.
// It is only written when the user says yes, and removed with a command.
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { boards } from '../src/data';
import { boardText, partText, pinsText } from '../src/circuit/catalog';
import { CATEGORIES, LIBRARY } from '../src/circuit/library';
import { CODE_RULES } from '../src/sim/rules';

/** Shows that a folder is ours, and which version wrote it. */
const MARK = 'made-by-ampbo.txt';
/** The guide from before the app was renamed: its folder and its mark. */
const OLD = { dir: 'diodebench', mark: 'made-by-diodebench.txt' };

export const skillText = (check: string) => `---
name: ampbo
description: Builds, changes and fixes Ampbo projects. These are files ending in .ampbo (older ones in .diodebench) with an Arduino-style circuit (board, parts, wires) and its code, which run in the Ampbo simulator. Use this whenever a .ampbo file is open or mentioned, or when the user wants to build a circuit, add a part, fix the wiring or write the code for one.
---

# Ampbo projects

The user has the project open in VS Code as a real circuit: the board, the parts and the wires on one side, this chat on the other. When you change the file, the circuit changes at once. So make changes in the file itself, and do not paste the JSON or the whole code into the chat unless the user asks.

## How to work

1. Find the file: the .ampbo file the user has open or names. If there is none, look in the folder; if there are several, ask which one. For something new, create \`name-of-the-project.ampbo\` in the folder.
2. Read it, also before every later change: the user builds in it too, and it saves itself.
3. Look names up in this guide's folder, never guess them: \`parts.md\` has every part type with its terminals and settings, \`boards/<boardId>.md\` has every pin of a board.
4. Change only what is needed. Everything else keeps its id, its place and its colour.
5. Check it with this command (in PowerShell, put \`& \` in front):
   \`\`\`
   ${check} "path/to/project.ampbo"
   \`\`\`
   It runs the project for 3 seconds in the simulator and lists the problems with their lines. Fix them and check again until it says "No problems found". VS Code also shows them as diagnostics of the file. If you cannot run the command, go on without it and say so.
6. Tell the user in one or two short sentences what is new and what to try, usually: press ▶ Run. Most users are beginners, so use simple words and the user's language.

## The file

JSON, with one line for each part, wire and line of code:

\`\`\`json
{
  "name": "Blinking LED",
  "description": "What it does and how to use it.",
  "boardId": "arduino-uno-r3",
  "parts": [
    { "id": "LED1", "type": "ledmod", "x": 424, "y": 65, "rot": 0, "props": { "color": "green" } }
  ],
  "wires": [
    { "id": "w1", "a": { "pin": "D9" }, "b": { "part": "LED1", "term": "sig" }, "color": "#22c55e" },
    { "id": "w2", "a": { "part": "LED1", "term": "gnd" }, "b": { "pin": "GND1" }, "color": "#212121" }
  ],
  "code": [
    "void setup() {",
    "  pinMode(9, OUTPUT);",
    "}",
    "",
    "void loop() {",
    "  digitalWrite(9, HIGH);",
    "  delay(500);",
    "  digitalWrite(9, LOW);",
    "  delay(500);",
    "}"
  ]
}
\`\`\`

- **parts**: \`id\` is a short name used only once (LED1, R1, BUZ1). \`props\` holds the settings from parts.md; what you leave out gets its usual value. Leave out \`x\` and \`y\` for a new part: Ampbo finds a free place for it.
- **wires**: each has two ends, \`a\` and \`b\`. An end is a pin of the board, \`{ "pin": "D9" }\`, or a terminal of a part, \`{ "part": "LED1", "term": "sig" }\`. You may leave out \`id\` and \`color\`. Many wires can go to the same pin, for example to GND1.
- **code**: the Arduino sketch, one string per line. Inside a string write \`\\"\` for a quote and \`\\\\n\` for \`\\n\`. In code, use the name after "in code" in the board's file (pin D9 is 9 on an Uno).
- **breadboard**: a part whose place (\`x\`, \`y\`) is over the holes of a part of type \`breadboard\` is plugged in there. Do not move such parts by hand. Connect new parts with wires to pins, terminals or holes.
- Do not change \`id\`, \`created\`, \`updated\` and \`layout\` at the end of the file. A new file does not need them.
- To remove a part, also remove its wires and the code that uses it.

## Electronics

- A bare \`led\` always needs a resistor (220-470 Ω) in its path. The parts under "Easy modules" have theirs built in: prefer them for beginners.
- On 3.3 V boards, power sensors from 3V3 unless they need 5 V.
- A pin can give only about 20 mA (see the board's file). Motors, relays and lamps need a module, or a transistor with their own supply.
- Buttons to GND work without a resistor when the code uses INPUT_PULLUP.

## The code

${CODE_RULES} The Raspberry Pi 4 runs Python, which the simulator cannot run.
`;

/** Every file of the guide, by its path in the folder (without the check program). */
export function guideFiles(check: string): Record<string, string> {
  const files: Record<string, string> = {
    'SKILL.md': skillText(check),
    'parts.md': `# Parts\n\nEach part: \`type\`: name [group], what it is, its terminals (for wires) and its settings (for \`props\`).\n\n${CATEGORIES.map((c) => `## ${c}\n\n${LIBRARY.filter((d) => d.category === c).map((d) => `- ${partText(d)}`).join('\n')}`).join('\n\n')}\n`,
    'boards.md': `# Boards\n\n${boards.map(boardText).join('\n\n')}\n`,
  };
  for (const b of boards) files[`boards/${b.id}.md`] = `# ${b.name}\n\nboardId: \`${b.id}\`, ${b.logicVoltage} V logic.\n\nPins:\n${pinsText(b)}\n`;
  return files;
}

export interface GuideOptions {
  /** The folders of the skills of Claude and ChatGPT. */
  homes: string[];
  /** The check program that comes with the extension. */
  checkFile: string;
  /** VS Code itself runs the check, so Node.js is not needed. */
  exe: string;
  version: string;
  windows: boolean;
}

/** Writes the guide. A folder of the same name that is not ours stays as it is. Returns the folders it is in now. */
export function addGuide(o: GuideOptions): string[] {
  removeOld(o.homes);
  const done: string[] = [];
  for (const home of o.homes) {
    const dir = join(home, 'ampbo');
    if (existsSync(dir) && !existsSync(join(dir, MARK))) continue;
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, MARK), `${o.version}\n${o.exe}\n`);
    const check = join(dir, o.windows ? 'check.cmd' : 'check.sh');
    writeFileSync(
      check,
      o.windows
        ? `@echo off\r\nsetlocal\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${o.exe}" "%~dp0check.cjs" %*\r\n`
        : `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "${o.exe}" "$(dirname "$0")/check.cjs" "$@"\n`,
    );
    if (!o.windows) chmodSync(check, 0o755);
    copyFileSync(o.checkFile, join(dir, 'check.cjs'));
    // forward slashes work in every shell, also in Git Bash on Windows
    for (const [path, text] of Object.entries(guideFiles(`"${check.replace(/\\/g, '/')}"`))) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    done.push(dir);
  }
  return done;
}

const remove = (homes: string[], dir: string, mark: string) => {
  const dirs = homes.map((h) => join(h, dir)).filter((d) => existsSync(join(d, mark)));
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  return dirs;
};
const removeOld = (homes: string[]) => remove(homes, OLD.dir, OLD.mark);

/** Removes the guide where it is ours. Returns the folders that are gone. */
export const removeGuide = (homes: string[]): string[] => [...remove(homes, 'ampbo', MARK), ...removeOld(homes)];

/** The guide is there, but from another version (or VS Code moved): write it again. */
export const guideIsOld = (o: GuideOptions) =>
  o.homes.some((h) => {
    const mark = join(h, 'ampbo', MARK);
    return existsSync(mark) && readFileSync(mark, 'utf8') !== `${o.version}\n${o.exe}\n`;
  });
