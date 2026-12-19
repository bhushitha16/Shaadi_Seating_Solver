import { defineFunction } from '@aws-amplify/backend';

/** One Lambda, three Step Functions states: Validate, Optimize (×6 in a Map) and PickBest. */
export const solverStep = defineFunction({
  name: 'solver-step',
  entry: './handler.ts',
  timeoutSeconds: 25,
  memoryMB: 1024, // more memory = more CPU for the annealing loop
});
