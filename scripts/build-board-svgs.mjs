// Builds assets/boards/<id>.svg from each board JSON.
// Every pin becomes <g id="pin-<pinId>" data-pin="<pinId>">, which the UI makes clickable
// and validate-data.mjs checks against the JSON.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function kindOf(pin) {
  if (pin.functions.includes('gnd')) return 'gnd';
  if (pin.functions.includes('power')) return 'power';
  return 'gpio';
}

/** True for a light board colour (white Nucleo boards), which needs dark text. */
export function isLight(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return false;
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 160;
}

export function boardSvg(board) {
  const { width, height, body } = board.image;
  const ink = isLight(body.color) ? '#1f2937' : '#fff';
  // The names of an outer pin row (Raspberry Pi) do not fit on the board: they stand above it, and the board's name above them.
  const above = (pin) => pin.side === 'bottom' && pin.y - 13 - pin.id.length * 6 < body.y;
  const up = Math.max(0, ...board.pins.filter(above).map((pin) => 6 + pin.id.length * 6.4));
  const top = Math.max(0, up + 28 - body.y);
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${0 - top} ${width} ${height + top}" role="img" aria-label="${esc(board.name)}">`);
  out.push(`<rect class="board-body" x="${body.x}" y="${body.y}" width="${body.width}" height="${body.height}" rx="14" fill="${body.color || '#145c7a'}"${isLight(body.color) ? ' stroke="#00000033"' : ''}/>`);
  const cx = body.x + body.width / 2;
  const cy = body.y + body.height / 2;
  // Narrow boards have no room between the label columns, so the name sits above the board and the MCU below.
  if (body.width >= 300) out.push(`<rect class="board-chip" x="${cx - 32}" y="${cy - 32}" width="64" height="64" rx="4" fill="#111"/>`);
  out.push(`<text class="board-name" x="${cx}" y="${body.y - 12 - up}" text-anchor="middle" fill="currentColor" font-size="14" font-weight="600" font-family="sans-serif">${esc(board.name)}</text>`);
  out.push(`<text class="board-mcu" x="${cx}" y="${body.y + body.height + 18}" text-anchor="middle" fill="currentColor" opacity="0.7" font-size="11" font-family="sans-serif">${esc(board.mcu)}</text>`);
  for (const pin of board.pins) {
    const kind = kindOf(pin);
    let text;
    const t = esc(pin.id);
    if (pin.side === 'top') text = `<text x="${pin.x}" y="${pin.y + 13}" transform="rotate(90 ${pin.x} ${pin.y + 13})" font-size="10" fill="${ink}" font-family="sans-serif" dominant-baseline="middle">${t}</text>`;
    else if (above(pin)) text = `<text x="${pin.x}" y="${body.y - 6}" transform="rotate(-90 ${pin.x} ${body.y - 6})" font-size="10" fill="currentColor" font-family="sans-serif" dominant-baseline="middle">${t}</text>`;
    else if (pin.side === 'bottom') text = `<text x="${pin.x}" y="${pin.y - 13}" transform="rotate(-90 ${pin.x} ${pin.y - 13})" font-size="10" fill="${ink}" font-family="sans-serif" dominant-baseline="middle">${t}</text>`;
    else if (pin.side === 'left') text = `<text x="${pin.x + 13}" y="${pin.y}" font-size="10" fill="${ink}" font-family="sans-serif" dominant-baseline="middle">${t}</text>`;
    else text = `<text x="${pin.x - 13}" y="${pin.y}" text-anchor="end" font-size="10" fill="${ink}" font-family="sans-serif" dominant-baseline="middle">${t}</text>`;
    out.push(
      `<g id="pin-${esc(pin.id)}" data-pin="${esc(pin.id)}" data-kind="${kind}" class="pin" tabindex="0" role="button" aria-label="${esc(pin.label)}">` +
        `<title>${esc(pin.label)}</title>` +
        `<circle class="pin-hit" cx="${pin.x}" cy="${pin.y}" r="11" fill="transparent"/>` +
        `<circle class="pin-dot" cx="${pin.x}" cy="${pin.y}" r="7"/>` +
        text +
        `</g>`,
    );
  }
  out.push('</svg>');
  return out.join('\n') + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = join(root, 'data/boards');
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const board = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    writeFileSync(join(root, 'assets/boards', `${board.id}.svg`), boardSvg(board));
    console.log(`assets/boards/${board.id}.svg`);
  }
}
