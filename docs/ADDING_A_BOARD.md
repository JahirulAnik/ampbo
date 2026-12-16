# Adding a board

This should take one evening.

1. Copy `data/boards/arduino-uno-r3.json` to `data/boards/<your-board-id>.json`. The file name must equal `id`.
2. Fill in the board fields:
   - `logicVoltage` (3.3 or 5) and `maxInputV`: the highest voltage a GPIO may see, from the datasheet.
   - `sources`: the datasheet and the vendor pinout page.
   - `verified`: leave it `false`. Reviewers set it.
   - `image`: the canvas size and the board rectangle.
   - `arduino`: the FQBN, the servo header (`Servo.h`, or `ESP32Servo.h` on ESP32), and the I2C init line per bus. `{sda}` and `{scl}` are replaced with pin numbers.
3. Add one entry per header pin:
   - `id`: short and unique (`D3`, `GPIO4`, `GP2`, `GND1`).
   - `code`: how Arduino code names it (`3`, `A0`). This is required for GPIOs.
   - `x`, `y`, `side`: position on the canvas. `side` is the board edge the label points away from.
   - `functions`: any of `digital`, `input` (input-only), `pwm`, `adc`, `dac`, `interrupt`, `touch`, `i2c-sda`/`i2c-scl` plus the bus-numbered `i2c0-sda`/`i2c0-scl`, `spi-*`, `uart-tx`/`uart-rx`, `power`, `power-5v`, `power-3v3`, `gnd`.
   - `voltage` (power pins only), `maxCurrentMa`, `maxInputV`, `noPullup`, `adc2`.
   - `boot`: `{ "severity": "warning", "message": "..." }` for strapping pins, USB-serial pins and anything that misbehaves at power-on.
   - `notes`, `sourceUrl`, `unverified`.
4. Add the `model3d` section (copy one from an existing board): the PCB size in mm, each part with a plain-language `description` and an optional `tip`, and the pin headers. A header's `slots` lists pin ids in order; use `~LABEL` for holes you are not describing yet. Every pin must appear in exactly one slot.
   - `restOn`: `"pins"` for boards that usually stand on soldered header pins, `"pcb"` for boards that lie flat.
   - `smd`: optional small resistors and capacitors for realism. Keep them clear of parts and pin labels.
   - `callout`: optional `[x, y]` offset in mm for a part's number marker, when markers of neighbouring parts overlap.
   - `glb`: only if the maker publishes a 3D model under a licence that allows redistribution. Convert it with `node scripts/convert-step.mjs <board-id> <file.step>` (add a transform for the board in that script first), set `glb.pcbNode` to the solid that is the PCB, and list each part's solids in its `meshes`. Record the licence in the README.
5. Add the `specs` section (chip, speed, memory, wireless, USB, power input, size, "best for", source link). It feeds the Compare page.
6. Run `npm run svgs` to generate `assets/boards/<id>.svg`.
7. Run `npm run validate`, `npm test` and `npm run dev`, then click through every pin.
8. Keep photos or links that show the pinout you used, and check every pin against them before setting `verified`.

The test `autoWire ... with no errors or warnings` runs for the listed boards only. Add your board to it in `tests/engine.test.ts` if every part fits.
