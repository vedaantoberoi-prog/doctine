-- A visit can be requested with no chart access. Existing shares stay explicit and independently revocable.
alter table private.practitioners add column accepting_visits boolean not null default false;
alter table private.consultation_requests
  alter column share_id drop not null,
  add column consent jsonb,
  add column specialty text,
  add column fee integer check (fee between 100 and 10000000),
  add column proposed_time timestamptz,
  add column responded text check (length(responded)<=500);
create index visits_patient on private.consultation_requests(patient_id,created_at desc);
create index visits_doctor on private.consultation_requests(practitioner_id,created_at desc);
create table private.visit_messages (
  seq bigint generated always as identity primary key,
  visit uuid not null references private.consultation_requests on delete cascade,
  by_doctor boolean not null, nonce uuid not null, sent timestamptz not null default now(),
  body text not null check (char_length(trim(body)) between 1 and 2000),
  unique(visit,by_doctor,nonce)
);
create index visit_thread on private.visit_messages(visit,seq);
-- Keep opaque reconciliation identifiers if an account closes. No names, clinical details or card data.
create table private.visit_charges (
  visit uuid primary key, amount integer not null check(amount between 100 and 10000000),
  checkout text unique, intent text unique, state text not null default 'pending'
    check(state in ('pending','paid','refund_due','refunded')),
  updated_at timestamptz not null default now()
);
alter table private.visit_messages enable row level security;
alter table private.visit_messages force row level security;
alter table private.visit_charges enable row level security;
alter table private.visit_charges force row level security;
revoke all on private.visit_messages,private.visit_charges,private.visit_messages_seq_seq from public,anon,authenticated;

create function private.visit_verified(d private.practitioners) returns boolean
language sql stable set search_path=pg_catalog as $$
 select coalesce(d.status='VERIFIED' and d.expires_at>now() and d.specialty_verified
   and d.verification_checks->'checks' @> '{"identity":"verified","registration":"verified","qualification":"verified","specialty":"verified","contact":"verified"}',false)
$$;
create function private.visit_active(c private.consultation_requests) returns boolean
language sql stable set search_path=pg_catalog,private as $$
 select exists(select from private.practitioners d where d.user_id=c.practitioner_id
   and private.visit_verified(d) and c.specialty=any(d.specialties))
   and (c.share_id is null or exists(select from private.record_shares s where s.id=c.share_id
     and s.patient_id=c.patient_id and s.practitioner_id=c.practitioner_id and private.share_active(s)))
$$;
create function private.visit_reset() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
 if not new.listed or new.status<>'VERIFIED' then new.accepting_visits:=false; end if;
 return new;
end $$;
create trigger visits_reset before update on private.practitioners for each row execute function private.visit_reset();
revoke all on function private.visit_reset(),private.visit_verified(private.practitioners),private.visit_active(private.consultation_requests) from public,anon,authenticated;

