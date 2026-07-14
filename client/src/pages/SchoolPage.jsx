import { useCallback, useEffect, useState } from 'react'
import {
  Bus, Gauge, CircleDot, Route, PencilLine, TriangleAlert, History, Settings2, ChevronLeft,
  FlaskConical,
} from 'lucide-react'
import { supabase } from '@/supabaseClient'
import { useLiveTrips } from '@/useLiveTrips'
import { useAlerts } from '@/useAlerts'
import { loadCompletedTrips } from '@/tripSummary'
import { SPEED_LIMIT_KMH } from '@/constants'
import TripMap from '@/TripMap'
import RouteEditor from '@/RouteEditor'
import TripSummaryCard from '@/TripSummaryCard'
import StopList from '@/StopList'
import FleetSim from '@/FleetSim'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'

function since(iso) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000))
  return mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`
}

export default function SchoolPage() {
  const { trips, loading, error } = useLiveTrips()
  const alerts = useAlerts()
  const [buses, setBuses] = useState([])
  const [editing, setEditing] = useState(null)
  // 'live' | 'fleet' | 'history'
  const [view, setView] = useState('live')
  const [past, setPast] = useState([])
  const [openTrip, setOpenTrip] = useState(null)
  // The bus the map is zoomed to. The nonce lets the same bus be re-focused
  // after the user has panned away from it.
  const [focus, setFocus] = useState({ id: null, nonce: 0 })
  // The fleet simulator is a demo tool, not a feature a school should see by
  // default — a school admin has no business fabricating bus movements.
  const [showSim, setShowSim] = useState(false)

  const focusTrip = (id) => setFocus((f) => ({ id, nonce: f.nonce + 1 }))

  const [students, setStudents] = useState([])

  const loadFleet = useCallback(async () => {
    const [{ data: busData }, { data: studentData }] = await Promise.all([
      supabase
        .from('buses')
        .select('id, plate, driver_name, school_id, routes(id, name)')
        .order('plate'),
      supabase
        .from('students')
        .select('id, name, stop_id, buses(plate, routes(stops(id, name, seq, eta_minutes)))')
        .order('name'),
    ])

    setBuses(busData ?? [])
    setStudents(studentData ?? [])
  }, [])

  useEffect(() => {
    loadFleet()
  }, [loadFleet])

  async function assignStop(studentId, stopId) {
    // Optimistic: the select should not lag behind the click.
    setStudents((prev) =>
      prev.map((s) => (s.id === studentId ? { ...s, stop_id: stopId } : s))
    )
    await supabase.from('students').update({ stop_id: stopId }).eq('id', studentId)
  }

  useEffect(() => {
    if (view === 'history') loadCompletedTrips().then(setPast)
  }, [view])

  if (editing) {
    return (
      <RouteEditor
        bus={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null)
          loadFleet()
        }}
      />
    )
  }

  return (
    <div className="grid h-full grid-cols-1 md:grid-cols-[320px_1fr]">
      <aside className="flex flex-col gap-3 overflow-y-auto border-r p-4">
        {view !== 'live' ? (
          <Button
            size="xs"
            variant="ghost"
            className="w-fit"
            onClick={() => { setView('live'); setOpenTrip(null) }}
          >
            <ChevronLeft /> Back to live
          </Button>
        ) : (
          <div className="flex gap-1">
            <Button size="xs" variant="ghost" onClick={() => setView('fleet')}>
              <Settings2 /> Manage routes
            </Button>
            <Button size="xs" variant="ghost" onClick={() => setView('history')}>
              <History /> History
            </Button>
          </div>
        )}

        {view === 'live' && (
          <>
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-medium">Active buses</h2>
              <Badge variant="secondary">{trips.length}</Badge>
            </div>

            {error && <p className="text-xs text-destructive">{error}</p>}
            {loading && !error && <p className="text-xs text-muted-foreground">Loading…</p>}
            {!loading && !error && trips.length === 0 && (
              <p className="text-xs text-muted-foreground">
                No buses are running. Start a trip from the Driver page.
              </p>
            )}

            {trips.map((trip) => {
              const speed = trip.last?.speed_kmh
              const speeding = (speed ?? 0) > SPEED_LIMIT_KMH

              return (
                <Card
                  key={trip.id}
                  size="sm"
                  role="button"
                  tabIndex={0}
                  onClick={() => focusTrip(trip.id)}
                  onKeyDown={(e) => e.key === 'Enter' && focusTrip(trip.id)}
                  className={`cursor-pointer transition-shadow hover:ring-2 hover:ring-foreground/20 ${
                    focus.id === trip.id ? 'ring-2 ring-blue-600' : ''
                  }`}
                >
                  <CardContent className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 font-mono text-sm font-medium">
                        <Bus className="size-3.5" />
                        {trip.buses?.plate}
                      </span>
                      <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                        <CircleDot className="size-2.5 animate-pulse" />
                        {since(trip.started_at)}
                      </span>
                    </div>

                    <p className="text-xs text-muted-foreground">{trip.buses?.driver_name}</p>
                    {trip.routes?.name && (
                      <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        <Route className="size-3" />
                        {trip.routes.name}
                      </p>
                    )}

                    <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                      <span
                        className={`flex items-center gap-1 ${speeding ? 'font-medium text-destructive' : ''}`}
                      >
                        <Gauge className="size-3" />
                        {speed != null ? `${speed.toFixed(0)} km/h` : '—'}
                      </span>
                      <span>{trip.trail.length} pings</span>
                    </div>

                    {trip.stops?.length > 0 && (
                      <>
                        <Separator className="my-1" />
                        <StopList
                          stops={trip.stops}
                          trail={trip.trail}
                          startedAt={trip.started_at}
                        />
                      </>
                    )}
                  </CardContent>
                </Card>
              )
            })}

            {alerts.length > 0 && (
              <>
                <Separator className="my-1" />
                <h2 className="flex items-center gap-1.5 text-sm font-medium">
                  <TriangleAlert className="size-3.5" /> Alerts
                </h2>

                {alerts.slice(0, 8).map((a) => (
                  <div key={a.id} className="flex flex-col gap-0.5 border-l-2 border-destructive pl-2">
                    <span className="font-mono text-[11px] font-medium">
                      {a.trips?.buses?.plate ?? 'Bus'}
                    </span>
                    <span className="text-[11px] text-destructive">{a.detail}</span>
                    <span className="text-[10px] text-muted-foreground">
                      {new Date(a.created_at).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </>
            )}
          </>
        )}

        {view === 'fleet' && (
          <>
            <Button
              size="xs"
              variant="ghost"
              className="w-fit text-muted-foreground"
              onClick={() => setShowSim((v) => !v)}
            >
              <FlaskConical />
              {showSim ? 'Hide simulator' : 'Show simulator'}
            </Button>

            {/* Hidden, not unmounted: tearing the simulator down would kill any
                trips it is currently driving. */}
            <div className={showSim ? '' : 'hidden'}>
              <FleetSim buses={buses} />
            </div>

            <Separator className="my-1" />

            <h2 className="text-sm font-medium">Fleet</h2>
            {buses.map((bus) => (
              <div key={bus.id} className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-medium">{bus.plate}</p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {bus.routes?.name ?? 'No route assigned'}
                  </p>
                </div>
                <Button size="xs" variant="ghost" onClick={() => setEditing(bus)}>
                  <PencilLine />
                  {bus.routes ? 'Redraw' : 'Set route'}
                </Button>
              </div>
            ))}

            <Separator className="my-1" />

            {/* Which stop each child gets off at. This is what makes a parent's
                ETA about their own child rather than the end of the line. */}
            <h2 className="text-sm font-medium">Students</h2>

            {students.length === 0 && (
              <p className="text-xs text-muted-foreground">No students.</p>
            )}

            {students.map((s) => {
              const stops = s.buses?.routes?.stops ?? []

              return (
                <div key={s.id} className="flex flex-col gap-1">
                  <p className="text-xs font-medium">{s.name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {s.buses?.plate ?? 'No bus'}
                  </p>

                  {stops.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">
                      This bus has no stops yet.
                    </p>
                  ) : (
                    <select
                      value={s.stop_id ?? ''}
                      onChange={(e) => assignStop(s.id, e.target.value || null)}
                      className="rounded-md border border-input bg-transparent px-2 py-1 text-xs outline-none focus-visible:border-ring"
                    >
                      <option value="">Drops off at…</option>
                      {[...stops]
                        .sort((a, b) => a.seq - b.seq)
                        .map((stop) => (
                          <option key={stop.id} value={stop.id}>
                            {stop.name}
                            {stop.eta_minutes != null && ` (${stop.eta_minutes} min)`}
                          </option>
                        ))}
                    </select>
                  )}
                </div>
              )
            })}
          </>
        )}

        {view === 'history' && (
          <>
            <h2 className="text-sm font-medium">Completed trips</h2>
            {past.length === 0 && (
              <p className="text-xs text-muted-foreground">No completed trips yet.</p>
            )}

            {past.map((t) => (
              <div key={t.id} className="flex flex-col gap-2">
                <button
                  onClick={() => setOpenTrip(openTrip === t.id ? null : t.id)}
                  className="flex items-center justify-between text-left"
                >
                  <span className="font-mono text-xs font-medium">{t.buses?.plate}</span>
                  <span className="text-[10px] text-muted-foreground">
                    {new Date(t.started_at).toLocaleString()}
                  </span>
                </button>

                {openTrip === t.id && <TripSummaryCard tripId={t.id} />}
              </div>
            ))}
          </>
        )}
      </aside>

      <div className="min-h-0">
        <TripMap
          trips={trips}
          focusTripId={focus.id}
          focusNonce={focus.nonce}
          onSelectTrip={focusTrip}
        />
      </div>
    </div>
  )
}
