-- Apply only to the intended project after staging review. No existing auth trigger is modified.
begin;
create schema sl_private;
revoke all on schema sl_private from public, anon, authenticated;
grant usage on schema sl_private to authenticated;
create extension if not exists pgcrypto with schema extensions;

create table public.sl_memberships (
 user_id uuid primary key references auth.users(id) on delete restrict,
 role text not null check(role in ('member','manager','supreme')),
 class_name text not null check(class_name ~ '^(6|7|8|9|10|11|12)-[1-9][0-9]?$'),
 division text generated always as (case when split_part(class_name,'-',1)::int <= 8 then 'middle' else 'high' end) stored,
 active boolean not null default true,
 updated_at timestamptz not null default now()
);
create unique index sl_one_supreme on public.sl_memberships ((role)) where role='supreme';
create table public.sl_applications (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete restrict,
 applicant_name text not null, class_name text not null,
 division text not null check(division in ('middle','high')),
 activity_name text not null check(length(btrim(activity_name)) between 1 and 150),
 description text not null check(length(btrim(description)) between 1 and 5000),
 activity_date date not null,
 academic_year int generated always as (extract(year from activity_date)::int - case when extract(month from activity_date)<9 then 1 else 0 end) stored,
 requested_hours numeric(6,2) not null check(requested_hours>0 and requested_hours<=1000),
 approved_hours numeric(6,2) check(approved_hours>0 and approved_hours<=1000),
 proof_paths text[] not null check(cardinality(proof_paths) between 1 and 5),
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 reason text check(length(reason)<=2000),
 reviewer_id uuid references auth.users(id) on delete restrict,
 reviewed_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 version int not null default 1,
 previous_id uuid unique references public.sl_applications(id),
 check((status='approved')=(approved_hours is not null)),
 check((status='pending')=(reviewer_id is null)),
 check((status='pending')=(reviewed_at is null))
);
create index sl_apps_owner on public.sl_applications(user_id,academic_year,created_at desc);
create index sl_apps_review on public.sl_applications(division,academic_year,status,created_at desc);
create table sl_private.passcodes (division text primary key check(division in ('middle','high')), hash text not null, changed_at timestamptz not null default now());
create table sl_private.join_attempts (user_id uuid primary key references auth.users(id) on delete cascade, started_at timestamptz not null, attempts int not null);
create table sl_private.audit (id bigint generated always as identity primary key, actor uuid, action text not null, target uuid, details jsonb not null default '{}', at timestamptz not null default now());
alter table sl_private.passcodes enable row level security;
alter table sl_private.join_attempts enable row level security;
alter table sl_private.audit enable row level security;
alter table public.sl_memberships enable row level security;
alter table public.sl_applications enable row level security;
revoke all on public.sl_memberships,public.sl_applications from public,anon,authenticated;
grant select on public.sl_memberships,public.sl_applications to authenticated;

create function sl_private.can_review(d text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.sl_memberships m where m.user_id=auth.uid() and m.active and (m.role='supreme' or (m.role='manager' and m.division=d)));
$$;
create function sl_private.is_supreme() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.sl_memberships m where m.user_id=auth.uid() and m.active and m.role='supreme');
$$;
create function sl_private.can_submit() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.sl_memberships m where m.user_id=auth.uid() and m.active and m.role in ('member','supreme'));
$$;
create policy sl_members_read on public.sl_memberships for select to authenticated using(user_id=(select auth.uid()) or sl_private.is_supreme());
create policy sl_apps_read on public.sl_applications for select to authenticated using(user_id=(select auth.uid()) or sl_private.can_review(division));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('sl-proofs','sl-proofs',false,5242880,array['image/jpeg','image/png','image/webp','image/gif']);
create policy sl_proof_insert on storage.objects for insert to authenticated
 with check(bucket_id='sl-proofs' and sl_private.can_submit() and (storage.foldername(name))[1]=auth.uid()::text and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|gif)$');
create policy sl_proof_read on storage.objects for select to authenticated
 using(bucket_id='sl-proofs' and ((storage.foldername(name))[1]=auth.uid()::text or exists(select 1 from public.sl_applications a where name=any(a.proof_paths) and sl_private.can_review(a.division))));
-- No client overwrite/delete policy. An administrator can remove orphaned uploads after retention review.

create function sl_private.join_member(p_class text,p_passcode text) returns text language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); d text; h text; n int;
begin
 if u is null or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null) then return 'Verify your email and sign in first.'; end if;
 if p_class is null or p_class !~ '^(6|7|8|9|10|11|12)-[1-9][0-9]?$' then return 'Use grade-class, e.g. 9-1.'; end if;
 if p_passcode is null or octet_length(p_passcode)>72 then return 'Invalid passcode.'; end if;
 if exists(select 1 from public.sl_memberships where user_id=u) then return 'Membership already exists; contact the Supreme Manager.'; end if;
 insert into sl_private.join_attempts(user_id,started_at,attempts) values(u,now(),1)
 on conflict(user_id) do update set attempts=case when sl_private.join_attempts.started_at<now()-interval '15 minutes' then 1 else sl_private.join_attempts.attempts+1 end,
 started_at=case when sl_private.join_attempts.started_at<now()-interval '15 minutes' then now() else sl_private.join_attempts.started_at end returning attempts into n;
 if n>5 then return 'Too many attempts. Try again in 15 minutes.'; end if;
 d:=case when split_part(p_class,'-',1)::int<=8 then 'middle' else 'high' end;
 select hash into h from sl_private.passcodes where division=d;
 if h is null or extensions.crypt(p_passcode,h) is distinct from h then return 'Incorrect division passcode or registration is not enabled.'; end if;
 insert into public.sl_memberships(user_id,role,class_name) values(u,'member',p_class) on conflict do nothing;
 insert into sl_private.audit(actor,action,target,details) values(u,'join',u,jsonb_build_object('class',p_class));
 return 'ok';
