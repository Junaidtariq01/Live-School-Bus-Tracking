-- ============================================================================
-- Safe School Bus Kashmir — Stops along a route
-- ============================================================================
-- A stop is a real place: a school gate, a chowk, the corner where children
-- wait. It belongs to the route, and is placed by hand rather than derived,
-- because the position carries meaning no algorithm can recover.
--
-- Note this is distinct from `stop_events`, which records where a bus *did*
-- stop. This table is the plan; that one is the observation.
-- ============================================================================

create table stops (
  id         uuid primary key default gen_random_uuid(),
  route_id   uuid not null references routes (id) on delete cascade,
  name       text not null,
  lat        double precision not null,
  lng        double precision not null,
  -- Order along the route, so the sidebar lists them in travel order.
  seq        int not null default 0,
  created_at timestamptz not null default now()
);

create index idx_stops_route_seq on stops (route_id, seq);

alter table stops enable row level security;

create policy "allow all - stops" on stops for all using (true) with check (true);
