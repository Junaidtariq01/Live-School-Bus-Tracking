-- ============================================================================
-- Safe School Bus Kashmir — Per-stop arrival times, and a child's own stop
-- ============================================================================
-- The ETA a parent was shown was "departure + the whole route's duration",
-- which answers "when does the bus finish its route" — not "when does my child
-- get off". Only the second one matters to them.
--
-- So: each stop records how long the drive to it takes from the start of the
-- route (asked of OSRM once, when the route is drawn, and stored — no network
-- call at runtime). And a student names the stop they get off at.
-- ============================================================================

-- Minutes from the start of the route to this stop, by road.
alter table stops
  add column eta_minutes int;

-- Where this child leaves the bus.
alter table students
  add column stop_id uuid references stops (id) on delete set null;
