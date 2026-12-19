-- Staffboard scheduling operations schema.
-- Run in the Supabase SQL editor as the project owner. Safe to re-run.

create extension if not exists pgcrypto;

create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.positions (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  staff_number text not null unique check (length(trim(staff_number)) > 0),
  name text not null check (length(trim(name)) > 0),
  color text not null default 'violet'
    check (color in ('violet', 'blue', 'orange', 'green', 'pink')),
  position_id uuid not null references public.positions(id) on delete restrict,
  department_id uuid not null references public.departments(id) on delete restrict,
  auth_user_id uuid unique references auth.users(id) on delete set null,
  access_role text not null default 'employee'
    check (access_role in ('employee', 'scheduler', 'manager', 'admin')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- An allocation is a reusable shift rule. "weekly" preserves the original
-- Monday=0..Sunday=6 model; daily and monthly rules are also supported.
create table if not exists public.allocations (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  day_of_week smallint not null default 0 check (day_of_week between 0 and 6),
  start_time time not null,
  end_time time not null check (end_time > start_time),
  position_id uuid not null references public.positions(id) on delete restrict,
  department_id uuid not null references public.departments(id) on delete restrict,
  frequency text not null default 'weekly' check (frequency in ('daily', 'weekly', 'monthly')),
  month_day smallint not null default 1 check (month_day between 1 and 31),
  start_date date,
  end_date date,
  break_minutes smallint not null default 30 check (break_minutes between 0 and 240),
  notes text not null default '' check (length(notes) <= 500),
  shift_status text not null default 'scheduled'
    check (shift_status in ('scheduled', 'on_call', 'day_off', 'leave', 'sick_leave', 'absent', 'cancelled')),
  status text not null default 'draft' check (status in ('draft', 'published')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (start_date is null or end_date is null or end_date >= start_date)
);

-- Upgrade the original four-table Staffboard schema in place.
alter table public.staff add column if not exists auth_user_id uuid unique references auth.users(id) on delete set null;
alter table public.staff add column if not exists access_role text not null default 'employee';
alter table public.staff add column if not exists active boolean not null default true;
alter table public.staff add column if not exists updated_at timestamptz not null default now();
alter table public.allocations add column if not exists frequency text not null default 'weekly';
alter table public.allocations add column if not exists month_day smallint not null default 1;
alter table public.allocations add column if not exists start_date date;
alter table public.allocations add column if not exists end_date date;
alter table public.allocations add column if not exists break_minutes smallint not null default 30;
alter table public.allocations add column if not exists notes text not null default '';
alter table public.allocations add column if not exists shift_status text not null default 'scheduled';
alter table public.allocations add column if not exists status text not null default 'published';
alter table public.allocations add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'staff_access_role_check') then
    alter table public.staff add constraint staff_access_role_check
      check (access_role in ('employee', 'scheduler', 'manager', 'admin'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'allocations_frequency_check') then
    alter table public.allocations add constraint allocations_frequency_check
      check (frequency in ('daily', 'weekly', 'monthly'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'allocations_month_day_check') then
    alter table public.allocations add constraint allocations_month_day_check
      check (month_day between 1 and 31);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'allocations_break_minutes_check') then
    alter table public.allocations add constraint allocations_break_minutes_check
      check (break_minutes between 0 and 240);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'allocations_status_check') then
    alter table public.allocations add constraint allocations_status_check
      check (status in ('draft', 'published'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'allocations_date_range_check') then
    alter table public.allocations add constraint allocations_date_range_check
      check (start_date is null or end_date is null or end_date >= start_date);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'allocations_notes_check') then
    alter table public.allocations add constraint allocations_notes_check
      check (length(notes) <= 500);
  end if;
end $$;

alter table public.allocations drop constraint if exists allocations_shift_status_check;
alter table public.allocations add constraint allocations_shift_status_check
  check (shift_status in ('scheduled', 'on_call', 'day_off', 'leave', 'sick_leave', 'absent', 'cancelled'));

create index if not exists allocations_staff_day_idx on public.allocations (staff_id, day_of_week, start_time);
create index if not exists allocations_date_range_idx on public.allocations (start_date, end_date);

create table if not exists public.schedule_revisions (
  id uuid primary key default gen_random_uuid(),
  week_start date not null,
  week_end date not null,
  revision_number integer not null check (revision_number > 0),
  snapshot jsonb not null default '[]'::jsonb,
  summary text not null default '',
  published_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (week_start, revision_number),
  check (week_end >= week_start)
);
create index if not exists schedule_revisions_week_idx
  on public.schedule_revisions (week_start, revision_number desc);

create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  allocation_id uuid not null references public.allocations(id) on delete restrict,
  shift_date date not null,
  check_in time,
  check_out time,
  status text not null default 'present'
    check (status in ('present', 'late', 'absent', 'leave', 'sick_leave', 'day_off', 'on_duty', 'early_departure')),
  notes text not null default '' check (length(notes) <= 300),
  entered_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (allocation_id, shift_date),
  check (check_in is null or check_out is null or check_out >= check_in)
);
create index if not exists attendance_date_idx on public.attendance (shift_date desc);

create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  table_name text not null,
  record_id text not null,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  actor uuid,
  actor_email text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_created_at_idx on public.audit_log (created_at desc);
create index if not exists audit_log_record_idx on public.audit_log (table_name, record_id);

do $$
begin
  alter table public.attendance drop constraint if exists attendance_status_check;
  alter table public.attendance add constraint attendance_status_check
    check (status in ('present', 'late', 'absent', 'leave', 'sick_leave', 'day_off', 'on_duty', 'early_departure'));
  if not exists (select 1 from pg_constraint where conname = 'attendance_notes_check') then
    alter table public.attendance add constraint attendance_notes_check
      check (length(notes) <= 300);
  end if;
end $$;

create or replace function public.has_staffboard_role(allowed_roles text[])
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = any (allowed_roles), false)
$$;
revoke all on function public.has_staffboard_role(text[]) from public;
grant execute on function public.has_staffboard_role(text[]) to anon, authenticated;

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end $$;

