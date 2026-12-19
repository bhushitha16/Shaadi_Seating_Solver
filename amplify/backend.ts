import { defineBackend } from '@aws-amplify/backend';
import { Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import { auth } from './auth/resource';
import { data } from './data/resource';
import { solverStep } from './functions/solver-step/resource';
import { startSolve } from './functions/start-solve/resource';

const backend = defineBackend({ auth, data, startSolve, solverStep });

// Build the state machine in the same stack as the functions to avoid circular stack dependencies.
const stack = Stack.of(backend.startSolve.resources.lambda);
const stepFn = backend.solverStep.resources.lambda;

// 1. Validate: capacity, wheelchair seats, keep-apart sanity, heater demand vs supply.
const validate = new tasks.LambdaInvoke(stack, 'Validate guest list', {
  lambdaFunction: stepFn,
  payload: sfn.TaskInput.fromObject({ step: 'validate', 'input.$': '$.input' }),
  payloadResponseOnly: true,
  resultPath: '$.validation',
});

// 2a. Infeasible → return the diagnostics so the planner knows what to fix.
const reportProblems = new sfn.Pass(stack, 'Report problems', { outputPath: '$.validation.report' });

// 2b. Feasible → six independent solver runs (different random starts) in parallel.
const optimizeOne = new tasks.LambdaInvoke(stack, 'Optimize seating', {
  lambdaFunction: stepFn,
  payload: sfn.TaskInput.fromObject({ step: 'optimize', 'seed.$': '$.seed', 'input.$': '$.input' }),
  payloadResponseOnly: true,
  retryOnServiceExceptions: true,
});
const parallelRuns = new sfn.Map(stack, 'Run 6 solvers in parallel', {
  itemsPath: '$.validation.seeds',
  maxConcurrency: 6,
  itemSelector: { 'seed.$': '$$.Map.Item.Value', 'input.$': '$.input' },
  resultPath: '$.runs',
});
parallelRuns.itemProcessor(optimizeOne);

// 3. Keep the best plan, explain every seat, diff against the previous plan.
const pickBest = new tasks.LambdaInvoke(stack, 'Pick best plan', {
  lambdaFunction: stepFn,
  payload: sfn.TaskInput.fromObject({ step: 'pickBest', 'input.$': '$.input', 'runs.$': '$.runs' }),
  payloadResponseOnly: true,
});

const definition = validate.next(
  new sfn.Choice(stack, 'Can it be seated?')
    .when(sfn.Condition.booleanEquals('$.validation.ok', false), reportProblems)
    .otherwise(parallelRuns.next(pickBest)),
);

const logGroup = new logs.LogGroup(stack, 'SeatingSolverLogs', {
  retention: logs.RetentionDays.ONE_WEEK,
  removalPolicy: RemovalPolicy.DESTROY,
});

const stateMachine = new sfn.StateMachine(stack, 'SeatingSolver', {
  definitionBody: sfn.DefinitionBody.fromChainable(definition),
  stateMachineType: sfn.StateMachineType.EXPRESS,
  timeout: Duration.seconds(60),
  // Full logging makes every Express execution (and its graph) visible in the Step Functions console.
  logs: { destination: logGroup, level: sfn.LogLevel.ALL, includeExecutionData: true },
  tracingEnabled: true,
});

stateMachine.grantStartSyncExecution(backend.startSolve.resources.lambda);
backend.startSolve.resources.cfnResources.cfnFunction.addPropertyOverride('Environment.Variables.STATE_MACHINE_ARN', stateMachine.stateMachineArn);

backend.addOutput({ custom: { stateMachineArn: stateMachine.stateMachineArn } });
