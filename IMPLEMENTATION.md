# Iwude 2026 Supabase integration

## Deployment

Use npm and the existing Next.js 16.4.6 version. The Supabase JS SDK is pinned to 2.109.0, its last version supporting Node 20. Node-side clients supply the `ws` transport. Browser clients use native WebSocket support. Set these variables in the app environment. The bootstrap command also reads `.env.local`.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=
NEXT_PUBLIC_APP_URL=
MEMBER_CREDENTIAL_ENCRYPTION_KEY=
```

1. In Supabase SQL Editor, apply [the core migration](supabase/migrations/202612120001_core.sql) only if the project is new and the core schema has never been applied. Then apply [the portal migration](supabase/migrations/202612120002_portal.sql) once. Then apply [the provisioning migration](supabase/migrations/202612120003_provisioning.sql). Then apply [the member onboarding migration](supabase/migrations/202612120004_member_onboarding.sql). Then apply [the access card resharing migration](supabase/migrations/202612120005_member_access_resharing.sql). Then apply [migration 006](supabase/migrations/202612120006_member_credentials_no_lifetime.sql). Then apply [migration 007](supabase/migrations/202612120007_free_plan_member_auth.sql). Then apply [migration 008](supabase/migrations/202612120008_member_deletion.sql). Then apply [migration 009](supabase/migrations/202612120009_short_invitation_references.sql). If migrations 001–008 are already applied, open migration 009, paste the entire file into Supabase SQL Editor, and run it once before deploying the new application. Execute each unapplied full file separately.
2. In Authentication settings, disable **Allow new users to sign up** and enable the Email provider. Configure functioning SMTP and set **Site URL** to the HTTPS app origin. For local development use `http://localhost:3000`.
3. In Authentication email templates, update **Reset Password** to use the app's confirmation URL. The confirmation screen exchanges the token only after the recipient clicks the confirmation button, so email prefetchers can visit the link without using it.

   ```html
   <p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}">Set or reset your Iwude password</a></p>
   ```

4. Set `NEXT_PUBLIC_APP_URL` to the HTTPS public app origin and rebuild after changing it. This is the source of the login link printed on access cards. Run `npm install` to install the dependencies and refresh the npm lockfile. Use a JavaScript runtime and npm installation native to the operating system where you run Next.js. Use HTTPS for camera access in production.
5. Set the event date, time, venue and default allocation under **Dashboard → Settings**.

