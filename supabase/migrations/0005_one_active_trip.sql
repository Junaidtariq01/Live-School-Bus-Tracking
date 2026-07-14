-- ============================================================================
-- Safe School Bus Kashmir — One active trip per bus
-- ============================================================================
-- A bus cannot be driving two routes at once, but nothing stopped a second
-- trip being started while one was already running: the first was never ended,
-- it just sat `active` forever. The School dashboard then listed the same bus
-- twice, and the map stacked two markers on it.
--
-- Enforce the rule where it belongs — in the database, not the UI.
-- ============================================================================

-- Close out any trips already stranded in this state, keeping the newest per
-- bus. Without this the unique index below cannot be created.
update trips t
set status = 'cancelled',
    ended_at = coalesce(ended_at, now())
where status = 'active'
  and exists (
    select 1
    from trips newer
    where newer.bus_id = t.bus_id
      and newer.status = 'active'
      and newer.started_at > t.started_at
  );

-- At most one active trip per bus. Partial, so completed and cancelled trips
-- are unconstrained — a bus accumulates as many of those as it likes.
create unique index idx_one_active_trip_per_bus
  on trips (bus_id)
  where status = 'active';
