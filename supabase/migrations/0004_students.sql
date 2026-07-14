-- ============================================================================
-- Safe School Bus Kashmir — Students, and parent-scoped access
-- ============================================================================
-- Until now the Parent page let anyone type any plate and watch that bus. A
-- parent should only ever see the bus their own child rides.
--
-- A student links a child to the bus they ride. The parent holds a code that
-- identifies them; entering it reveals that child's bus and nothing else.
-- ============================================================================

create table students (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid references schools (id) on delete cascade,
  bus_id       uuid references buses (id) on delete set null,
  name         text not null,
  class_name   text,
  parent_name  text,
  parent_phone text,
  -- What the parent types in to see their child's bus. Unique per family.
  parent_code  text not null unique,
  created_at   timestamptz not null default now()
);

create index idx_students_parent_code on students (parent_code);

alter table students enable row level security;

-- Hackathon-permissive, like the rest. The stricter policy this is standing in
-- for is at the bottom of 0001_schema.sql: with real auth, a parent's SELECT on
-- students/trips/pings is constrained to rows where the student's parent_id
-- matches auth.uid(). Today the scoping is enforced in the client only, which
-- is a demo shortcut, not a security boundary.
create policy "allow all - students" on students for all using (true) with check (true);

-- ----------------------------------------------------------------------------
-- Seed: two children, one on each bus.
-- ----------------------------------------------------------------------------
insert into students (school_id, bus_id, name, class_name, parent_name, parent_code)
values
  (
    '11111111-1111-1111-1111-111111111111',
    '33333333-3333-3333-3333-333333333333',   -- JK01A-1234
    'Ayesha Mir', 'Class 4', 'Faisal Mir', 'AYESHA24'
  ),
  (
    '11111111-1111-1111-1111-111111111111',
    '44444444-4444-4444-4444-444444444444',   -- JK01A-5678
    'Zaid Khan', 'Class 6', 'Ruksana Khan', 'ZAID26'
  );
