// Reproduce the pre-remediation behavior locally. No AWS transport is used.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { unmarshall } from '@aws-sdk/util-dynamodb';

const baseline='f4c233b8d4939e7324617560d35f37a622a98f02';
const here=dirname(fileURLToPath(import.meta.url));
const seed=unmarshall(JSON.parse(readFileSync(new URL('../../infrastructure/seed/dns-001.json',import.meta.url))));
const source=execFileSync('git',['show',baseline+':backend/submit-scenario/index.mjs'],{cwd:here});
const temp=mkdtempSync(join(here,'.baseline-'));
const originalDB=DynamoDBDocumentClient.prototype.send, originalModel=BedrockRuntimeClient.prototype.send;
process.env.SCENARIO_TABLE='offline-fixture';
process.env.AWS_REGION='us-east-1';
let reads=0, models=[];
DynamoDBDocumentClient.prototype.send=async function(command){
  assert.equal(command.constructor.name,'GetCommand');
  assert.equal(command.input.TableName,'offline-fixture');
  assert.equal(command.input.Key.scenarioId,seed.scenarioId);
  reads++;
  return {Item:structuredClone(seed)};
};
BedrockRuntimeClient.prototype.send=async function(command){
  assert.equal(command.constructor.name,'ConverseCommand');
  models.push(command.input.messages[0].content[0].text);
  return {output:{message:{content:[{text:'Offline mock feedback'}]}}};
};
try {
  const file=join(temp,'index.mjs');writeFileSync(file,source);
  const {handler}=await import(pathToFileURL(file));
  const correct={diagnosis:seed.expectedDiagnosis,solution:seed.expectedSolution};
  const claims={commandsUsed:seed.recommendedCommands,commandHistory:seed.recommendedCommands.map(command=>({command,output:'Synthetic unverified browser transcript'}))};
  const cases=[
    ['control_no_evidence',correct],
    ['unverified_client_evidence',{...correct,...claims}],
    ['fictional_session_reference',{...correct,...claims,sessionId:'not-a-real-session'}],
    ['empty_session_reference',{...correct,...claims,sessionId:'empty-test-session'}],
    ['repeat_submission',{...correct,...claims}],
    ['irrelevant_answers',{diagnosis:'not sure',solution:'not sure'}],
  ];
  const results=[];
  for(const [test,body] of cases){
    const d=reads,m=models.length;
    const r=await handler({pathParameters:{id:seed.scenarioId},body:JSON.stringify(body)});
    const b=JSON.parse(r.body);
    results.push({test,status:r.statusCode,total:b.total,troubleshooting:b.troubleshootingScore,scenarioReads:reads-d,sessionReads:0,modelStubCalls:models.length-m,answerKeyReturned:!!(b.expectedDiagnosis&&b.expectedSolution),unverifiedTextForwarded:models.slice(m).some(x=>x.includes('Synthetic unverified browser transcript'))});
  }
  assert.deepEqual(results.map(r=>r.total),[80,100,100,100,100,0]);
  assert.ok(results.every(r=>r.status===200&&r.modelStubCalls===1));
  assert.equal(results[1].troubleshooting,20);
  assert.equal(results[1].unverifiedTextForwarded,true);
  console.log(JSON.stringify({baseline,mode:'unmodified historical Lambda handler; SDK transports stubbed; no AWS calls',passed:true,results},null,2));
} finally {
  DynamoDBDocumentClient.prototype.send=originalDB;
  BedrockRuntimeClient.prototype.send=originalModel;
  rmSync(temp,{recursive:true,force:true});
}
