const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const code = ts.transpileModule(fs.readFileSync('src/components/profile/reconciliation.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
function setup(responses, owner='owner'){
  const calls=[];let refreshes=0;const exports={};
  const supabase={auth:{getSession:async()=>({data:{session:{user:{id:owner},access_token:'token'}}}),refreshSession:async()=>{refreshes++;return {data:{session:{user:{id:owner},access_token:'new'}}};}}};
  const fetch=async(url,request)=>{calls.push({url,request});const result=responses.shift();if(result instanceof Error)throw result;return {ok:result.status<400,status:result.status,json:async()=>result.body};};
  new Function('require','exports','fetch',code)(name=>name==='@/lib/api-url'?{API_BASE_URL:'http://local:8000'}:{supabase},exports,fetch);
  return {service:exports,calls,refreshes:()=>refreshes};
}
test('one authenticated batch includes all review decisions and retains a stable request ID',async()=>{
  const {service,calls}=setup([{status:200,body:{saved:true,replayed:false}}]);
  const body={snapshot:'a'.repeat(64),request_id:'request',changes:[{field_id:'one',action:'accept',value:'10 Fictional Road'},{field_id:'two',action:'remove'}],title:'Synthetic'};
  assert.equal((await service.saveDocumentReview('owner','doc',body)).saved,true);
  assert.equal(calls.length,1);assert.equal(calls[0].url,'http://local:8000/api/reconciliation/documents/doc/save');
  assert.equal(calls[0].request.method,'POST');assert.equal(calls[0].request.headers.Authorization,'Bearer token');assert.deepEqual(JSON.parse(calls[0].request.body),body);
});
test('connectivity and missing-route errors are actionable; invalid batches retain field error details',async()=>{
  const network=setup([new Error('offline')]);await assert.rejects(network.service.loadDocumentReconciliation('owner','doc'),e=>e.status===0&&/API URL/.test(e.message));
  const stale=setup([{status:404,body:{detail:'Not Found'}}]);await assert.rejects(stale.service.loadDocumentReconciliation('owner','doc'),e=>e.status===404&&/Restart/.test(e.message));
  const invalid=setup([{status:422,body:{detail:{message:'Review fields',fields:{one:'Conflict'}}}}]);await assert.rejects(invalid.service.saveDocumentReview('owner','doc',{}),e=>e.status===422&&e.fields.one==='Conflict');
  const missing=setup([{status:503,body:{detail:'Atomic review saving is unavailable. Install the Supabase review transaction function.'}}]);await assert.rejects(missing.service.saveDocumentReview('owner','doc',{}),/transaction function/);
  const duplicate=setup([{status:409,body:{detail:'Reminder already exists.'}}]);await assert.rejects(duplicate.service.saveDocumentReview('owner','doc',{}),e=>e.status===409&&e.message==='Reminder already exists.');
  const conflict=setup([{status:409,body:{detail:'The document or trusted values changed. Reload and review again.'}}]);await assert.rejects(conflict.service.saveDocumentReview('owner','doc',{}),e=>e.status===409&&/Reload the review/.test(e.message));
});
test('refuses a different authenticated owner and retries expired token once',async()=>{
  const other=setup([],'other');await assert.rejects(other.service.loadDocumentReconciliation('owner','doc'),e=>e.status===401);assert.equal(other.calls.length,0);
  const expired=setup([{status:401,body:{}},{status:200,body:{fields:[],suggestions:[]}}]);await expired.service.loadDocumentReconciliation('owner','doc');assert.equal(expired.refreshes(),1);assert.equal(expired.calls[1].request.headers.Authorization,'Bearer new');
});
