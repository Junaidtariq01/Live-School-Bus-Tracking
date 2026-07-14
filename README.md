<h1 align="center">VISION CODERZ</h1>

<p align="center"><strong>Safe School Bus — Kashmir</strong></p>

<p align="center">
  Live school bus tracking that needs nothing but the driver's phone.
</p>

---

## The problem

Ask any parent in Srinagar what happens between the school gate and their front
door and the honest answer is: nobody knows. The bus leaves at some point. It
arrives at some point. In between there is a forty minute hole, and the only way
to fill it is to phone the driver — who is driving.

The obvious fix is a GPS tracker in every bus. That is also why the problem is
still here. A hardware tracker costs money per bus, needs a SIM, needs someone to
fit it, and needs someone to replace it when it dies. Multiply that by a fleet,
and by every school, and the idea quietly dies in a budget meeting.

But the driver is already carrying a GPS receiver. It is in his pocket. It has a
data connection and a screen, and it cost nothing extra.

## The idea

**The driver's phone is the tracker.**

He opens a web page and presses one button. The browser's Geolocation API starts
reporting his position, the app writes it to a database, and everyone who is
allowed to see that bus sees it move — the school on a fleet map, the parent on a
map with exactly one bus on it.

No app to install. No hardware to buy. No SIM to provision. If a driver changes
phone, he opens the page on the new one.

That constraint — *browser only, no hardware* — shaped everything below.

## What it does

There are three people in this story, so there are three screens.

### The school

Every bus that is running, on one map, in real time. The sidebar lists each one
with its driver, its route, its current speed, and the stops it has already
reached. A speeding bus turns red before anyone has to ask.

![School dashboard](client/public/Screenshot%202026-07-14%20024833.png)

### The parent

A parent types the code from their child's bus pass. They see that bus. They do
not see any other bus, and there is nothing they could type that would show them
one — the code resolves to a child, the child has a bus, and that is the end of
it.

Once inside: where the bus is, when it left, and when it reaches **their child's
stop** — not the end of the route, which is a different question and not the one
they are asking.

![Parent view](client/public/Screenshot%202026-07-14%20024847.png)

### The driver

One button. That is deliberate. A driver is about to drive; the interface should
not be a form. Press it, grant location once, and go. His speed is shown large
enough to read at a glance, and turns red if he is over the limit.

![Driver view](client/public/Screenshot%202026-07-14%20024853.png)

## How it works

```
Driver's phone                 Supabase                  School / Parent
──────────────                 ────────                  ───────────────
watchPosition()  ── ping ──▶   pings   ───────────────▶  map + sidebar
                               trips                     (Realtime + poll)
                               alerts  ◀── overspeed
```

Everything hangs off one table. `pings` is the raw GPS heartbeat — a row every few
seconds carrying a position and a speed. Every other feature is derived from it:

- The **trail** on the map is those pings joined in order.
- A stop is **reached** when any ping came within 60 m of it.
- The **trip summary** — distance, average speed, top speed — is computed from the
  pings on demand, not stored.
- An **alert** is written when a ping crosses the speed limit.

Keeping one source of truth meant the features could not disagree with each
other, and nothing had to be kept in sync.

**Routes** are drawn by the school by clicking a start and a destination on a map.
Those clicks go to OSRM, which snaps them to the actual road network and returns
the real driving path and duration. So the dashed line on the map follows roads,
not a straight line between two pins — and the arrival time a parent sees is a
real road-network estimate rather than a guess.

**Stops** are placed by hand, because a bus stop is a real place: a school gate, a
chowk, the corner where children wait. No algorithm recovers that from a line. A
click that lands slightly off the road is snapped onto the route, so the stop
sits exactly on the path the bus drives.

### Built with

React · Vite · Leaflet · Tailwind · shadcn/ui · Supabase (Postgres + Realtime) · OSRM

## Running it

```bash
cd client
npm install
npm run dev
```

You need a Supabase project. Put its URL and publishable key in
`client/.env.local`:

```
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
```

Then run the files in `supabase/migrations/` in order, in the Supabase SQL editor,
and turn on Realtime for the `pings` and `trips` tables under
**Database → Replication**.