Supabase documents the [Next.js SSR cookie integration](https://supabase.com/docs/guides/auth/server-side/creating-a-client?framework=nextjs&queryGroups=framework&router=app) and [email template variables](https://supabase.com/docs/guides/auth/auth-email-templates).

## First administrator

Run the following from the repository in Git Bash after applying the provisioning migration:

```bash
read -r -p "Administrator name: " IWUDE_ADMIN_NAME
read -r -p "Administrator email: " IWUDE_ADMIN_EMAIL
read -r -s -p "Administrator password (6+ characters, up to 72 UTF-8 bytes): " IWUDE_ADMIN_PASSWORD
printf '\n'
export IWUDE_ADMIN_NAME IWUDE_ADMIN_EMAIL IWUDE_ADMIN_PASSWORD
npm run bootstrap:admin
unset IWUDE_ADMIN_NAME IWUDE_ADMIN_EMAIL IWUDE_ADMIN_PASSWORD
```

The script exits if an administrator profile already exists. The database also serializes the bootstrap check and account insert so simultaneous attempts cannot produce two initial administrators. A Phase 1 project with an administrator profile can use that account and the password recovery flow.

## Diagnose and recover bootstrap

After applying `202612120003_provisioning.sql`, set `IWUDE_ADMIN_EMAIL` and run:

```bash
npm run bootstrap:admin -- --diagnose
```

The check is read-only. Interpret the result as follows:

| Result | Action |
| --- | --- |
| `authUserId` is null and no administrator exists | Run `npm run bootstrap:admin` with name, email and password. |
| Confirmed Auth user, no profile, `markerFromPriorBootstrap: true` | Inspect the user ID in Authentication → Users. With that email and administrator name set, run `npm run bootstrap:admin -- --resume-existing`. This uses the same Auth user and password. |
| Active administrator profile and confirmed email | Sign in with the existing password or use password recovery. |
| An Auth user without the prior bootstrap marker, an unconfirmed account, or an unexpected profile | Review the Auth user and profile in the dashboard. The bootstrap will not adopt, confirm, or promote this account automatically. |
| Missing RPC or `triggersReady: false` | Verify all migrations and inspect the installed triggers before creating accounts. |

For a reported Auth HTTP 500, look up the request ID or timestamp in **Logs Explorer → Auth** and **Postgres**. The Auth response can omit SQLSTATE, constraint names and trigger context. Inspect the corresponding Postgres error for those details. Avoid copying request headers, passwords, or tokens.

To inspect the installed functions and triggers in SQL Editor, run:

```sql
select t.tgname, t.tgenabled, p.prosecdef,
       pg_get_userbyid(p.proowner) as function_owner, p.proconfig
from pg_trigger t join pg_proc p on p.oid = t.tgfoid
where t.tgrelid = 'auth.users'::regclass and not t.tgisinternal
order by t.tgname;
```

To check for an Auth-only account before the new migration is available, substitute the bootstrap email in this read-only query:

```sql
select u.id, u.email_confirmed_at is not null as email_confirmed,
       p.role as profile_role, p.active as profile_active,
       coalesce(u.raw_app_meta_data->'iwude_provision'->>'bootstrap' = 'true'
         and u.raw_app_meta_data->'iwude_provision'->>'role' = 'administrator', false)
         as marker_from_prior_bootstrap
from auth.users u
left join public.profiles p on p.id = u.id
where lower(u.email) = lower('ADMIN_EMAIL_HERE') and u.deleted_at is null;
```

Expect `iwude_provision_portal` and `iwude_provision_metadata` enabled and using the security-definer function with an explicit search path. If a member or staff email already exists in Auth without a profile, the portal will prompt for project administrator review. The first-administrator resume command is scoped to bootstrap-marked administrator accounts.

## Account lifecycle and authorization

- Administrator and registration officer accounts provision association members. The database assigns the configured default allocation and creates their personal invitations. Administrators can provision staff, edit members, and manage access.
- Staff use **Forgot password** to establish access through their registered mailbox. Members receive temporary credentials from their registration officer or administrator. The email address on a member record can be edited as contact information. Existing login email changes are handled separately in Supabase Auth.
- The Auth Admin API can write the supplied app metadata in a separate update in the same transaction as the Auth insert. The trigger handles both paths, creates the related records, and consumes the provisioning payload. If provisioning raises an exception, the Auth operation rolls back. If a client times out after submission, check the members/staff list before retrying. For a Phase 1 member with no profile, an administrator can use **Set up access** to attach an account while preserving the member's allocation and existing invitation.
- Protected routes read the current identity and role on the server. Database RLS and RPC role checks apply to ordinary requests using the user's access token. Profile or linked member deactivation blocks business access for existing sessions.
- The public card RPC accepts a random bearer token and returns card fields. Camera scanning and manual entry look up an invitation. Confirming admission calls a separate transactional RPC. The verification workspace shows the verification officer's own recent admissions, and administrators can see recent admissions from all officers.
- Cancellation, issuance and allocation adjustments coordinate through database row locks. Check-in locks the invitation as it changes status, and a partial unique index prevents multiple active admissions. Reversal retains the original admission and audit history.

## Member access cards

Apply migrations through 007 in the Supabase SQL Editor. Member registration, reset, and sign-in work with the Supabase Free plan and require no Auth hook setup. Migrations 005 and 006 define or replace a PostgreSQL function for the historical hook. Running those SQL files does not register the hook or require a paid plan. The intermediate schema in 006 still expects hook activity for temporary sign-in, so apply 007 before deploying or testing member authentication. If a previous deployment registered the hook, migration 007 makes its function a pass-through so you can safely remove the hook configuration. The app no longer reads `MEMBER_PASSWORD_VERIFICATION_HOOK_ENABLED`.

The portal allows five password sign-in submissions per pending member per 15-minute window. The server reserves a slot in PostgreSQL before contacting Supabase. Unrecognized emails do not create counter rows. Permanent and staff accounts continue using Supabase's built-in limits. **Direct requests to Supabase Auth bypass the portal counter** and are subject to Supabase's own IP-based token endpoint limits. Those limits are shared across token grant types and do not provide the same per-member cap, especially for attempts from multiple IPs. Regardless of the sign-in path, database policies still block pending members from portal operations until password replacement. Supabase's rate limits can be reviewed in the project's Auth settings. [Supabase Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)

Generate a dedicated 32-byte key on the server side and add the same value to the deployment's secret store and local `.env.local` as needed. Keep it separate from the Supabase secret key. In Git Bash:

```bash
export MEMBER_CREDENTIAL_ENCRYPTION_KEY="$(openssl rand -base64 32)"
npm run build
```

Keep the encryption key stable across app instances and deployments. Losing or replacing the key makes previously encrypted cards unreadable. Reset pending members individually when necessary.

Seven-character temporary passwords contain upper- and lower-case letters and digits, with ambiguous characters excluded. Supabase's project policy must permit a seven-character password without symbols. Admin creation and reset can both be rejected by a stricter project policy. This app reports that conflict and leaves the policy unchanged. New passwords chosen in Iwude and the bootstrap script require at least six characters and at most 72 UTF-8 bytes, with no character-class rules. Supabase Auth applies its own project policy on top of the app check. Six characters matches the Supabase Auth default. If the project has a stricter policy, the form or bootstrap reports the provider’s rejection. Check the project policy under Authentication → Sign In / Providers → Email. These changes do not alter that policy or any existing password. [Supabase password security](https://supabase.com/docs/guides/auth/password-security) · [Supabase Auth configuration defaults](https://github.com/supabase/auth#configuration)

From **Association Members**, register a member or choose **Share access card** to reopen the card. Administrators can share any active member's card. Registration officers can share the cards of members they registered. Pending cards show the same password until the member replaces it or an administrator resets access. Activated cards contain no password. Legacy pending cards without a stored credential explain that an administrator must use **Reset member access**. Resharing records an audit event and leaves the Auth password alone.

Use device sharing where supported. WhatsApp opens a prefilled message with the portal URL only. Attach the downloaded PNG or paste the copied login details into the intended private chat. Downloaded files and copied text remain outside application control. Temporary passwords are required to be replaced before portal access. On replacement, encrypted credentials are deleted in the same transaction. Resetting access replaces the previous encrypted credential, invalidates old sessions and preserves membership records. Genuine email recovery remains available.

For visual QA, use a member name and email longer than one line, a long reference and a long portal URL in a disposable environment. Check the on-screen access card at a narrow viewport and after opening the actual exported PNG. Also check a guest and personal invitation with long names and venue text.

## Member deletion

Apply migration 008 before deploying the updated dashboard. An administrator can delete a member from the member list or details page. The RPC uses the administrator's session, locks dependent rows and deletes the linked Auth account and live records in one PostgreSQL transaction. The Auth foreign keys remove the profile, credentials and sessions. Application authorization checks the live profile, so an old access token cannot regain portal access. If the member has no linked profile, the RPC leaves unrelated Auth accounts alone. If the linked account owns Supabase Storage objects, the RPC aborts and asks the administrator to transfer ownership.

The **Attendance** page shows an administrator-only history for deleted members. Admission timestamps, officers and reversals are retained. Live invitation tokens and guest contact records are removed, and historical allocations and audit entries are retained. A deletion audit entry includes the administrator and member reference. Retrying a deletion after an interrupted response is safe.

On a disposable local database with an administrator and a provisioned member who has a guest admission, verify rollback by injecting an Auth-delete failure. This test rolls back its fixture trigger.

```bash
psql "$IWUDE_LOCAL_DATABASE_URL" -v administrator_id="$IWUDE_TEST_ADMIN_ID" -v member_id="$IWUDE_TEST_MEMBER_ID" -f tests/member-deletion-rollback.sql
```

## Unified sign-in and invitation references

Use the site root for all four roles. The server routes signed-in users by profile and sends members requiring password replacement to the password change page first. Old login links redirect to the root. Newly shared member access cards print the site root.

Migration 009 assigns references transactionally and preserves leading zeros, invitation IDs, public tokens, statuses and existing attendance. Previously archived attendance retains its historical reference as recorded at deletion. Previously distributed QR codes and links still use their original public tokens. For old printed references, select **Use an older reference or link** at the entrance desk. New references are identifiers for authorized verification only. The verification RPC limits each authorized account to 60 lookups per one-minute window, including direct RPC calls, and admission remains a separate operation.

## Verification

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

The QR round-trip runs when the QR packages are installed. The Auth, RLS, and concurrency integration suite requires a **fresh disposable local Supabase project** with all migrations and public signup disabled. It creates test fixtures and expects no pre-existing administrator. Run it with the local URL and local keys in the following variables. The test refuses remote targets.

```bash
export IWUDE_TEST_SUPABASE_URL=http://127.0.0.1:54321
read -r -s -p "Local publishable key: " IWUDE_TEST_PUBLISHABLE_KEY; printf '\n'
read -r -s -p "Local secret key: " IWUDE_TEST_SECRET_KEY; printf '\n'
export IWUDE_TEST_PUBLISHABLE_KEY IWUDE_TEST_SECRET_KEY
node tests/local-supabase.test.mjs
unset IWUDE_TEST_SUPABASE_URL IWUDE_TEST_PUBLISHABLE_KEY IWUDE_TEST_SECRET_KEY
```

To exercise route guards in that suite, start the app with the same local Supabase configuration and set `IWUDE_TEST_APP_URL=http://127.0.0.1:3000` before running the suite. For browser verification, use a test mailbox to exercise password recovery, then download a PNG and scan it at the check-in desk. Verify camera denial leaves manual entry available. Keep the database integration fixtures away from production.

Provisioning CLI tests use mocked Supabase responses and exercise diagnostics, secret redaction and retry behavior. Run the local integration suite against a disposable Supabase project to verify the Auth trigger and database permissions.
