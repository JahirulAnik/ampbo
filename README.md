# Diodebench

A free web app for learning electronics: explore real boards in 3D, build circuits, write Arduino code and run it on a virtual board.

> **Private project.** Diodebench is proprietary: © 2026 its owner, all rights reserved. It is free to *use*, but the code, data and content may not be copied or republished. See [LICENSE](LICENSE).

The site has a start page and six sections, plus a search box in the top bar (Ctrl+K) that finds parts, boards, projects, missions and lessons from everyday words ("light", "distance", "screen") and forgives typos:

- **Home**: one clear path for beginners (meet a board → learn the basics → missions → test yourself), with progress saved in the browser and the account.
- **Boards**: a realistic 3D board on a desk. Turn it, zoom, or flip it over; tap any part or pin for a plain-language description. Below: strengths, trade-offs, safety notes, project ideas ("Start this project" opens it ready-wired on the Workbench) and official links.
- **Parts**: all 43 components with a picture, what each does, how to wire it, example code and the projects that use it. **Try it in the Workbench** opens a new project with the part already wired and the example code loaded, moved to your board's pins.
- **Projects**: 17 example projects (lights, buttons, sound, motion, sensors, screens, electronics) with filters, a 3D preview, a parts list, what you learn, how it works, the wiring and the code. **Make my copy** puts an editable copy in **My projects**, where everything you made is listed and marked (your own idea, copy of an example, mission build), with open, rename, duplicate, share link, export and delete. Every example is tested to build, run and pass the safety checks on all seven Arduino-style boards.
- **Workbench**: one place to build. Follow a 🎯 mission (nine, from "Hello, LED" to an OLED screen and an ultrasonic distance sensor) whose steps tick themselves off, or build your own idea from scratch. Easy plug-in modules (LED, RGB, button, knob, buzzer, relay, OLED display, HC-SR04) sit next to raw parts (resistors, transistors, a MOSFET, motors, batteries, sensors). Wire any dot to any dot, write Arduino code and press Run: a circuit simulator computes real voltages and currents, and the code runs on a virtual board. Switch between a 2D canvas and a 3D desk with the real board, a breadboard and jumper cables. Safety checks, undo/redo, projects saved in the browser, export/import and share links.
- **Learn**: nine short lessons that use the board you picked; every pin they mention can be shown on the 3D board.
- **Compare**: every board side by side, with counts taken from the pin data and safety flags such as "not 5 V tolerant".

What the engine does:

- **Pin explorer**: functions (digital, PWM, ADC, I2C, SPI, UART), voltage, max current, boot-time warnings, datasheet link.
- **Parts**: LED, button, buzzer, servo, potentiometer, DHT22, BME280 (I2C), relay.
- **Wiring checker**: 10 rules, each backed by a source. It catches 5 V on a 3.3 V pin, an LED without a resistor, boot and strapping pins, two parts on one pin, I2C address clashes, input-only pins, missing ADC, wrong supply voltage and more.
- **Suggest pins**: wires every part to safe pins in one click.
- **Export**: a wiring list and an Arduino C++ starter sketch.

Boards (14): Arduino Uno R3, Uno R4 WiFi, Nano, Mega 2560 R3, Leonardo, ESP32 DevKit V1, ESP32-S3 DevKitC-1, Seeed XIAO ESP32-C3, NodeMCU (ESP8266), Wemos D1 mini, Raspberry Pi Pico, Pico W, STM32 Blue Pill and Raspberry Pi 4 Model B.

Everything runs in the browser. Without an account people can look at everything and build one project at a time; an account (Supabase, see `supabase/SETUP.md`) keeps all projects and lesson progress, and opens sharing, files and a folder on the PC. The rules for visitors are in `src/account/guest.ts`.

> **Data status:** the pin data has not yet had the two-person datasheet review the project requires. The app shows a banner until a board's `verified` flag is set. How to check a board: [docs/ADDING_A_BOARD.md](docs/ADDING_A_BOARD.md).

## Run it

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # rule and engine tests
npm run validate   # check data files against the schema and SVGs
npm run build      # validate, type-check, build to dist/
```

## Publish it

**Recommended: Vercel** (free Hobby plan, works with this private repository, publishes the site and the Claude connector together, and updates on every push). Steps: [connector/DIRECTORY.md](connector/DIRECTORY.md). Before publishing, fill in `src/site.ts`: the site address and your name, postal address and email for the legal notice ("Impressum", required for a public website in Germany); the About page shows a warning until it is filled in.

`npm run build:vercel` builds exactly what Vercel deploys (`.vercel/output`: the site, plus the connector at `/mcp`).

The GitHub Pages workflow (`.github/workflows/ci.yml`) still checks every push; its publish step runs only when the repository variable `PAGES_ENABLED` is `true`, and GitHub Pages needs a public repository on GitHub's free plan.

All paths are relative and pages use `#/` addresses, so the site works at any address, including a custom domain.

## AI help

* **Ask AI** (Workbench toolbar): writes a full description of the project and the user's question, copies it, and opens Claude or ChatGPT. The user pastes it, so it runs on their own account; nothing is sent from Diodebench.
* **Claude connector** (`connector/`): lets people build and test Diodebench projects from inside Claude with their own Claude account. Setup: [connector/README.md](connector/README.md). Going public (Vercel + Claude’s Connectors Directory): [connector/DIRECTORY.md](connector/DIRECTORY.md).
* **VS Code extension** (`vscode/`): opens a `.diodebench` file as the Workbench, beside the official Claude Code or Codex (ChatGPT) extension, which each person uses with their own account. The file is the shared place: the Workbench writes what the learner builds (`src/circuit/projectFile.ts`, one line per part, wire and code line) and shows at once what the assistant writes. `src/host.ts` is how the Workbench knows it runs inside another program. `vscode/guide.ts` writes the skill for both assistants, `vscode/check.ts` is the test they and the Problems list run. `npm run build:vscode` makes `release/diodebench.vsix`; install it with `code --install-extension release/diodebench.vsix`.

