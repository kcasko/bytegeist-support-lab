import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { unmarshall } from '@aws-sdk/util-dynamodb';
import { createHandler } from './index.mjs';

const seeds = readdirSync(new URL('../../infrastructure/seed/', import.meta.url))
  .filter(name => name.endsWith('.json'))
  .map(name => unmarshall(JSON.parse(readFileSync(new URL('../../infrastructure/seed/' + name, import.meta.url)))));
const dns = seeds.find(s => s.scenarioId === 'dns-001');
const now = 1800000000000;
const recorded = (scenario, command) => ({ command, output: scenario.commands[command] ?? 'recorded output', supported: true, kind: 'simulated' });
const conditionalFailure = () => Object.assign(new Error('conditional write rejected'), {name:'ConditionalCheckFailedException'});

function fixture({scenario=dns, sessionOverrides={}, missing=false, modelFails=false, feedbackWriteFails=false, beforeCommit, commitFails=false, quotaFull=false, quotaUnavailable=false}={}) {
  let session = missing ? undefined : {
    sessionId:'test-session', scenarioId:scenario.scenarioId, expiresAt:now/1000+3600,
    commandHistory:[], ...sessionOverrides,
  };
  const calls = {sessionReads:0,scenarioReads:0,commits:0,model:[],feedbackWrites:0};
  const db = {send:async command => {
    const input=command.input;
    if (command.constructor.name==='GetCommand') {
      if(input.TableName==='sessions') {
        calls.sessionReads++;
        assert.equal(input.ConsistentRead,true);
        return {Item:structuredClone(session)};
      }
      assert.equal(input.TableName,'scenarios');
      calls.scenarioReads++;
      return {Item:structuredClone(scenario)};
    }
    assert.equal(command.constructor.name,'UpdateCommand');
    assert.equal(input.TableName,'sessions');
    const values=input.ExpressionAttributeValues;
    if (input.Key.sessionId.startsWith("quota#submit#")) {
      assert.equal(calls.commits,1,'quota must follow durable grade');
      if(quotaUnavailable) throw new Error('quota store unavailable');
      if(quotaFull) throw conditionalFailure();
      return {};
    }
    if (input.UpdateExpression.startsWith('SET submittedAt')) {
      if (beforeCommit) beforeCommit(session);
      if (commitFails) throw new Error('database unavailable');
      assert.match(input.ConditionExpression,/attribute_not_exists\(submittedAt\)/);
      assert.match(input.ConditionExpression,/commandHistory = :history/);
      assert.match(input.ConditionExpression,/expiresAt > :now/);
      assert.match(input.ConditionExpression,/scenarioId = :scenarioId/);
      if (!session || session.submittedAt || session.scenarioId!==values[':scenarioId'] ||
          session.expiresAt<=values[':now'] ||
          JSON.stringify(session.commandHistory)!==JSON.stringify(values[':history'])) throw conditionalFailure();
      session.submittedAt=values[':submittedAt'];
      session.submission=structuredClone(values[':submission']);
      calls.commits++;
      return {};
    }
    assert.match(input.ConditionExpression,/submittedAt = :submittedAt/);
    if(feedbackWriteFails) throw new Error('feedback write unavailable');
    session.submission.result.feedback=values[':feedback'];
    calls.feedbackWrites++;
    return {};
  }};
  const model={send:async command=>{
    assert.equal(calls.commits,1,'grade must be durable before coaching');
    calls.model.push(command.input.messages[0].content[0].text);
    if(modelFails) throw new Error('model unavailable');
    return {output:{message:{content:[{text:'Mock feedback'}]}}};
  }};
  const handler=createHandler({db,model,scenarioTable:'scenarios',sessionTable:'sessions',clock:()=>now});
  const event=(overrides={})=>({pathParameters:{id:scenario.scenarioId},body:JSON.stringify({
    sessionId:'test-session',diagnosis:scenario.expectedDiagnosis,solution:scenario.expectedSolution,...overrides})});
  const call=async overrides=>{const r=await handler(event(overrides));return {...r,data:JSON.parse(r.body)}};
  return {handler,event,call,calls};
}

