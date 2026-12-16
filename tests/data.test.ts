import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module shared with CI
import { validateAll } from '../scripts/validate-data.mjs';

describe('data files', () => {
  it('pass the schema and match their SVGs', () => {
    expect(validateAll()).toEqual([]);
  });
});
