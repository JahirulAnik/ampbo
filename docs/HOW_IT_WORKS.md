# How Ampbo works

The technical notes. For a short overview, see the [README](../README.md).

- [Data, engine and screen](#data-engine-and-screen)
- [Boards in 2D and 3D](#boards-in-2d-and-3d)
- [Circuit simulator](#circuit-simulator)
- [Code simulator](#code-simulator)
- [Safety checks](#safety-checks)
- [PC link](#pc-link)
- [Accounts](#accounts)
- [AI help](#ai-help)
- [Publishing](#publishing)
- [Rules for the data](#rules-for-the-data)

## Data, engine and screen

```
data/boards/*.json ─┬─> src/engine (pure TypeScript) ─> findings, suggested pins, code
data/parts/*.json  ─┘            │
                                 └─> src/ui (React) renders the board, parts and results
```

- `src/engine/` has no UI imports. `check(board, parts, wiring)` returns `{severity, pin, part, message, sourceUrl}[]`, so the engine can later run in a CLI, a VS Code extension or a PlatformIO plugin.
- Each rule is one file in `src/engine/rules/` with one test file in `tests/rules/`.
- Lessons, missions and comparison numbers (`src/learn/`) are computed from the board data, so a new board gets them for free.

## Boards in 2D and 3D

- The 3D board is built from the `model3d` section of each board JSON (React Three Fiber): PCB size, parts with their descriptions, small resistors and capacitors, and pin headers whose slots list the pin ids. The board from above (`src/ui/BoardArt.tsx`: lists, small pictures and the 2D view) is drawn from the same data. The validator checks that every pin sits in exactly one header slot. Textures (solder mask, traces, silkscreen, chip markings) are drawn in the browser; lighting uses a generated studio environment, so nothing is downloaded from a CDN.
- Where the maker publishes a 3D model under a licence that allows it, the board uses the real geometry: `scripts/convert-step.mjs` turns the STEP file into `assets/models/<board>.glb`, and `model3d.glb` plus each part's `meshes` map the model's solids to board parts. Today this is the Raspberry Pi Pico.
- An LED that is on glows with see-through pictures of light (`LedLight` in `src/ui/three/parts.tsx`), never with a lamp of three.js. When the number of lamps changes, three.js prepares every material again, and the desk stops for about a second. `tests/light.test.ts` watches this.

## The look

- `src/styles.css` loads one file for each area from `src/styles/`: names of the colours, basic elements (buttons, fields, windows), then the pages. The VS Code extension uses the same files.
- The green is solder mask, a line is a trace, and a gold ring on it is a solder pad: it marks where you are and what is done. That is the whole decoration.
- Symbols are line icons from `src/ui/icons.tsx`, never emojis. Pictures of boards, parts and projects are drawn from the real data (`BoardArt`, `PartPicture`, `CircuitPicture`), so they are always right.
- The font is Atkinson Hyperlegible (SIL Open Font License), made for people who read with difficulty. It comes with the app, not from another server.

### Light and dark

- Every colour has a name in `src/styles/tokens.css`: first the light values (`:root`), then the dark ones (`:root[data-theme='dark']`). Use a name for a new colour, not a fixed value.
- `src/theme.ts` sets `data-theme` on `<html>`: your choice with the button at the top, or else the setting of the device. `index.html` does the same before the first picture, so a dark page never flashes white. `tests/theme.test.ts` checks both, and that text stays easy to read.
- Inside VS Code there is no button: the Workbench has the colours of VS Code, and changes with them (`vscode/page/theme.ts`). `pageHtml` in `vscode/extension.ts` writes `data-theme` for the first picture.
- The 3D desk cannot use a style sheet. It asks `useTheme()`.

## Circuit simulator

The circuit simulator (`src/circuit/solver.ts`) uses modified nodal analysis with Newton-Raphson iterations, like SPICE: Norton models for supplies and pins (25 Ω output resistance), exponential diode/LED models, Ebers-Moll BJTs and a square-law MOSFET. Board pins are driven by the running sketch, and `digitalRead()`/`analogRead()` read the solved voltages.

`analogWrite()` and `tone()` switch a pin on and off very fast. The circuit is then solved for each part of one pulse (first all these pins are HIGH, then one after the other goes LOW), and the result is the average. So a dimmed LED already shines a little at small values, and a transistor is fully on or off, as in real life. Eyes see light on a curve: a quarter of the light looks half as bright (`looks` in `src/circuit/library.ts`). `src/ui/light.ts` turns that into the picture of an LED, in 2D and in 3D.

## Code simulator

The code simulator (`src/sim/`) is a small compiler for Arduino C++: it turns a sketch into JavaScript generator functions, so `delay()` pauses without freezing the page. Generated code can only reach the virtual board (user names are prefixed and only known functions are allowed). It knows the C++ that sketches use: `#define` and `#ifdef`, `struct`, `enum`, simple classes, references and pointers, default values, `for (x : list)`, `char` arrays with `sprintf()` and `strtok()`, `String`, the bit functions, `attachInterrupt()`, and `EEPROM` (its values stay in the browser, for each project). It models real-board behaviour beginners trip over: 16-bit `int` on AVR boards, floating inputs without a pull-up, nothing printed before `Serial.begin()`, `analogWrite()` on a non-PWM pin, `%f` in `sprintf()` on an Uno, writing past the end of an array. `LIBRARY_NAMES` in `src/sim/builtins.ts` lists the libraries it can run. Not simulated: WiFi and Bluetooth, templates, inheritance, `new`, chip registers, and Python (Raspberry Pi 4).

## Safety checks

While a circuit runs, `src/circuit/checks.ts` looks at the solved voltages and currents. It finds short circuits, supplies and pins that give too much current, pins with too high or negative voltage, burnt and overheated parts, transistors that are only half on, motors without a flyback diode, and parts that are not connected.

`tests/sweep.test.ts` builds every example, template and mission on all 15 boards that run Arduino code, runs it, and expects no error and no warning.

## PC link

The PC link (`src/sim/pcLink.ts`) connects a running board to the user's PC. **Link my PC** uses a small Windows helper (`src/pc-link/helper.ps1`, plain PowerShell 5.1, no installation of other software). The page makes one `.cmd` file of it with its own web address inside; opened once, it copies itself to `%LOCALAPPDATA%\Ampbo PC Link`, registers `ampbo-link:` links, and from then on starts with a click. It listens on `localhost:28765`, answers only that web address and only this computer, tells the song that plays and the PC load, and closes itself after 5 minutes without a link. The page turns this into lines for `Serial` (`src/sim/pcInfo.ts`). When the site gets a new address, users open a new file once. The other two ways are a program of the user's own (WebSocket) and a COM port.

## Accounts

Without an account, people can look at everything and build one project at a time. An account (Supabase, see [supabase/SETUP.md](../supabase/SETUP.md)) keeps all projects and the lesson progress, and opens sharing, files and a folder on the PC. The rules for visitors are in `src/account/guest.ts`.

## AI help

- **Ask AI** (Workbench toolbar): writes a full description of the project and the user's question, copies it, and opens Claude or ChatGPT. The user pastes it, so it runs on their own account; nothing is sent from Ampbo.
- **Claude connector** (`connector/`): lets people build and test Ampbo projects from inside Claude with their own Claude account. Setup: [connector/README.md](../connector/README.md).
- **VS Code extension** (`vscode/`): opens a `.ampbo` file as the Workbench, beside the official Claude Code or Codex (ChatGPT) extension, which each person uses with their own account. The file is the shared place: the Workbench writes what the learner builds (`src/circuit/projectFile.ts`, one line per part, wire and code line) and shows at once what the assistant writes. `src/host.ts` is how the Workbench knows it runs inside another program. `vscode/guide.ts` writes the skill for both assistants, `vscode/check.ts` is the test they and the Problems list run. `npm run build:vscode` makes `release/ampbo.vsix`; install it with `code --install-extension release/ampbo.vsix`.

## Earlier names

The app was called CircuitNest and then Diodebench until 24 December 2026. Nobody loses anything: project files that end in `.diodebench` or `.circuitnest` still open (the folder on the PC gets a file with the new ending when the project changes), people stay logged in, the chosen folder stays chosen, and a PC link helper with the old name keeps working until a new one takes its place. The old address `https://diodebench.vercel.app` sends people to the new one. The storage keys in the browser start with `board-explorer:`, a working name from before all that.

## Publishing

The website and the Claude connector are online at https://ampbo.vercel.app. **Vercel** hosts both together (free Hobby plan) and updates them on every push to `main`. Steps: [connector/DIRECTORY.md](../connector/DIRECTORY.md). The About page shows a legal notice ("Impressum", required for a public website in Germany) as soon as the name and email address in `src/site.ts` are filled in; until then the website shows none.

`npm run build:vercel` builds exactly what Vercel deploys (`.vercel/output`: the site, plus the connector at `/mcp`).

The GitHub Pages workflow (`.github/workflows/ci.yml`) still checks every push; its publish step runs only when the repository variable `PAGES_ENABLED` is `true`.

All paths are relative and pages use `#/` addresses, so the site works at any address, including a custom domain.

## Rules for the data

Every voltage, current or boot-pin claim cites a datasheet. A wrong value is worse than a missing one. A board is marked `verified` only after every pin is checked against its sources. How to check a board: [ADDING_A_BOARD.md](ADDING_A_BOARD.md).
