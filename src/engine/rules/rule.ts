import type { Context } from '../context';
import type { Finding } from '../types';

/** What a rule returns; check() adds the rule id and falls back to the rule's sourceUrl. */
export type RuleFinding = Omit<Finding, 'rule' | 'sourceUrl'> & { sourceUrl?: string };

export interface Rule {
  id: string;
  /** One-line summary shown in docs. */
  description: string;
  /** Datasheet or vendor page that backs the rule. */
  sourceUrl: string;
  run(ctx: Context): RuleFinding[];
}