create or replace function public.consultation_move(p_actor uuid, p_id uuid, p_to text, p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, private, public as $$
declare c private.consultation_requests; s private.record_shares; who text; m text := nullif(p->>'mode', ''); n text := left(nullif(trim(coalesce(p->>'note', '')), ''), 500); at timestamptz;
begin
  select * into c from private.consultation_requests where id = p_id for update;
  if p_actor is null or c.id is null or (p_actor <> c.patient_id and p_actor <> c.practitioner_id) then raise exception 'not found' using errcode = 'P0002'; end if;
  who := case when p_actor = c.practitioner_id then 'doctor' else 'patient' end;
  if not exists (select 1 from private.consultation_allowed_transition where from_status = c.status and to_status = p_to and by_kind = who) then
    raise exception 'that change is not allowed (% → % by %)', c.status, p_to, who using errcode = '22023';
  end if;
  select * into s from private.record_shares where id = c.share_id;
  if who = 'doctor' and p_to <> 'CANCELLED' and (case when c.fee is null then private.share_active(s) else private.visit_active(c) end) is not true then raise exception 'the share has ended or the doctor is not verified' using errcode = '42501'; end if;
  if p_to in ('DECLINED', 'INFO_REQUIRED', 'REFERRED_IN_PERSON') and n is null then raise exception 'give the patient a short reason' using errcode = '22023'; end if;
  if p_to = 'MODE_AGREED' then
    if m is null or m not in ('text', 'audio', 'video') then raise exception 'choose text, audio or video' using errcode = '22023'; end if;
  end if;
  if p_to = 'SCHEDULED' then
    begin at := (p->>'scheduled_for')::timestamptz; exception when others then at := null; end;
    if at is null or at < now() then raise exception 'choose a time in the future' using errcode = '22023'; end if;
  end if;
  update private.consultation_requests set status = p_to, agreed_mode = coalesce(case when p_to = 'MODE_AGREED' then m end, agreed_mode),
    scheduled_for = coalesce(case when p_to = 'SCHEDULED' then at end, scheduled_for), updated_at = now() where id = c.id;
  insert into private.consultation_events (request_id, from_status, to_status, by_kind, actor, note) values (c.id, c.status, p_to, who, p_actor, n);
  return jsonb_build_object('ok', true, 'id', c.id, 'status', p_to);
end $$;

-- This boundary accepts provider facts only from the server. Keep reconciliation working during maintenance.
create function public.visit_settle(v uuid, sid text, amount_paid integer, payment text, refunded boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
declare c private.consultation_requests; b private.visit_charges; st text;
begin
 select * into c from private.consultation_requests where id=v for update;
 select * into b from private.visit_charges where visit=v for update;
 if b.checkout is null or b.checkout is distinct from sid or b.amount is distinct from amount_paid
    or nullif(payment,'') is null or (b.intent is not null and b.intent<>payment)
 then raise exception 'unmatched checkout' using errcode='22023'; end if;
 st:=case when refunded or b.state='refunded' then 'refunded'
   when b.state='refund_due' or c.id is null or c.status not in ('SCHEDULED','COMPLETED')
     or (c.status='SCHEDULED' and (not private.visit_active(c) or
        (b.state='pending' and now()>=c.scheduled_for+interval '30 minutes'))) then 'refund_due'
   else 'paid' end;
 update private.visit_charges set state=st,intent=payment,updated_at=now() where visit=v and state<>st;
 return jsonb_build_object('state',st);
end $$;

create function public.visit_api(actor uuid, op text, p jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private as $$
declare
 c private.consultation_requests; d private.practitioners; s private.record_shares; b private.visit_charges;
 vid uuid:=(p->>'id')::uuid; doc boolean; result jsonb; sid uuid; t timestamptz;
 spec text:=p->>'specialty'; mode text:=p->>'mode'; fee_paise integer:=(p->>'fee')::integer;
begin
 if actor is null or private.maintenance_on() or
    (select count(*) from private.feature_flags where enabled and key in
      ('doctor_onboarding','doctor_directory','record_sharing','consultation_requests'))<>4
 then raise exception 'unavailable' using errcode='42501'; end if;
 if op='list' then
   select * into d from private.practitioners where user_id=actor;
   select jsonb_build_object(
     'canAccept',private.directory_visible(d) and private.visit_verified(d) and cardinality(d.consultation_modes)>0,
     'accepting',coalesce(d.accepting_visits,false),
     'doctors',coalesce((select jsonb_agg((private.directory_card(r)-'consultations') || jsonb_build_object(
       'modes',r.consultation_modes,'sharing',(select jsonb_build_object('id',rs.id,'scopes',rs.scopes,
        'report_text',rs.include_report_text,'ai_summary',rs.include_ai_summary,'until',rs.expires_at)
        from private.record_shares rs where rs.practitioner_id=r.user_id and rs.patient_id=actor
        and private.share_active(rs) order by rs.created_at desc limit 1)) order by r.full_name)
       from private.practitioners r where r.user_id<>actor and private.directory_visible(r) and private.visit_verified(r)
       and r.accepting_visits and cardinality(r.consultation_modes)>0),'[]'::jsonb),
     'visits',coalesce((select jsonb_agg(jsonb_build_object(
       'id',a.id,'doctor',a.practitioner_id=actor,'name',r.full_name,'specialty',a.specialty,'fee',a.fee,
       'status',a.status,'mode',a.proposed_mode,'time',coalesce(a.scheduled_for,a.proposed_time),
       'active',private.visit_active(a),'payment',k.state,'hasCheckout',k.checkout is not null,
       'reason',case when a.patient_id=actor or private.visit_active(a) then a.reason end,
       'reply',case when a.patient_id=actor or private.visit_active(a) then a.responded end,
       'share',case when private.visit_active(a) then a.share_id end,
       'open',a.status='SCHEDULED' and k.state='paid' and private.visit_active(a)
        and now()>=a.scheduled_for and now()<a.scheduled_for+interval '30 minutes',
       'ended',now()>=a.scheduled_for+interval '30 minutes'
     ) order by a.created_at desc) from private.consultation_requests a join private.practitioners r on r.user_id=a.practitioner_id
       left join private.visit_charges k on k.visit=a.id where a.fee is not null
       and (a.patient_id=actor or (a.practitioner_id=actor and private.visit_verified(r) and private.visit_active(a)))),'[]'::jsonb))
   into result;
   return result;
 end if;
 if op='availability' then
   update private.practitioners set accepting_visits=(p->>'enabled')::boolean where user_id=actor
     and (not (p->>'enabled')::boolean or (private.directory_visible(practitioners) and private.visit_verified(practitioners)
       and cardinality(consultation_modes)>0));
   if not found then raise exception 'Verify and list your practice first.' using errcode='42501'; end if;
   return '{"ok":true}';
 end if;
 if op='request' then
   perform pg_advisory_xact_lock(hashtextextended(actor::text,1));
   select * into d from private.practitioners where directory_id=(p->>'doctor')::uuid for share;
   if d.user_id is null or actor=d.user_id or not private.directory_visible(d) or not private.visit_verified(d)
     or not d.accepting_visits or (spec=any(d.specialties)) is not true or (mode=any(d.consultation_modes)) is not true
     or fee_paise is null or (p->>'confirm')::boolean is not true then
     raise exception 'Check the doctor, specialty and mode.' using errcode='22023'; end if;
   if exists(select from private.consultation_requests a where a.patient_id=actor and a.practitioner_id=d.user_id
     and a.status not in ('CANCELLED','COMPLETED','REFERRED_IN_PERSON','DECLINED')
     and (a.scheduled_for is null or a.scheduled_for+interval '30 minutes'>now())) then
     raise exception 'You already have an open request with this doctor.' using errcode='22023'; end if;
   select * into s from private.record_shares rs where rs.patient_id=actor and rs.practitioner_id=d.user_id
     and private.share_active(rs) for share;
   if s.id is distinct from (p->>'share')::uuid then raise exception 'Your sharing settings changed. Refresh first.' using errcode='22023'; end if;
   sid:=s.id;
   if jsonb_array_length(p->'scopes')>0 then
     sid:=(public.share_create(actor,null,jsonb_build_object('doctor',d.directory_id,'scopes',p->'scopes',
       'purpose','consultation','days',p->'days','confirm',true))->>'id')::uuid;
   end if;
   insert into private.consultation_requests(patient_id,practitioner_id,share_id,reason,proposed_mode,specialty,fee,consent)
     values(actor,d.user_id,sid,trim(p->>'reason'),mode,spec,fee_paise,
       jsonb_build_object('version',1,'at',now(),'mode',mode,'amount_paise',fee_paise,'doctor',d.full_name,
        'registration',d.registration_number,'council',d.registration_council,'share',
        (select jsonb_build_object('scopes',rs.scopes,'until',rs.expires_at,'report_text',rs.include_report_text,
            'ai_summary',rs.include_ai_summary) from private.record_shares rs where rs.id=sid))) returning id into vid;
   insert into private.consultation_events(request_id,from_status,to_status,by_kind,actor)
     values(vid,'NONE','REQUESTED','patient',actor);
   return jsonb_build_object('id',vid);
 end if;
 if op='agree' then perform pg_advisory_xact_lock(43715,1); end if;
 select * into c from private.consultation_requests where id=vid and fee is not null
   and actor in(patient_id,practitioner_id) for update;
 if not found then raise exception 'not found' using errcode='P0002'; end if;
 doc:=actor=c.practitioner_id;
 select * into b from private.visit_charges where visit=vid for update;
 if doc and not private.visit_active(c) then raise exception 'Access ended.' using errcode='42501'; end if;
 if op='cancel' then
   perform public.consultation_move(actor,vid,'CANCELLED','{}');
   update private.visit_charges set state='refund_due',updated_at=now() where visit=vid and state='paid';
   return '{"ok":true}';
 end if;
 if op='verify' and not doc and b.checkout is not null then return jsonb_build_object('session',b.checkout); end if;
 if not private.visit_active(c) then raise exception 'Access has ended.' using errcode='42501'; end if;
 if op in ('offer','decline','refer') and doc then
   if c.status='REQUESTED' then perform public.consultation_move(actor,vid,'UNDER_REVIEW','{}'); end if;
   if op='refer' and c.status='SCHEDULED' then raise exception 'An appointment is already confirmed.' using errcode='22023'; end if;
   if op='offer' then
     t:=(p->>'time')::timestamptz;
     if t is null or t<=now() or t>now()+interval '30 days' or
       exists(select from private.record_shares where id=c.share_id and expires_at<t+interval '30 minutes') or
       exists(select from private.practitioners where user_id=actor and expires_at<t+interval '30 minutes')
       then raise exception 'Choose a future slot within 30 days, before sharing or verification expires.' using errcode='22023'; end if;
     perform public.consultation_move(actor,vid,'ACCEPTED','{}');
     update private.consultation_requests set proposed_time=t where id=vid;
   else
     perform public.consultation_move(actor,vid,case when op='refer' then 'REFERRED_IN_PERSON' else 'DECLINED' end,p);
     update private.consultation_requests set responded=p->>'note' where id=vid;
   end if;
 elsif op='agree' and not doc and c.status='ACCEPTED' then
   t:=c.proposed_time;
   if t is null or t<=now() or exists(select from private.consultation_requests a where a.status='SCHEDULED'
     and (a.patient_id in (actor,c.practitioner_id) or a.practitioner_id in (actor,c.practitioner_id))
     and abs(extract(epoch from (a.scheduled_for-t)))<1800)
     then raise exception 'The slot is unavailable. Cancel and request a different time.' using errcode='22023'; end if;
   perform public.consultation_move(actor,vid,'MODE_AGREED',jsonb_build_object('mode',c.proposed_mode));
   -- The doctor's recorded offer authorizes this exact slot only.
   perform public.consultation_move(c.practitioner_id,vid,'SCHEDULED',jsonb_build_object('scheduled_for',t));
 elsif op in ('checkout','bind') and not doc and c.status='SCHEDULED' and now()<c.scheduled_for+interval '30 minutes'
     and coalesce(b.state,'pending')='pending' then
   insert into private.visit_charges(visit,amount) values(vid,c.fee) on conflict do nothing;
   if op='bind' then
     update private.visit_charges set checkout=p->>'session' where visit=vid and (checkout is null or checkout=p->>'session');
     if not found then raise exception 'Checkout changed.' using errcode='22023'; end if;
   end if;
   return jsonb_build_object('fee',c.fee,'session',b.checkout);
 elsif c.status='SCHEDULED' and b.state='paid' and now()>=c.scheduled_for then
   if op='complete' and doc then
     update private.consultation_requests set responded=nullif(trim(p->>'note'),'') where id=vid;
     return public.consultation_move(actor,vid,'COMPLETED','{}');
   end if;
   if now()>=c.scheduled_for+interval '30 minutes' then raise exception 'Visit ended.' using errcode='42501'; end if;
   if op='call' and c.proposed_mode in ('audio','video') then
     return jsonb_build_object('doctor',doc,'mode',c.proposed_mode,'ends',floor(extract(epoch from c.scheduled_for))+1800);
   elsif op='send' then
     insert into private.visit_messages(visit,by_doctor,nonce,body) values(vid,doc,(p->>'nonce')::uuid,trim(p->>'body'))
       on conflict(visit,by_doctor,nonce) do nothing;
   elsif op='thread' then
     return jsonb_build_object('messages',coalesce((select jsonb_agg(jsonb_build_object('seq',m.seq,'mine',m.by_doctor=doc,
       'body',m.body,'sent',m.sent) order by m.seq) from (select * from private.visit_messages
       where visit=vid and seq>coalesce((p->>'after')::bigint,0) order by seq limit 100) m),'[]'::jsonb));
   else raise exception 'Unavailable action.' using errcode='42501'; end if;
 else raise exception 'Unavailable action.' using errcode='42501'; end if;
 return '{"ok":true}';
end $$;
revoke all on function public.visit_api(uuid,text,jsonb),public.visit_settle(uuid,text,integer,text,boolean) from public,anon,authenticated;
grant execute on function public.visit_api(uuid,text,jsonb),public.visit_settle(uuid,text,integer,text,boolean) to service_role;

-- The previous display helper exposed name, age and sex even on a medicines-only share.
create function private.share_label(s private.record_shares) returns jsonb language sql stable set search_path=pg_catalog,private as $$
 select case when 'profile'=any(s.scopes) and private.share_active(s) then private.patient_display(s.patient_id)
   else jsonb_build_object('name','Member '||upper(left(s.id::text,8))) end
$$;
revoke all on function private.share_label(private.record_shares) from public,anon,authenticated;
-- Retain the installed functions' grants and audit logic. Fail migration on an unexpected definition.
do $$
declare fn regprocedure; src text; revised text;
begin
 foreach fn in array array['public.doctor_shares(uuid)'::regprocedure,'public.doctor_share_record(uuid,uuid,text)'::regprocedure,
     'public.doctor_brief_data(uuid,uuid,text)'::regprocedure,'public.clinician_notes_mine(uuid)'::regprocedure] loop
   src:=pg_get_functiondef(fn);
   revised:=replace(replace(replace(src,'private.patient_display(s.patient_id)','private.share_label(s)'),
    'private.patient_display(x.patient_id)','private.share_label(s)'),'private.patient_display(u)','private.share_label(s)');
   if revised=src then raise exception 'Check display projection for %',fn; end if;
   execute revised;
 end loop;
end $$;
