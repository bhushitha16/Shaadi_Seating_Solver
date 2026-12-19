import { defineAuth } from '@aws-amplify/backend';

/**
 * Cognito user pool + identity pool. The identity pool's guest (unauthenticated) access
 * lets anyone with the link solve a plan without signing up: judges included.
 */
export const auth = defineAuth({
  loginWith: { email: true },
});
