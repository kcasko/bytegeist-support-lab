// Bounded live release check (companion to verify-cost-guards-live.mjs).
// Covers incident opening, pre-database input rejection and evidence-based
// grading with no recorded commands. About 10 requests; one Bedrock call.
import assert from 'node:assert/strict';
const api = process.env.SUPPORTLAB_LIVE_API?.replace(/\/$/, '');
if (process.env.SUPPORTLAB_CONFIRM_LIVE !== 'yes' || api !== 'https://28rhvoyde7.execute-api.us-east-1.amazonaws.com') throw new Error('Explicit owner deployment opt-in required');
let requests = 0;
const req = async (method, path, body) => {
  await new Promise(r => setTimeout(r, 600));
  const r = await fetch(api + path, { method, headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(25000) });
  requests++;
  return { status: r.status, json: await r.json() };
};
const answerFields = j => ['expectedDiagnosis', 'expectedSolution', 'diagnosisKeywords', 'solutionKeywords', 'recommendedCommands', 'commands'].filter(k => k in j);

const list = await req('GET', '/scenarios');
assert.equal(list.status, 200); assert.equal(list.json.scenarios.length, 5);
for (const s of list.json.scenarios) assert.deepEqual(answerFields(s), []);
const detail = await req('GET', '/scenarios/dns-001');
assert.equal(detail.status, 200); assert.deepEqual(answerFields(detail.json), []);

const malformed = {};
for (const route of ['command', 'coach', 'submit']) {
  const r = await req('POST', `/scenarios/dns-001/${route}`, '{"broken":');
  assert.equal(r.status, 400, route); malformed[route] = r.status;
}
const blank = await req('POST', '/scenarios/dns-001/submit', JSON.stringify({ sessionId: 'x', diagnosis: '  ', solution: 'x' }));
assert.equal(blank.status, 400);

const { json: { sessionId } } = await req('POST', '/scenarios/dns-001/session', '{}');
const correct = { sessionId, diagnosis: 'The workstation is configured to use an unreachable or incorrect DNS server', solution: 'Correct the DNS server settings, flush the DNS cache, and verify name resolution' };
const noEvidence = await req('POST', '/scenarios/dns-001/submit', JSON.stringify({ ...correct, commandsUsed: ['ping 8.8.8.8', 'nslookup google.com'], commandHistory: [{ command: 'ping 8.8.8.8', output: 'fake' }] }));
assert.equal(noEvidence.status, 200);
assert.equal(noEvidence.json.troubleshootingScore, 0);
assert.equal(noEvidence.json.total, 80);

console.log(JSON.stringify({
  verifiedAt: new Date().toISOString(),
  mode: 'bounded live release check; deployed API; no load test',
  passed: true, requests,
  incidentListCount: list.json.scenarios.length, answerKeyInListOrDetail: false,
  malformedJsonStatus: malformed, blankAnswerStatus: blank.status,
  unverifiedClientClaims: { total: noEvidence.json.total, troubleshooting: noEvidence.json.troubleshootingScore },
}, null, 2));
