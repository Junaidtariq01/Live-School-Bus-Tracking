-- ============================================================================
-- Safe School Bus Kashmir — Retire a trip on page unload
-- ============================================================================
-- Refreshing the tab used to strand a trip: the row stayed `active` with
-- nothing feeding it pings, so the dashboard showed a bus going nowhere until
-- the staleness check caught up a minute later.
--
-- The fix is to close the trip on the way out, using `navigator.sendBeacon` —
-- the one request a browser guarantees to deliver during unload. But sendBeacon
-- can only issue a POST, and PostgREST needs a PATCH to update a row. A
-- function sidesteps that: PostgREST exposes it at /rpc/end_trip, which is a
-- POST, and it does the update server-side.
-- ============================================================================

create or replace function end_trip(trip_id uuid)
returns void
language sql
as $$
  update trips
  set status = 'cancelled',
      ended_at = coalesce(ended_at, now())
  where id = trip_id
    and status = 'active';
$$;
