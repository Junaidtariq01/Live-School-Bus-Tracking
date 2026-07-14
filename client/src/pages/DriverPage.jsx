import { useEffect, useState } from 'react'
import {
  Play, Square, Bus, Radio, User, FlaskConical, Route, TriangleAlert, MapPinCheck, RotateCcw,
} from 'lucide-react'
import { supabase } from '@/supabaseClient'
import { useAlerts } from '@/useAlerts'
import { SPEED_LIMIT_KMH } from '@/constants'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'

function initials(name = '') {
  return name.split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase()
}

export default function DriverPage({
  trip, pingCount, speedKmh, simulated, arrived, onStart, onEnd, onReturn, error,
}) {
  const [buses, setBuses] = useState([])
  // Which bus this driver is. In a real build it comes from their login.
  const [busId, setBusId] = useState(null)
  const alerts = useAlerts()

  useEffect(() => {
    supabase
      .from('buses')
      .select('id, plate, driver_name, routes(name)')
      .order('plate')
      .then(({ data }) => {
        setBuses(data ?? [])
        setBusId((current) => current ?? data?.[0]?.id ?? null)
      })
  }, [])

  const bus = buses.find((b) => b.id === busId) ?? null
  const running = Boolean(trip)
  const speeding = (speedKmh ?? 0) > SPEED_LIMIT_KMH
  // Only this driver's own alerts — not the whole fleet's.
  const myAlerts = alerts.filter((a) => a.trips?.bus_id === busId)

  return (
    <div className="mx-auto grid h-full w-full max-w-4xl grid-cols-1 items-center gap-10 px-6 md:grid-cols-[1fr_auto]">
      <div className="flex flex-col items-center gap-6">
        {/* Arrived at the destination. The bus waits here until the driver
            decides — it does not spring back to the start on its own. */}
        {arrived && (
          <Card className="w-full max-w-sm">
            <CardContent className="flex flex-col items-center gap-4 text-center">
              <MapPinCheck className="size-8" />
              <div>
                <p className="text-sm font-medium">Destination reached</p>
                <p className="text-xs text-muted-foreground">
                  End the trip, or drive the route back.
                </p>
              </div>

              <div className="flex gap-2">
                <Button size="sm" onClick={onReturn}>
                  <RotateCcw /> Return trip
                </Button>
                <Button size="sm" variant="outline" onClick={onEnd}>
                  <Square /> End trip
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* At the wheel, the number matters more than the history: show the
            current speed large, and turn it red the instant it is over. */}
        {running && !arrived && (
          <div className="flex flex-col items-center">
            <span
              className={`text-5xl font-semibold tabular-nums ${speeding ? 'text-destructive' : ''}`}
            >
              {speedKmh != null ? speedKmh.toFixed(0) : '—'}
            </span>
            <span className="text-xs text-muted-foreground">km/h</span>

            {speeding && (
              <Badge variant="destructive" className="mt-2 animate-pulse">
                <TriangleAlert className="size-3" />
                Slow down — limit is {SPEED_LIMIT_KMH}
              </Badge>
            )}
          </div>
        )}

        {!arrived && (
          <Button
            onClick={() => (running ? onEnd() : onStart(bus.id))}
            disabled={!bus}
            className="size-40 rounded-full [&_svg]:size-12"
            variant={running ? 'outline' : 'default'}
          >
            {running ? <Square /> : <Play className="ml-1" />}
          </Button>
        )}

        <div className="flex flex-col items-center gap-2">
          {!arrived && (
            <p className="text-sm font-medium">
              {running ? 'Trip in progress' : 'Ready to start'}
            </p>
          )}

          {running && (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Radio className="size-3 animate-pulse" />
              {pingCount} location{pingCount === 1 ? '' : 's'} sent
            </span>
          )}

          {running && simulated && (
            <Badge variant="outline" className="mt-1">
              <FlaskConical className="size-3" /> Simulated route
            </Badge>
          )}

          {!running && (
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 text-muted-foreground"
              disabled={!bus}
              onClick={() => onStart(bus.id, { simulate: true })}
            >
              <FlaskConical />
              Simulate route
            </Button>
          )}

          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
      </div>

      <Card className="w-full md:w-72">
        <CardContent className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <Avatar size="lg">
              <AvatarFallback>
                {bus ? initials(bus.driver_name) : <User className="size-4" />}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{bus?.driver_name ?? '—'}</p>
              <p className="text-xs text-muted-foreground">Driver</p>
            </div>
          </div>

          <Separator />

          <div className="flex items-center justify-between gap-2">
            <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <Bus className="size-3.5" /> Bus
            </span>

            {running ? (
              <Badge variant="secondary" className="font-mono">{bus?.plate ?? '—'}</Badge>
            ) : (
              <select
                value={busId ?? ''}
                onChange={(e) => setBusId(e.target.value)}
                className="rounded-md border border-input bg-transparent px-2 py-1 font-mono text-xs outline-none focus-visible:border-ring"
              >
                {buses.map((b) => (
                  <option key={b.id} value={b.id}>{b.plate}</option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-start justify-between gap-2">
            <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <Route className="size-3.5" /> Route
            </span>
            <span className="text-right text-xs">{bus?.routes?.name ?? 'Not assigned'}</span>
          </div>

          {myAlerts.length > 0 && (
            <>
              <Separator />
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <TriangleAlert className="size-3.5" /> Recent alerts
              </span>

              {myAlerts.slice(0, 3).map((a) => (
                <div key={a.id} className="flex flex-col gap-0.5 border-l-2 border-destructive pl-2">
                  <span className="text-[11px] text-destructive">{a.detail}</span>
                  <span className="text-[10px] text-muted-foreground">
                    {new Date(a.created_at).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
