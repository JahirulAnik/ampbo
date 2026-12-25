<div align="center">

<img src="public/logo-192.png" width="96" alt="Ampbo logo">

# Ampbo

**Learn electronics by building.**<br>
Put real boards on a 3D desk, wire the parts, write Arduino code and press Run.<br>
It runs in your browser, and mistakes cost nothing.

**[▶ Open Ampbo: ampbo.vercel.app](https://ampbo.vercel.app)**

[![CI](https://github.com/JahirulAnik/ampbo/actions/workflows/ci.yml/badge.svg)](https://github.com/JahirulAnik/ampbo/actions/workflows/ci.yml)

[What you can do](#what-you-can-do) · [Build with AI](#build-with-claude-or-chatgpt) · [Start it](#start-it-on-your-computer) · [How it works](#how-it-works) · [License](#license)

<img src="docs/images/workbench-3d.webp" width="900" alt="A weather station on the 3D desk: an Arduino Uno with a temperature sensor and a small screen that shows 22.5 °C and 45 %">

<sub>A weather station, running. The screen shows what the virtual sensor measures.</sub>

</div>

## What is Ampbo?

Ampbo is a web app for everyone who wants to learn electronics and does not know where to start. You choose a board, connect parts to it and write the code. A simulator works out the real voltages and currents, so your circuit behaves like one on your desk. If you forget the resistor, the LED burns out, and Ampbo tells you why.

| 16 boards | 61 parts | 17 example projects | 9 lessons | 9 missions |
| :---: | :---: | :---: | :---: | :---: |
| Arduino, ESP32, ESP8266, Raspberry Pi, STM32 | LEDs, buttons, sensors, screens, motors | with wiring, code and explanation | the basics in a few minutes each | build something, step by step |

## What you can do

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/boards.webp" alt="The Arduino Uno in 3D with numbered markers">
      <h3>🔍 Meet a board</h3>
      Turn it, zoom in or flip it over. Tap a chip or a pin, and Ampbo explains it in simple words.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/workbench-2d.webp" alt="A distance sensor and a screen wired to an Arduino Uno in the flat view">
      <h3>🔧 Build a circuit</h3>
      Add parts and draw wires, in 2D or in 3D. One click puts everything on a breadboard for you.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/code.webp" alt="The code page with the code editor, the running circuit and the Serial Monitor">
      <h3>💻 Write the code</h3>
      Write normal Arduino code and press Run. The circuit runs next to it, with a Serial Monitor.
    </td>
    <td valign="top">
      <img src="docs/images/projects.webp" alt="The page with the example projects">
      <h3>📚 Copy an example</h3>
      From a blinking LED to a weather station. Open one, change it and make it yours.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/learn.webp" alt="The first lesson, next to the 3D board">
      <h3>📘 Learn the basics</h3>
      Short lessons that use the board you chose. Tap a pin in the text to see it on the board.
    </td>
    <td valign="top">
      <img src="docs/images/compare.webp" alt="A table that compares the boards">
      <h3>⚖️ Compare boards</h3>
      Speed, memory, pins and voltage side by side, so you buy the right one.
    </td>
  </tr>
</table>

**And there is more:**

- **Safety checks** find a short circuit, a missing resistor, too much current or a wrong voltage while the circuit runs.
- **Link my PC** connects the virtual board to your Windows PC, like a USB cable. A project can show the song that is playing on your computer.
- **Your projects stay with you.** Without an account you can look at everything and build one project. With a free account you keep all of them, share them with a link and save them in a folder on your computer.
- **Light or dark.** The button at the top changes the colours. Until you use it, the app looks like your computer or phone. In VS Code it has the colours of VS Code.

<details>
<summary><b>All 16 boards</b></summary>
<br>

| Family | Boards |
| --- | --- |
| Arduino | Uno R3 · Uno R4 WiFi · Nano · Mega 2560 R3 · Leonardo |
| ESP32 | ESP32 DevKit V1 · ESP32-S3 DevKitC-1 · Seeed XIAO ESP32-C3 |
| ESP8266 | NodeMCU · Wemos D1 mini |
| Raspberry Pi | Pico · Pico W · Pico 2 · Raspberry Pi 4 Model B (you can explore it, but its Python code does not run here) |
| STM32 | Blue Pill · Nucleo-64 (F401RE) |

</details>

<details>
<summary><b>Arduino libraries that work in the simulator</b></summary>
<br>

Servo · Wire (I2C) · EEPROM · DHT · Adafruit BME280 · Adafruit SSD1306 · LiquidCrystal_I2C · Adafruit NeoPixel · Keypad · Stepper · TM1637Display · LedControl · RTClib (DS3231) · HX711 · OneWire + DallasTemperature · Adafruit MPU6050 · MPU6050_light

</details>

## Build with Claude or ChatGPT

Say what you want, and watch it appear on the desk. You always use **your own Claude or ChatGPT account**. Ampbo needs no API key.

<div align="center">
<img src="docs/images/vscode.webp" width="900" alt="VS Code with the Ampbo Workbench on the left and the Claude panel on the right">
<br>
<sub>The VS Code extension: your circuit on the left, Claude on the right.</sub>
</div>
<br>

| Way | What happens | Set it up |
| --- | --- | --- |
| **VS Code extension** | Claude or ChatGPT changes your project file, and the circuit changes at once. Undo takes it back. | [vscode/README.md](vscode/README.md) |
| **Claude connector** | Ask Claude for a project. It builds it, tests it in the simulator and gives you a link. | [connector/README.md](connector/README.md) |
| **Ask AI button** | Copies a full description of your project, ready to paste into any chat. | Already in the Workbench |

The VS Code extension is not in the VS Code store yet. Make the install file and add it yourself:

```sh
npm run build:vscode
code --install-extension release/ampbo.vsix
```

## Start it on your computer

This part is only for working on the code. To use Ampbo, just open [ampbo.vercel.app](https://ampbo.vercel.app).

You need [Node.js](https://nodejs.org) 22.12 or newer.

```sh
npm install
npm run dev
```

Then open <http://localhost:5173>. This address works only on your own computer, while the app is running.

<details>
<summary><b>All commands</b></summary>
<br>

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the app and shows your changes at once |
| `npm test` | Runs all tests |
| `npm run validate` | Checks the data of the boards and parts |
| `npm run build` | Checks everything and builds the website into `dist/` |
| `npm run build:vscode` | Makes the VS Code extension: `release/ampbo.vsix` |
| `npm run build:mcpb` | Makes the extension for Claude Desktop: `release/ampbo.mcpb` |
| `npm run build:vercel` | Builds the website and the connector for Vercel |

</details>

Every push to `main` updates the website by itself. How it was set up: [connector/DIRECTORY.md](connector/DIRECTORY.md) for the website and the Claude connector, [supabase/SETUP.md](supabase/SETUP.md) for the accounts.

## How it works

```mermaid
flowchart LR
    data["Boards and parts"] --> bench["Workbench in 2D and 3D"]
    ai["Claude or ChatGPT"] <--> file["Project file"]
    file <--> bench
    bench --> code["Arduino code runner"]
    code <-->|"pins"| circuit["Circuit simulator"]
    circuit --> checks["Safety checks"]
```

Everything runs in your browser. The **circuit simulator** solves the voltages and currents of the whole circuit, with the same kind of maths as SPICE, the classic circuit simulator. The **code runner** translates your Arduino sketch and drives the pins of the virtual board. Both work together, so `analogRead()` really reads the voltage on the pin.

| Folder | What is in it |
| --- | --- |
| [`data/`](data) | Facts about the boards, with their sources |
| [`src/circuit/`](src/circuit) | Parts, projects, wiring, breadboard, circuit simulator and safety checks |
| [`src/sim/`](src/sim) | The Arduino code runner and its libraries |
| [`src/ui/`](src/ui) | Everything you see: pages, Workbench and 3D |
| [`src/learn/`](src/learn) | The lessons |
| [`connector/`](connector) | The Claude connector |
| [`vscode/`](vscode) | The VS Code extension |
| [`tests/`](tests) | The tests. Every example is built, run and checked on all 15 boards that run Arduino code |

Built with React, TypeScript, three.js and Vite. Want to know more?

- [How it works, in detail](docs/HOW_IT_WORKS.md)
- [Add a board](docs/ADDING_A_BOARD.md)
- [Add a wiring rule](docs/ADDING_A_RULE.md)

## Good to know

- **It is a learning tool.** Check your circuit against the datasheets before you connect real power.
- **The pin data still needs its final review.** Two people have to compare each board with its datasheets. Until then, the app shows a note on the board.
- **Not simulated:** WiFi, Bluetooth and Python.

## License

**© 2026 Md Jahirul Islam Anik. All rights reserved.**

Ampbo is free to use, but it is not open source. You may not copy, change or republish its code, data or content without permission. What you build with it belongs to you. The full text is in [LICENSE](LICENSE).

<details>
<summary><b>Third-party material and trademarks</b></summary>
<br>

- The open-source libraries keep their own licences (MIT, Apache-2.0, BSD and ISC). They are listed in [third-party-licenses.txt](public/third-party-licenses.txt).
- The 3D model of the Raspberry Pi Pico is made from the STEP file by Raspberry Pi Ltd ([Pico documentation](https://www.raspberrypi.com/documentation/microcontrollers/pico-series.html)). Raspberry Pi states that the Pico design files may be used, copied, modified and distributed for any purpose; they are provided as they are. All other board models are drawn by this project.
- Arduino® is a trademark of Arduino S.r.l. Raspberry Pi is a trademark of Raspberry Pi Ltd. Claude is a product of Anthropic, and ChatGPT is a product of OpenAI. Ampbo is an independent project. It is not made or endorsed by any of these companies or by the makers of the boards.

</details>

<div align="center">
<br>
<sub>Made by <a href="https://github.com/JahirulAnik">Md Jahirul Islam Anik</a></sub>
</div>