create or replace function public.capture_audit_event()
returns trigger language plpgsql security definer
set search_path = ''
as $$
declare
  old_row jsonb;
  new_row jsonb;
  target_id text;
begin
  if tg_op = 'INSERT' then
    new_row := to_jsonb(new);
    target_id := new_row ->> 'id';
  elsif tg_op = 'UPDATE' then
    old_row := to_jsonb(old);
    new_row := to_jsonb(new);
    target_id := new_row ->> 'id';
  else
    old_row := to_jsonb(old);
    target_id := old_row ->> 'id';
  end if;
  insert into public.audit_log (table_name, record_id, action, actor, actor_email, old_data, new_data)
  values (tg_table_name, target_id, tg_op, auth.uid(), auth.jwt() ->> 'email', old_row, new_row);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create or replace function public.reject_audit_mutation()
returns trigger language plpgsql set search_path = ''
as $$
begin
  raise exception 'This record is immutable';
end $$;

drop trigger if exists staff_updated_at on public.staff;
create trigger staff_updated_at before update on public.staff
for each row execute function public.set_updated_at();
drop trigger if exists allocations_updated_at on public.allocations;
create trigger allocations_updated_at before update on public.allocations
for each row execute function public.set_updated_at();
drop trigger if exists attendance_updated_at on public.attendance;
create trigger attendance_updated_at before update on public.attendance
for each row execute function public.set_updated_at();

do $$
declare
  target_table text;
begin
  foreach target_table in array array['departments', 'positions', 'staff', 'allocations', 'attendance', 'schedule_revisions']
  loop
    execute format('drop trigger if exists %I on public.%I', target_table || '_audit', target_table);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.capture_audit_event()', target_table || '_audit', target_table);
  end loop;
end $$;
drop trigger if exists audit_log_immutable on public.audit_log;
create trigger audit_log_immutable before update or delete on public.audit_log
for each row execute function public.reject_audit_mutation();
drop trigger if exists audit_log_no_truncate on public.audit_log;
create trigger audit_log_no_truncate before truncate on public.audit_log
for each statement execute function public.reject_audit_mutation();
drop trigger if exists schedule_revisions_immutable on public.schedule_revisions;
create trigger schedule_revisions_immutable before update or delete on public.schedule_revisions
for each row execute function public.reject_audit_mutation();
drop trigger if exists schedule_revisions_no_truncate on public.schedule_revisions;
create trigger schedule_revisions_no_truncate before truncate on public.schedule_revisions
for each statement execute function public.reject_audit_mutation();