test('missing session id: no database or model call',async()=>{
  const f=fixture();
  const r=await f.call({sessionId:undefined});
  assert.equal(r.statusCode,400);
  assert.equal(f.calls.sessionReads,0);
  assert.equal(f.calls.model.length,0);
  assert.equal(r.data.expectedDiagnosis,undefined);
});
for(const [name,options,status] of [
  ['nonexistent session',{missing:true},404],
  ['wrong scenario',{sessionOverrides:{scenarioId:'other'}},400],
  ['expired session',{sessionOverrides:{expiresAt:now/1000}},410],
  ['missing expiry',{sessionOverrides:{expiresAt:undefined}},410],
  ['invalid evidence',{sessionOverrides:{commandHistory:null}},409],
]){
  test(name+' is rejected before grading or coaching',async()=>{
    const f=fixture(options); const r=await f.call();
    assert.equal(r.statusCode,status); assert.equal(f.calls.scenarioReads,0);
    assert.equal(f.calls.model.length,0); assert.equal(f.calls.commits,0);
    assert.equal(r.data.expectedDiagnosis,undefined);
  });
}
test('malformed JSON and null rejected',async()=>{
  const f=fixture();
  for(const body of ['{','null','[]']){
    const r=await f.handler({...f.event(),body});
    assert.equal(r.statusCode,400);
  }
  assert.equal(f.calls.sessionReads,0);
});
test('unverified browser evidence earns zero and never reaches model',async()=>{
  const f=fixture();
  const r=await f.call({commandsUsed:dns.recommendedCommands,commandHistory:dns.recommendedCommands.map(command=>({command,output:'CLIENT-ONLY-SENTINEL'}))});
  assert.equal(r.statusCode,200);assert.equal(r.data.total,80);assert.equal(r.data.troubleshootingScore,0);
  assert.equal(f.calls.model.length,1);
  assert.doesNotMatch(f.calls.model[0],/CLIENT-ONLY-SENTINEL/);
  assert.match(f.calls.model[0],/No troubleshooting commands were run/);
});
test('only supported recorded commands count; normalization and deduplication preserved',async()=>{
  const first=dns.recommendedCommands[0];
  const f=fixture({sessionOverrides:{commandHistory:[
    recorded(dns,first),recorded(dns,first.toUpperCase()),
    {...recorded(dns,dns.recommendedCommands[1]),supported:false,kind:'unsupported'},
    {...recorded(dns,dns.recommendedCommands[2]),supported:false,kind:'help'},
    {command:dns.recommendedCommands[3],output:'invalid kind',supported:true,kind:'other'},
  ]}});
  const r=await f.call();
  assert.equal(r.data.troubleshootingScore,5); assert.equal(r.data.commandsUsed,1);
  assert.doesNotMatch(f.calls.model[0],/invalid kind/);
});
for(const scenario of seeds){
  test(scenario.scenarioId+' genuine walkthrough still scores 100',async()=>{
    const f=fixture({scenario,sessionOverrides:{commandHistory:scenario.recommendedCommands.map(c=>recorded(scenario,c))}});
    const r=await f.call();
    assert.equal(r.statusCode,200);assert.equal(r.data.total,100);
    assert.equal(r.data.troubleshootingScore,20);assert.equal(f.calls.commits,1);
    assert.equal(f.calls.model.length,1);
  });
}
test('identical retry returns original grade without another model call; changed submission rejected',async()=>{
  const f=fixture(); const a=await f.call(); const b=await f.call();
  assert.deepEqual(a.data,b.data);assert.equal(f.calls.commits,1);assert.equal(f.calls.model.length,1);
  const c=await f.call({diagnosis:'different'});
  assert.equal(c.statusCode,409);assert.equal(c.data.expectedDiagnosis,undefined);
});
test('parallel duplicate requests commit and invoke model once',async()=>{
  const f=fixture(); const responses=await Promise.all([f.call(),f.call(),f.call()]);
  assert.ok(responses.every(r=>r.statusCode===200 && r.data.total===80));
  assert.equal(f.calls.commits,1);assert.equal(f.calls.model.length,1);
});
test('changed evidence between read and commit rejects stale grade',async()=>{
  const f=fixture({beforeCommit:s=>s.commandHistory.push(recorded(dns,dns.recommendedCommands[0]))});
  const r=await f.call();
  assert.equal(r.statusCode,409); assert.equal(f.calls.commits,0); assert.equal(f.calls.model.length,0);
});
test('expiry between read and commit rejects stale grade',async()=>{
  const f=fixture({beforeCommit:s=>{s.expiresAt=now/1000;}});
  const r=await f.call();
  assert.equal(r.statusCode,409); assert.equal(f.calls.commits,0); assert.equal(f.calls.model.length,0);
});
test('database write failure never calls model or exposes answer key',async()=>{
  const f=fixture({commitFails:true});const r=await f.call();
  assert.equal(r.statusCode,500);assert.equal(f.calls.model.length,0);assert.equal(r.data.expectedDiagnosis,undefined);
});
test('model failure preserves grade and retry never re-invokes model',async()=>{
  const f=fixture({modelFails:true});const a=await f.call();const b=await f.call();
  assert.equal(a.statusCode,200);assert.deepEqual(a.data,b.data);assert.equal(a.data.total,80);
  assert.match(a.data.feedback,/temporarily unavailable/);assert.equal(f.calls.model.length,1);
});
test('feedback persistence failure leaves deterministic grade recoverable',async()=>{
  const f=fixture({feedbackWriteFails:true});const a=await f.call();const b=await f.call();
  assert.equal(a.statusCode,200);assert.equal(b.data.total,a.data.total);assert.equal(f.calls.model.length,1);
});
test('wrong answers are graded zero only after valid session commit',async()=>{
  const f=fixture();const r=await f.call({diagnosis:'not sure',solution:'not sure'});
  assert.equal(r.data.total,0);assert.equal(f.calls.commits,1);
  assert.equal(r.data.expectedDiagnosis,dns.expectedDiagnosis);
});

test('daily feedback quota exhausted preserves grade and avoids model calls',async()=>{
  const f=fixture({quotaFull:true});const r=await f.call();
  assert.equal(r.statusCode,200);assert.equal(r.data.total,80);
  assert.equal(f.calls.commits,1);assert.equal(f.calls.model.length,0);
  assert.match(r.data.feedback,/temporarily unavailable/);
  assert.deepEqual((await f.call()).data,r.data);
});
test('daily quota database failure fails closed for feedback, not grading',async()=>{
  const f=fixture({quotaUnavailable:true});const r=await f.call();
  assert.equal(r.statusCode,200);assert.equal(f.calls.commits,1);
  assert.equal(f.calls.model.length,0);assert.deepEqual((await f.call()).data,r.data);
});
