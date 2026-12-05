-- Upgrade an existing SL Hours installation. Review/stage before production.
begin;
alter table public.sl_memberships drop constraint sl_memberships_role_check;
alter table public.sl_memberships add constraint sl_memberships_role_check check(role in ('member','manager','comanager','supreme'));

create table public.sl_projects (
 id uuid primary key default gen_random_uuid(),
 division text not null check(division in ('middle','high')),
 name text not null check(length(btrim(name)) between 1 and 100 and lower(btrim(name))<>'others'),
 created_at timestamptz not null default now(),
 unique(id,division)
);
create unique index sl_project_name_per_division on public.sl_projects(division,lower(btrim(name)));
alter table public.sl_applications add column project_id uuid;
alter table public.sl_applications add constraint sl_application_project_division_fk foreign key(project_id,division) references public.sl_projects(id,division) on delete restrict;
create index sl_application_project_filter on public.sl_applications(division,academic_year,project_id,created_at desc);

create function sl_private.can_view_division(d text) returns boolean language sql stable security definer set search_path='' as $$
 select d in ('middle','high') and exists(select 1 from public.sl_memberships m where m.user_id=auth.uid() and m.active and (m.role='supreme' or (m.role in ('manager','comanager') and m.division=d)));
$$;
-- Approval helper can_review remains UNCHANGED. Co-managers never inherit it.
alter policy sl_apps_read on public.sl_applications using(user_id=(select auth.uid()) or sl_private.can_view_division(division));
alter policy sl_proof_read on storage.objects using(bucket_id='sl-proofs' and ((storage.foldername(name))[1]=auth.uid()::text or exists(select 1 from public.sl_applications a where name=any(a.proof_paths) and sl_private.can_view_division(a.division))));
alter table public.sl_projects enable row level security;
revoke all on public.sl_projects from public,anon,authenticated;
grant select on public.sl_projects to authenticated;
create policy sl_projects_read on public.sl_projects for select to authenticated using(
 sl_private.can_view_division(division)
 or exists(select 1 from public.sl_memberships m where m.user_id=(select auth.uid()) and m.active and m.division=sl_projects.division)
 or exists(select 1 from public.sl_applications a where a.user_id=(select auth.uid()) and a.project_id=sl_projects.id)
);

create function sl_private.create_project(p_division text,p_name text) returns uuid language plpgsql security definer set search_path='' as $$
declare new_id uuid;
begin
 if not coalesce(sl_private.can_view_division(p_division),false) then raise exception 'Forbidden'; end if;
 if p_name is null or length(btrim(p_name)) not between 1 and 100 or lower(btrim(p_name))='others' then raise exception 'Choose a valid project name; Others is reserved'; end if;
 insert into public.sl_projects(division,name) values(p_division,btrim(p_name)) returning id into new_id;
 insert into sl_private.audit(actor,action,target,details) values(auth.uid(),'project_created',new_id,jsonb_build_object('division',p_division,'name',btrim(p_name)));
 return new_id;
end $$;
create or replace function sl_private.set_member(p_user uuid,p_role text,p_class text,p_active boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if not sl_private.is_supreme() or p_user=auth.uid() or p_role is null or p_role not in ('member','manager','comanager') or p_active is null then raise exception 'Forbidden or invalid role'; end if;
 if not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null) then raise exception 'User must verify email first'; end if;
 insert into public.sl_memberships(user_id,role,class_name,active) values(p_user,p_role,p_class,p_active)
 on conflict(user_id) do update set role=excluded.role,class_name=excluded.class_name,active=excluded.active,updated_at=now() where public.sl_memberships.role<>'supreme';
 insert into sl_private.audit(actor,action,target,details) values(auth.uid(),'membership_changed',p_user,jsonb_build_object('role',p_role,'class',p_class,'active',p_active));
end $$;

