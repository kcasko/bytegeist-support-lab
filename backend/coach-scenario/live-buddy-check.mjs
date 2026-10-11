import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { unmarshall } from '@aws-sdk/util-dynamodb';

const api = process.env.BYTEGEIST_TEST_API;
if (!api) throw new Error('Set BYTEGEIST_TEST_API to the deployed API URL.');
const report = { startedAt: new Date().toISOString(), api, runs: [], checks: [] };
async function call(id, path, body, expectedStatus = 200) {
  const started = Date.now();
  const response = await fetch(`${api}/scenarios/${id}${path}`, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });
  const data = await response.json();
  report.checks.push({ id, path, status: response.status, milliseconds: Date.now() - started, response: data });
  assert.equal(response.status, expectedStatus, JSON.stringify(data));
  return data;
}
try {
  const seedRoot = new URL('../../infrastructure/seed/', import.meta.url);
  for (const name of readdirSync(seedRoot).filter((name) => name.endsWith('.json'))) {
    const scenario = unmarshall(JSON.parse(readFileSync(new URL(name, seedRoot))));
    const id = scenario.scenarioId;
    const publicScenario = await call(id, '');
    assert.equal(publicScenario.expectedDiagnosis, undefined);
    const { sessionId } = await call(id, '/session', {}, 201);
    const run = { id, sessionId, guidance: [], commandHistory: [] };
    report.runs.push(run);
    const guide = async (message = '') => {
      const data = await call(id, '/coach', { sessionId, action: 'guide', message });
      assert.ok(data.model?.requestId, 'Bedrock request ID required');
      assert.equal(data.model.provider, 'Amazon Bedrock');
      assert.ok(data.message.trim());
      run.guidance.push(data);
      return data;
    };
    let guidance = await guide();
    assert.equal(guidance.buddyState.completedCommands.length, 0);
    await call(id, '/command', { sessionId, command: 'invented-troubleshooting-command' });
    guidance = await guide('I tried an unsupported command. Did that prove anything?');
    assert.equal(guidance.buddyState.completedCommands.length, 0);
    for (const command of scenario.recommendedCommands) {
      assert.equal(guidance.suggestedCommand, command);
      assert.equal(guidance.buddyState.pendingCommand, command);
      const result = await call(id, '/command', { sessionId, command });
      assert.equal(result.supported, true);
      run.commandHistory.push({ command, ...result });
      guidance = await guide('Help me interpret the result and give me just the next check.');
      assert.equal(guidance.buddyState.completedCommands.length, run.commandHistory.length);
    }
    assert.equal(guidance.buddyState.phase, 'reflect');
    assert.equal(guidance.suggestedCommand, '');
    await call(id, '/coach', { sessionId, action: 'ask', message: 'What concept does this incident teach?' });
    for (let level = 1; level <= 4; level++) {
      const hint = await call(id, '/coach', { sessionId, action: 'hint' });
      assert.equal(hint.hintLevel, Math.min(level + 1, 4));
      assert.equal(hint.suggestedCommand, level === 4 ? scenario.recommendedCommands.at(-1) : '');
    }
    const check = await call(id, '/coach', { sessionId, action: 'check',
      message: `My current diagnosis: ${scenario.expectedDiagnosis}\nMy proposed resolution: ${scenario.expectedSolution}` });
    assert.match(check.message, /Diagnosis assessment:/);
    assert.match(check.message, /Fix assessment:/);
    await call(id, '/coach', { sessionId, action: 'explain', selectedEvidence: { command: 'invented', output: 'fabricated' } }, 400);
    const last = run.commandHistory.at(-1);
    await call(id, '/coach', { sessionId, action: 'explain', selectedEvidence: { command: last.command, output: last.output } });
    const score = await call(id, '/submit', {
      diagnosis: scenario.expectedDiagnosis, solution: scenario.expectedSolution,
      commandsUsed: run.commandHistory.map((entry) => entry.command), commandHistory: run.commandHistory,
    });
    run.score = score;
    assert.equal(score.total, 100, JSON.stringify(score));
    const fresh = await call(id, '/session', {}, 201);
    assert.notEqual(fresh.sessionId, sessionId);
    const reset = await call(id, '/coach', { sessionId: fresh.sessionId, action: 'guide' });
    assert.equal(reset.buddyState.completedCommands.length, 0);
    console.log(`${id}: guided checks, real Bedrock, evidence rejection, scoring and fresh session PASS`);
  }
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL'; report.error = error.stack;
  process.exitCode = 1; console.error(error);
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(process.argv[2] ?? 'live-buddy-results.json', JSON.stringify(report, null, 2));
}
