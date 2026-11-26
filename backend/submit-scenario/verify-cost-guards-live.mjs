// Bounded live smoke test for the owner's deployment. No quota exhaustion or load test.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unmarshall } from '@aws-sdk/util-dynamodb';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';
const api=process.env.SUPPORTLAB_LIVE_API?.replace(/\/$/,'');
if(process.env.SUPPORTLAB_CONFIRM_LIVE!=='yes'||api!=='https://28rhvoyde7.execute-api.us-east-1.amazonaws.com')throw new Error('Explicit owner deployment opt-in required');
const seed=unmarshall(JSON.parse(readFileSync(new URL('../../infrastructure/seed/dns-001.json',import.meta.url))));
const client=new DynamoDBClient({region:'us-east-1'}); const db=DynamoDBDocumentClient.from(client);
const day=new Date().toISOString().slice(0,10);
const table='ByteGeistSupportLabTutorSessions';
const read=async sessionId=>(await db.send(new GetCommand({TableName:table,Key:{sessionId},ConsistentRead:true}))).Item;
const counters=async()=>({coach:(await read('quota#coach#'+day))?.requestCount??0,submit:(await read('quota#submit#'+day))?.requestCount??0});
let requests=0;
const call=async(path,body,status)=>{
 await new Promise(r=>setTimeout(r,600));
 const r=await fetch(api+'/scenarios/'+seed.scenarioId+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(25000)});
 requests++;
 const j=await r.json();assert.equal(r.status,status,path+' returned '+r.status);return j;
};
try{
 const before=await counters();
 const {sessionId}=await call('/session',{},201);
 const coached=await call('/coach',{sessionId,action:'guide'},200);
 assert.equal(coached.model.provider,'Amazon Bedrock');
 assert.equal((await read(sessionId)).coachRequestCount,1);
 for(const command of seed.recommendedCommands){assert.equal((await call('/command',{sessionId,command},200)).supported,true);}
 const body={sessionId,diagnosis:seed.expectedDiagnosis,solution:seed.expectedSolution};
 const grade=await call('/submit',body,200);assert.equal(grade.total,100);assert.equal(grade.troubleshootingScore,20);
 assert.ok(!grade.feedback.includes('temporarily unavailable'));
 assert.deepEqual((await call('/submit',body,200)),grade);
 await call('/coach',{sessionId,action:'ask'},409);
 const stored=await read(sessionId);assert.equal(stored.coachRequestCount,1);assert.equal(stored.submission.result.total,100);
 const after=await counters();assert.equal(new Date().toISOString().slice(0,10),day,'UTC rollover: rerun on a stable day');
 assert.ok(after.coach>=before.coach+1&&after.submit>=before.submit+1);
 // Other real traffic can increase the shared counters; only the synthetic session is exact.
 console.log(JSON.stringify({verifiedAt:new Date().toISOString(),mode:'bounded live AWS smoke with read-only verification of counters; no load test',passed:true,requests,score:grade.total,troubleshooting:grade.troubleshootingScore,feedbackAvailable:true,coachRequestCount:stored.coachRequestCount,identicalReplay:true,closedCoachRejected:true,dailyCoachCounterAdvanced:true,dailySubmitCounterAdvanced:true},null,2));
}finally{client.destroy();}
