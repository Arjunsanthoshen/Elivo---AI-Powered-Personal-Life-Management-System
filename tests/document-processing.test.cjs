const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const code = ts.transpileModule(fs.readFileSync('src/components/documents/processing.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
function setup(responses, options={}) {
  const calls=[]; let refreshes=0;
  const client={auth:{
    getSession:async()=>({data:{session:{user:{id:options.owner || 'owner'},access_token:'test-token'}}}),
    refreshSession:async()=>{refreshes++;return {data:{session:{user:{id:'owner'},access_token:'refreshed-token'}}};},
  }};
  const exports={};
  const fetch=async(url,request)=>{
    calls.push([url.split('/').pop(),request.method,request.headers.Authorization]);
    assert.ok(responses.length,'Unexpected request');
    const next=responses.shift();
    if(next instanceof Error) throw next;
    return {ok:next.status===undefined || next.status<400,status:next.status || 200,json:async()=>({document_id:'doc',...next.body})};
  };
  new Function('require','exports','fetch',code)(name=>name==='@/lib/api-url'?{API_BASE_URL:'http://test'}:{supabase:client},exports,fetch);
  return {service:exports,calls,refreshes:()=>refreshes};
}
const stage = stage => ({body:{stage}});
const success = {body:{}};
async function run(setupResult,reprocess=false){
  const states=[];
  await setupResult.service.processDocument('owner','doc',new AbortController().signal,s=>states.push(s),async()=>{},reprocess);
  return states;
}
test('runs both stages after upload, waits on duplicate and completes',async()=>{
  const s=setup([stage('uploaded'),success,stage('extracting'),stage('text_ready'),{status:202,body:{}},stage('analyzing'),stage('completed')]);
  const states=await run(s);
  assert.equal(states.at(-1).stage,'completed');
  assert.deepEqual(s.calls.map(c=>c[0]),['processing','extract','processing','processing','analyze','processing','processing']);
});
test('oversized analysis never calls the analysis endpoint',async()=>{
  const s=setup([stage('uploaded'),success,{body:{stage:'analysis_blocked',reason:'input_limit'}}]);
  assert.equal((await run(s)).at(-1).stage,'analysis_blocked');
  assert.equal(s.calls.filter(c=>c[0]==='analyze').length,0);
});
test('retries analysis only and reconciles backend failures without retry loop',async()=>{
  const s=setup([stage('analysis_failed'),{status:503,body:{}},stage('analysis_failed')]);
  const states=await run(s);
  assert.match(states.at(-1).error,/Processing could not finish/);
  assert.deepEqual(s.calls.map(c=>c[0]),['processing','analyze','processing']);
});
test('retries failed extraction; no second POST when it fails',async()=>{
  const s=setup([stage('extraction_failed'),{status:422,body:{}},stage('extraction_failed')]);
  assert.equal((await run(s)).at(-1).stage,'extraction_failed');
  assert.deepEqual(s.calls.map(c=>c[0]),['processing','extract','processing']);
});
test('network failure reports retryable error and does not resubmit',async()=>{
  const s=setup([stage('uploaded'),new Error('offline'),new Error('offline')]);
  assert.match((await run(s)).at(-1).error,/connection/);
  assert.equal(s.calls.filter(c=>c[0]==='extract').length,1);
});
test('refreshes expired authentication once and refuses another account',async()=>{
  const s=setup([{status:401,body:{}},stage('completed')]);
  assert.equal((await run(s)).at(-1).stage,'completed');
  assert.equal(s.refreshes(),1);
  assert.equal(s.calls.at(-1)[2],'Bearer refreshed-token');
  const foreign=setup([],{owner:'other'});
  assert.match((await run(foreign)).at(-1).error,/owning account/);
  assert.equal(foreign.calls.length,0);
});
test('completed document is idempotent',async()=>{
  const s=setup([stage('completed')]);
  assert.equal((await run(s)).at(-1).stage,'completed');
  assert.deepEqual(s.calls.map(c=>c[0]),['processing']);
});

test('interruption between text and analysis stops requests; a later run resumes analysis', async()=>{
  const first=setup([stage('uploaded'),success,stage('text_ready')]);
  const ctrl=new AbortController(), stages=[];
  await first.service.processDocument('owner','doc',ctrl.signal,state=>{
    stages.push(state);
    if(state.stage==='text_ready') ctrl.abort();
  },async()=>{});
  assert.deepEqual(first.calls.map(c=>c[0]),['processing','extract','processing']);
  const resumed=setup([stage('text_ready'),success,stage('completed')]);
  assert.equal((await run(resumed)).at(-1).stage,'completed');
  assert.deepEqual(resumed.calls.map(c=>c[0]),['processing','analyze','processing']);
});

test('oversized analysis is blocked and shows a size-specific message', async()=>{
  const s=setup([{body:{stage:'analysis_blocked',reason:'input_limit'}}]);
  const result=(await run(s)).at(-1);
  assert.match(s.service.processingMessage(result),/exceeds the analysis limit/);
  assert.deepEqual(s.calls.map(c=>c[0]),['processing']);
});

test('processing delivers the assigned category for immediate Vault count updates', async()=>{
  const s=setup([stage('uploaded'),success,stage('text_ready'),success,{body:{stage:'completed',document_type:'Education'}}]);
  const states=await run(s);
  assert.equal(states.at(-1).stage,'completed');
  assert.equal(states.at(-1).documentType,'Education');
});
test('explicit reprocessing refreshes an already completed document once', async()=>{
  const s=setup([stage('completed'),success,stage('completed')]);
  assert.equal((await run(s,true)).at(-1).stage,'completed');
  assert.deepEqual(s.calls.map(c=>c[0]),['processing','analyze?reprocess=true','processing']);
});
test('explicit reprocessing reports failure even with an earlier completed analysis', async()=>{
  const s=setup([stage('completed'),{status:503,body:{}},stage('completed')]);
  assert.match((await run(s,true)).at(-1).error,/Processing could not finish/);
  assert.deepEqual(s.calls.map(c=>c[0]),['processing','analyze?reprocess=true','processing']);
});

test('processing status exposes source expiry for the Vault card',async()=>{
 const s=setup([{body:{stage:'completed',needs_review:false,expiry_date:'2000-02-01'}}]);
 const state=await s.service.getProcessingState('owner','doc',new AbortController().signal);
 assert.equal(state.expiryDate,'2000-02-01');
 assert.equal(state.needsReview,false);
});
