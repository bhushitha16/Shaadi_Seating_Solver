import { a, defineData, type ClientSchema } from '@aws-amplify/backend';
import { startSolve } from '../functions/start-solve/resource';

const schema = a.schema({
  /** Solve or repair a seating plan. Input and output are SolveInput / SolveOutput from shared/solver/types.ts. */
  solvePlan: a
    .query()
    .arguments({ input: a.json().required() })
    .returns(a.json())
    .authorization((allow) => [allow.guest(), allow.authenticated()])
    .handler(a.handler.function(startSolve)),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: { defaultAuthorizationMode: 'identityPool' },
});