Note that geolocation only works on `localhost` or over HTTPS — a phone opening a
plain `http://` address on your LAN will be given nothing by the browser.

There is a **Simulate route** button on the driver screen, and a fleet simulator
on the school screen. They walk a bus along its real route and write the same rows
a real phone would, which is how the whole thing was built and demonstrated
without a bus.

## What went wrong on the way

The interesting part. Most of these were not what we expected.

**The map was blank, and the code was right.** The bus marker had a size of zero.
Leaflet's `divIcon` will happily render an icon with no dimensions, and it simply
is not there. Nothing errors. We spent a long time convinced the data was missing
before thinking to check whether the marker had a width.

**Tailwind quietly broke Leaflet.** Tailwind's CSS reset sets
`img { max-width: 100% }`, which overrides the fixed sizes Leaflet needs for its
own markers. Two libraries that each work perfectly, that do not work together,
and neither of which complains.

**Switching tabs killed the trip.** Navigating from Driver to Map unmounted the
driver screen, which cancelled the GPS watch and wiped the trip from memory —
while the trip was still `active` in the database. Fixed by lifting that state
above the tabs and keeping the pages mounted. It taught us where state actually
belongs: not in the component that happens to be displaying it.

**The page loaded forever, with no error.** A failed Supabase query returned
`undefined`, an early `return` skipped the line that cleared the loading flag, and
the spinner span forever. A failed query and a slow one looked identical from the
outside. The loading state is now landed in a `finally`, and errors are shown
rather than swallowed. A silent failure is worse than a loud one.

**Refreshing the tab left a ghost bus.** A trip opens when the driver starts and
closes when he stops — but a refresh does neither. The row stayed `active` with
nothing feeding it, so the dashboard showed a bus going nowhere. The fix needed
`navigator.sendBeacon`, the only request a browser guarantees to deliver while the
page is dying. Except `sendBeacon` can only send a POST, and updating a row needs
a PATCH — so the first attempt silently did nothing. A Postgres function exposed
as an RPC endpoint (which *is* a POST) closed the gap. A staleness check sits
behind it as a backstop, because a phone that loses signal never gets to send
anything at all.

**The browser will not tell you how fast you are going.** `coords.speed` is
frequently `null` on real devices — at low speed, on a poor fix, or for no reason
at all. Overspeeding is one of our headline features, and it would have silently
never fired on a real bus while working perfectly in every test we ran. Speed is
now derived from consecutive pings when the browser withholds it, with guards so
that a GPS jump does not report a bus doing 3,000 km/h.

**Simulating a fleet meant making it misbehave.** Four buses speeding in perfect
unison at identical speeds looks exactly like what it is. They now cruise at
slightly different speeds, and only some of them speed.

## What is not done

Being straight about this is more useful than pretending otherwise.

**Access control is enforced in the browser, not the database.** A parent sees
only their child's bus because the interface only ever asks for that bus. But the
underlying rows are readable — Row Level Security is switched on for every table
with a permissive policy, ready to be tightened but not yet tightened. Making it
real means Supabase Auth and per-row policies keyed to a parent's identity. The
schema was designed for that, and the stricter policy is written out in the
migration, commented, waiting.

**The phone has to stay awake.** `watchPosition` stops when the screen locks. A
driver pockets his phone and the bus disappears. The Wake Lock API is the answer,
and it is not wired up yet.

## Where this goes

- **Deviation alerts.** The planned route is already stored and the actual path is
  already recorded. Comparing the two is the natural next step — a bus that is not
  where it should be is the thing parents are actually afraid of.
- **Long-stop detection.** The `stop_events` table exists and is unused. A bus
  standing still somewhere it should not be, for longer than it should be, is
  worth knowing about.
- **SOS.** The `alerts` table already carries the type. A driver in trouble should
  be able to press one thing.
- **Attendance.** If the app knows the bus reached a stop, and knows which children
  get off there, it is a short step to knowing whether they actually did.
- **Offline queueing.** Connectivity in Kashmir is patchy. Pings should queue on the
  device and flush when signal returns, instead of being lost.

---

<p align="center"><sub>Vision Coderz</sub></p>
# Live-School-Bus-Tracking
