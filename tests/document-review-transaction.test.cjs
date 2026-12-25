const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomUUID, createHash } = require('node:crypto');
const receiptId = doc => {const hex=createHash('sha256').update(`elivo:document_review_receipt:${doc}`).digest('hex').slice(0,32);return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;};
const deadlineId=(doc,key)=>{const hex=createHash('sha256').update(`elivo:deadline:${doc}:${key}`).digest('hex').slice(0,32);return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;};
const receiptValue = () => `${randomUUID()}:${'a'.repeat(64)}`;

const schema = `
      create role authenticated; create role anon; create role service_role;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true),'')::jsonb, '{}'::jsonb) $$;
      grant usage on schema auth, public to authenticated,anon;
      create table public.profiles(user_id uuid primary key,full_name text,date_of_birth date,phone text,address_line text,city text,state text,postal_code text,country text);
      create table public.family_profiles(id uuid primary key,owner_user_id uuid not null,full_name text,date_of_birth date);
      create table public.documents(id uuid primary key,owner_user_id uuid not null,family_profile_id uuid references family_profiles,title text,document_type text,storage_path text,processing_status text);
      create table public.document_fields(id uuid primary key,owner_user_id uuid not null,document_id uuid references documents on delete cascade,field_name text,field_value text,normalized_value text,review_status text,confidence_score numeric,page_number integer);
      create table public.profile_items(id uuid primary key,owner_user_id uuid not null,category text,label text,value text,organization text,is_verified boolean,source_document_id uuid references documents on delete set null,end_date date);
      create table public.reminders(id uuid primary key,owner_user_id uuid not null,family_profile_id uuid references family_profiles,source_document_id uuid references documents on delete set null,title text,due_date date,reminder_at timestamptz,description text,status text,reminder_type text not null,user_confirmed boolean not null default false);
      alter table profiles enable row level security;
      create policy owner_access on profiles for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
      ${['family_profiles','documents','document_fields','profile_items','reminders'].map(table=>`alter table ${table} enable row level security; create policy owner_access on ${table} for all to authenticated using(owner_user_id=auth.uid()) with check(owner_user_id=auth.uid());`).join('\n')}
      grant select,insert,update,delete on all tables in schema public to authenticated;
    `;

