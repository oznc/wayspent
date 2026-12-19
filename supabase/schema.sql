-- Asyam Mobile: Supabase schema.
-- Run once in the Supabase SQL editor of a new project.
-- Every table mirrors the phone's SQLite table and adds server_updated_at,
-- which the app uses as its pull cursor.

create extension if not exists pgcrypto;

-- ---------- Tables ----------

create table if not exists public.trips (
  id uuid primary key,
  name text not null,
  start_date date,
  end_date date,
  home_currency text not null default 'EUR',
  invite_code text unique,
  owner_id uuid not null references auth.users(id),
  created_at timestamptz, created_by uuid, updated_at timestamptz, updated_by uuid, deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);

create table if not exists public.trip_members (
  id uuid primary key,
  trip_id uuid not null references public.trips(id),
  user_id uuid not null references auth.users(id),
  user_name text,
  role text not null default 'member',
  created_at timestamptz, created_by uuid, updated_at timestamptz, updated_by uuid, deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  unique (trip_id, user_id)
);

create table if not exists public.currencies (
  id uuid primary key,
  trip_id uuid not null references public.trips(id),
  code text not null,
  name text, symbol text, decimals int default 2, avg_rate numeric, sort int default 0,
  created_at timestamptz, created_by uuid, updated_at timestamptz, updated_by uuid, deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);

create table if not exists public.locations (
  id uuid primary key,
  trip_id uuid not null references public.trips(id),
  name text not null,
  currency_id uuid references public.currencies(id),
  time_zone text not null,
  color text, sort int default 0,
  created_at timestamptz, created_by uuid, updated_at timestamptz, updated_by uuid, deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);

create table if not exists public.trip_stops (
  id uuid primary key,
  trip_id uuid not null references public.trips(id),
  location_id uuid not null references public.locations(id),
  arrival_local text not null,      -- 'YYYY-MM-DDTHH:mm', wall time of the location
  departure_local text,
  source text default 'manual',
  calendar_event_id text,
  created_at timestamptz, created_by uuid, updated_at timestamptz, updated_by uuid, deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);

create table if not exists public.spending_types (
  id uuid primary key,
  trip_id uuid not null references public.trips(id),
  name text not null, sort int default 0,
  created_at timestamptz, created_by uuid, updated_at timestamptz, updated_by uuid, deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);

create table if not exists public.spendings (
  id uuid primary key,
  trip_id uuid not null references public.trips(id),
  quantity numeric not null,
  currency_id uuid references public.currencies(id),
  spent_at timestamptz not null,
  location_id uuid references public.locations(id),
  spending_type_id uuid references public.spending_types(id),
  category text,
  notes text,
  created_by_name text, updated_by_name text,
  created_at timestamptz, created_by uuid, updated_at timestamptz, updated_by uuid, deleted_at timestamptz,
  server_updated_at timestamptz not null default now()
);

create index if not exists ix_spendings_trip on public.spendings(trip_id, server_updated_at);

-- ---------- Sync triggers ----------
-- server_updated_at is always set by the server (the pull cursor).
-- Last write wins: an update carrying an older updated_at than the stored row is ignored.

create or replace function public.sync_stamp() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.updated_at is not null and new.updated_at is not null
     and new.updated_at < old.updated_at then
    return old;
  end if;
  new.server_updated_at := clock_timestamp();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['trips','trip_members','currencies','locations','trip_stops','spending_types','spendings'] loop
    execute format('drop trigger if exists trg_sync_stamp on public.%I', t);
    execute format('create trigger trg_sync_stamp before insert or update on public.%I for each row execute function public.sync_stamp()', t);
  end loop;
end $$;

-- ---------- Row level security ----------

create or replace function public.is_trip_member(p_trip uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.trip_members m
    where m.trip_id = p_trip and m.user_id = auth.uid() and m.deleted_at is null
  ) or exists (
    select 1 from public.trips t where t.id = p_trip and t.owner_id = auth.uid()
  );
$$;

alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.currencies enable row level security;
alter table public.locations enable row level security;
alter table public.trip_stops enable row level security;
alter table public.spending_types enable row level security;
alter table public.spendings enable row level security;

drop policy if exists trips_select on public.trips;
drop policy if exists trips_insert on public.trips;
drop policy if exists trips_update on public.trips;
create policy trips_select on public.trips for select to authenticated using (owner_id = auth.uid() or public.is_trip_member(id));
create policy trips_insert on public.trips for insert to authenticated with check (owner_id = auth.uid());
create policy trips_update on public.trips for update to authenticated using (public.is_trip_member(id)) with check (public.is_trip_member(id));

drop policy if exists members_select on public.trip_members;
drop policy if exists members_insert on public.trip_members;
drop policy if exists members_update on public.trip_members;
create policy members_select on public.trip_members for select to authenticated using (public.is_trip_member(trip_id));
create policy members_insert on public.trip_members for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.trips t where t.id = trip_id and t.owner_id = auth.uid()));
create policy members_update on public.trip_members for update to authenticated using (public.is_trip_member(trip_id));

do $$
declare t text;
begin
  foreach t in array array['currencies','locations','trip_stops','spending_types','spendings'] loop
    execute format('drop policy if exists %I on public.%I', t || '_all', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_trip_member(trip_id)) with check (public.is_trip_member(trip_id))', t || '_all', t);
  end loop;
end $$;

-- ---------- Joining a trip with an invite code ----------

create or replace function public.join_trip(p_code text, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_trip uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select id into v_trip from public.trips where invite_code = upper(trim(p_code)) and deleted_at is null;
  if v_trip is null then raise exception 'No trip found with this invite code'; end if;
  insert into public.trip_members (id, trip_id, user_id, user_name, role, created_at, created_by, updated_at, updated_by)
  values (gen_random_uuid(), v_trip, auth.uid(), p_name, 'member', now(), auth.uid(), now(), auth.uid())
  on conflict (trip_id, user_id) do update set deleted_at = null, user_name = excluded.user_name, updated_at = now();
  -- the app resets its pull cursors after joining, so it fetches the whole trip
  return v_trip;
end $$;

grant execute on function public.join_trip(text, text) to authenticated;

-- Table access for signed-in users (see grants.sql)
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.trips, public.trip_members, public.currencies, public.locations,
  public.trip_stops, public.spending_types, public.spendings
  to authenticated;
grant execute on function public.is_trip_member(uuid) to authenticated;
grant execute on function public.join_trip(text, text) to authenticated;
