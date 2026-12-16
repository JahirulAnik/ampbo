# Contributing

Thanks for helping. The most valuable contributions are **correct data** and **new boards**.

## Ground rules

1. **Every claim cites a source.** A voltage, current or boot-pin claim must link to a datasheet or vendor doc (`sourceUrl` on the pin, or `sources` on the board).
2. **A wrong value is worse than a missing one.** If you are not sure, leave the field out or set `"unverified": true` on the pin.
3. **Data changes need two reviewers.** A board's `verified` flag becomes `true` only after two people have checked every pin against the sources.
4. **CI must pass.** `npm run validate && npm test && npm run build`.

## Labels

- `good first issue`: new boards and typo fixes
- `rule`: wiring-checker work
- `data-check`: verifying existing pins against datasheets

## Review checklist for data pull requests

- [ ] Every power pin has `voltage`; every GPIO has `code`.
- [ ] `maxInputV`, `maxCurrentMa` and `boot` values match the cited datasheet.
- [ ] Pins shared with on-board parts (LEDs, USB serial, flash) have a note or a `boot` entry.
- [ ] The SVG was regenerated with `npm run svgs`.
