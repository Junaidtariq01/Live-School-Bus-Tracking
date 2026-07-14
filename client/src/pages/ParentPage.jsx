import { useEffect, useState } from 'react'
import {
  KeyRound, Bus, Gauge, Clock, ShieldCheck, GraduationCap, LogOut, TriangleAlert, History, Route,
  Navigation, MapPin,
} from 'lucide-react'
import { supabase } from '@/supabaseClient'
import { useLiveTrips } from '@/useLiveTrips'
import { useAlerts } from '@/useAlerts'
import { loadCompletedTrips } from '@/tripSummary'
import { SPEED_LIMIT_KMH } from '@/constants'
import { hasReached } from '@/geo'
import TripMap from '@/TripMap'
import TripSummaryCard from '@/TripSummaryCard'
import StopList from '@/StopList'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'

export default function ParentPage() {
  const { trips, loading } = useLiveTrips()
  const alerts = useAlerts()
  const [code, setCode] = useState('')
  const [student, setStudent] = useState(null)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [past, setPast] = useState([])
  const [openTrip, setOpenTrip] = useState(null)
  const [showHistory, setShowHistory] = useState(false)
  const [focusNonce, setFocusNonce] = useState(0)
  // Re-render each minute so the countdown to arrival stays truthful between
  // pings, rather than freezing on whatever it said when the last one landed.
  const [, setTick] = useState(0)

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    if (showHistory && student) {
      loadCompletedTrips({ busId: student.bus_id }).then(setPast)
    }
  }, [showHistory, student])

  async function submit(e) {
    e.preventDefault()
    setError('')
    setChecking(true)

    const { data, error: lookupError } = await supabase
      .from('students')
      .select(
        'id, name, class_name, bus_id, stop_id, stops(id, name, eta_minutes), buses(plate, driver_name, routes(name))'
      )
      .eq('parent_code', code.trim().toUpperCase())
      .maybeSingle()

    setChecking(false)

    if (lookupError) return setError(lookupError.message)
    if (!data) return setError('No child found for that code.')

    setStudent(data)
  }

  function signOut() {
    setStudent(null)
    setCode('')
    setError('')
  }

  if (!student) {
    return (
      <div className="flex h-full items-center justify-center px-6">
        <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <h2 className="text-sm font-medium">Track your child's bus</h2>
            <p className="text-xs text-muted-foreground">
              Enter the code from your child's bus pass.
            </p>
          </div>

          <div className="flex gap-2">
            <Input
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="AYESHA24"
              className="font-mono uppercase"
            />
            <Button type="submit" size="icon" disabled={!code.trim() || checking}>
              <KeyRound />
            </Button>
          </div>

          {error && <p className="text-xs text-destructive">{error}</p>}

          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <ShieldCheck className="size-3" />
            You will only ever see the bus your child rides.
          </p>
        </form>
      </div>
    )
  }

  // Scoped by the child, not by a plate the parent typed: they cannot look up
  // anyone else's bus. Alerts and history are filtered the same way.
  const mine = trips.filter((t) => t.bus_id === student.bus_id)
  const trip = mine[0] ?? null

  // The parent wants to know when *their child* gets off, not when the bus
  // finishes its route. So the ETA is to the child's own stop — using the
  // driving time OSRM measured to that stop when the route was drawn. Falls
  // back to the whole route only if the child has no stop assigned.
  //
  // Read off the student, not the trip: where a child gets off is a fact about
  // the child, and must still show when the bus is parked.
  const myStop =
    trip?.stops?.find((s) => s.id === student.stop_id) ?? student.stops ?? null

  const minutesToArrival = myStop?.eta_minutes ?? trip?.routes?.planned_minutes ?? null

  const departedAt = trip ? new Date(trip.started_at) : null
  const eta =
    departedAt && minutesToArrival != null
      ? new Date(departedAt.getTime() + minutesToArrival * 60000)
      : null
  const minutesAway = eta ? Math.round((eta - Date.now()) / 60000) : null
  const reachedMyStop = myStop && trip ? hasReached(myStop, trip.trail) : false
  const myAlerts = alerts.filter((a) => a.trips?.bus_id === student.bus_id)
  const speeding = (trip?.last?.speed_kmh ?? 0) > SPEED_LIMIT_KMH

  return (
    <div className="grid h-full grid-cols-1 md:grid-cols-[320px_1fr]">
      <aside className="flex flex-col gap-3 overflow-y-auto border-r p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <GraduationCap className="size-3.5 shrink-0" />
              {student.name}
            </p>
            <p className="text-xs text-muted-foreground">{student.class_name}</p>
          </div>
          <Button variant="ghost" size="icon-xs" onClick={signOut} title="Sign out">
            <LogOut />
          </Button>
        </div>

        {/* The bus is on its way. The thing a parent actually wants to know,
            so it sits at the top. */}
        {trip && (
          <Card size="sm" className="border-l-2 border-l-green-600">
            <CardContent className="flex flex-col gap-2">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <Navigation className="size-3.5" />
                The bus has left
              </p>

              <div className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                <span>
                  Departed {departedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                </span>

                {reachedMyStop ? (
                  <span className="font-medium text-green-700 dark:text-green-500">
                    Reached {myStop.name}
                  </span>
                ) : eta ? (
                  <>
                    <span className="font-medium text-foreground">
                      {myStop ? `Arrives at ${myStop.name}` : 'Arrives'} ~
                      {eta.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                    </span>
                    <span>
                      {minutesAway > 0 ? `${minutesAway} min away` : 'Due now'}
                      {!myStop && ' · end of route'}
                    </span>
                  </>
                ) : (
                  <span>Arrival time unavailable for this route.</span>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        <Separator />

        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Bus className="size-3.5" /> Bus
          </span>
          <Badge variant="secondary" className="font-mono">
            {student.buses?.plate ?? '—'}
          </Badge>
        </div>

        {/* Read off the bus, not the trip, so the route still shows when the
            bus is parked. */}
        <div className="flex items-start justify-between gap-2">
          <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Route className="size-3.5" /> Route
          </span>
          <span className="text-right text-xs">
            {trip?.routes?.name ?? student.buses?.routes?.name ?? 'Not assigned'}
          </span>
        </div>

        {/* Where the child actually gets off. A fact about the child, so it
            shows whether or not a bus is currently running. */}
        <div className="flex items-start justify-between gap-2">
          <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            <MapPin className="size-3.5" /> Drop-off
          </span>
          <span className="text-right text-xs">
            {myStop ? (
              <>
                <span className="font-medium">{myStop.name}</span>
                {myStop.eta_minutes != null && (
                  <span className="block text-[10px] text-muted-foreground">
                    {myStop.eta_minutes} min into the route
                  </span>
                )}
              </>
            ) : (
              <span className="text-muted-foreground">Not set</span>
            )}
          </span>
        </div>

        {loading ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : !trip ? (
          <Card size="sm">
            <CardContent className="flex flex-col gap-1">
              <p className="text-sm font-medium">Not on the road</p>
              <p className="text-xs text-muted-foreground">
                {student.name}'s bus has no trip running. It will appear here the
                moment the driver starts.
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card
            size="sm"
            role="button"
            tabIndex={0}
            onClick={() => setFocusNonce((n) => n + 1)}
            onKeyDown={(e) => e.key === 'Enter' && setFocusNonce((n) => n + 1)}
            className="cursor-pointer transition-shadow hover:ring-2 hover:ring-foreground/20"
          >
            <CardContent className="flex flex-col gap-3">
              {speeding ? (
                <Badge variant="destructive" className="w-fit">
                  <TriangleAlert className="size-3" /> Overspeeding
                </Badge>
              ) : (
                <Badge variant="secondary" className="w-fit">On the road</Badge>
              )}

              <p className="text-xs text-muted-foreground">{trip.buses?.driver_name}</p>

              <div className="flex flex-col gap-1.5 text-[11px] text-muted-foreground">
                <span
                  className={`flex items-center gap-1.5 ${speeding ? 'font-medium text-destructive' : ''}`}
                >
                  <Gauge className="size-3" />
                  {trip.last?.speed_kmh != null
                    ? `${trip.last.speed_kmh.toFixed(0)} km/h`
                    : 'Speed unavailable'}
                </span>
                <span className="flex items-center gap-1.5">
                  <Clock className="size-3" />
                  Updated{' '}
                  {trip.last ? new Date(trip.last.captured_at).toLocaleTimeString() : '—'}
                </span>
              </div>

              {trip.stops?.length > 0 && (
                <>
                  <Separator />
                  <StopList
                    stops={trip.stops}
                    trail={trip.trail}
                    startedAt={trip.started_at}
                    highlightStopId={student.stop_id}
                  />
                </>
              )}
            </CardContent>
          </Card>
        )}

        {myAlerts.length > 0 && (
          <>
            <Separator />
            <h2 className="flex items-center gap-1.5 text-sm font-medium">
              <TriangleAlert className="size-3.5" /> Alerts
            </h2>
            {myAlerts.slice(0, 5).map((a) => (
              <div key={a.id} className="flex flex-col gap-0.5 border-l-2 border-destructive pl-2">
                <span className="text-[11px] text-destructive">{a.detail}</span>
                <span className="text-[10px] text-muted-foreground">
                  {new Date(a.created_at).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </>
        )}

        <Separator />

        <Button
          size="xs"
          variant="ghost"
          className="w-fit"
          onClick={() => setShowHistory((v) => !v)}
        >
          <History /> {showHistory ? 'Hide history' : 'Past trips'}
        </Button>

        {showHistory && (
          <>
            {past.length === 0 && (
              <p className="text-xs text-muted-foreground">No completed trips yet.</p>
            )}
            {past.map((t) => (
              <div key={t.id} className="flex flex-col gap-2">
                <button
                  onClick={() => setOpenTrip(openTrip === t.id ? null : t.id)}
                  className="text-left text-[11px] text-muted-foreground hover:text-foreground"
                >
                  {new Date(t.started_at).toLocaleString()}
                </button>
                {openTrip === t.id && <TripSummaryCard tripId={t.id} />}
              </div>
            ))}
          </>
        )}
      </aside>

      <div className="min-h-0">
        <TripMap
          trips={mine}
          focusTripId={trip?.id ?? null}
          focusNonce={focusNonce}
          onSelectTrip={() => setFocusNonce((n) => n + 1)}
        />
      </div>
    </div>
  )
}
