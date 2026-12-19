import { SFNClient, StartSyncExecutionCommand } from '@aws-sdk/client-sfn';
import type { SolveInput, SolveOutput } from '../../../../shared/solver';

const sfn = new SFNClient({});

interface AppSyncEvent {
  arguments: { input: string | SolveInput };
}

export const handler = async (event: AppSyncEvent): Promise<SolveOutput> => {
  const arn = process.env.STATE_MACHINE_ARN;
  if (!arn) throw new Error('STATE_MACHINE_ARN is not configured');

  const raw = event.arguments.input;
  const input: SolveInput = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!Array.isArray(input?.guests) || !Array.isArray(input?.tables)) throw new Error('input must include guests and tables');

  const started = Date.now();
  const res = await sfn.send(
    new StartSyncExecutionCommand({
      stateMachineArn: arn,
      name: `solve-${input.mode.toLowerCase()}-${started}`,
      input: JSON.stringify({ input }),
    }),
  );

  if (res.status !== 'SUCCEEDED' || !res.output) {
    console.error('Execution failed', res.status, res.error, res.cause);
    throw new Error(`Solver ${res.status?.toLowerCase() ?? 'failed'}: ${res.error ?? ''} ${res.cause ?? ''}`.trim());
  }

  const output = JSON.parse(res.output) as SolveOutput;
  output.elapsedMs = Date.now() - started;
  output.solvedBy = 'aws-step-functions';
  return output;
};
