import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { unmarshall } from '@aws-sdk/util-dynamodb';
import { planBuddy } from './buddy.mjs';
import { createHandler } from './index.mjs';

const seeds = readdirSync(new URL('../../infrastructure/seed/', import.meta.url))
  .filter((name) => name.endsWith('.json'))
  .map((name) => unmarshall(JSON.parse(readFileSync(new URL(`../../infrastructure/seed/${name}`, import.meta.url)))));
const simulated = (command) => ({ command, output: 'recorded output', supported: true, kind: 'simulated' });

for (const scenario of seeds) {
  test(`${scenario.scenarioId}: one valid check at a time, then reflection`, () => {
    const session = { commandHistory: [] };
    for (const command of scenario.recommendedCommands) {
      const plan = planBuddy(scenario, session);
      assert.equal(plan.pendingCommand, command);
      assert.ok(Object.hasOwn(scenario.commands, plan.pendingCommand));
      session.commandHistory.push(simulated(command));
    }
    const final = planBuddy(scenario, session);
    assert.equal(final.phase, 'reflect');
    assert.equal(final.pendingCommand, '');
    assert.equal(final.completedCommands.length, scenario.recommendedCommands.length);
  });
}

test('help, unsupported attempts and repeats never inflate progress', () => {
  const scenario = seeds.find((item) => item.scenarioId === 'dns-001');
  const session = { commandHistory: [
    { command: scenario.recommendedCommands[0], supported: false, kind: 'unsupported' },
    { command: scenario.recommendedCommands[1], supported: false, kind: 'help' },
    simulated('PING   8.8.8.8'), simulated('ping 8.8.8.8'), simulated('invented-command'),
  ] };
  const plan = planBuddy(scenario, session);
  assert.equal(plan.completedCommands.length, 1);
  assert.equal(plan.pendingCommand, scenario.recommendedCommands[1]);
  assert.equal(planBuddy(scenario, { commandHistory: [] }).completedCommands.length, 0);
});

function fixture({ action = 'guide', sessionOverrides = {}, tutorOverrides = {}, tutorSequence = [], dailyFull = false, quotaUnavailable = false } = {}) {
  const scenario = seeds.find((item) => item.scenarioId === 'dns-001');
  const session = { sessionId: 'test-session', scenarioId: scenario.scenarioId,
    expiresAt: Math.floor(Date.now() / 1000) + 3600, commandHistory: [], ...sessionOverrides };
  const writes = [], reservations = [], invocations = [];
  const handler = createHandler({
    db: { send: async (command) => {
      if (command.constructor.name === 'UpdateCommand') {
        if (command.input.UpdateExpression.startsWith('SET coachRequestCount') || command.input.Key.sessionId.startsWith('quota#coach#')) {
          reservations.push(command.input);
          if(command.input.Key.sessionId.startsWith('quota#coach#')) {
            if(quotaUnavailable) throw new Error('quota store unavailable');
            if(dailyFull) throw Object.assign(new Error('daily limit'),{name:'ConditionalCheckFailedException'});
          }
        }
        else writes.push(command.input);
        return {};
      }
      return { Item: command.input.Key.scenarioId ? scenario : session };
    } },
    model: { send: async (command) => {
      invocations.push(command.input);
      return { $metadata: { requestId: 'test-request' }, output: { message: { content: [{ toolUse: {
        name: 'deliver_tutoring_response', toolUseId: 'tooluse-test', input: {
          message: 'A connectivity check tests whether replies can get back. What do you notice?',
          explanation: 'A connectivity check tests whether replies can get back.', question: 'What do you notice?',
          teachingType: 'exact_command', concept: 'connectivity', suggestedCommand: 'invented-command',
          suggestedNextAction: 'run invented-command', learnerUnderstandsConcept: false,
          misconceptionDetected: '', diagnosisAssessment: '', fixAssessment: '', ...tutorOverrides,
          ...(tutorSequence[invocations.length - 1] ?? {}),
        },
      } }] } } };
    } },
  });
  const event = { pathParameters: { id: scenario.scenarioId }, body: JSON.stringify({ sessionId: session.sessionId, action }) };
  return { handler, event, writes, reservations, invocations, session };
}

