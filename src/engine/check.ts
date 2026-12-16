import { makeContext } from './context';
import { rules as defaultRules, type Rule } from './rules';
import type { Board, Connection, Finding, PlacedPart, Severity } from './types';

const order: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

/**
 * The rule engine: a pure function from (board, parts, wiring) to findings.
 * No DOM, no network, no randomness.
 */
export function check(board: Board, parts: PlacedPart[], wiring: Connection[], rules: Rule[] = defaultRules): Finding[] {
  const ctx = makeContext(board, parts, wiring);
  const findings: Finding[] = [];
  for (const rule of rules) {
    for (const f of rule.run(ctx)) {
      findings.push({ ...f, rule: rule.id, sourceUrl: f.sourceUrl ?? rule.sourceUrl });
    }
  }
  return findings.sort((a, b) => order[a.severity] - order[b.severity]);
}
