const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const ts = require('typescript');
const { createHash, randomUUID } = require('node:crypto');

function service({ found, uploads }) {
  const code=ts.transpileModule(fs.readFileSync('src/components/documents/unique-upload.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  const exports={};
  class DuplicateDocumentError extends Error { constructor(file){super('duplicate');this.file=file;} }
  const deps={
    'expo-crypto':{CryptoDigestAlgorithm:{SHA256:'SHA-256'},digest:async(_,bytes)=>createHash('sha256').update(Buffer.from(bytes)).digest(),randomUUID},
    '@/lib/api-url':{API_BASE_URL:'http://example.test'},
    '@/lib/supabase':{supabase:{auth:{getSession:async()=>({data:{session:{user:{id:'owner'},access_token:'token'}}})}}},
    './data':{validateDocumentBytes:()=>undefined},
    './service':{DuplicateDocumentError,getDocument:async()=>found,uploadHashedDocument:async(...args)=>{uploads.push(args);if(args[5])throw new DuplicateDocumentError(args[5]);return {id:args[1]};}},
  };
  const requests=[];
  new Function('require','exports','fetch',code)(name=>deps[name],exports,async(url,opts)=>{requests.push([url,opts]);return {ok:true,json:async()=>({document_id:found?.id??null})};});
  return {...exports,requests,DuplicateDocumentError};
}

test('identical selected bytes are hashed before storage, scoped by subject, and duplicate returns existing document',async()=>{
  const uploads=[],bytes=Uint8Array.from([1,2,3]).buffer;
  const draft={title:'test.pdf',mimeType:'application/pdf'};
  const existing=service({found:{id:'existing',family_profile_id:null},uploads});
  await assert.rejects(existing.uploadUniqueDocument('owner',draft,bytes),existing.DuplicateDocumentError);
  assert.equal(uploads.length,1);assert.equal(uploads[0][5].id,'existing');uploads.length=0;
  assert.equal(JSON.parse(existing.requests[0][1].body).sha256,createHash('sha256').update(Buffer.from(bytes)).digest('hex'));
  const clean=service({uploads});
  await Promise.all([clean.uploadUniqueDocument('owner',draft,bytes),clean.uploadUniqueDocument('owner',draft,bytes)]);
  assert.notEqual(uploads[0][1],uploads[1][1]);
  assert.equal(uploads[0][4],uploads[1][4]);
  await clean.uploadUniqueDocument('owner',{...draft,familyProfileId:'family'},bytes);
  assert.notEqual(uploads[0][1],uploads[2][1]);
  assert.equal(JSON.parse(clean.requests[2][1].body).family_profile_id,'family');
  await assert.rejects(clean.uploadUniqueDocument('other',draft,bytes),/Sign in/);
});
