-- Atomic review transaction. Apply once in the Supabase SQL editor after audit.
-- Requires document_vault_features.sql. Invoker permissions and existing RLS apply.
create or replace function public.save_document_review(p_document_id uuid, p_plan jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  doc public.documents%rowtype;
  person public.profiles%rowtype;
  member public.family_profiles%rowtype;
  proposal public.document_fields%rowtype;
  item public.profile_items%rowtype;
  expected jsonb;
  patch jsonb;
  change jsonb;
  item_row jsonb;
  actual jsonb;
  accepted_sources jsonb;
  categories text[];
  receipt_id uuid;
  prior_receipt_id uuid;
  prior_receipt text;
  full_receipt text;
  receipt_count integer;
  deadline_decisions jsonb;
  deadline_key text;
  deadline_id uuid;
  deadline_date date;
  deadline_at timestamptz;
  deadline_type text;
  uuid_pattern constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  vault_categories constant text[] := array['Personal','Finance','Health','Insurance','Education','Other','Uncategorised'];
  personal_columns constant text[] := array['full_name','date_of_birth','phone','address_line','city','state','postal_code','country'];
  family_columns constant text[] := array['full_name','date_of_birth'];
  profile_fields constant text[] := array[
    'full_name','date_of_birth','phone','address_line','city','state','postal_code','country',
    'email','first_name','last_name','gender','blood_group','place_of_birth','permanent_address','current_address',
    'mailing_address','district','taluk','nationality','aadhaar_number','pan_number','driving_licence_number','passport_number',
    'voter_id_number','residence_permit_number','account_number','policy_number','degree','institution','graduation_date',
    'certificate_number','degree_certificate_number','diploma_certificate_number','provisional_certificate_number',
    'transfer_certificate_number','marksheet_number','transcript_number','grade_card_number','birth_certificate_number',
    'bank_certificate_number','customer_id','vehicle_registration_number'];
  plan_keys constant text[] := array['expected','profile_patch','item_changes','field_changes','title','category','receipt_id','receipt','reminder_changes'];
  expected_keys constant text[] := array['document','fields','profile','items','education'];
  doc_keys constant text[] := array['title','document_type','processing_status','family_profile_id','storage_path','reviewed_deadlines'];
  item_keys constant text[] := array['id','owner_user_id','category','label','value','organization','is_verified','source_document_id'];
  field_keys constant text[] := array['id','normalized_value','review_status'];
begin
  if actor is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  -- Missing keys produce SQL NULL, whereas an explicit JSON null is a JSON
  -- value. Validate the complete envelope before locks, replay or writes.
  if p_document_id is null or jsonb_typeof(p_plan) is distinct from 'object' then
    raise exception 'Invalid review plan' using errcode = '22023';
  end if;
  if not (p_plan ?& plan_keys) or (p_plan - plan_keys) <> '{}'::jsonb
    or jsonb_typeof(p_plan->'expected') is distinct from 'object'
    or jsonb_typeof(p_plan->'profile_patch') is distinct from 'object'
    or jsonb_typeof(p_plan->'item_changes') is distinct from 'array'
    or jsonb_typeof(p_plan->'field_changes') is distinct from 'array'
    or jsonb_typeof(p_plan->'reminder_changes') is distinct from 'array'
    or coalesce(jsonb_typeof(p_plan->'title'), '') not in ('string','null')
    or coalesce(jsonb_typeof(p_plan->'category'), '') not in ('string','null')
    or jsonb_typeof(p_plan->'receipt_id') is distinct from 'string'
    or jsonb_typeof(p_plan->'receipt') is distinct from 'string' then
    raise exception 'Invalid review plan fields' using errcode = '22023';
  end if;
  expected := p_plan->'expected';
  patch := p_plan->'profile_patch';
  if not (expected ?& expected_keys) or (expected - expected_keys) <> '{}'::jsonb
    or jsonb_typeof(expected->'document') is distinct from 'object'
    or jsonb_typeof(expected->'fields') is distinct from 'array'
    or coalesce(jsonb_typeof(expected->'profile'), '') not in ('object','null')
    or jsonb_typeof(expected->'items') is distinct from 'array'
    or jsonb_typeof(expected->'education') is distinct from 'array' then
    raise exception 'Invalid review snapshot' using errcode = '22023';
  end if;
  if not ((expected->'document') ?& doc_keys) or ((expected->'document') - doc_keys) <> '{}'::jsonb then
    raise exception 'Invalid document snapshot' using errcode = '22023';
  end if;
  if p_plan->>'title' is not null and (length(p_plan->>'title') > 200 or (p_plan->>'title') ~ '^[[:space:]]*$') then
    raise exception 'Invalid document title' using errcode = '22023';
  end if;
  if p_plan->>'category' is not null and not ((p_plan->>'category') = any(vault_categories)) then
    raise exception 'Invalid category' using errcode = '22023';
  end if;
  if (p_plan->>'receipt_id') !~ uuid_pattern or (p_plan->>'receipt') !~ (left(uuid_pattern, -1) || ':[0-9a-f]{64}$') then
    raise exception 'Invalid review receipt' using errcode = '22023';
  end if;
  receipt_id := left(encode(sha256(convert_to('elivo:document_review_receipt:' || p_document_id::text, 'UTF8')), 'hex'), 32)::uuid;
  if (p_plan->>'receipt_id')::uuid is distinct from receipt_id then
    raise exception 'Invalid review receipt ID' using errcode = '22023';
  end if;
  full_receipt := (p_plan->>'receipt') || ':' || encode(sha256(convert_to(p_plan::text, 'UTF8')), 'hex');

  -- Validate the shape of every requested write, even on an idempotent retry.
  if jsonb_array_length(p_plan->'reminder_changes') > 1000 or jsonb_array_length(p_plan->'field_changes') > 10000 or jsonb_array_length(p_plan->'item_changes') > 20000 then
    raise exception 'Too many review changes' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_each(patch) p where jsonb_typeof(p.value) is distinct from 'string'
      or (p.value #>> '{}') ~ '^[[:space:]]*$' or length(p.value #>> '{}') > 2000) then
    raise exception 'Invalid profile patch value' using errcode = '22023';
  end if;
  if patch ? 'date_of_birth' then
    if (patch->>'date_of_birth') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Invalid birth date' using errcode = '22023'; end if;
    if (patch->>'date_of_birth')::date < date '1900-01-01' or (patch->>'date_of_birth')::date > current_date then
      raise exception 'Invalid birth date' using errcode = '22023';
    end if;
  end if;
  for change in select value from jsonb_array_elements(p_plan->'field_changes') loop
    if jsonb_typeof(change) is distinct from 'object' then raise exception 'Invalid source field change' using errcode = '22023'; end if;
    if not (change ?& field_keys) or (change - field_keys) <> '{}'::jsonb
      or jsonb_typeof(change->'id') is distinct from 'string' or (change->>'id') !~ uuid_pattern
      or coalesce(jsonb_typeof(change->'normalized_value'), '') not in ('string','null')
      or jsonb_typeof(change->'review_status') is distinct from 'string'
      or (change->>'review_status') not in ('verified','dismissed')
      or ((change->>'review_status') = 'verified' and ((change->>'normalized_value') is null
          or (change->>'normalized_value') ~ '^[[:space:]]*$' or length(change->>'normalized_value') > 2000)) then
      raise exception 'Invalid source field change' using errcode = '22023';
    end if;
  end loop;
  if exists (select 1 from jsonb_array_elements(p_plan->'field_changes') f group by f->>'id' having count(*) > 1) then
    raise exception 'Duplicate source field change' using errcode = '22023';
  end if;
  for change in select value from jsonb_array_elements(p_plan->'item_changes') loop
    if jsonb_typeof(change) is distinct from 'object' then raise exception 'Invalid trusted item change' using errcode = '22023'; end if;
    if not (change ?& array['op','row']) or (change - array['op','row']) <> '{}'::jsonb
      or jsonb_typeof(change->'op') is distinct from 'string' or (change->>'op') not in ('insert','update')
      or jsonb_typeof(change->'row') is distinct from 'object' then
      raise exception 'Invalid trusted item change' using errcode = '22023';
    end if;
    item_row := change->'row';
    if not (item_row ?& item_keys) or (item_row - item_keys) <> '{}'::jsonb
      or jsonb_typeof(item_row->'id') is distinct from 'string' or (item_row->>'id') !~ uuid_pattern
      or jsonb_typeof(item_row->'owner_user_id') is distinct from 'string' or (item_row->>'owner_user_id') is distinct from actor::text
      or jsonb_typeof(item_row->'category') is distinct from 'string'
      or jsonb_typeof(item_row->'label') is distinct from 'string' or not ((item_row->>'label') = any(profile_fields))
      or jsonb_typeof(item_row->'value') is distinct from 'string' or (item_row->>'value') ~ '^[[:space:]]*$'
      or coalesce(jsonb_typeof(item_row->'organization'), '') not in ('string','null')
      or (item_row->'is_verified') is distinct from 'true'::jsonb
      or coalesce(jsonb_typeof(item_row->'source_document_id'), '') not in ('string','null')
      or ((item_row->>'source_document_id') is not null and (item_row->>'source_document_id') !~ uuid_pattern) then
      raise exception 'Invalid trusted item row' using errcode = '22023';
    end if;
  end loop;
  if exists (select 1 from jsonb_array_elements(p_plan->'item_changes') i group by i->'row'->>'id' having count(*) > 1) then
    raise exception 'Duplicate trusted item change' using errcode = '22023';
  end if;

  for change in select value from jsonb_array_elements(p_plan->'reminder_changes') loop
    if jsonb_typeof(change) is distinct from 'object'
      or not (change ?& array['id','key','field_id','title','date','raw_date','action'])
      or (change - array['id','key','field_id','title','date','raw_date','action','scheduled_at']) <> '{}'::jsonb
      or jsonb_typeof(change->'id') is distinct from 'string' or (change->>'id') !~ uuid_pattern
      or jsonb_typeof(change->'field_id') is distinct from 'string' or (change->>'field_id') !~ uuid_pattern
      or jsonb_typeof(change->'key') is distinct from 'string' or length(change->>'key') > 500
      or jsonb_typeof(change->'raw_date') is distinct from 'string'
      or jsonb_typeof(change->'title') is distinct from 'string' or length(change->>'title') > 300 or (change->>'title') ~ '^[[:space:]]*$'
      or jsonb_typeof(change->'action') is distinct from 'string' or change->>'action' not in ('accept','remove')
      or (change->>'action' = 'accept' and (jsonb_typeof(change->'date') is distinct from 'string' or change->>'date' !~ '^\d{4}-\d{2}-\d{2}$'))
      or (change->>'action' = 'remove' and jsonb_typeof(change->'date') is distinct from 'null')
      or (change ? 'scheduled_at' and coalesce(jsonb_typeof(change->'scheduled_at'), '') not in ('string','null'))
      or (change->>'scheduled_at' is not null and (
        change->>'action' <> 'accept'
        or change->>'scheduled_at' !~ '^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:00(?:[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00|Z)$'
        or left(change->>'scheduled_at',10) is distinct from change->>'date')) then
      raise exception 'Invalid reminder change' using errcode = '22023';
    end if;
    if change->>'action' = 'accept' then
      deadline_date := (change->>'date')::date;
      if change->>'scheduled_at' is not null then deadline_at := (change->>'scheduled_at')::timestamptz; end if;
    end if;
  end loop;
  if exists (select 1 from jsonb_array_elements(p_plan->'reminder_changes') r group by r->>'key' having count(*) > 1)
    or exists (select 1 from jsonb_array_elements(p_plan->'reminder_changes') r group by r->>'id' having count(*) > 1) then
    raise exception 'Duplicate reminder change' using errcode = '22023';
  end if;

  -- Serialize review batches for the same owner including different documents.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text, 0));
  select * into doc from public.documents where id = p_document_id and owner_user_id = actor for update;
  if not found then raise exception 'Document unavailable' using errcode = '42501'; end if;
  if doc.family_profile_id is not null then
    select * into member from public.family_profiles where id = doc.family_profile_id and owner_user_id = actor for update;
    if not found then raise exception 'Family profile unavailable' using errcode = '42501'; end if;
    categories := array['document_information:' || doc.family_profile_id::text, 'document_information_history:' || doc.family_profile_id::text];
    if exists (select 1 from jsonb_object_keys(patch) k where not (k = any(family_columns))) then
      raise exception 'Invalid family profile field' using errcode = '22023';
    end if;
  else
    categories := array['document_information', 'document_information_history'];
    if exists (select 1 from jsonb_object_keys(patch) k where not (k = any(personal_columns))) then
      raise exception 'Invalid profile field' using errcode = '22023';
    end if;
  end if;
  perform id from public.document_fields where document_id = doc.id and owner_user_id = actor and field_name = 'document_review_receipt' for update;
  select count(*) into receipt_count from public.document_fields
    where document_id = doc.id and owner_user_id = actor and field_name = 'document_review_receipt';
  if receipt_count > 1 then raise exception 'Duplicate review receipt' using errcode = '40001'; end if;
  if receipt_count = 1 then
    select id,field_value into prior_receipt_id,prior_receipt from public.document_fields
      where document_id = doc.id and owner_user_id = actor and field_name = 'document_review_receipt';
    if prior_receipt_id is distinct from receipt_id or prior_receipt is null
      or prior_receipt !~ (left(uuid_pattern, -1) || ':[0-9a-f]{64}:[0-9a-f]{64}$') then
      raise exception 'Review receipt changed' using errcode = '40001';
    end if;
    if prior_receipt = full_receipt then return jsonb_build_object('saved', true, 'replayed', true); end if;
    if split_part(prior_receipt, ':', 1) = split_part(p_plan->>'receipt', ':', 1) then
      raise exception 'Review receipt changed' using errcode = '40001';
    end if;
  end if;
  -- Compare exact projections. Containment permits an empty/subset snapshot.
  actual := jsonb_build_object('title',doc.title,'document_type',doc.document_type,'processing_status',doc.processing_status,
    'family_profile_id',doc.family_profile_id,'storage_path',doc.storage_path,'reviewed_deadlines',doc.reviewed_deadlines);
  if doc.processing_status is distinct from 'completed' or actual is distinct from (expected->'document') then
    raise exception 'Document changed' using errcode = '40001';
  end if;
  perform id from public.document_fields where document_id = doc.id and owner_user_id = actor and field_name <> 'document_review_receipt' for update;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'field_name',field_name,'field_value',field_value,
      'normalized_value',normalized_value,'review_status',review_status,'confidence_score',confidence_score,'page_number',page_number) order by id), '[]'::jsonb)
    into actual from public.document_fields where document_id = doc.id and owner_user_id = actor and field_name <> 'document_review_receipt';
  if actual is distinct from (expected->'fields') then raise exception 'Extracted fields changed' using errcode = '40001'; end if;

  if doc.family_profile_id is null then
    select * into person from public.profiles where user_id = actor for update;
    if found then
      actual := jsonb_build_object('user_id',person.user_id,'full_name',person.full_name,'date_of_birth',person.date_of_birth,
        'phone',person.phone,'address_line',person.address_line,'city',person.city,'state',person.state,'postal_code',person.postal_code,'country',person.country);
    else actual := 'null'::jsonb; end if;
  else
    actual := jsonb_build_object('id',member.id,'owner_user_id',member.owner_user_id,'full_name',member.full_name,'date_of_birth',member.date_of_birth);
  end if;
  if actual is distinct from (expected->'profile') then raise exception 'Profile changed' using errcode = '40001'; end if;
  perform id from public.profile_items where owner_user_id = actor and (category = any(categories) or (doc.family_profile_id is null and category = 'education')) for update;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'category',category,'label',label,'value',value,
    'organization',organization,'is_verified',is_verified,'source_document_id',source_document_id) order by id), '[]'::jsonb)
    into actual from public.profile_items where owner_user_id = actor and is_verified and category = any(categories);
  if actual is distinct from (expected->'items') then raise exception 'Trusted information changed' using errcode = '40001'; end if;
  if doc.family_profile_id is null then
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'value',value,'organization',organization,'end_date',end_date) order by id), '[]'::jsonb)
      into actual from public.profile_items where owner_user_id = actor and category = 'education';
  else actual := '[]'::jsonb; end if;
  if actual is distinct from (expected->'education') then raise exception 'Education changed' using errcode = '40001'; end if;

  -- Every current profile write must be grounded in a source field which is
  -- already verified or becomes verified in this same batch. This also blocks
  -- a structurally valid but unrelated patch submitted directly to the RPC.
  select coalesce(jsonb_agg(jsonb_build_object('field_name', f->>'field_name',
      'value', coalesce(c->>'normalized_value', f->>'normalized_value'))), '[]'::jsonb)
    into accepted_sources from jsonb_array_elements(expected->'fields') f
    left join jsonb_array_elements(p_plan->'field_changes') c on c->>'id' = f->>'id'
    where coalesce(c->>'review_status', f->>'review_status') = 'verified'
      and f->>'field_name' not in ('document_analysis_version','document_review_receipt','document_classification','document_parent_classification','document_subtype');
  if exists (select 1 from jsonb_each_text(patch) p where not exists (
      select 1 from jsonb_array_elements(accepted_sources) s where s->>'value' = p.value
        and (s->>'field_name' = p.key or (p.key = 'address_line' and s->>'field_name' in ('current_address','permanent_address'))))) then
    raise exception 'Invalid profile patch source' using errcode = '22023';
  end if;
  for change in select value from jsonb_array_elements(p_plan->'item_changes') loop
    item_row := change->'row';
    if not ((item_row->>'category') = any(categories)) then raise exception 'Invalid trusted item scope' using errcode = '42501'; end if;
    if item_row->>'category' = categories[1] and not exists (
        select 1 from jsonb_array_elements(accepted_sources) s where s->>'value' = item_row->>'value'
          and (s->>'field_name' = item_row->>'label' or (item_row->>'label' = 'address_line' and s->>'field_name' in ('current_address','permanent_address')))) then
      raise exception 'Invalid trusted item source' using errcode = '22023';
    end if;
    -- Historical facts must describe an accepted source, the previous trusted
    -- snapshot, or the authenticated account email used as a contact fallback.
    if item_row->>'category' = categories[2]
      and ((expected->'profile')->>(item_row->>'label')) is distinct from (item_row->>'value')
      and not exists (select 1 from jsonb_array_elements(expected->'items') i
        where i->>'category' = categories[1] and i->>'label' = item_row->>'label' and i->>'value' = item_row->>'value')
      and not exists (select 1 from jsonb_array_elements(accepted_sources) s where s->>'value' = item_row->>'value'
        and (s->>'field_name' = item_row->>'label' or (item_row->>'label' = 'address_line' and s->>'field_name' in ('current_address','permanent_address'))))
      and not (doc.family_profile_id is null and item_row->>'label' = 'email' and item_row->>'source_document_id' is null
        and (auth.jwt()->>'email') is not distinct from (item_row->>'value')) then
      raise exception 'Invalid historical item source' using errcode = '22023';
    end if;
  end loop;

  deadline_decisions := doc.reviewed_deadlines;
  for change in select value from jsonb_array_elements(p_plan->'reminder_changes') loop
    deadline_key := change->>'key';
    deadline_id := left(encode(sha256(convert_to('elivo:deadline:' || doc.id::text || ':' || deadline_key, 'UTF8')), 'hex'), 32)::uuid;
    if deadline_id is distinct from (change->>'id')::uuid or deadline_decisions ? deadline_key
      or not exists (select 1 from public.document_fields f where f.id=(change->>'field_id')::uuid
        and f.document_id=doc.id and f.owner_user_id=actor and f.review_status <> 'dismissed'
        and f.field_name in ('expiry_date','non_transport_valid_until','transport_valid_until','insurance_valid_until','fitness_valid_until','due_date','deadline','renewal_date','journey_date','appointment_date','joining_date','effective_date','end_date','exam_date','event_date')
        and f.field_value = change->>'raw_date'
        and deadline_key = f.field_name || ':' || f.field_value) then
      raise exception 'Invalid reminder source or changed decision' using errcode = '40001';
    end if;
    if change->>'action' = 'accept' then
      deadline_date := (change->>'date')::date;
      if change->>'scheduled_at' is not null then
        deadline_at := (change->>'scheduled_at')::timestamptz;
        if deadline_at <= clock_timestamp() then raise exception 'Reminder time has passed' using errcode = '22023'; end if;
      else
        if deadline_date < (clock_timestamp() at time zone 'UTC')::date then raise exception 'Reminder date has passed' using errcode = '22023'; end if;
        deadline_at := deadline_date::timestamp at time zone 'UTC';
        -- A future local day can already be today's UTC date. Preserve the
        -- due date without scheduling an instant that has already elapsed.
        if deadline_at <= clock_timestamp() then deadline_at := null; end if;
      end if;
      select case field_name
        when 'journey_date' then 'journey'
        when 'due_date' then 'payment'
        when 'renewal_date' then 'renewal'
        when 'deadline' then 'deadline'
        when 'appointment_date' then 'appointment'
        when 'joining_date' then 'custom'
        when 'effective_date' then 'custom'
        when 'end_date' then 'deadline'
        when 'exam_date' then 'custom'
        when 'event_date' then 'custom'
        else 'expiry' end
        into deadline_type from public.document_fields where id=(change->>'field_id')::uuid and document_id=doc.id and owner_user_id=actor;
      if deadline_type is null then raise exception 'Invalid reminder source' using errcode = '40001'; end if;
      if exists (select 1 from public.reminders r where r.owner_user_id=actor
        and r.family_profile_id is not distinct from doc.family_profile_id
        and r.due_date=deadline_date
        and public.normalize_reminder_title(r.title) = public.normalize_reminder_title(change->>'title')) then
        raise exception 'Reminder already exists.' using errcode = '23505';
      else
        insert into public.reminders(id,owner_user_id,family_profile_id,source_document_id,title,due_date,reminder_at,description,status,reminder_type,user_confirmed)
          values(deadline_id,actor,doc.family_profile_id,doc.id,change->>'title',deadline_date,deadline_at,null,'active',deadline_type,true);
      end if;
    end if;
    deadline_decisions := jsonb_set(deadline_decisions, array[deadline_key], to_jsonb(change->>'action'), true);
  end loop;
  if deadline_decisions is distinct from doc.reviewed_deadlines then
    update public.documents set reviewed_deadlines=deadline_decisions where id=doc.id and owner_user_id=actor;
    if not found then raise exception 'Document changed' using errcode = '40001'; end if;
  end if;

  if patch <> '{}'::jsonb then
    if doc.family_profile_id is null then
      if person.user_id is null then
        insert into public.profiles(user_id) values(actor) on conflict (user_id) do nothing;
        if not found then raise exception 'Profile changed' using errcode = '40001'; end if;
        select * into person from public.profiles where user_id = actor for update;
      end if;
      person := jsonb_populate_record(person, patch);
      update public.profiles set full_name=person.full_name,date_of_birth=person.date_of_birth,phone=person.phone,
        address_line=person.address_line,city=person.city,state=person.state,postal_code=person.postal_code,country=person.country where user_id=actor;
      if not found then raise exception 'Profile update denied' using errcode = '42501'; end if;
    else
      member := jsonb_populate_record(member, patch);
      update public.family_profiles set full_name=member.full_name,date_of_birth=member.date_of_birth where id=doc.family_profile_id and owner_user_id=actor;
      if not found then raise exception 'Family profile update denied' using errcode = '42501'; end if;
    end if;
  end if;
  for change in select value from jsonb_array_elements(p_plan->'item_changes') loop
    item := jsonb_populate_record(null::public.profile_items, change->'row');
    if not (item.category = any(categories)) then raise exception 'Invalid trusted item scope' using errcode = '42501'; end if;
    if item.category = categories[1] and (item.source_document_id is distinct from doc.id or length(item.value) > 2000) then
      raise exception 'Invalid current trusted item' using errcode = '22023';
    end if;
    if item.source_document_id is not null and not exists(select 1 from public.documents d where d.id=item.source_document_id
        and d.owner_user_id=actor and d.family_profile_id is not distinct from doc.family_profile_id) then
      raise exception 'Invalid source' using errcode = '42501';
    end if;
    if change->>'op' = 'insert' then
      insert into public.profile_items(id,owner_user_id,category,label,value,organization,is_verified,source_document_id)
        values(item.id,actor,item.category,item.label,item.value,item.organization,true,item.source_document_id);
    else
      if item.category is distinct from categories[1] then raise exception 'Historical item is immutable' using errcode = '22023'; end if;
      update public.profile_items set value=item.value,source_document_id=item.source_document_id
        where id=item.id and owner_user_id=actor and category=item.category and label=item.label and is_verified
        and organization is not distinct from item.organization;
      if not found then raise exception 'Trusted item changed' using errcode = '40001'; end if;
    end if;
  end loop;
  for change in select value from jsonb_array_elements(p_plan->'field_changes') loop
    proposal := jsonb_populate_record(null::public.document_fields, change);
    update public.document_fields set normalized_value=proposal.normalized_value,review_status=proposal.review_status
      where id=proposal.id and owner_user_id=actor and document_id=doc.id
      and field_name not in ('document_analysis_version','document_review_receipt','document_classification','document_parent_classification','document_subtype')
      and (proposal.review_status = 'verified' or normalized_value is not distinct from proposal.normalized_value);
    if not found then raise exception 'Source field changed' using errcode = '40001'; end if;
  end loop;
  if p_plan->>'title' is not null or p_plan->>'category' is not null then
    update public.documents set title=coalesce(p_plan->>'title',title),document_type=coalesce(p_plan->>'category',document_type)
      where id=doc.id and owner_user_id=actor;
    if not found then raise exception 'Document changed' using errcode = '40001'; end if;
  end if;
  -- One deterministic receipt per document, with its SQL plan digest. No
  -- normalized value, page or confidence is ever assigned to internal metadata.
  insert into public.document_fields(id,owner_user_id,document_id,field_name,field_value,normalized_value,confidence_score,page_number,review_status)
    values(receipt_id,actor,doc.id,'document_review_receipt',full_receipt,null,null,null,'pending')
    on conflict (id) do update set field_value=excluded.field_value,normalized_value=null,confidence_score=null,page_number=null,review_status='pending'
    where document_fields.owner_user_id=actor and document_fields.document_id=doc.id and document_fields.field_name='document_review_receipt';
  if not found then raise exception 'Review receipt changed' using errcode = '40001'; end if;
  return jsonb_build_object('saved', true, 'replayed', false);
end;
$$;

revoke all on function public.save_document_review(uuid, jsonb) from public, anon, service_role;
grant execute on function public.save_document_review(uuid, jsonb) to authenticated;
notify pgrst, 'reload schema';