-- Preserve old RPC for deployed clients during rollout. Old submissions default to Others.
-- New RPC validates project division inside the same transaction as the original save.
create function sl_private.save_project_application(p_id uuid,p_name text,p_description text,p_date date,p_hours numeric,p_paths text[],p_version int,p_previous uuid,p_project uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare m public.sl_memberships%rowtype; d text; saved uuid;
begin
 select * into m from public.sl_memberships where user_id=auth.uid() for share;
 if not found or not m.active or m.role not in ('member','supreme') then raise exception 'Submission forbidden'; end if;
 select division into d from public.sl_applications where id=p_id and user_id=auth.uid();
 d:=coalesce(d,m.division);
 if p_previous is not null and not exists(select 1 from public.sl_applications where id=p_previous and user_id=auth.uid() and division=d) then raise exception 'Resubmissions must remain in the original division'; end if;
 if p_project is not null and not exists(select 1 from public.sl_projects where id=p_project and division=d) then raise exception 'Project does not belong to this division'; end if;
 saved:=sl_private.save_application(p_id,p_name,p_description,p_date,p_hours,p_paths,p_version,p_previous);
 update public.sl_applications set project_id=p_project where id=saved and user_id=auth.uid();
 return saved;
end $$;

-- Read-only applicant directory: no email or unrelated account details.
-- Includes current active members in that division, plus historical applicants for selected year.
create function sl_private.applicant_directory(p_division text,p_year int,p_search text,p_offset int) returns table(user_id uuid,display_name text,class_name text,requested numeric,approved numeric,pending numeric,application_count bigint) language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(sl_private.can_view_division(p_division),false) then raise exception 'Forbidden'; end if;
 return query
 with scoped as (
  select a.* from public.sl_applications a where a.division=p_division and a.academic_year=p_year
 ), recent as (
  select distinct on (a.user_id) a.user_id,a.applicant_name,a.class_name from scoped a order by a.user_id,a.created_at desc,a.id desc
 ), current_members as (
  select m.user_id,coalesce(nullif(btrim(concat_ws(' ',u.raw_user_meta_data->>'first_name',u.raw_user_meta_data->>'last_name')),''),'Member') as display_name,m.class_name
  from public.sl_memberships m join auth.users u on u.id=m.user_id
  where m.active and m.division=p_division and m.role in ('member','supreme')
 ), people as (
  select c.user_id,c.display_name,c.class_name from current_members c
  union all select r.user_id,r.applicant_name,r.class_name from recent r where not exists(select 1 from current_members c where c.user_id=r.user_id)
 ), totals as (
  select a.user_id,sum(a.requested_hours) as requested,sum(a.approved_hours) filter(where a.status='approved') as approved,
   sum(a.requested_hours) filter(where a.status='pending') as pending,count(*) as application_count from scoped a group by a.user_id
 )
 select p.user_id,p.display_name,p.class_name,coalesce(t.requested,0),coalesce(t.approved,0),coalesce(t.pending,0),coalesce(t.application_count,0)
 from people p left join totals t on t.user_id=p.user_id
 where coalesce(p_search,'')='' or concat_ws(' ',p.display_name,p.class_name) ilike '%'||p_search||'%'
 order by p.display_name,p.user_id limit 50 offset greatest(coalesce(p_offset,0),0);
end $$;

create function public.sl_create_project(p_division text,p_name text) returns uuid language sql security invoker set search_path='' as $$ select sl_private.create_project(p_division,p_name); $$;
create function public.sl_save_project_application(p_id uuid,p_name text,p_description text,p_date date,p_hours numeric,p_paths text[],p_version int,p_previous uuid,p_project uuid) returns uuid language sql security invoker set search_path='' as $$ select sl_private.save_project_application(p_id,p_name,p_description,p_date,p_hours,p_paths,p_version,p_previous,p_project); $$;
create function public.sl_applicant_directory(p_division text,p_year int,p_search text,p_offset int) returns table(user_id uuid,display_name text,class_name text,requested numeric,approved numeric,pending numeric,application_count bigint) language sql security invoker set search_path='' as $$ select * from sl_private.applicant_directory(p_division,p_year,p_search,p_offset); $$;
revoke all on function public.sl_create_project(text,text), public.sl_save_project_application(uuid,text,text,date,numeric,text[],int,uuid,uuid), public.sl_applicant_directory(text,int,text,int) from public,anon,authenticated;
grant execute on function public.sl_create_project(text,text), public.sl_save_project_application(uuid,text,text,date,numeric,text[],int,uuid,uuid), public.sl_applicant_directory(text,int,text,int) to authenticated;
revoke all on function sl_private.can_view_division(text),sl_private.create_project(text,text),sl_private.save_project_application(uuid,text,text,date,numeric,text[],int,uuid,uuid),sl_private.applicant_directory(text,int,text,int) from public,anon,authenticated;
grant execute on function sl_private.can_view_division(text),sl_private.create_project(text,text),sl_private.save_project_application(uuid,text,text,date,numeric,text[],int,uuid,uuid),sl_private.applicant_directory(text,int,text,int) to authenticated;
commit;