end $$;

create function sl_private.set_passcode(p_division text,p_passcode text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not sl_private.is_supreme() then raise exception 'Forbidden'; end if;
 if p_division not in ('middle','high') or p_passcode is null or length(p_passcode)<10 or octet_length(p_passcode)>72 then raise exception 'Use 10–72 bytes for passcode'; end if;
 insert into sl_private.passcodes(division,hash) values(p_division,extensions.crypt(p_passcode,extensions.gen_salt('bf',10)))
 on conflict(division) do update set hash=excluded.hash,changed_at=now();
 insert into sl_private.audit(actor,action,details) values(auth.uid(),'passcode_rotated',jsonb_build_object('division',p_division));
end $$;

create function sl_private.set_member(p_user uuid,p_role text,p_class text,p_active boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if not sl_private.is_supreme() or p_user=auth.uid() or p_role is null or p_role not in ('member','manager') or p_active is null then raise exception 'Forbidden or invalid role'; end if;
 if not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null) then raise exception 'User must verify email first'; end if;
 insert into public.sl_memberships(user_id,role,class_name,active) values(p_user,p_role,p_class,p_active)
 on conflict(user_id) do update set role=excluded.role,class_name=excluded.class_name,active=excluded.active,updated_at=now() where public.sl_memberships.role<>'supreme';
 insert into sl_private.audit(actor,action,target,details) values(auth.uid(),'membership_changed',p_user,jsonb_build_object('role',p_role,'class',p_class,'active',p_active));
end $$;

create function sl_private.directory(p_search text,p_offset int) returns table(user_id uuid,display_name text,email text,role text,class_name text,division text,active boolean) language plpgsql stable security definer set search_path='' as $$
begin
 if not sl_private.is_supreme() then raise exception 'Forbidden'; end if;
 return query select u.id,concat_ws(' ',u.raw_user_meta_data->>'first_name',u.raw_user_meta_data->>'last_name'),u.email::text,m.role,m.class_name,m.division,m.active
 from auth.users u left join public.sl_memberships m on m.user_id=u.id
 where u.email_confirmed_at is not null and (coalesce(p_search,'')='' or concat_ws(' ',u.email,u.raw_user_meta_data->>'first_name',u.raw_user_meta_data->>'last_name',m.class_name) ilike '%'||p_search||'%')
 order by u.email,u.id limit 50 offset greatest(coalesce(p_offset,0),0);
end $$;

create function sl_private.save_application(p_id uuid,p_name text,p_description text,p_date date,p_hours numeric,p_paths text[],p_version int,p_previous uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare m public.sl_memberships%rowtype; a public.sl_applications%rowtype; prior public.sl_applications%rowtype; nm text; path text; prefix text;
begin
 select * into m from public.sl_memberships where user_id=auth.uid() for share;
 if not found or not m.active or m.role not in ('member','supreme') then raise exception 'Submission forbidden'; end if;
 if p_id is null or p_date is null or p_date>current_date or p_paths is null or cardinality(p_paths) not between 1 and 5 or (select count(distinct x) from unnest(p_paths) x)<>cardinality(p_paths) then raise exception 'Invalid date or evidence'; end if;
 select * into a from public.sl_applications where id=p_id for update;
 if found then
  if a.user_id<>auth.uid() or a.status<>'pending' or a.version is distinct from p_version or p_previous is not null then raise exception 'Application cannot be edited or has changed'; end if;
 elsif p_version is not null then raise exception 'Application not found';
 elsif p_previous is not null then
  select * into prior from public.sl_applications where id=p_previous for update;
  if not found or prior.user_id<>auth.uid() or prior.status<>'rejected' then raise exception 'Invalid resubmission'; end if;
 end if;
 prefix:=auth.uid()::text||'/'||p_id::text||'/';
 foreach path in array p_paths loop
  if path is null or (left(path,length(prefix))<>prefix and not coalesce(p_previous is not null and path=any(prior.proof_paths),false) and not coalesce(a.id is not null and path=any(a.proof_paths),false)) then raise exception 'Evidence belongs to another application'; end if;
  if not exists(select 1 from storage.objects o where o.bucket_id='sl-proofs' and o.name=path) then raise exception 'Evidence upload not found'; end if;
 end loop;
 if a.id is not null then
  update public.sl_applications set activity_name=btrim(p_name),description=btrim(p_description),activity_date=p_date,requested_hours=p_hours,proof_paths=p_paths,version=version+1,updated_at=now() where id=p_id;
 else
  select coalesce(nullif(btrim(concat_ws(' ',raw_user_meta_data->>'first_name',raw_user_meta_data->>'last_name')),''),'Member') into nm from auth.users where id=auth.uid();
  insert into public.sl_applications(id,user_id,applicant_name,class_name,division,activity_name,description,activity_date,requested_hours,proof_paths,previous_id)
  values(p_id,auth.uid(),nm,m.class_name,m.division,btrim(p_name),btrim(p_description),p_date,p_hours,p_paths,p_previous);
 end if;
 insert into sl_private.audit(actor,action,target) values(auth.uid(),case when a.id is null then 'submitted' else 'edited' end,p_id);
 return p_id;
end $$;

create function sl_private.review_application(p_id uuid,p_status text,p_hours numeric,p_reason text,p_version int) returns void language plpgsql security definer set search_path='' as $$
declare a public.sl_applications%rowtype; supreme boolean:=sl_private.is_supreme();
begin
 select * into a from public.sl_applications where id=p_id for update;
 if not found or not sl_private.can_review(a.division) or (a.user_id=auth.uid() and not supreme) then raise exception 'Forbidden'; end if;
 if a.version is distinct from p_version then raise exception 'Application changed; refresh before reviewing'; end if;
 if a.status<>'pending' and not supreme then raise exception 'Only Supreme Manager may reverse decisions'; end if;
 if p_status not in ('approved','rejected','pending') or p_status is null or (p_status='pending' and not supreme) then raise exception 'Invalid decision'; end if;
 if exists(select 1 from public.sl_applications where previous_id=p_id) then raise exception 'A replacement application exists; review that application instead'; end if;
 if p_status='approved' and (p_hours is null or p_hours<=0 or p_hours>1000) then raise exception 'Invalid approved hours'; end if;
 update public.sl_applications set status=p_status,approved_hours=case when p_status='approved' then p_hours end,
 reason=case when p_status='rejected' then nullif(btrim(p_reason),'') end,reviewer_id=case when p_status<>'pending' then auth.uid() end,
 reviewed_at=case when p_status<>'pending' then now() end,updated_at=now(),version=version+1 where id=p_id;
 insert into sl_private.audit(actor,action,target,details) values(auth.uid(),'reviewed',p_id,jsonb_build_object('old_status',a.status,'new_status',p_status,'old_hours',a.approved_hours,'hours',p_hours,'reason',p_reason));
end $$;

-- RPC wrappers are invoker functions; privileged functions stay in non-exposed schema.
create function public.sl_join_member(p_class text,p_passcode text) returns text language sql security invoker set search_path='' as $$ select sl_private.join_member(p_class,p_passcode); $$;
revoke all on function public.sl_join_member(text,text) from public,anon,authenticated;
grant execute on function public.sl_join_member(text,text) to authenticated;

create function public.sl_set_passcode(p_division text,p_passcode text) returns void language sql security invoker set search_path='' as $$ select sl_private.set_passcode(p_division,p_passcode); $$;
revoke all on function public.sl_set_passcode(text,text) from public,anon,authenticated;
grant execute on function public.sl_set_passcode(text,text) to authenticated;

create function public.sl_set_member(p_user uuid,p_role text,p_class text,p_active boolean) returns void language sql security invoker set search_path='' as $$ select sl_private.set_member(p_user,p_role,p_class,p_active); $$;
revoke all on function public.sl_set_member(uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.sl_set_member(uuid,text,text,boolean) to authenticated;

create function public.sl_directory(p_search text,p_offset int) returns table(user_id uuid,display_name text,email text,role text,class_name text,division text,active boolean) language sql security invoker set search_path='' as $$ select * from sl_private.directory(p_search,p_offset); $$;
revoke all on function public.sl_directory(text,int) from public,anon,authenticated;
grant execute on function public.sl_directory(text,int) to authenticated;

create function public.sl_save_application(p_id uuid,p_name text,p_description text,p_date date,p_hours numeric,p_paths text[],p_version int,p_previous uuid) returns uuid language sql security invoker set search_path='' as $$ select sl_private.save_application(p_id,p_name,p_description,p_date,p_hours,p_paths,p_version,p_previous); $$;
revoke all on function public.sl_save_application(uuid,text,text,date,numeric,text[],int,uuid) from public,anon,authenticated;
grant execute on function public.sl_save_application(uuid,text,text,date,numeric,text[],int,uuid) to authenticated;

create function public.sl_review_application(p_id uuid,p_status text,p_hours numeric,p_reason text,p_version int) returns void language sql security invoker set search_path='' as $$ select sl_private.review_application(p_id,p_status,p_hours,p_reason,p_version); $$;
revoke all on function public.sl_review_application(uuid,text,numeric,text,int) from public,anon,authenticated;
grant execute on function public.sl_review_application(uuid,text,numeric,text,int) to authenticated;

revoke all on all functions in schema sl_private from public,anon,authenticated;
grant execute on all functions in schema sl_private to authenticated;
commit;
