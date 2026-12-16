# Adding a rule

A rule is a small pure function over the board, the placed parts and the wiring.

1. Create `src/engine/rules/<rule-id>.ts`:

   ```ts
   import type { Rule, RuleFinding } from './rule';

   export const myRule: Rule = {
     id: 'my-rule',
     description: 'One sentence that says what is checked.',
     sourceUrl: 'https://link-to-the-datasheet-or-vendor-doc',
     run(ctx) {
       const out: RuleFinding[] = [];
       // ctx.board, ctx.parts, ctx.wiring, ctx.pin(id), ctx.wiredTo(partUid, partPinId), ctx.supplyVoltage(part)
       return out;
     },
   };
   ```

2. Register it in `src/engine/rules/index.ts`.
3. Add `tests/rules/<rule-id>.test.ts` with at least one case that triggers the rule and one that passes. Use the helpers in `tests/helpers.ts`:

   ```ts
   const f = run('my-rule', ESP32, [place('led')], wire('LED1', { anode: 'GPIO4', cathode: 'GND1' }));
   ```

4. Pick the severity with care:
   - `error`: can damage hardware or never works.
   - `warning`: works badly or only sometimes.
   - `info`: worth knowing.

5. Messages say what is wrong and what to do, in one or two short sentences, and name the part and the pin.
