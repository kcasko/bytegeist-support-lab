// Opt-in local integration: no AWS credentials or cloud endpoint allowed.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { DynamoDBClient, CreateTableCommand, waitUntilTableExists } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { unmarshall } from '@aws-sdk/util-dynamodb';

const endpoint = process.env.SUPPORTLAB_LOCAL_DDB;
if (!endpoint || !/^http:\/\/127\.0\.0\.1:\d+$/.test(endpoint)) {
  throw new Error('SUPPORTLAB_LOCAL_DDB must be an explicit loopback URL');
}
Object.assign(process.env,{
  AWS_REGION:'us-east-1',AWS_DEFAULT_REGION:'us-east-1',
  AWS_ACCESS_KEY_ID:'localTestOnly',AWS_SECRET_ACCESS_KEY:'localTestOnly',
  AWS_EC2_METADATA_DISABLED:'true',AWS_ENDPOINT_URL:endpoint,AWS_ENDPOINT_URL_DYNAMODB:endpoint,
  SCENARIO_TABLE:'local-scenarios-'+randomUUID(),SESSION_TABLE:'local-sessions-'+randomUUID(),
});
delete process.env.AWS_SESSION_TOKEN;
delete process.env.AWS_PROFILE;
const client = new DynamoDBClient({endpoint,region:'us-east-1',credentials:{accessKeyId:'localTestOnly',secretAccessKey:'localTestOnly'}});
const db = DynamoDBDocumentClient.from(client);
for(const [TableName,key] of [[process.env.SCENARIO_TABLE,'scenarioId'],[process.env.SESSION_TABLE,'sessionId']]){
  await client.send(new CreateTableCommand({TableName,KeySchema:[{AttributeName:key,KeyType:'HASH'}],AttributeDefinitions:[{AttributeName:key,AttributeType:'S'}],BillingMode:'PAY_PER_REQUEST'}));
  await waitUntilTableExists({client,minDelay:1,maxDelay:2,maxWaitTime:15},{TableName});
}
const scenarios=readdirSync(new URL('../../infrastructure/seed/',import.meta.url)).filter(n=>n.endsWith('.json')).map(n=>unmarshall(JSON.parse(readFileSync(new URL('../../infrastructure/seed/'+n,import.meta.url)))));
for(const Item of scenarios) await db.send(new PutCommand({TableName:process.env.SCENARIO_TABLE,Item}));
const {handler:start}=await import('../start-session/index.mjs');
const {handler:run}=await import('../run-command/index.mjs');
const {createHandler,reserveDaily:reserveSubmit}=await import('./index.mjs');
const {createHandler:createCoach,reserveDaily:reserveCoach}=await import('../coach-scenario/index.mjs');
let modelCalls=0;
const model={send:async()=>{modelCalls++;return {output:{message:{content:[{text:'Local integration mock feedback'}]}}};}};
const grade=createHandler({db,model});
let coachCalls=0;
const coach=createCoach({db,model:{send:async()=>{coachCalls++;throw new Error('must not be invoked on closed session');}}});
const call=async(fn,id,body={})=>{const r=await fn({pathParameters:{id},body:JSON.stringify(body)});return {status:r.statusCode,body:JSON.parse(r.body)};};
const fresh=async s=>{const r=await call(start,s.scenarioId);assert.equal(r.status,201,JSON.stringify(r));return r.body.sessionId;};
const dns=scenarios.find(s=>s.scenarioId==='dns-001');
const correct={diagnosis:dns.expectedDiagnosis,solution:dns.expectedSolution};
const browserClaims={commandsUsed:dns.recommendedCommands,commandHistory:dns.recommendedCommands.map(command=>({command,output:'unverified'}))};
const results=[];
const noSession=await call(grade,dns.scenarioId,{...correct,...browserClaims});
assert.equal(noSession.status,400);assert.equal(modelCalls,0);results.push({test:'missing session',status:noSession.status,modelCalls:0});
const invalid=await call(grade,dns.scenarioId,{...correct,sessionId:'not-a-real-session',...browserClaims});
assert.equal(invalid.status,404);assert.equal(modelCalls,0);results.push({test:'nonexistent session',status:invalid.status,modelCalls:0});
const emptyId=await fresh(dns);
const fake=await call(grade,dns.scenarioId,{...correct,sessionId:emptyId,...browserClaims});
assert.equal(fake.status,200,JSON.stringify(fake));assert.equal(fake.body.total,80);assert.equal(fake.body.troubleshootingScore,0);assert.equal(modelCalls,1);
results.push({test:'browser-only evidence',status:fake.status,total:fake.body.total,troubleshooting:fake.body.troubleshootingScore,modelCalls:1});
const repeats=await Promise.all(Array.from({length:3},()=>call(grade,dns.scenarioId,{...correct,sessionId:emptyId})));
assert.ok(repeats.every(r=>r.status===200&&r.body.total===80));assert.equal(modelCalls,1);
results.push({test:'three identical retries',statuses:repeats.map(r=>r.status),additionalModelCalls:0});
const altered=await call(grade,dns.scenarioId,{...correct,diagnosis:'different',sessionId:emptyId});
assert.equal(altered.status,409);
const closed=await call(run,dns.scenarioId,{sessionId:emptyId,command:dns.recommendedCommands[0]});
assert.equal(closed.status,400);
const closedCoach=await call(coach,dns.scenarioId,{sessionId:emptyId,action:'ask',message:'test'});
assert.equal(closedCoach.status,409);assert.equal(coachCalls,0);
results.push({test:'closed session controls',changedGrade:altered.status,command:closed.status,coach:closedCoach.status,coachModelCalls:0});
const capId=await fresh(dns);
const capItem=(await db.send(new GetCommand({TableName:process.env.SESSION_TABLE,Key:{sessionId:capId}}))).Item;
capItem.commandHistory=Array.from({length:50},()=>({command:'help',output:'fixture',supported:false,kind:'help'}));
await db.send(new PutCommand({TableName:process.env.SESSION_TABLE,Item:capItem}));
assert.equal((await call(run,dns.scenarioId,{sessionId:capId,command:'help'})).status,400);
assert.equal((await call(grade,dns.scenarioId,{sessionId:capId,...correct})).body.troubleshootingScore,0);
const expiredId=await fresh(dns);
const expired=(await db.send(new GetCommand({TableName:process.env.SESSION_TABLE,Key:{sessionId:expiredId}}))).Item;
expired.expiresAt=Math.floor(Date.now()/1000)-1;
await db.send(new PutCommand({TableName:process.env.SESSION_TABLE,Item:expired}));
assert.equal((await call(run,dns.scenarioId,{sessionId:expiredId,command:'help'})).status,400);
assert.equal((await call(grade,dns.scenarioId,{sessionId:expiredId,...correct})).status,410);
assert.equal((await call(coach,dns.scenarioId,{sessionId:expiredId,action:'ask',message:'test'})).status,410);
results.push({test:'command cap and expiry',capRejected:true,capCanSubmit:true,expiredCommandRejected:true,expiredGradeRejected:true,expiredCoachRejected:true});
for(const s of scenarios){
 const sessionId=await fresh(s);
 for(const command of s.recommendedCommands){const r=await call(run,s.scenarioId,{sessionId,command});assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.body.supported,true);}
 const req={sessionId,diagnosis:s.expectedDiagnosis,solution:s.expectedSolution};
 const n=modelCalls;
 const [r,other]=await Promise.all([call(grade,s.scenarioId,req),call(grade,s.scenarioId,req)]);
 assert.equal(r.status,200,JSON.stringify(r));assert.equal(other.status,200,JSON.stringify(other));assert.equal(r.body.total,100);assert.equal(other.body.total,100);assert.equal(modelCalls-n,1);
 const stored=(await db.send(new GetCommand({TableName:process.env.SESSION_TABLE,Key:{sessionId},ConsistentRead:true}))).Item;
 assert.equal(stored.submission.result.total,100);assert.ok(stored.submittedAt);assert.equal(stored.commandHistory.length,s.recommendedCommands.length);
 results.push({test:s.scenarioId+' genuine concurrent submissions',total:r.body.total,troubleshooting:r.body.troubleshootingScore,committed:true,modelCalls:modelCalls-n});
}
// Actual DynamoDB conditional admission checks, with local-only counters.
const day = new Date().toISOString().slice(0,10);
const quotaKey = kind => ({sessionId:'quota#'+kind+'#'+day});
const setQuota=async(kind,requestCount)=>db.send(new PutCommand({TableName:process.env.SESSION_TABLE,Item:{...quotaKey(kind),requestCount,expiresAt:Math.floor(Date.now()/1000)+86400}}));
for(const [reserve,kind] of [[reserveSubmit,'test-submit'],[reserveCoach,'test-coach']]){
 const admitted=await Promise.all(Array.from({length:12},()=>reserve(db,process.env.SESSION_TABLE,kind,3)));
 assert.equal(admitted.filter(Boolean).length,3);
 const item=(await db.send(new GetCommand({TableName:process.env.SESSION_TABLE,Key:quotaKey(kind),ConsistentRead:true}))).Item;
 assert.equal(item.requestCount,3);
 assert.equal(item.scenarioId,undefined);
 assert.equal(await reserve(db,process.env.SESSION_TABLE,kind,3),false);
}
const setSessionCount=async(sessionId,coachRequestCount)=>{
 const item=(await db.send(new GetCommand({TableName:process.env.SESSION_TABLE,Key:{sessionId},ConsistentRead:true}))).Item;
 await db.send(new PutCommand({TableName:process.env.SESSION_TABLE,Item:{...item,coachRequestCount}}));
};
const lastSlot=await fresh(dns);await setSessionCount(lastSlot,29);
const beforeCoachCalls=coachCalls;
const parallel=await Promise.all([1,2].map(()=>call(coach,dns.scenarioId,{sessionId:lastSlot,action:'ask',message:'test'})));
assert.deepEqual(parallel.map(r=>r.status).sort(),[429,500]); // admitted stub intentionally throws
assert.equal(coachCalls-beforeCoachCalls,1);
assert.equal((await call(coach,dns.scenarioId,{sessionId:lastSlot,action:'ask'})).status,429);
await setQuota('coach',300);
const cappedSession=await fresh(dns);
const beforeGlobalCoach=coachCalls;
assert.equal((await call(coach,dns.scenarioId,{sessionId:cappedSession,action:'ask'})).status,429);
assert.equal(coachCalls,beforeGlobalCoach);
await setQuota('submit',100);
const beforeFeedback=modelCalls;
const cappedGrade=await call(grade,dns.scenarioId,{sessionId:cappedSession,...correct});
assert.equal(cappedGrade.status,200);assert.equal(cappedGrade.body.total,80);
assert.equal(modelCalls,beforeFeedback);
assert.deepEqual((await call(grade,dns.scenarioId,{sessionId:cappedSession,...correct})).body,cappedGrade.body);
assert.equal(modelCalls,beforeFeedback);
results.push({test:'atomic quota limits',concurrentDailyReservations:12,admittedAtLimit3:3,sessionFinalSlotAdmitted:1,sessionLimitRejected:true,dailyCoachLimitRejected:true,gradeSurvivesDailyFeedbackLimit:true,extraModelCallsAtDailyLimit:0});
console.log(JSON.stringify({mode:'actual start/command/submit/coach handlers, DynamoDB Local HTTP API, stub Bedrock only',passed:true,results},null,2));
client.destroy();
