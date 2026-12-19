-- Staffboard recurring weekly schedule.
-- Run in the Supabase SQL editor as the project owner.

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
  created_at timestamptz not null default now()
);

create table if not exists public.allocations (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 0 and 6),
  start_time time not null,
  end_time time not null check (end_time > start_time),
  position_id uuid not null references public.positions(id) on delete restrict,
  department_id uuid not null references public.departments(id) on delete restrict,
  created_at timestamptz not null default now()
);

create index if not exists allocations_staff_day_idx
  on public.allocations (staff_id, day_of_week, start_time);

alter table public.departments enable row level security;
alter table public.positions enable row level security;
alter table public.staff enable row level security;
alter table public.allocations enable row level security;

grant select on public.departments, public.positions, public.staff, public.allocations to anon, authenticated;
grant insert, update, delete on public.departments, public.positions, public.staff, public.allocations to authenticated;

-- Schedule information is intentionally readable to anyone with the site URL.
-- Writes are restricted to users whose app_metadata.role is "admin".
do $$
declare
  table_name text;
begin
  foreach table_name in array array['departments', 'positions', 'staff', 'allocations']
  loop
    execute format('drop policy if exists "Public schedule read" on public.%I', table_name);
    execute format('create policy "Public schedule read" on public.%I for select using (true)', table_name);
    execute format('drop policy if exists "Admins manage schedule" on public.%I', table_name);
    execute format(
      'create policy "Admins manage schedule" on public.%I for all using ((auth.jwt() -> ''app_metadata'' ->> ''role'') = ''admin'') with check ((auth.jwt() -> ''app_metadata'' ->> ''role'') = ''admin'')',
      table_name
    );
  end loop;
end $$;

-- Enable live updates for clients that are already viewing the schedule.
do $$
declare
  table_name text;
begin
  foreach table_name in array array['departments', 'positions', 'staff', 'allocations']
  loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = table_name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end $$;
