-- ============================================================================
-- Safe School Bus Kashmir — Assign each bus its own route
-- ============================================================================
-- Until now every bus fell back to "the school's first route". A bus runs one
-- fixed route, so make that explicit: the driver no longer picks, and the map
-- can draw the correct planned line per bus.
-- ============================================================================

alter table buses
  add column route_id uuid references routes (id) on delete set null;

-- ----------------------------------------------------------------------------
-- A second route so the two buses are actually distinguishable.
-- Rainawari -> Hazratbal, along the north of Dal Lake.
-- ----------------------------------------------------------------------------
insert into routes (
  id, school_id, name, path_geojson,
  start_lat, start_lng, end_lat, end_lng, planned_minutes
)
values (
  '55555555-5555-5555-5555-555555555555',
  '11111111-1111-1111-1111-111111111111',
  'Rainawari - Hazratbal Route',
  '{
    "type": "LineString",
    "coordinates": [
      [74.8180, 34.0940],
      [74.8240, 34.1010],
      [74.8300, 34.1080],
      [74.8360, 34.1160],
      [74.8420, 34.1250]
    ]
  }'::jsonb,
  34.0940, 74.8180,
  34.1250, 74.8420,
  30
);

-- ----------------------------------------------------------------------------
-- Assign: each bus gets one route.
-- ----------------------------------------------------------------------------
update buses
set route_id = '22222222-2222-2222-2222-222222222222'   -- Lal Chowk - Dal Gate
where id = '33333333-3333-3333-3333-333333333333';      -- JK01A-1234

update buses
set route_id = '55555555-5555-5555-5555-555555555555'   -- Rainawari - Hazratbal
where id = '44444444-4444-4444-4444-444444444444';      -- JK01A-5678
