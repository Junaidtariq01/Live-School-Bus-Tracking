import { useEffect, useRef, useState } from 'react'
import { Bus, School, Users } from 'lucide-react'
import { supabase } from './supabaseClient'
import { LiveTripsProvider } from './useLiveTrips'
import { simulateRoute } from './simulateRoute'
import { beaconEndTrip } from './simulatedTrip'
import { SPEED_LIMIT_KMH } from './constants'
import { speedBetween } from './geo'
import DriverPage from './pages/DriverPage'
import SchoolPage from './pages/SchoolPage'
import ParentPage from './pages/ParentPage'
import { Button } from '@/components/ui/button'

const TABS = [
  { id: 'school', label: 'School', icon: School },
  { id: 'parent', label: 'Parent', icon: Users },
  { id: 'driver', label: 'Driver', icon: Bus },
]

export default function App() {
  const [tab, setTab] = useState('school')
  const [trip, setTrip] = useState(null)
  const [pingCount, setPingCount] = useState(0)
  const [speedKmh, setSpeedKmh] = useState(null)
  const [error, setError] = useState('')
  const [simulated, setSimulated] = useState(false)
  // The bus has reached the destination and is waiting on the driver.
  const [arrived, setArrived] = useState(false)
  // Whatever is currently feeding us positions — a GPS watch or the simulator.
  const stopFeedRef = useRef(null)
  // Kept so the return leg can drive the same route backwards.
  const routeCoordsRef = useRef(null)
  // The previous GPS fix, for deriving speed when the browser withholds it.
  const lastFixRef = useRef(null)
  // Whether the bus is currently over the limit, so one crossing raises one alert.
  const overspeedingRef = useRef(false)

  useEffect(() => {
    return () => stopFeedRef.current?.()
  }, [])

  // A driver refreshing or closing the tab mid-trip would otherwise leave it
  // `active` with nothing reporting — a bus stuck on the dashboard going
  // nowhere. A beacon is the only request delivered as the page dies.
  useEffect(() => {
    if (!trip) return

    function retire() {
      stopFeedRef.current?.()
      beaconEndTrip(trip.id)
    }

    window.addEventListener('pagehide', retire)
    return () => window.removeEventListener('pagehide', retire)
  }, [trip])

  async function handleStart(busId, { simulate = false } = {}) {
    setError('')
    if (!simulate && !('geolocation' in navigator)) return setError('This device has no GPS.')

    // A bus runs its own assigned route.
    const { data: bus, error: busError } = await supabase
      .from('buses')
      .select('id, routes(id, path_geojson)')
      .eq('id', busId)
      .single()

    if (busError) return setError(busError.message)

    const route = bus.routes
    if (!route) return setError('This bus has no route assigned.')

    const coords = route.path_geojson?.coordinates
    if (simulate && !coords?.length) return setError('This route has no path to simulate.')

    // A bus can only be on one trip at a time. Close out anything left running
    // — a tab closed mid-trip, say — rather than stacking a second active trip
    // on the same bus and showing it twice on the dashboard.
    await supabase
      .from('trips')
      .update({ status: 'cancelled', ended_at: new Date().toISOString() })
      .eq('bus_id', busId)
      .eq('status', 'active')

    const { data, error } = await supabase
      .from('trips')
      .insert({ bus_id: busId, route_id: route.id, status: 'active' })
      .select()
      .single()

    if (error) return setError(error.message)
    setTrip(data)
    setPingCount(0)
    setSpeedKmh(null)
    setSimulated(simulate)
    setArrived(false)
    overspeedingRef.current = false
    lastFixRef.current = null

    if (simulate) {
      routeCoordsRef.current = coords
      driveSimulation(data.id, coords, false)
    } else {
      lastFixRef.current = null

      const watchId = navigator.geolocation.watchPosition(
        ({ coords: c, timestamp }) => {
          const fix = { lat: c.latitude, lng: c.longitude, at: timestamp }

          // Prefer the GPS chip's own reading — it is Doppler-derived and more
          // accurate than anything we can compute. But it is null on real
          // devices far more often than not, and overspeed detection depends on
          // having a speed, so fall back to deriving it from the last fix.
          const reported =
            typeof c.speed === 'number' && c.speed >= 0 ? c.speed * 3.6 : null
          const speedKmh =
            reported ?? (lastFixRef.current ? speedBetween(lastFixRef.current, fix) : null)

          lastFixRef.current = fix
          sendPing(data.id, c.latitude, c.longitude, speedKmh)
        },
        (geoErr) => setError(geoErr.message),
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
      )
      stopFeedRef.current = () => navigator.geolocation.clearWatch(watchId)
    }
  }

  /**
   * Feeds pings exactly like the GPS path does — the rest of the app, and the
   * database, cannot tell the difference. The bus speeds up over the middle of
   * the route so overspeeding actually occurs and the alert path is
   * demonstrable without waiting for a real bus to misbehave.
   */
  function driveSimulation(tripId, coords, reverse) {
    stopFeedRef.current = simulateRoute(coords, {
      speedKmh: 30,
      speedingKmh: 72,
      intervalMs: 2000,
      reverse,
      onPosition: ({ lat, lng, speedKmh }) => sendPing(tripId, lat, lng, speedKmh),
      // The bus has reached the destination. Hold it there and let the driver
      // decide — a real bus does not spring back to the start.
      onArrived: () => {
        stopFeedRef.current = null
        setSpeedKmh(0)
        setArrived(true)
      },
    })
  }

  /** Drive the route back the other way. */
  function handleReturn() {
    if (!trip || !routeCoordsRef.current) return
    setArrived(false)
    overspeedingRef.current = false
    driveSimulation(trip.id, routeCoordsRef.current, true)
  }

  async function sendPing(tripId, lat, lng, speedKmh) {
    const { error } = await supabase
      .from('pings')
      .insert({ trip_id: tripId, lat, lng, speed_kmh: speedKmh })

    if (error) setError(error.message)
    else setPingCount((n) => n + 1)

    // The driver needs to see their own speed, not just be told off after the
    // fact — a warning with no number on it is no use at the wheel.
    setSpeedKmh(speedKmh)

    // Raise an alert when the bus *crosses* the limit, not once per ping while
    // it stays over: two minutes at 70 km/h is one overspeeding event, and a
    // feed that repeats it every few seconds is unreadable. Rearms once the
    // bus drops back under.
    if (speedKmh == null) return

    const over = speedKmh > SPEED_LIMIT_KMH
    if (over && !overspeedingRef.current) {
      overspeedingRef.current = true
      await supabase.from('alerts').insert({
        trip_id: tripId,
        type: 'overspeed',
        detail: `${speedKmh.toFixed(0)} km/h in a ${SPEED_LIMIT_KMH} km/h zone`,
      })
    } else if (!over && overspeedingRef.current) {
      overspeedingRef.current = false
    }
  }

  async function handleEnd() {
    if (!trip) return
    stopFeedRef.current?.()
    stopFeedRef.current = null

    const { error } = await supabase
      .from('trips')
      .update({ status: 'completed', ended_at: new Date().toISOString() })
      .eq('id', trip.id)

    if (error) return setError(error.message)
    setTrip(null)
    setSimulated(false)
    setSpeedKmh(null)
    setArrived(false)
    routeCoordsRef.current = null
  }

  return (
    <LiveTripsProvider>
      <div className="flex h-screen flex-col">
        <header className="flex shrink-0 items-center justify-between border-b px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Bus className="size-4" />
            <span className="text-sm font-medium tracking-tight">Safe School Bus</span>
          </div>

          <nav className="flex gap-1">
            {TABS.map(({ id, label, icon: Icon }) => (
              <Button
                key={id}
                size="sm"
                variant={tab === id ? 'secondary' : 'ghost'}
                onClick={() => setTab(id)}
              >
                <Icon />
                {label}
              </Button>
            ))}
          </nav>
        </header>

        {/* All three stay mounted: switching tabs must not kill the driver's GPS
            watch or the map's realtime subscription. */}
        <main className="min-h-0 flex-1">
          <div className={`h-full ${tab === 'school' ? '' : 'hidden'}`}>
            <SchoolPage />
          </div>
          <div className={`h-full ${tab === 'parent' ? '' : 'hidden'}`}>
            <ParentPage />
          </div>
          <div className={`h-full ${tab === 'driver' ? '' : 'hidden'}`}>
            <DriverPage
              trip={trip}
              pingCount={pingCount}
              speedKmh={speedKmh}
              simulated={simulated}
              arrived={arrived}
              onStart={handleStart}
              onEnd={handleEnd}
              onReturn={handleReturn}
              error={error}
            />
          </div>
        </main>
      </div>
    </LiveTripsProvider>
  )
}
