# Staffboard · scheduling & operations

Staffboard is a responsive, plain HTML/CSS/JavaScript staff scheduling workspace. It includes a weekly team grid, dashboard, recurring shift setup, attendance entry/reporting, CSV export, publishing snapshots and activity history. It runs as a clearly labeled local demo until configured for Supabase.

## Run the demo

Serve this directory over HTTP (for example with `python3 -m http.server 8000`) and open `http://localhost:8000`. With the placeholder values in `supabase-config.js`, the app loads the fictional `schedule.json` roster and stores any demo edits in this browser's local storage. Choose **Demo & sign in → Try local demo editing** to explore CRUD, attendance and publishing without credentials.

Demo mode is deliberately not authentication, shared storage, or a security boundary. Its data is local to the current browser and can be reset by clearing the `staffboard-demo-v2` local-storage key.

## Configure shared Supabase

1. Create a Supabase project.
2. Run [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL editor as the project owner. The script creates/extends the tables, adds role policies, audit triggers and Realtime publication membership. It is re-runnable and upgrades the original Staffboard departments, positions, staff and allocations tables.
3. Copy the project URL and **anon/public** key from **Project Settings → API** into `supabase-config.js`. These values are meant for browser use. **Never** add a service-role key, database password, or other secret to this repository.
4. Deploy over HTTPS. The included GitHub Actions workflow publishes the static site to GitHub Pages; select **GitHub Actions** as the Pages source.
5. In Supabase Authentication, create accounts for trusted schedulers. Set each user's **app metadata** through a trusted Supabase admin interface:

   ```json
   { "role": "admin" }
   ```

   Supported roles are `admin`, `manager`, and `scheduler`. Admin/manager can maintain setup records; all three roles can manage shift rules, publish revisions, and record attendance. Ordinary authenticated users and anonymous visitors cannot write. Only admins/managers can read audit history. Never allow an untrusted user to edit app metadata or grant themselves a role.
6. Open the site and sign in. The schedule remains publicly readable as in the original app; do not enter sensitive staff information if public schedule viewing is not appropriate. Authentication and database policies—not the UI—enforce live write permissions.

The `staff.auth_user_id` and `staff.access_role` columns support linking roster members to Auth identities and documenting access. Actual policy authorization uses trusted Auth `app_metadata.role`, which cannot be assigned from the staff-management form.

## Main workflows

- **Dashboard:** roster size, current-week shift count/hours, publication status, overlap warnings, today's coverage and recent attendance.
- **Schedule:** navigate day, week or month; choose a date; search staff/role/location; filter by department; expand/collapse weekly department groups; inspect shift status, breaks and notes. Overlapping assignments are surfaced as warnings, not blocked automatically. Add/edit/delete shift rules from **Setup**.
- **Setup:** maintain departments, positions, staff and recurring operational allocations. Shift rules support daily, weekly and monthly recurrence, optional effective dates, break minutes, scheduled/on-call/cancelled status and handover notes. Weekly days use Monday=0 through Sunday=6. Shift times are same-day; overnight shifts are not supported.
- **Publish:** asks for confirmation, then creates an immutable numbered weekly JSON snapshot in `schedule_revisions`; later edits create a subsequent revision. The underlying allocation is a recurrence rule, so each snapshot stores the concrete occurrences for its selected week. Anonymous and non-scheduler viewers see the latest published snapshot, while authorized schedulers can review draft changes. RLS hides unpublished allocation rows from public clients.
- **Reports:** managers/schedulers can record check-in/out, status and notes for a shift/date, view actual vs scheduled attendance and missing records for a selected date, and download CSV. Missing records are never counted as absences. Attendance requires sign-in.
- **History:** published snapshots and append-only database audit events. The database audit trigger captures inserts, updates and deletes to setup, allocations, attendance and revision records. Direct audit-log mutation is rejected by a database trigger.

## Scope and limitations

- The project has no Supabase URL/key configured and no credentials were supplied. Live database/auth workflows therefore cannot be exercised here; the included demo is explicitly local-only.
- Public schedule viewing is retained for compatibility. The current schema's public read policies expose roster names/staff numbers and recurring allocations to anyone with the site URL; use fictional data or change those read policies before entering private personnel data.
- Conflict checks currently warn about overlapping shifts for the same employee. They do not model required coverage, qualifications, rest-time rules, labor limits, leave requests, time zones, overnight shifts, multi-organization tenancy, or approval workflows.
- The revision history is append-only through the browser policies and records each publication snapshot. Audit data includes row values and is restricted to managers/admins; project owners can still administer the database.
- GitHub Pages and the static site do not provide a backend. Supabase is required for shared state, real authentication, RLS enforcement, attendance history and database audit.
