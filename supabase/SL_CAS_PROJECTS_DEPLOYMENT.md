# SL/CAS project and co-manager upgrade

This upgrade requires the previous `supabase/sl_hours.sql` installation. Back up and test in staging before applying `supabase/sl_cas_projects_upgrade.sql` to the production project's SQL editor. Do not rerun the original installation. Existing applications keep all data and receive a null project_id, shown as Others.

## Roles and scope
- Members choose a project from their application division, or Others (no explanation).
- Managers and co-managers can create named projects and view applications and applicant records within their division, including Others. Only managers and the supreme manager can make review decisions; the original approval RPC and its authorization helper are unchanged.
- Only the supreme manager assigns roles, manages passcodes, and accesses both divisions. Co-managers cannot submit, approve/reject, assign roles, change passcodes, or change/delete project names.
- The applicant directory exposes name/class and totals, not emails. It includes current members plus historical applicants in the selected division/year. Applied hours sum every application including rejected originals and resubmissions; approved hours count approved records only. Pending hours are separately shown.
- Project names are unique case-insensitively within each division; Others is reserved. Existing project names are not editable/deletable in this release.
- The old save RPC remains available for compatibility before frontend rollout. Newly created records through that old RPC appear as Others.

## Verify before deploying
Run the upgrade on staging, then test as distinct regular user, MS member, HS member, MS manager, HS manager, MS co-manager, HS co-manager, supreme. Verify project creation by the authorized roles only; try cross-division project IDs, direct writes to projects, direct approval RPC as co-manager, self-submission as co-manager, and direct API queries for opposite-division apps and proof images. Check project filters, Others, project selection/edit/resubmission, year-filtered applicant totals, approval updates, role assignment, existing application data, profile and signup. Ensure existing storage policies don't grant wider access. Review security advisors. Do not expose sl_private through the Data API. The source was reviewed and JS syntax checked; database integration tests remain pending due to inaccessible production project.

Read-only installation check:
```sql
select
 to_regclass('public.sl_projects') is not null as projects_created,
 exists(select 1 from information_schema.columns where table_schema='public' and table_name='sl_applications' and column_name='project_id') as project_column_created,
 to_regprocedure('public.sl_create_project(text,text)') is not null as project_rpc_created,
 to_regprocedure('public.sl_save_project_application(uuid,text,text,date,numeric,text[],integer,uuid,uuid)') is not null as save_rpc_created,
 to_regprocedure('public.sl_applicant_directory(text,integer,text,integer)') is not null as applicant_rpc_created,
 exists(select 1 from pg_constraint where conrelid='public.sl_memberships'::regclass and conname='sl_memberships_role_check' and pg_get_constraintdef(oid) like '%comanager%') as comanager_role_created;
```
All results should be true; these checks do not replace permission tests.
