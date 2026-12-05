-- Allow active co-managers to submit their own applications.
-- Approval authorization remains unchanged. Apply after sl_cas_projects_upgrade.sql.
begin;

create or replace function sl_private.can_submit() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.sl_memberships m where m.user_id=auth.uid() and m.active and m.role in ('member','comanager','supreme'));
$$;

create or replace function sl_private.save_application(p_id uuid,p_name text,p_description text,p_date date,p_hours numeric,p_paths text[],p_version int,p_previous uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare m public.sl_memberships%rowtype; a public.sl_applications%rowtype; prior public.sl_applications%rowtype; nm text; path text; prefix text;
begin
 select * into m from public.sl_memberships where user_id=auth.uid() for share;
 if not found or not m.active or m.role not in ('member','comanager','supreme') then raise exception 'Submission forbidden'; end if;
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

create or replace function sl_private.save_project_application(p_id uuid,p_name text,p_description text,p_date date,p_hours numeric,p_paths text[],p_version int,p_previous uuid,p_project uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare m public.sl_memberships%rowtype; d text; saved uuid;
begin
 select * into m from public.sl_memberships where user_id=auth.uid() for share;
 if not found or not m.active or m.role not in ('member','comanager','supreme') then raise exception 'Submission forbidden'; end if;
 select division into d from public.sl_applications where id=p_id and user_id=auth.uid();
 d:=coalesce(d,m.division);
 if p_previous is not null and not exists(select 1 from public.sl_applications where id=p_previous and user_id=auth.uid() and division=d) then raise exception 'Resubmissions must remain in the original division'; end if;
 if p_project is not null and not exists(select 1 from public.sl_projects where id=p_project and division=d) then raise exception 'Project does not belong to this division'; end if;
 saved:=sl_private.save_application(p_id,p_name,p_description,p_date,p_hours,p_paths,p_version,p_previous);
 update public.sl_applications set project_id=p_project where id=saved and user_id=auth.uid();
 return saved;
end $$;

create or replace function sl_private.applicant_directory(p_division text,p_year int,p_search text,p_offset int) returns table(user_id uuid,display_name text,class_name text,requested numeric,approved numeric,pending numeric,application_count bigint) language plpgsql stable security definer set search_path='' as $$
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
  where m.active and m.division=p_division and m.role in ('member','comanager','supreme')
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

commit;
