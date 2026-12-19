// Solving: on AWS (Amplify → AppSync → Lambda → Step Functions) when the backend is deployed,
// otherwise in a Web Worker in the browser using the exact same solver code.

import { Amplify } from 'aws-amplify';
import { generateClient } from 'aws-amplify/api';
import type { SolveInput, SolveOutput } from '../../shared/solver';

// amplify_outputs.json exists only after `npx ampx sandbox` or an Amplify deploy.
// import.meta.glob returns {} if the file is missing, so the app still builds without a backend.
const outputsModules = import.meta.glob('../amplify_outputs.json', { eager: true, import: 'default' });
const outputs = Object.values(outputsModules)[0] as Record<string, unknown> | undefined;

export const cloudEnabled = Boolean(outputs && (outputs as { data?: unknown }).data);

if (cloudEnabled) Amplify.configure(outputs!);

const SOLVE_QUERY = /* GraphQL */ `
  query SolvePlan($input: AWSJSON!) {
    solvePlan(input: $input)
  }
`;

// Narrow type: Amplify's full generic client type is too deep for tsc here.
type GraphqlClient = { graphql: (opts: { query: string; variables: Record<string, unknown>; authMode: 'identityPool' }) => Promise<unknown> };
let client: GraphqlClient | undefined;

async function solveOnAws(input: SolveInput): Promise<SolveOutput> {
  client ??= generateClient() as unknown as GraphqlClient;
  const res = (await client.graphql({
    query: SOLVE_QUERY,
    variables: { input: JSON.stringify(input) },
    authMode: 'identityPool',
  })) as { data?: { solvePlan?: unknown }; errors?: { message: string }[] };
  if (res.errors?.length) throw new Error(res.errors.map((e) => e.message).join('; '));
  let data = res.data?.solvePlan;
  // AWSJSON may come back as a string (sometimes double-encoded)
  while (typeof data === 'string') data = JSON.parse(data);
  if (!data) throw new Error('Empty response from solver');
  return data as SolveOutput;
}

function solveInBrowser(input: SolveInput): Promise<SolveOutput> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./solverWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<SolveOutput | { error: string }>) => {
      worker.terminate();
      if ('error' in e.data) reject(new Error(e.data.error));
      else resolve(e.data);
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message));
    };
    worker.postMessage(input);
  });
}

export interface SolveResult {
  output: SolveOutput;
  /** set when AWS was tried but failed and we fell back to the browser */
  fallbackReason?: string;
}

export async function solve(input: SolveInput, preferCloud = true): Promise<SolveResult> {
  if (cloudEnabled && preferCloud) {
    try {
      return { output: await solveOnAws(input) };
    } catch (err) {
      const output = await solveInBrowser(input);
      return { output, fallbackReason: err instanceof Error ? err.message : String(err) };
    }
  }
  return { output: await solveInBrowser(input) };
}
