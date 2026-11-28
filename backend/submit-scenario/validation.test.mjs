import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from './index.mjs';

// Invalid client input must be rejected before any database or model access.
const forbidden = { send: async () => assert.fail('no AWS call expected for invalid input') };
const handler = createHandler({ db: forbidden, model: forbidden, scenarioTable: 's', sessionTable: 't', clock: () => 0 });
const call = body => handler({ pathParameters: { id: 'dns-001' }, body });

for (const [name, body] of [
  ['malformed JSON', '{"diagnosis":'],
  ['array body', '[]'],
  ['whitespace-only diagnosis', JSON.stringify({ sessionId: 'x', diagnosis: '   ', solution: 'Fix DNS' })],
  ['whitespace-only solution', JSON.stringify({ sessionId: 'x', diagnosis: 'DNS server', solution: '\n\t ' })],
  ['non-string session', JSON.stringify({ sessionId: 7, diagnosis: 'DNS server', solution: 'Fix DNS' })],
]) {
  test(`submit rejects ${name} with 400 before database access`, async () => {
    const res = await call(body);
    assert.equal(res.statusCode, 400);
  });
}
