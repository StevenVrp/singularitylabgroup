# SL Hours & Membership — review and deployment

**Do not merge into main before staging and database verification.** The production site uses Supabase project wtfmsmibjktgajegflwp; the available connector could not access it. No production SQL was executed. This draft assumes standard Supabase Auth, Storage and extensions schema; inspect existing objects, grants, triggers, and policies first, especially broad storage policies. The SQL is transactional, deliberately not silently idempotent, and should be run once using the intended project's SQL editor or migration workflow after backup and staging tests.

## Bootstrap
1. Confirm the correct project and verified Steven account in Authentication > Users. Do not identify the supreme manager by editable display name. Copy its UUID privately.
2. Review and apply `supabase/sl_hours.sql` to staging. Confirm pgcrypto is in extensions schema, sl_private is not exposed through the Data API, and existing storage policies do not grant broader access to the sl-proofs bucket. Review database advisors.
3. As database administrator, insert exactly one verified account as supreme (replace UUID and class with verified values):
   ```sql
   insert into public.sl_memberships(user_id,role,class_name)
   select id,'supreme','9-1' from auth.users
   where id = 'REPLACE_WITH_VERIFIED_UUID'::uuid and email_confirmed_at is not null;
   ```
   The class is an example, not a verified fact. Check exactly one row inserted. Never commit the actual UUID or passcodes to the public repository.
4. Sign in as supreme manager and set both passcodes using the dashboard. They are hashed with bcrypt and cannot be recovered; rotate them instead. No default passcode.
5. Test in staging; then apply reviewed migration to production and merge only after approval.

## Behavior / assumptions
- MS grades 6–8; HS grades 9–12; numeric class 1–99. School division derives from grade.
- Regular accounts can activate membership after email verification. Signup requests class and passcode; if verification is required, re-enter passcode after login (no passcode in browser storage or auth metadata). Invalid membership passcodes do not prevent creating a regular account.
- Ordinary managers cannot submit. Supreme can submit and self-approve; own submissions are assigned to supreme's configured class division. Managers can see all statuses in their own division, supreme can see both.
- September 1 academic year boundary (assumed, confirm before production). Activity date determines academic year. Decimal hours up to 1000 per application (assumed).
- Pending applications can be edited; rejected applications can be resubmitted as a new linked record retaining rejection history. Once a replacement exists, the original is not reversible, to prevent double counting. Only supreme can reverse other finalized decisions. Approved hours can be adjusted at review.
- Proof images: JPEG, PNG, WebP or GIF, 1–5, max 5 MiB each; private bucket and short-lived signed links. Failed/abandoned uploads can leave orphan files; implement reviewed administrative retention/cleanup before large-scale use. Do not apply broad public storage policies.
- Deactivation preserves historical records; users can still see their own historical records at API level but dashboard is inactive. User deletion is restricted by historical foreign keys. Changing division does not move historical applications.
- Application grid has year/status/division filters and pagination. Supreme directory supports verified accounts, search, role edits and passcode rotation. Audit events are stored privately, not exposed in dashboard.
- CSV export and notifications are not included in this draft.

## Required verification before merge
Use distinct verified test accounts: nonmember, MS member, HS member, MS manager, HS manager, supreme. Confirm signup/confirmation, correct and incorrect passcodes, 5-attempt rate limit, promotion/deactivation, pending edits, rejected resubmission, hours adjustment, self-approval only for supreme, manager inability to submit via direct RPC, cross-division denial via direct API and storage, private evidence, signed URL expiration, file limits, concurrent edit/review version checks, rejection history and September year boundary. Test existing profile, avatar, login, logout and registration regression. Inspect RLS and grants with actual authenticated JWTs, not SQL editor admin alone. Verify existing storage policies do not override intended restrictions. Run security advisors. This checklist is not evidence that tests have passed.
