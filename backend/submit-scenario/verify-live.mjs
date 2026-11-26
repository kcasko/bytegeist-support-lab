// Bounded, opt-in verification against the owner's deployed Support Lab.
// Creates disposable fictional training sessions; may invoke Bedrock.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { unmarshall } from '@aws-sdk/util-dynamodb';
const api=process.env.SUPPORTLAB_LIVE_API?.replace(/\/$/,'');
if(process.env.SUPPORTLAB_CONFIRM_LIVE!=='yes'||api!=='https://28rhvoyde7.execute-api.us-east-1.amazonaws.com')throw new Error('Explicit owner deployment opt-in required');
const seeds=readdirSync(new URL('../../infrastructure/seed/',import.meta.url)).filter(n=>n.endsWith('.json')).map(n=>unmarshall(JSON.parse(readFileSync(new URL('../../infrastructure/seed/'+n,import.meta.url)))));
const dns=seeds.find(s=>s.scenarioId==='dns-001');
const correct=s=>({diagnosis:s.expectedDiagnosis,solution:s.expectedSolution});
let requests=0;
const call=async(s,path,body,status)=>{
 await new Promise(r=>setTimeout(r,600)); // respect the deployed route throttle
 const r=await fetch(api+'/scenarios/'+s.scenarioId+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
 requests++;
 const j=await r.json();
 assert.equal(r.status,status,path+' returned '+r.status);
 return j;
};
const results=[];
for(const [name,body,status] of [['missing session',correct(dns),400],['nonexistent session',{...correct(dns),sessionId:'local-verification-nonexistent'},404]]){
 const j=await call(dns,'/submit',body,status);
 assert.equal(j.expectedDiagnosis,undefined);
 results.push({test:name,status,answerKeyExposed:false});
}
const empty=(await call(dns,'/session',{},201)).sessionId;
const claims=dns.recommendedCommands.map(command=>({command,output:'Synthetic client-only evidence'}));
const submitted={...correct(dns),sessionId:empty};
const fake=await call(dns,'/submit',{...submitted,commandsUsed:dns.recommendedCommands,commandHistory:claims},200);
assert.equal(fake.total,80);assert.equal(fake.troubleshootingScore,0);
const replay=await call(dns,'/submit',submitted,200);
assert.deepEqual(replay,fake);
await call(dns,'/submit',{...submitted,diagnosis:'different'},409);
await call(dns,'/command',{sessionId:empty,command:'help'},400);
await call(dns,'/coach',{sessionId:empty,action:'ask',message:'test'},409);
results.push({test:'valid session with unverified browser claims',score:fake.total,troubleshooting:fake.troubleshootingScore,identicalReplay:true,changedSubmissionRejected:true,closedCommandRejected:true,closedCoachRejected:true,feedbackAvailable:!fake.feedback.includes('temporarily unavailable')});
for(const s of seeds){
 const sessionId=(await call(s,'/session',{},201)).sessionId;
 for(const command of s.recommendedCommands){const j=await call(s,'/command',{sessionId,command},200);assert.equal(j.supported,true);}
 const body={sessionId,...correct(s)};
 const j=await call(s,'/submit',body,200);
 assert.equal(j.total,100);assert.equal(j.troubleshootingScore,20);
 const r=await call(s,'/submit',body,200);
 assert.deepEqual(r,j);
 results.push({test:s.scenarioId,score:j.total,troubleshooting:j.troubleshootingScore,replayMatches:true,feedbackAvailable:!j.feedback.includes('temporarily unavailable')});
}
console.log(JSON.stringify({verifiedAt:new Date().toISOString(),mode:'live AWS API; real Lambda, DynamoDB and Bedrock path; fictional disposable sessions',requests,passed:true,results},null,2));
