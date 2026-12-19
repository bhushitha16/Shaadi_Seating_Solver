/// <reference lib="webworker" />
import { solveLocal, type SolveInput } from '../../shared/solver';

self.onmessage = (e: MessageEvent<SolveInput>) => {
  try {
    const out = solveLocal(e.data, [1, 2, 3, 4], 1200);
    (self as unknown as Worker).postMessage(out);
  } catch (err) {
    (self as unknown as Worker).postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};