## How it fits together

```
data/boards/*.json  ─┐
data/parts/*.json   ─┼─> src/engine (pure TypeScript) ─> findings, suggested pins, code
assets/boards/*.svg ─┘            │
                                  └─> src/ui (React) renders the board, parts and results
```

- `src/engine/` has no UI imports. `check(board, parts, wiring)` returns `{severity, pin, part, message, sourceUrl}[]`, so the engine can later run in a CLI, a VS Code extension or a PlatformIO plugin.
- Each rule is one file in `src/engine/rules/` with one test file in `tests/rules/`.
- Board SVGs are generated from the board JSON (`npm run svgs`), so pin ids always match.
- The 3D board is built from the `model3d` section of each board JSON (React Three Fiber): PCB size, parts with their descriptions, small resistors and capacitors, and pin headers whose slots list the pin ids. The validator checks that every pin sits in exactly one header slot. Textures (solder mask, traces, silkscreen, chip markings) are drawn in the browser; lighting uses a generated studio environment, so nothing is downloaded from a CDN.
- Where the maker publishes a 3D model under a licence that allows it, the board uses the real geometry: `scripts/convert-step.mjs` turns the STEP file into `assets/models/<board>.glb`, and `model3d.glb` plus each part's `meshes` map the model's solids to board parts. Today this is the Raspberry Pi Pico.
- Lessons, quiz questions, missions and comparison numbers (`src/learn/`) are computed from the board data, so a new board gets them for free.
- The circuit simulator (`src/circuit/solver.ts`) uses modified nodal analysis with Newton-Raphson iterations, like SPICE: Norton models for supplies and pins (25 Ω output resistance), exponential diode/LED models, Ebers-Moll BJTs and a square-law MOSFET. Board pins are driven by the running sketch, and `digitalRead()`/`analogRead()` read the solved voltages.
- The code simulator (`src/sim/`) is a small compiler for Arduino C++: it turns a sketch into JavaScript generator functions, so `delay()` pauses without freezing the page. Generated code can only reach the virtual board (user names are prefixed and only known functions are allowed). It knows the C++ that sketches use: `#define` and `#ifdef`, `struct`, `enum`, simple classes, references and pointers, default values, `for (x : list)`, `char` arrays with `sprintf()` and `strtok()`, `String`, the bit functions, `attachInterrupt()`, and `EEPROM` (its values stay in the browser, for each project). It models real-board behaviour beginners trip over: 16-bit `int` on AVR boards, floating inputs without a pull-up, nothing printed before `Serial.begin()`, `analogWrite()` on a non-PWM pin, `%f` in `sprintf()` on an Uno, writing past the end of an array. `LIBRARY_NAMES` in `src/sim/builtins.ts` lists the libraries it can run. Not simulated: WiFi and Bluetooth, templates, inheritance, `new`, chip registers, and Python (Raspberry Pi 4).
- The PC link (`src/sim/pcLink.ts`) connects a running board to the user's PC. **Link my PC** uses a small Windows helper (`src/pc-link/helper.ps1`, plain PowerShell 5.1, no installation of other software). The page makes one `.cmd` file of it with its own web address inside; opened once, it copies itself to `%LOCALAPPDATA%\Diodebench PC Link`, registers `diodebench-link:` links, and from then on starts with a click. It listens on `localhost:28765`, answers only that web address and only this computer, tells the song that plays and the PC load, and closes itself after 5 minutes without a link. The page turns this into lines for `Serial` (`src/sim/pcInfo.ts`). When the site gets a new address, users open a new file once. The other two ways are a program of the user's own (WebSocket) and a COM port.

## Developer notes

- Add a board: [docs/ADDING_A_BOARD.md](docs/ADDING_A_BOARD.md)
- Add a wiring rule: [docs/ADDING_A_RULE.md](docs/ADDING_A_RULE.md)
- Data rules: every voltage, current or boot-pin claim cites a datasheet; a wrong value is worse than a missing one; a board is marked `verified` only after every pin is checked against its sources.

## License

Proprietary: © 2026 the owner of Diodebench, all rights reserved. Free to use as a web app; no permission to copy, modify or republish the code, data or content. See [LICENSE](LICENSE).

The app ships with open-source libraries under their own licences (MIT, Apache-2.0, BSD, ISC). `npm run licenses` (part of `npm run build`) writes their notices to `public/third-party-licenses.txt`, which is published with the app and linked from the About page.

### Third-party material

- `assets/models/raspberry-pi-pico.glb` is converted from the Raspberry Pi Pico STEP model by Raspberry Pi Ltd ([Pico documentation](https://www.raspberrypi.com/documentation/microcontrollers/pico-series.html)). Raspberry Pi states that the Pico design files are openly available and may be used, copied, modified and distributed for any purpose; they are provided as-is.
- The Arduino Uno and Nano models are drawn by this project. They do not use Arduino's logo. Arduino® is a trademark of Arduino S.r.l.; this project is not affiliated with Arduino, Espressif or Raspberry Pi.
