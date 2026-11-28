import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from './index.mjs';

// Invalid client input must be rejected before any database or model access.
const forbidden = { send: async () => assert.fail('no AWS call expected for invalid input') };
const handler = createHandler({ db: forbidden, model: forbidden });
const call = body => handler({ pathParameters: { id: 'dns-001' }, body });

for (const [name, body] of [
  ['malformed JSON', '{"sessionId":'],
  ['array body', '[]'],
  ['null body value', 'null'],
  ['missing session', JSON.stringify({ action: 'ask' })],
  ['non-string session', JSON.stringify({ sessionId: { $ne: 1 }, action: 'ask' })],
  ['blank session', JSON.stringify({ sessionId: '   ', action: 'ask' })],
  ['oversized session', JSON.stringify({ sessionId: 'x'.repeat(129), action: 'ask' })],
]) {
  test(`coach rejects ${name} with 400 before database access`, async () => {
    const res = await call(body);
    assert.equal(res.statusCode, 400);
  });
}
