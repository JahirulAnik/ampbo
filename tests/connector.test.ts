// The Claude connector: Claude must be able to look things up, build a working project, and get a link back.
import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../connector/tools';
import { decodeProject } from '../src/circuit/project';
import { plugs } from '../src/circuit/breadboard';

async function connect() {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer('https://example.test/').connect(a);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(b);
  return client;
}
const textOf = (r: unknown) => ((r as { content: { text: string }[] }).content[0].text);

describe('Ampbo connector', () => {
  it('offers its tools and tells Claude how to use them', async () => {
    const c = await connect();
    expect((await c.listTools()).tools.map((t) => t.name).sort()).toEqual(['build_project', 'check_project', 'get_board', 'list_boards', 'list_examples', 'list_parts']);
    expect(c.getInstructions()).toContain('build_project');
    // the Ampbo logo and website travel with every connection
    const info = c.getServerVersion()!;
    expect(info.icons?.[0]).toMatchObject({ mimeType: 'image/png', sizes: ['128x128'] });
    expect(info.icons?.[0].src.startsWith('data:image/png;base64,')).toBe(true);
    expect(info.websiteUrl).toBe('https://example.test/');
    // every tool has a title and is marked read-only (Claude's directory requires it)
    for (const t of (await c.listTools()).tools) expect([t.name, Boolean(t.title), t.annotations?.readOnlyHint]).toEqual([t.name, true, true]);
  });

  it('builds a working blinking LED, on a breadboard, and links to it', async () => {
    const c = await connect();
    const r = await c.callTool({
      name: 'build_project',
      arguments: {
        name: 'Blink',
        parts: [{ id: 'R1', type: 'resistor', settings: { ohms: 220 } }, { id: 'LED1', type: 'led', settings: { color: 'red' } }],
        wires: [{ from: 'D9', to: 'R1.a' }, { from: 'R1.b', to: 'LED1.a' }, { from: 'LED1.k', to: 'GND1' }],
        code: 'void setup(){ pinMode(9, OUTPUT); }\nvoid loop(){ digitalWrite(9, HIGH); delay(300); digitalWrite(9, LOW); delay(300); }',
        breadboard: true,
      },
    });
    const t = textOf(r);
    expect(r.isError).toBeFalsy();
    expect(t).toContain('no problems found');
    expect(t).toMatch(/LED1 brightness changed between 0% and \d+%/);
    const link = t.match(/Open in Ampbo: (\S+)/)![1];
    expect(link.startsWith('https://example.test/#/workbench/')).toBe(true);
    const p = (await decodeProject(link.split('#/workbench/')[1]))!;
    expect(p.parts.map((x) => x.type).sort()).toEqual(['breadboard', 'led', 'resistor']);
    expect(plugs(p).length).toBe(4);
    // and the link can be checked again
    expect(textOf(await c.callTool({ name: 'check_project', arguments: { link } }))).toContain('"Blink" on the Arduino Uno R3');
    // it simulates twice (build and check): give it time on a busy computer
  }, 30_000);

  it('explains every mistake instead of building something broken', async () => {
    const c = await connect();
    const r = await c.callTool({ name: 'build_project', arguments: { name: 'x', parts: [{ id: 'L1', type: 'lamp' }, { id: 'R1', type: 'resistor', settings: { colour: 'red' } }], wires: [{ from: 'D99', to: 'R1.z' }], code: '' } });
    const t = textOf(r);
    expect(r.isError).toBe(true);
    expect(t).toContain('no part type "lamp"');
    expect(t).toContain('no setting "colour"');
    expect(t).toContain('no pin "D99"');
    expect(t).toContain('no terminal "z"');
  });

  it('reports code that does not compile, and problems the simulator finds', async () => {
    const c = await connect();
    expect(textOf(await c.callTool({ name: 'build_project', arguments: { name: 'y', parts: [], wires: [], code: 'void setup( {' } }))).toContain('does not compile');
    // an LED straight from a 5 V pin to GND, with no resistor
    const t = textOf(await c.callTool({ name: 'build_project', arguments: { name: 'z', parts: [{ id: 'LED1', type: 'led' }], wires: [{ from: 'D9', to: 'LED1.a' }, { from: 'LED1.k', to: 'GND1' }], code: 'void setup(){ pinMode(9, OUTPUT); digitalWrite(9, HIGH); }\nvoid loop(){}' } }));
    expect(t).toMatch(/found \d+ problem/);
  });

  it('lists boards, pins with their code names, parts and examples', async () => {
    const c = await connect();
    expect(textOf(await c.callTool({ name: 'list_boards', arguments: {} }))).toContain('stm32-blue-pill');
    expect(textOf(await c.callTool({ name: 'get_board', arguments: { board_id: 'arduino-uno-r3' } }))).toContain('D9 (in code: 9)');
    expect(textOf(await c.callTool({ name: 'list_parts', arguments: { category: 'Basics' } }))).toContain('resistor: Resistor');
    const examples = textOf(await c.callTool({ name: 'list_examples', arguments: {} }));
    expect(examples).toContain('https://example.test/#/workbench/');
    expect(examples).toContain('Traffic light (Raspberry Pi Pico,');
    expect(textOf(await c.callTool({ name: 'list_examples', arguments: { board_id: 'arduino-uno-r3' } }))).toContain('Traffic light (Arduino Uno R3,');
  });
});
