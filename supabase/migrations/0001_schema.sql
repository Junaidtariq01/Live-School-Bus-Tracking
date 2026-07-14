-- ============================================================================
-- Safe School Bus Kashmir — Core Schema
-- ============================================================================
-- Plain double precision lat/lng columns are used everywhere (NOT PostGIS
-- geography types). Distance/route math (deviation checks, ETA, etc.) is
-- done on the frontend with Turf.js — the DB just stores coordinates.
-- PostGIS is NOT enabled. See the bottom of this file for the one-line
-- upgrade path if that ever changes.
-- ============================================================================

-- Required for gen_random_uuid()
create extension if not exists pgcrypto;

-- ============================================================================
-- 1. schools — the tenant that owns routes
-- ============================================================================
create table schools (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  city       text,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 2. routes — the plan a school defines up front
-- ============================================================================
create table routes (
  id              uuid primary key default gen_random_uuid(),
  school_id       uuid not null references schools (id) on delete cascade,
  name            text,
  path_geojson    jsonb,            -- drawn route line as GeoJSON LineString
  start_lat       double precision,
  start_lng       double precision,
  end_lat         double precision,
  end_lng         double precision,
  planned_minutes int,              -- expected trip duration
  created_at      timestamptz not null default now()
);

-- ============================================================================
-- 3. buses
-- ============================================================================
create table buses (
  id          uuid primary key default gen_random_uuid(),
  plate       text unique,
  driver_name text,
  school_id   uuid references schools (id) on delete cascade,
  created_at  timestamptz not null default now()
);

-- ============================================================================
-- 4. trips — one row per actual run of a route
-- ============================================================================
create table trips (
  id         uuid primary key default gen_random_uuid(),
  route_id   uuid references routes (id) on delete cascade,
  bus_id     uuid references buses (id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at   timestamptz,
  status     text not null default 'active'
             check (status in ('active', 'completed', 'cancelled'))
);

-- ============================================================================
-- 5. pings — raw GPS heartbeat, high volume
-- ============================================================================
create table pings (
  id          uuid primary key default gen_random_uuid(),
  trip_id     uuid not null references trips (id) on delete cascade,
  lat         double precision not null,
  lng         double precision not null,
  speed_kmh   double precision,
  captured_at timestamptz not null default now()
);

-- Pings are queried by trip and ordered by time constantly (live map + replay).
create index idx_pings_trip_captured on pings (trip_id, captured_at);

-- ============================================================================
-- 6. stop_events — where and how long a bus stopped (a conclusion, not a raw reading)
-- ============================================================================
create table stop_events (
  id                uuid primary key default gen_random_uuid(),
  trip_id           uuid not null references trips (id) on delete cascade,
  lat               double precision,
  lng               double precision,
  stopped_at        timestamptz,
  duration_seconds  int
);

-- ============================================================================
-- 7. alerts (OPTIONAL) — log of violations for the live feed
-- ============================================================================
create table alerts (
  id         uuid primary key default gen_random_uuid(),
  trip_id    uuid not null references trips (id) on delete cascade,
  type       text not null
             check (type in ('overspeed', 'deviation', 'long_stop', 'sos')),
  detail     text,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- Row Level Security
-- ============================================================================
-- RLS is enabled on every table so it shows up in the Supabase dashboard and
-- we can talk about the security model in the demo. For the hackathon, every
-- table gets a PERMISSIVE policy that allows all reads and writes so nothing
-- blocks the build. Swap these for the stricter policies below (commented
-- out) once real auth / parent accounts exist.
-- ============================================================================

alter table schools     enable row level security;
alter table routes      enable row level security;
alter table buses       enable row level security;
alter table trips       enable row level security;
alter table pings       enable row level security;
alter table stop_events enable row level security;
alter table alerts      enable row level security;

create policy "allow all - schools"     on schools     for all using (true) with check (true);
create policy "allow all - routes"      on routes      for all using (true) with check (true);
create policy "allow all - buses"       on buses       for all using (true) with check (true);
create policy "allow all - trips"       on trips       for all using (true) with check (true);
create policy "allow all - pings"       on pings       for all using (true) with check (true);
create policy "allow all - stop_events" on stop_events for all using (true) with check (true);
create policy "allow all - alerts"      on alerts      for all using (true) with check (true);

-- ============================================================================
-- STRICTER POLICIES (future work, DPDP compliance) — DO NOT RUN YET
-- ----------------------------------------------------------------------------
-- Goal: "a parent sees only their own child's active trip."
-- This assumes future tables/columns: a `students` table linking a child to
-- a school and a `parent_id` (auth.uid()), and a `student_id` on `trips` (or
-- a join table) identifying which child is on which trip.
--
-- drop policy "allow all - trips" on trips;
-- create policy "parents view their child's active trips"
--   on trips for select
--   using (
--     status = 'active'
--     and exists (
--       select 1
--       from students s
--       where s.id = trips.student_id
--         and s.parent_id = auth.uid()
--     )
--   );
--
-- drop policy "allow all - pings" on pings;
-- create policy "parents view pings for their child's active trip"
--   on pings for select
--   using (
--     exists (
--       select 1
--       from trips t
--       join students s on s.id = t.student_id
--       where t.id = pings.trip_id
--         and t.status = 'active'
--         and s.parent_id = auth.uid()
--     )
--   );
--
-- Similar scoped SELECT policies would be added for stop_events and alerts,
-- and INSERT/UPDATE on trips/pings/stop_events/alerts would be restricted to
-- a `driver` or `service_role` role instead of `using (true)`.
-- ============================================================================

-- ============================================================================
-- Switching to PostGIS later (not needed now — plain lat/lng is enough)
-- ----------------------------------------------------------------------------
-- create extension if not exists postgis;
-- ============================================================================