const runtime = process.env.ELIVO_PGLITE_PATH;
test('PostgreSQL transaction commits all review decisions, rolls back failures, retains facts after deletion and enforces account/family scope', {skip: !runtime}, async () => {
  const { PGlite } = require(runtime);
  const db = new PGlite();
  const owner = randomUUID(), other = randomUUID(), doc = randomUUID(), family = randomUUID();
  const address = randomUUID(), city = randomUUID(), discarded = randomUUID(), expiry = randomUUID(), renewal = randomUUID(), receipt = receiptId(doc), trustedId = randomUUID();
  try {
    await db.exec(schema);
    await db.exec(fs.readFileSync('backend/sql/document_vault_features.sql','utf8'));
    await db.exec(fs.readFileSync('backend/sql/reminders_deduplication.sql','utf8'));
    await db.exec(fs.readFileSync('backend/sql/save_document_review.sql','utf8'));
    await db.query('insert into profiles(user_id,full_name,city) values ($1,$2,$3),($4,$5,$6)',[owner,'Fictional Person','Pune',other,'Other Owner','Delhi']);
    await db.query('insert into family_profiles values($1,$2,$3,null)',[family,other,'Foreign Family']);
    await db.query('insert into documents(id,owner_user_id,family_profile_id,title,document_type,storage_path,processing_status) values($1,$2,null,$3,$4,$5,$6)',[doc,owner,'scan.pdf','Personal',`${owner}/vault/${doc}.pdf`,'completed']);
    const fields = [
      {id:address,field_name:'permanent_address',field_value:'7 Fictional Road',normalized_value:'7 Fictional Road',review_status:'pending',confidence_score:null,page_number:null},
      {id:city,field_name:'city',field_value:'Mumbai',normalized_value:'Mumbai',review_status:'pending',confidence_score:null,page_number:null},
      {id:discarded,field_name:'phone',field_value:'1234567890',normalized_value:'1234567890',review_status:'pending',confidence_score:null,page_number:null},
      {id:expiry,field_name:'expiry_date',field_value:'2035-02-01',normalized_value:'2035-02-01',review_status:'pending',confidence_score:null,page_number:null},
      {id:renewal,field_name:'renewal_date',field_value:'2034-01-01',normalized_value:'2034-01-01',review_status:'pending',confidence_score:null,page_number:null},
    ];
    for(const f of fields) await db.query('insert into document_fields(id,owner_user_id,document_id,field_name,field_value,normalized_value,review_status) values($1,$2,$3,$4,$5,$6,$7)',[f.id,owner,doc,f.field_name,f.field_value,f.normalized_value,f.review_status]);
    const expected = {document:{title:'scan.pdf',document_type:'Personal',processing_status:'completed',family_profile_id:null,reviewed_deadlines:{},storage_path:`${owner}/vault/${doc}.pdf`},fields:[...fields].sort((a,b)=>a.id.localeCompare(b.id)),profile:(await db.query('select * from profiles where user_id=$1',[owner])).rows[0],items:[],education:[]};
    const reminder={id:deadlineId(doc,'expiry_date:2035-02-01'),key:'expiry_date:2035-02-01',field_id:expiry,title:'Licence expiry',raw_date:'2035-02-01',date:'2035-03-02',action:'accept'};
    const removal={id:deadlineId(doc,'renewal_date:2034-01-01'),key:'renewal_date:2034-01-01',field_id:renewal,title:'Renewal',raw_date:'2034-01-01',date:null,action:'remove'};
    const plan = {reminder_changes:[reminder,removal],expected,profile_patch:{address_line:'8 Fictional Road',city:'Mumbai'},item_changes:[{op:'insert',row:{id:trustedId,owner_user_id:owner,category:'document_information_history',label:'city',value:'Pune',organization:null,is_verified:true,source_document_id:doc}}],field_changes:[{id:address,normalized_value:'8 Fictional Road',review_status:'verified'},{id:city,normalized_value:'Mumbai',review_status:'verified'},{id:discarded,normalized_value:'1234567890',review_status:'dismissed'}],title:'Synthetic identity',category:'Personal',receipt_id:receipt,receipt:receiptValue()};
    const actor = async id => { await db.exec('set role authenticated'); await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]); };
    const call = async (p, documentId=doc) => (await db.query('select public.save_document_review($1,$2::jsonb) as result',[documentId,JSON.stringify(p)])).rows[0].result;
    await actor(other);
    await assert.rejects(call({...plan,item_changes:[]}),/Document unavailable/);
    await actor(owner);
    // A SQL NULL, missing JSON key, explicit JSON null, wrong JSON type or
    // incomplete snapshot must fail before any write or receipt replay.
    const omit=(object,key)=>Object.fromEntries(Object.entries(object).filter(([name])=>name!==key));
    const malformed=[null,[],{},omit(plan,'reminder_changes'),{...plan,reminder_changes:null},
      {...plan,reminder_changes:[null]},{...plan,reminder_changes:[{...reminder,date:null}]},{...plan,reminder_changes:[{...reminder,date:'2000-01-01'}]},{...plan,reminder_changes:[{...reminder,date:'2000-01-01',scheduled_at:'2000-01-01T10:00:00+05:30'}]},
      {...plan,reminder_changes:[{...reminder,action:null}]},{...plan,reminder_changes:[{...reminder,scheduled_at:'2035-03-03T09:30:00+05:30'}]},{...plan,reminder_changes:[{...reminder,scheduled_at:'invalid'}]},{...plan,reminder_changes:[{...reminder,field_id:discarded}]},
      {...plan,reminder_changes:[reminder,reminder]},omit(plan,'expected'),{...plan,expected:null},{...plan,expected:omit(expected,'document')},
      {...plan,expected:{...expected,document:{}}},{...plan,expected:omit(expected,'profile')},
      {...plan,expected:{...expected,profile:{}}},{...plan,expected:{...expected,fields:null}},
      {...plan,expected:{...expected,items:null}},{...plan,expected:{...expected,education:null}},
      {...plan,profile_patch:null},{...plan,profile_patch:{city:null}},{...plan,profile_patch:{city:42}},
      {...plan,profile_patch:{city:'Conflicting unsupported value'}},{...plan,profile_patch:{state:'Unrelated'}},
      {...plan,item_changes:[{op:'insert',row:{...plan.item_changes[0].row,value:'Invented history'}}]},
      {...plan,item_changes:[{op:'insert',row:{...plan.item_changes[0].row,category:'document_information',label:'pan_number',value:'ABCDE0000F'}}]},
      {...plan,profile_patch:{city:'   '}},{...plan,profile_patch:{owner_user_id:other}},
      {...plan,field_changes:null},{...plan,field_changes:[null]},
      {...plan,field_changes:[{...plan.field_changes[0],review_status:null}]},
      {...plan,field_changes:[omit(plan.field_changes[0],'review_status')]},
      {...plan,field_changes:[{...plan.field_changes[0],normalized_value:null}]},
      {...plan,field_changes:[{...plan.field_changes[0],normalized_value:'  '}]},
      {...plan,field_changes:[plan.field_changes[0],plan.field_changes[0]]},
      {...plan,item_changes:null},{...plan,item_changes:[null]},
      {...plan,item_changes:[{...plan.item_changes[0],op:null}]},
      {...plan,item_changes:[{op:'insert',row:{...plan.item_changes[0].row,owner_user_id:null}}]},
      {...plan,item_changes:[{op:'insert',row:{...plan.item_changes[0].row,is_verified:null}}]},
      {...plan,item_changes:[{op:'insert',row:{...plan.item_changes[0].row,label:'document_review_receipt'}}]},
      {...plan,item_changes:[plan.item_changes[0],plan.item_changes[0]]},
      omit(plan,'title'),{...plan,title:'   '},omit(plan,'category'),{...plan,category:42},
      {...plan,category:'All'},{...plan,category:'auto_pending'},{...plan,category:'personal'},
      {...plan,category:'Uncategorized'},{...plan,category:' Uncategorised '},
      {...plan,receipt_id:null},{...plan,receipt_id:randomUUID()},omit(plan,'receipt'),{...plan,receipt:null},{...plan,receipt:'fake'}];
    await assert.rejects(db.query('select public.save_document_review($1,null::jsonb)',[doc]),/Invalid review plan/);
    for(const candidate of malformed) await assert.rejects(call(candidate),/Invalid|changed|Duplicate|has passed/);
    assert.equal((await db.query('select count(*)::int as n from profile_items')).rows[0].n,0);
    assert.equal((await db.query('select count(*)::int as n from reminders')).rows[0].n,0);
    assert.equal((await db.query('select city from profiles where user_id=$1',[owner])).rows[0].city,'Pune');
    // Test every visible category against the exact SQL allowlist in rolled-back transactions.
    for(const category of ['Personal','Finance','Health','Insurance','Education','Other','Uncategorised']){
      await db.exec('begin');
      try { assert.equal((await call({...plan,category})).saved,true);assert.equal((await db.query('select document_type from documents where id=$1',[doc])).rows[0].document_type,category); }
      finally { await db.exec('rollback'); }
    }
    // Explicit JSON null is the legitimate no-change marker for title/category.
    await db.exec('begin');try { assert.equal((await call({...plan,title:null,category:null})).saved,true);assert.equal((await db.query('select title from documents where id=$1',[doc])).rows[0].title,'scan.pdf'); } finally {await db.exec('rollback');}
    // Exact snapshots include extraction confidence/page and trusted values.
    await db.query('update document_fields set confidence_score=0.7 where id=$1',[address]);
    await assert.rejects(call(plan),/Extracted fields changed/);
    await db.query('update document_fields set confidence_score=null where id=$1',[address]);
    await db.query("update documents set reviewed_deadlines='{\"test\":\"remove\"}' where id=$1",[doc]);
    await assert.rejects(call(plan),/Document changed/);
    await db.query("update documents set reviewed_deadlines='{}' where id=$1",[doc]);
    await db.query('update profiles set city=$1 where user_id=$2',['Chennai',owner]);
    await assert.rejects(call(plan),/Profile changed/);
    await db.query('update profiles set city=$1 where user_id=$2',['Pune',owner]);
    const changeId=randomUUID();
    await db.query("insert into profile_items(id,owner_user_id,category,label,value,is_verified) values($1,$2,'document_information','pan_number','ABCDE0000F',true)",[changeId,owner]);
    await assert.rejects(call(plan),/Trusted information changed/);
    await db.query('delete from profile_items where id=$1',[changeId]);
    await db.exec('reset role; set role anon');await assert.rejects(call(plan),/permission denied/);
    await db.exec('reset role; set role service_role');await assert.rejects(call(plan),/permission denied/);
    await db.exec('reset role');await actor(owner);await db.query("select set_config('request.jwt.claim.sub','',false)");await assert.rejects(call(plan),/Authentication required/);
    await actor(owner);
    const bad = {...plan,field_changes:[...plan.field_changes,{id:randomUUID(),normalized_value:'bad',review_status:'verified'}]};
    await assert.rejects(call(bad),/Source field changed/);
    assert.equal((await db.query('select city,address_line from profiles where user_id=$1',[owner])).rows[0].city,'Pune');
    assert.equal((await db.query('select * from profile_items')).rows.length,0);
    assert.ok((await db.query('select review_status from document_fields')).rows.every(r=>r.review_status==='pending'));
    assert.equal((await db.query('select count(*)::int as n from reminders')).rows[0].n,0);
    assert.deepEqual((await db.query('select reviewed_deadlines from documents where id=$1',[doc])).rows[0].reviewed_deadlines,{});
    assert.deepEqual(await call(plan),{saved:true,replayed:false});
    assert.deepEqual(await call(plan),{saved:true,replayed:true});
    await assert.rejects(call({...plan,title:'Forged retry'}),/Review receipt changed/);
    await assert.rejects(call(omit(plan,'field_changes')),/Invalid review plan fields/);
    assert.deepEqual((await db.query('select title,due_date::text,source_document_id,family_profile_id,reminder_type,user_confirmed from reminders')).rows,
      [{title:'Licence expiry',due_date:'2035-03-02',source_document_id:doc,family_profile_id:null,reminder_type:'expiry',user_confirmed:true}]);
    assert.deepEqual((await db.query('select reviewed_deadlines from documents where id=$1',[doc])).rows[0].reviewed_deadlines,
      {'expiry_date:2035-02-01':'accept','renewal_date:2034-01-01':'remove'});
    const marker=(await db.query('select field_name,field_value,normalized_value,confidence_score,page_number from document_fields where id=$1',[receipt])).rows[0];
    assert.equal(marker.field_name,'document_review_receipt');assert.match(marker.field_value,/^[0-9a-f-]{36}:[0-9a-f]{64}:[0-9a-f]{64}$/);
    assert.deepEqual([marker.normalized_value,marker.confidence_score,marker.page_number],[null,null,null]);
    assert.equal((await db.query('select address_line from profiles where user_id=$1',[owner])).rows[0].address_line,'8 Fictional Road');
    assert.equal((await db.query('select review_status from document_fields where id=$1',[discarded])).rows[0].review_status,'dismissed');
    assert.equal((await db.query('select title from documents where id=$1',[doc])).rows[0].title,'Synthetic identity');
    await assert.rejects(call({...plan,receipt:receiptValue()}),/Document changed|Extracted fields changed/);
    // Even a mislinked document is denied when its family member belongs to another account.
    await db.exec('reset role'); await db.query('update documents set family_profile_id=$1 where id=$2',[family,doc]);
    await actor(owner); await assert.rejects(call(plan),/Family profile unavailable/);
    await db.exec('reset role'); await db.query('update documents set family_profile_id=null where id=$1',[doc]);
    await actor(owner); await db.query('delete from documents where id=$1',[doc]);
    assert.equal((await db.query('select * from document_fields')).rows.length,0);
    assert.equal((await db.query('select source_document_id from reminders')).rows[0].source_document_id,null);
    await actor(other);
    assert.equal((await db.query('select count(*)::int as n from reminders')).rows[0].n,0);
    await actor(owner);
    const retained=(await db.query('select value,source_document_id from profile_items where id=$1',[trustedId])).rows[0];
    assert.deepEqual(retained,{value:'Pune',source_document_id:null});
    assert.equal((await db.query('select address_line from profiles where user_id=$1',[owner])).rows[0].address_line,'8 Fictional Road');
    const ownFamily=randomUUID(), familyDoc=randomUUID(), familyField=randomUUID(), familyItem=randomUUID();
    await db.query('insert into family_profiles values($1,$2,$3,null)',[ownFamily,owner,'Fictional Member']);
    await db.query('insert into documents(id,owner_user_id,family_profile_id,title,document_type,storage_path,processing_status) values($1,$2,$3,$4,$5,$6,$7)',[familyDoc,owner,ownFamily,'family.pdf','Personal',`${owner}/vault/${familyDoc}.pdf`,'completed']);
    await db.query('insert into document_fields(id,owner_user_id,document_id,field_name,field_value,normalized_value,review_status) values($1,$2,$3,$4,$5,$6,$7)',[familyField,owner,familyDoc,'current_address','20 Test Road','20 Test Road','pending']);
    const familyPlan={reminder_changes:[],expected:{document:{title:'family.pdf',document_type:'Personal',processing_status:'completed',family_profile_id:ownFamily,reviewed_deadlines:{},storage_path:`${owner}/vault/${familyDoc}.pdf`},fields:[{id:familyField,field_name:'current_address',field_value:'20 Test Road',normalized_value:'20 Test Road',review_status:'pending',confidence_score:null,page_number:null}],profile:{id:ownFamily,owner_user_id:owner,full_name:'Fictional Member',date_of_birth:null},items:[],education:[]},profile_patch:{},item_changes:[{op:'insert',row:{id:familyItem,owner_user_id:owner,category:`document_information:${ownFamily}`,label:'address_line',value:'20 Test Road',is_verified:true,source_document_id:familyDoc,organization:null}}],field_changes:[{id:familyField,normalized_value:'20 Test Road',review_status:'verified'}],title:null,category:null,receipt_id:receiptId(familyDoc),receipt:receiptValue()};
    assert.deepEqual(await call(familyPlan,familyDoc),{saved:true,replayed:false});
    await db.query('delete from documents where id=$1',[familyDoc]);
    assert.equal((await db.query('select value from profile_items where id=$1',[familyItem])).rows[0].value,'20 Test Road');
    assert.equal((await db.query('select address_line from profiles where user_id=$1',[owner])).rows[0].address_line,'8 Fictional Road');
  } finally { await db.close(); }
});

