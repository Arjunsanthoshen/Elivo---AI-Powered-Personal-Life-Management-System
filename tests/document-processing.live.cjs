// Invoked by backend/tests/live_mobile_document_processing.py.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { createClient } = require('@supabase/supabase-js');
const input = JSON.parse(fs.readFileSync(0,'utf8'));
const client = createClient(input.url,input.key,{auth:{persistSession:false,autoRefreshToken:false}});
function load(file,dependencies={}){
  const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  const exports={};new Function('require','exports',code)(name=>dependencies[name],exports);return exports;
}
const dateUtils=load('src/lib/date.ts');
const data=load('src/components/documents/data.ts',{'@/lib/date':dateUtils});
const deps={'@/lib/date':dateUtils,'@/lib/supabase':{supabase:client},'./data':data,'@/lib/api-url':{API_BASE_URL:input.api}};
const vault=load('src/components/documents/service.ts',deps);
const processing=load('src/components/documents/processing.ts',deps);
const profile=load('src/components/profile/service.ts',deps);
const {createRecoveryJournal}=load('src/components/documents/recovery.ts');
const checked=r=>{if(r.error)throw r.error;return r.data;};
async function run(){
  const signed=checked(await client.auth.signInWithPassword({email:input.email,password:input.password}));
  assert.equal(signed.user.id,input.owner);
  for(const fixture of input.fixtures){
    const bytes=Buffer.from(fixture.bytes,'base64');
    const file=await vault.uploadDocument(input.owner,fixture.id,{title:fixture.kind,mimeType:'application/pdf'},bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
    assert.equal(file.processing_status,'uploaded');
    assert.equal(file.document_type,data.PENDING_CATEGORY);
    const stages=[];
    await processing.processDocument(input.owner,file.id,new AbortController().signal,state=>stages.push(state));
    assert.equal(stages.at(-1).stage,fixture.expected,JSON.stringify(stages.at(-1)));
    assert.ok(stages.some(s=>s.stage==='extracting'));
    const classifiedFile=await vault.getDocument(input.owner,file.id);
    assert.equal(classifiedFile.category,fixture.expected_category);
    const fields=await vault.listDocumentFields(input.owner,file.id);
    if(fixture.expected==='completed'){
      assert.ok(stages.some(s=>s.stage==='analyzing'));
      const name=fields.find(f=>f.field_name==='full_name'), city=fields.find(f=>f.field_name==='city');
      assert.ok(name && city);
      assert.ok(fields.every(f=>f.review_status==='pending' && f.page_number===1 && typeof f.confidence_score==='number'));
      await vault.saveDocumentField(input.owner,file.id,name.id,'Synthetic Reviewed Name','verified');
      await vault.saveDocumentField(input.owner,file.id,city.id,city.field_value,'dismissed');
      const suggestions=await profile.loadSuggestions(input.owner);
      assert.ok(suggestions.some(s=>s.id===name.id && s.value==='Synthetic Reviewed Name'));
      assert.ok(!suggestions.some(s=>s.id===city.id));
      await vault.editDocument(input.owner,file.id,file.name,'Uncategorised');
      const reprocessed=[];
      await processing.processDocument(input.owner,file.id,new AbortController().signal,state=>reprocessed.push(state),undefined,true);
      assert.equal(reprocessed.at(-1).stage,'completed');
      assert.ok(!reprocessed.at(-1).error && reprocessed.some(s=>s.stage==='analyzing'));
      assert.equal((await vault.getDocument(input.owner,file.id)).document_type,'Uncategorised');
      const after=await vault.listDocumentFields(input.owner,file.id);
      assert.equal(after.length,fields.length);
      assert.ok(!after.some(f=>f.field_name===data.DOCUMENT_ANALYSIS_VERSION_FIELD));
      assert.equal(after.find(f=>f.id===name.id).normalized_value,'Synthetic Reviewed Name');
      assert.equal(after.find(f=>f.id===city.id).review_status,'dismissed');
      console.log('PASS mobile service upload → text → local rules, pending fields, review, profile suggestions and idempotence');
    }else{
      assert.equal(fields.length,0);
      assert.ok(!stages.some(s=>s.stage==='analyzing'));
      if(fixture.expected==='extraction_failed'){
        const retry=[];
        await processing.processDocument(input.owner,file.id,new AbortController().signal,s=>retry.push(s));
        assert.ok(retry.some(s=>s.stage==='extracting'));assert.equal(retry.at(-1).stage,'extraction_failed');
      }
      console.log('PASS mobile service',fixture.expected);
    }
    const values=new Map();
    const journal=createRecoveryJournal({
      getItem:async key=>values.get(key)??null,setItem:async(key,value)=>{values.set(key,value);},
    },input.owner,(path,id)=>vault.removeUnreferencedObject(input.owner,path,id));
    await journal.registerDeletion(file.storage_path,file.id);
    await vault.deleteDocumentRow(input.owner,file.id,file.storage_path);
    await journal.complete(file.storage_path,file.id);
    assert.equal(await journal.recover(),true);
    assert.equal(await vault.getDocument(input.owner,file.id),null);
    assert.deepEqual(checked(await client.from('document_fields').select('id').eq('document_id',file.id)),[]);
    const storage=client.storage.from('documents');
    assert.equal((await storage.exists(file.storage_path)).data,false);
    assert.equal((await storage.exists(`${input.owner}/.elivo-extraction/${file.id}.json`)).data,false);
    console.log('PASS actual review-field cascade, original file and JSON deletion/recovery');
  }
}
run().catch(error=>{console.error('FAIL mobile pipeline',error.message);process.exitCode=1;});