alter table public.departments enable row level security;
alter table public.positions enable row level security;
alter table public.staff enable row level security;
alter table public.allocations enable row level security;
alter table public.schedule_revisions enable row level security;
alter table public.attendance enable row level security;
alter table public.audit_log enable row level security;

grant select on public.departments, public.positions, public.staff, public.allocations, public.schedule_revisions to anon, authenticated;
grant select, insert, update, delete on public.departments, public.positions, public.staff, public.allocations, public.schedule_revisions, public.attendance to authenticated;
grant select on public.attendance to authenticated;
grant select on public.audit_log to authenticated;

-- Public schedule viewing remains available, but reports and audit records require login.
do $$
declare
  target_table text;
begin
  foreach target_table in array array['departments', 'positions', 'staff', 'allocations', 'schedule_revisions']
  loop
    execute format('drop policy if exists "Public schedule read" on public.%I', target_table);
    execute format('drop policy if exists "Admins manage schedule" on public.%I', target_table);
    execute format('drop policy if exists "Schedule managers write" on public.%I', target_table);
    if target_table <> 'allocations' then
      execute format('create policy "Public schedule read" on public.%I for select using (true)', target_table);
    end if;
  end loop;
end $$;

drop policy if exists "Published allocations read" on public.allocations;
create policy "Published allocations read" on public.allocations for select
  using (
    status = 'published'
    or public.has_staffboard_role(array['admin', 'manager', 'scheduler'])
  );
alter table public.allocations alter column status set default 'draft';

drop policy if exists "Managers maintain departments" on public.departments;
drop policy if exists "Managers maintain positions" on public.positions;
drop policy if exists "Managers maintain staff" on public.staff;
drop policy if exists "Schedulers maintain allocations" on public.allocations;
drop policy if exists "Schedulers publish revisions" on public.schedule_revisions;
drop policy if exists "Schedulers read attendance" on public.attendance;
drop policy if exists "Schedulers maintain attendance" on public.attendance;
drop policy if exists "Managers read audit log" on public.audit_log;

create policy "Managers maintain departments" on public.departments for all to authenticated
  using (public.has_staffboard_role(array['admin', 'manager']))
  with check (public.has_staffboard_role(array['admin', 'manager']));
create policy "Managers maintain positions" on public.positions for all to authenticated
  using (public.has_staffboard_role(array['admin', 'manager']))
  with check (public.has_staffboard_role(array['admin', 'manager']));
create policy "Managers maintain staff" on public.staff for all to authenticated
  using (public.has_staffboard_role(array['admin', 'manager']))
  with check (public.has_staffboard_role(array['admin', 'manager']));
create policy "Schedulers maintain allocations" on public.allocations for all to authenticated
  using (public.has_staffboard_role(array['admin', 'manager', 'scheduler']))
  with check (public.has_staffboard_role(array['admin', 'manager', 'scheduler']));
create policy "Schedulers publish revisions" on public.schedule_revisions for insert to authenticated
  with check (public.has_staffboard_role(array['admin', 'manager', 'scheduler']));
create policy "Schedulers read attendance" on public.attendance for select to authenticated
  using (public.has_staffboard_role(array['admin', 'manager', 'scheduler']));
create policy "Schedulers maintain attendance" on public.attendance for all to authenticated
  using (public.has_staffboard_role(array['admin', 'manager', 'scheduler']))
  with check (public.has_staffboard_role(array['admin', 'manager', 'scheduler']));
create policy "Managers read audit log" on public.audit_log for select to authenticated
  using (public.has_staffboard_role(array['admin', 'manager']));

-- Realtime support for live schedule refreshes.
do $$
declare
  target_table text;
begin
  foreach target_table in array array['departments', 'positions', 'staff', 'allocations', 'schedule_revisions', 'attendance']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = target_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', target_table);
    end if;
  end loop;
end $$;

-- Create administrator accounts in Supabase Auth, then set trusted app_metadata:
-- {"role":"admin"} (or "manager"/"scheduler"). Never grant access_role through browser UI.