const nativeRuntime = process.env.ELIVO_NATIVE_POSTGRES_PATH;
test('Independent PostgreSQL sessions serialize same-owner saves and replay only an identical committed request', {skip: !nativeRuntime, timeout: 60000}, async () => {
  const {pathToFileURL} = require('node:url');
  const path = require('node:path');
  const net = require('node:net');
  const {default: EmbeddedPostgres} = await import(pathToFileURL(path.join(nativeRuntime,'embedded-postgres/dist/index.js')).href);
  const dir=fs.mkdtempSync('/tmp/elivo-review-concurrent-');
  const port=await new Promise((resolve,reject)=>{const server=net.createServer();server.on('error',reject);server.listen(0,'127.0.0.1',()=>{const p=server.address().port;server.close(()=>resolve(p));});});
  const pg=new EmbeddedPostgres({databaseDir:path.join(dir,'db'),port,user:'postgres',password:randomUUID(),persistent:false,autoRehydrateSymlinks:true,postgresFlags:['-h','127.0.0.1','-k',dir],onLog:()=>{},onError:()=>{}});
  const clients=[];
  const owner=randomUUID();
  async function connect(){const client=pg.getPgClient('postgres','127.0.0.1');await client.connect();clients.push(client);return client;}
  async function setActor(client){await client.query('set role authenticated');await client.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);}
  const invoke=(client,doc,plan)=>client.query('select public.save_document_review($1,$2::jsonb) as result',[doc,JSON.stringify(plan)]);
  async function waitingOnLock(admin, client){
    for(let i=0;i<100;i++){
      const row=(await admin.query('select wait_event_type,wait_event from pg_stat_activity where pid=$1',[client.processID])).rows[0];
      if(row?.wait_event_type==='Lock' && row.wait_event==='advisory') return true;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    return false;
  }
  try{
    await pg.initialise();await pg.start();
    const admin=await connect(), first=await connect(), second=await connect();
    await admin.query(schema);await admin.query(fs.readFileSync('backend/sql/document_vault_features.sql','utf8'));await admin.query(fs.readFileSync('backend/sql/reminders_deduplication.sql','utf8'));await admin.query(fs.readFileSync('backend/sql/save_document_review.sql','utf8'));
    await admin.query('insert into profiles(user_id,full_name,city) values($1,$2,$3)',[owner,'Fictional Person','Pune']);
    await setActor(first);await setActor(second);
    async function makePlan(city){
      const doc=randomUUID(), field=randomUUID();
      const storagePath=`${owner}/vault/${doc}.pdf`;
      await admin.query("insert into documents(id,owner_user_id,family_profile_id,title,document_type,storage_path,processing_status) values($1,$2,null,'scan.pdf','Personal',$3,'completed')",[doc,owner,storagePath]);
      await admin.query("insert into document_fields(id,owner_user_id,document_id,field_name,field_value,normalized_value,review_status) values($1,$2,$3,'city',$4,$4,'pending')",[field,owner,doc,city]);
      const plan={reminder_changes:[],expected:{document:{title:'scan.pdf',document_type:'Personal',processing_status:'completed',family_profile_id:null,reviewed_deadlines:{},storage_path:storagePath},fields:[{id:field,field_name:'city',field_value:city,normalized_value:city,review_status:'pending',confidence_score:null,page_number:null}],profile:(await admin.query('select * from profiles where user_id=$1',[owner])).rows[0],items:[],education:[]},profile_patch:{city},item_changes:[],field_changes:[{id:field,normalized_value:city,review_status:'verified'}],title:null,category:null,receipt_id:receiptId(doc),receipt:receiptValue()};
      return {doc,field,plan};
    }
    // Distinct documents share an owner and trusted city. Both initially read Pune.
    const a=await makePlan('Mumbai'), b=await makePlan('Chennai');
    await first.query('begin');
    assert.deepEqual((await invoke(first,a.doc,a.plan)).rows[0].result,{saved:true,replayed:false});
    const blocked=invoke(second,b.doc,b.plan).then(value=>({value}),error=>({error}));
    assert.equal(await waitingOnLock(admin,second),true,'second session must wait on the owner advisory lock');
    await first.query('commit');
    const conflict=await blocked;assert.equal(conflict.error?.code,'40001');assert.match(conflict.error.message,/Profile changed/);
    assert.equal((await admin.query('select city from profiles where user_id=$1',[owner])).rows[0].city,'Mumbai');
    assert.equal((await admin.query('select review_status from document_fields where id=$1',[b.field])).rows[0].review_status,'pending');
    // Same plan and request ID simultaneously submitted: second waits, then replays.
    const c=await makePlan('Kochi');
    const deadlineField=randomUUID(), deadline='2038-01-01', key='event_date:'+deadline;
    await admin.query("insert into document_fields(id,owner_user_id,document_id,field_name,field_value,normalized_value,review_status) values($1,$2,$3,'event_date',$4,$4,'pending')",[deadlineField,owner,c.doc,deadline]);
    c.plan.expected.fields.push({id:deadlineField,field_name:'event_date',field_value:deadline,normalized_value:deadline,review_status:'pending',confidence_score:null,page_number:null});
    c.plan.expected.fields.sort((a,b)=>a.id.localeCompare(b.id));
    c.plan.reminder_changes=[{id:deadlineId(c.doc,key),key,field_id:deadlineField,title:'Edited Workshop Reminder',raw_date:deadline,date:deadline,scheduled_at:deadline+'T09:30:00+05:30',action:'accept'}];
    await first.query('begin');assert.equal((await invoke(first,c.doc,c.plan)).rows[0].result.replayed,false);
    const replay=invoke(second,c.doc,c.plan).then(value=>({value}),error=>({error}));
    assert.equal(await waitingOnLock(admin,second),true);
    await first.query('commit');
    const replayed=await replay;assert.deepEqual(replayed.value?.rows[0].result,{saved:true,replayed:true});
    assert.equal((await admin.query("select count(*)::int as n from document_fields where document_id=$1 and field_name='document_review_receipt'",[c.doc])).rows[0].n,1);
    await assert.rejects(invoke(second,c.doc,{...c.plan,profile_patch:{city:'Delhi'}}),/Review receipt changed/);
    assert.equal((await admin.query('select count(*)::int as n from reminders where source_document_id=$1',[c.doc])).rows[0].n,1);
    const journey=(await admin.query("select title,reminder_type,user_confirmed,to_char(reminder_at at time zone 'UTC','YYYY-MM-DD HH24:MI') as utc from reminders where source_document_id=$1",[c.doc])).rows[0];
    assert.deepEqual(journey,{title:'Edited Workshop Reminder',reminder_type:'custom',user_confirmed:true,utc:'2038-01-01 04:00'});
    // Manual and document-created reminders share one normalized name/date duplicate check.
    const duplicateCase=await makePlan('Nagpur');
    const duplicateField=randomUUID(), duplicateDate='2039-04-05', duplicateKey='event_date:'+duplicateDate;
    await admin.query("insert into document_fields(id,owner_user_id,document_id,field_name,field_value,normalized_value,review_status) values($1,$2,$3,'event_date',$4,$4,'pending')",[duplicateField,owner,duplicateCase.doc,duplicateDate]);
    duplicateCase.plan.expected.fields.push({id:duplicateField,field_name:'event_date',field_value:duplicateDate,normalized_value:duplicateDate,review_status:'pending',confidence_score:null,page_number:null});
    duplicateCase.plan.expected.fields.sort((a,b)=>a.id.localeCompare(b.id));
    await admin.query("insert into reminders(id,owner_user_id,title,due_date,reminder_type) values($1,$2,'  LICENCE   EXPIRY! ', $3,'expiry')",[randomUUID(),owner,duplicateDate]);
    duplicateCase.plan.reminder_changes=[{id:deadlineId(duplicateCase.doc,duplicateKey),key:duplicateKey,field_id:duplicateField,title:'licence expiry',raw_date:duplicateDate,date:duplicateDate,action:'accept'}];
    await assert.rejects(invoke(first,duplicateCase.doc,duplicateCase.plan),error=>error.code==='23505'&&error.message==='Reminder already exists.');
    assert.equal((await admin.query('select count(*)::int as n from reminders where due_date=$1',[duplicateDate])).rows[0].n,1);
    // Two distinct document fields can propose the same normalized title/date in a single batch.
    const proposals=await makePlan('Indore'), proposalDate='2040-04-05';
    const expiryField=randomUUID(), renewalField=randomUUID();
    await admin.query("insert into document_fields(id,owner_user_id,document_id,field_name,field_value,normalized_value,review_status) values($1,$2,$3,'expiry_date',$4,$4,'pending'),($5,$2,$3,'renewal_date',$4,$4,'pending')",[expiryField,owner,proposals.doc,proposalDate,renewalField]);
    proposals.plan.expected.fields.push(
      {id:expiryField,field_name:'expiry_date',field_value:proposalDate,normalized_value:proposalDate,review_status:'pending',confidence_score:null,page_number:null},
      {id:renewalField,field_name:'renewal_date',field_value:proposalDate,normalized_value:proposalDate,review_status:'pending',confidence_score:null,page_number:null});
    proposals.plan.expected.fields.sort((a,b)=>a.id.localeCompare(b.id));
    proposals.plan.reminder_changes=[
      {id:deadlineId(proposals.doc,'expiry_date:'+proposalDate),key:'expiry_date:'+proposalDate,field_id:expiryField,title:'Vehicle Expiry',raw_date:proposalDate,date:proposalDate,action:'accept'},
      {id:deadlineId(proposals.doc,'renewal_date:'+proposalDate),key:'renewal_date:'+proposalDate,field_id:renewalField,title:'vehicle-expiry!',raw_date:proposalDate,date:proposalDate,action:'accept'}];
    await assert.rejects(invoke(first,proposals.doc,proposals.plan),error=>error.code==='23505'&&error.message==='Reminder already exists.');
    assert.equal((await admin.query('select count(*)::int as n from reminders where source_document_id=$1',[proposals.doc])).rows[0].n,0);
    for (const [title,date] of [['Another expiry',duplicateDate],['Licence expiry','2039-04-06']]) {
      const distinct=await makePlan('Jaipur'), field=randomUUID(), key='event_date:'+date;
      await admin.query("insert into document_fields(id,owner_user_id,document_id,field_name,field_value,normalized_value,review_status) values($1,$2,$3,'event_date',$4,$4,'pending')",[field,owner,distinct.doc,date]);
      distinct.plan.expected.fields.push({id:field,field_name:'event_date',field_value:date,normalized_value:date,review_status:'pending',confidence_score:null,page_number:null});
      distinct.plan.expected.fields.sort((a,b)=>a.id.localeCompare(b.id));
      distinct.plan.reminder_changes=[{id:deadlineId(distinct.doc,key),key,field_id:field,title,raw_date:date,date,action:'accept'}];
      assert.equal((await invoke(first,distinct.doc,distinct.plan)).rows[0].result.saved,true);
    }
    // Even clients using independent document IDs cannot insert two fingerprints
    // within a subject. Different accounts and family profiles may reuse bytes.
    const fingerprint='b'.repeat(64);
    const insertHash=(client,id,actor,family=null)=>client.query("insert into documents(id,owner_user_id,family_profile_id,content_sha256) values($1,$2,$3,$4)",[id,actor,family,fingerprint]);
    await first.query('begin');
    await insertHash(first,randomUUID(),owner);
    const raced=insertHash(second,randomUUID(),owner).then(value=>({value}),error=>({error}));
    await first.query('commit');
    assert.equal((await raced).error?.code,'23505');
    const other=randomUUID(), family=randomUUID();
    await admin.query('insert into family_profiles(id,owner_user_id) values($1,$2)',[family,owner]);
    await insertHash(first,randomUUID(),owner,family);
    await insertHash(admin,randomUUID(),other);
    assert.equal((await admin.query('select count(*)::int as n from documents where content_sha256=$1',[fingerprint])).rows[0].n,3);
  }finally{
    // Roll back an open transaction even when an assertion fails, then close sessions.
    for(const client of clients){try{await client.query('rollback');}catch{}try{await client.end();}catch{}}
    await pg.stop();fs.rmSync(dir,{recursive:true,force:true});
  }
});
