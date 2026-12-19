import { defineFunction } from '@aws-amplify/backend';

/** AppSync resolver for `solvePlan`: runs the SeatingSolver Express state machine synchronously. */
export const startSolve = defineFunction({
  name: 'start-solve',
  entry: './handler.ts',
  timeoutSeconds: 30,
  memoryMB: 256,
});
