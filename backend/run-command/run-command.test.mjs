import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from './index.mjs';

const call = (handler, body) => handler({ pathParameters: { id: 'dns-001' }, body });

// Invalid client input must be rejected before any database access.
const forbidden = { send: async () => assert.fail('no AWS call expected for invalid input') };
for (const [name, body] of [
  ['malformed JSON', '{"command":'],
  ['array body', '[]'],
  ['null body value', 'null'],
  ['non-string session', JSON.stringify({ command: 'help', sessionId: 42 })],
  ['blank session', JSON.stringify({ command: 'help', sessionId: '  ' })],
  ['oversized session', JSON.stringify({ command: 'help', sessionId: 'x'.repeat(129) })],
  ['missing command', JSON.stringify({ sessionId: 'abc' })],
]) {
  test(`run-command rejects ${name} with 400 before database access`, async () => {
    const res = await call(createHandler({ db: forbidden }), body);
    assert.equal(res.statusCode, 400);
  });
}

// Existing valid behavior is preserved.
const scenario = { scenarioId: 'dns-001', commands: { 'ping 8.8.8.8': 'Reply from 8.8.8.8' }, recommendedCommands: ['ping 8.8.8.8'] };
function recordingDb() {
  const calls = [];
  return { calls, send: async command => {
    calls.push(command.constructor.name);
    return command.constructor.name === 'GetCommand' ? { Item: scenario } : {};
  } };
}

test('valid supported command with a session is simulated and recorded', async () => {
  const db = recordingDb();
  const res = await call(createHandler({ db }), JSON.stringify({ command: '  PING 8.8.8.8 ', sessionId: 'abc' }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(JSON.parse(res.body), { output: 'Reply from 8.8.8.8', supported: true, kind: 'simulated' });
  assert.deepEqual(db.calls, ['GetCommand', 'UpdateCommand']);
});

test('sessionless command preview still works and is not recorded', async () => {
  const db = recordingDb();
  const res = await call(createHandler({ db }), JSON.stringify({ command: 'help' }));
  assert.equal(res.statusCode, 200);
  assert.equal(JSON.parse(res.body).kind, 'help');
  assert.deepEqual(db.calls, ['GetCommand']);
});

test('closed or expired session still returns the existing 400', async () => {
  const db = { send: async command => {
    if (command.constructor.name === 'GetCommand') return { Item: scenario };
    throw Object.assign(new Error('closed'), { name: 'ConditionalCheckFailedException' });
  } };
  const res = await call(createHandler({ db }), JSON.stringify({ command: 'help', sessionId: 'abc' }));
  assert.equal(res.statusCode, 400);
});
