# Staffboard weekly schedule

Staffboard is a weekly schedule with a read-only staff view and an administrator setup panel. With Supabase configured, schedule data is shared online and updates appear to viewers without changing the weekly calendar experience. Without Supabase configuration, the page displays the sample `schedule.json` read-only.

## Set up shared online data

1. Create a Supabase project.
2. In the Supabase SQL Editor, run [`supabase/schema.sql`](supabase/schema.sql). This creates the departments/groups, positions, staff, and recurring weekly allocations tables, enables row-level security, and enables live updates.
3. Copy the project URL and **anon/public** key from **Project Settings → API** into `supabase-config.js`. These are public browser settings. Never put a service-role key or database password in this repository.
4. Deploy the site over HTTPS. The provided GitHub Actions workflow publishes to GitHub Pages; in **Settings → Pages**, choose **GitHub Actions** as the source.
5. In Supabase **Authentication → Users**, create the administrator account(s) with email and password. Edit each intended admin's **app metadata** to include:

   ```json
   { "role": "admin" }
   ```

   Assign this role only to trusted administrators. The database policies check the signed-in user's `app_metadata.role` for every write, so changing the browser UI or signing in as an ordinary user does not grant edit access.
6. Open the deployed site, choose **Admin sign in**, and use the admin account to add departments/groups, positions, staff, and weekly allocations.

The anon key is designed to be included in a public website. Keep Supabase Auth email/password sign-in enabled, and do not expose service-role credentials. Row-level security lets anyone with the site URL read the schedule; only an administrator can write. Use fictional/sample data if the schedule must not be public.

## Admin setup panel

- **Departments / groups** and **positions** define the choices used by staff and allocations.
- **Staff** records include a display name, unique staff number, position, department/group, and schedule color.
- **Weekly allocations** repeat each week and include a staff member, day (Monday = 0 through Sunday = 6), start/end time, position, and department/group.
- Use the Edit and Delete actions to maintain records. A staff member's allocation changes are shared with open schedule pages in real time.

Deletion is constrained by related records: remove affected staff or allocations before deleting a position or department/group. Staff accounts do not need a Supabase login; the schedule is read-only for everyone who is not signed in as an authorized admin.

## Local sample schedule

When Supabase URL/key are left as placeholders, the app reads `schedule.json` and disables online editing. This is sample data and is not synchronized to Supabase. To use the online setup panel, complete the Supabase configuration and create records in the panel. The weekly navigation continues to show the selected week's recurring schedule.