test('actual handler grounds command, persists Buddy state and identifies model response', async () => {
  const f = fixture();
  const result = await f.handler(f.event);
  assert.equal(result.statusCode, 200);
  const body = JSON.parse(result.body);
  assert.equal(body.suggestedCommand, 'ping 8.8.8.8');
  assert.equal(body.buddyState.completedCommands.length, 0);
  assert.equal(body.model.requestId, 'test-request');
  assert.equal(f.writes[0].ExpressionAttributeValues[':buddyState'].pendingCommand, body.suggestedCommand);
  assert.equal(f.invocations[0].inferenceConfig.maxTokens, 1200);
  assert.match(f.invocations[0].system[0].text, /ONE step at a time/);
});

test('expired or mismatched sessions rejected before model invocation', async () => {
  for (const sessionOverrides of [{ expiresAt: 1 }, { scenarioId: 's3-003' }]) {
    const f = fixture({ sessionOverrides });
    const result = await f.handler(f.event);
    assert.ok([400, 410].includes(result.statusCode));
    assert.equal(f.invocations.length, 0);
  }
});

test('fabricated selected output rejected before invoking model', async () => {
  const f = fixture({ action: 'explain' });
  f.event.body = JSON.stringify({ sessionId: 'test-session', action: 'explain', selectedEvidence: { command: 'ping 8.8.8.8', output: 'made up' } });
  assert.equal((await f.handler(f.event)).statusCode, 400);
  assert.equal(f.invocations.length, 0);
});

test('invalid model response does not overwrite learner state', async () => {
  const f = fixture({ tutorOverrides: { learnerUnderstandsConcept: 'false' } });
  assert.equal((await f.handler(f.event)).statusCode, 500);
  assert.equal(f.writes.length, 0);
  assert.equal(f.invocations.length, 2);
});

test('one missing-field repair uses a real second invocation before persisting', async () => {
  const f = fixture({ tutorSequence: [{ explanation: undefined }, { explanation: 'The result narrows the problem.', question: '' }] });
  const result = await f.handler(f.event);
  assert.equal(result.statusCode, 200);
  assert.equal(f.invocations.length, 2);
  assert.equal(f.writes.length, 1);
  assert.match(JSON.parse(result.body).message, /What do you notice/);
  assert.equal(f.invocations[1].messages.at(-1).content[0].toolResult.status, 'error');
});

test('legacy coaching action remains available', async () => {
  const f = fixture({ action: 'ask' });
  const result = await f.handler(f.event);
  assert.equal(result.statusCode, 200);
  assert.equal(JSON.parse(result.body).buddyState, undefined);
  assert.equal(f.writes[0].ExpressionAttributeValues[':buddyState'], undefined);
});

test('legacy hints still work when the unused model message is absent', async () => {
  const f = fixture({ action: 'hint', tutorOverrides: { message: undefined } });
  const result = await f.handler(f.event);
  assert.equal(result.statusCode, 200);
  assert.match(JSON.parse(result.body).message, /Start by separating/);
  assert.equal(f.invocations.length, 1);
});

test('closed or missing-expiry session is rejected before coaching', async () => {
  for (const [sessionOverrides, status] of [[{ submittedAt: "finished" }, 409], [{ expiresAt: undefined }, 410]]) {
    const f = fixture({ sessionOverrides });
    assert.equal((await f.handler(f.event)).statusCode, status);
    assert.equal(f.invocations.length, 0);
    assert.equal(f.writes.length, 0);
  }
});

test('session cap and legacy history cap block coaching before model calls',async()=>{
  for(const sessionOverrides of [{coachRequestCount:30},{coachHistory:Array.from({length:60},()=>({role:'user',message:'old'}))}]){
    const f=fixture({sessionOverrides}); assert.equal((await f.handler(f.event)).statusCode,429);
    assert.equal(f.invocations.length,0);assert.equal(f.reservations.length,0);
  }
});
test('daily coaching cap or unavailable quota store prevents all model calls',async()=>{
  for(const [flags,status] of [[{dailyFull:true},429],[{quotaUnavailable:true},500]]){
    const f=fixture(flags);assert.equal((await f.handler(f.event)).statusCode,status);
    assert.equal(f.invocations.length,0);assert.equal(f.writes.length,0);
    assert.equal(f.reservations.length,2);
  }
});
