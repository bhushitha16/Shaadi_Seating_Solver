// Runs one step of the SeatingSolver state machine.
// The solver itself lives in /shared/solver and is the same code the browser runs.

import { buildReport, hasErrors, optimize, pickBest, solveLocal, validate, type RunResult, type SolveInput, type SolveOutput } from '../../../../shared/solver';

const SEEDS = [1, 2, 3, 4, 5, 6];

type Event =
  | { step: 'validate'; input: SolveInput }
  | { step: 'optimize'; input: SolveInput; seed: number }
  | { step: 'pickBest'; input: SolveInput; runs: RunResult[] };

export interface ValidateResult {
  ok: boolean;
  seeds: number[];
  /** a complete "couldn't solve" answer for the client when ok === false */
  report?: SolveOutput;
}

export const handler = async (event: Event): Promise<ValidateResult | RunResult | SolveOutput> => {
  switch (event.step) {
    case 'validate': {
      const diagnostics = validate(event.input);
      if (hasErrors(diagnostics)) {
        // solveLocal short-circuits on errors and returns a diagnostics-only answer
        const report = solveLocal(event.input, [], 0);
        return { ok: false, seeds: [], report: { ...report, solvedBy: 'aws-step-functions' } };
      }
      return { ok: true, seeds: SEEDS };
    }
    case 'optimize': {
      const budget = event.input.timeBudgetMs ?? (event.input.mode === 'REPAIR' ? 3000 : 5000);
      const r = optimize(event.input, { seed: event.seed, timeBudgetMs: Math.min(budget, 8000) });
      console.log(JSON.stringify({ seed: r.seed, penalty: r.penalty, hardViolations: r.hardViolations }));
      return r;
    }
    case 'pickBest': {
      const best = pickBest(event.runs);
      const out = buildReport(event.input, best, event.runs);
      return { ...out, solvedBy: 'aws-step-functions' };
    }
    default:
      throw new Error(`Unknown step ${(event as { step: string }).step}`);
  }
};
