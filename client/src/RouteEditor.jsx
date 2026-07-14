import { useEffect, useState } from 'react'
import { MapContainer, TileLayer, Circle, Polyline, Tooltip, useMapEvents } from 'react-leaflet'
import { MapPin, Undo2, Save, X } from 'lucide-react'
import 'leaflet/dist/leaflet.css'
import { supabase } from '@/supabaseClient'
import { snapToRoads, stopEtas } from '@/osrm'
import { snapToLine } from '@/geo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

const SRINAGAR = [34.0837, 74.8302]

function ClickToAdd({ onAdd }) {
  useMapEvents({ click: (e) => onAdd([e.latlng.lat, e.latlng.lng]) })
  return null
}

/**
 * Draw a route by clicking: first click is the start, last is the destination,
 * anything between is a waypoint the line bends through.
 */
export default function RouteEditor({ bus, onClose, onSaved }) {
  const [points, setPoints] = useState([])
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // The road-following path OSRM returns for the clicks so far.
  const [road, setRoad] = useState(null)
  const [snapping, setSnapping] = useState(false)

  // Stops placed along the route, in travel order.
  const [stops, setStops] = useState([])
  const [stopName, setStopName] = useState('')
  // While a stop is named and awaiting its click, the map places stops rather
  // than extending the route.
  const placingStop = stopName.trim().length > 0

  const start = points[0]
  const end = points.length > 1 ? points.at(-1) : null

  // Snap as the route is drawn, so the road path is visible before saving.
  useEffect(() => {
    if (points.length < 2) return setRoad(null)

    let cancelled = false
    setSnapping(true)

    snapToRoads(points).then((result) => {
      if (cancelled) return
      setRoad(result)
      setSnapping(false)
    })

    return () => {
      cancelled = true
    }
  }, [points])

  // What actually gets driven: the road path if OSRM gave us one, else the
  // straight line through the clicks.
  const line = road?.coordinates.map(([lng, lat]) => [lat, lng]) ?? points

  function handleMapClick(latlng) {
    if (!placingStop) return setPoints((prev) => [...prev, latlng])

    // Snap the click onto the route, so a stop clicked slightly off the road
    // still sits exactly on the line the bus drives.
    const { point, seq } = snapToLine(latlng, line)

    setStops((prev) =>
      [...prev, { name: stopName.trim(), lat: point[0], lng: point[1], seq }]
        .sort((a, b) => a.seq - b.seq)
    )
    setStopName('')
  }

  async function save() {
    setError('')
    if (points.length < 2) return setError('Click a start and a destination on the map.')

    setSaving(true)

    // GeoJSON is [lng, lat] — the reverse of Leaflet's order.
    const coordinates = road?.coordinates ?? points.map(([lat, lng]) => [lng, lat])
    const plannedMinutes = road?.duration ? Math.round(road.duration / 60) : null

    const { data: route, error: routeError } = await supabase
      .from('routes')
      .insert({
        school_id: bus.school_id,
        name: name.trim() || `${bus.plate} route`,
        path_geojson: { type: 'LineString', coordinates },
        start_lat: start[0],
        start_lng: start[1],
        end_lat: end[0],
        end_lng: end[1],
        planned_minutes: plannedMinutes,
      })
      .select()
      .single()

    if (routeError) {
      setSaving(false)
      return setError(routeError.message)
    }

    if (stops.length > 0) {
      // Ask OSRM once, now, how long the drive to each stop takes. Stored on
      // the stop so a parent's ETA is a lookup later, not a network call.
      const etas = await stopEtas(start, stops)

      const { error: stopsError } = await supabase
        .from('stops')
        .insert(
          stops.map((s, i) => ({ ...s, route_id: route.id, eta_minutes: etas[i] }))
        )

      if (stopsError) {
        setSaving(false)
        return setError(stopsError.message)
      }
    }

    const { error: busError } = await supabase
      .from('buses')
      .update({ route_id: route.id })
      .eq('id', bus.id)

    setSaving(false)
    if (busError) return setError(busError.message)

    onSaved()
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-3">
        <span className="text-sm font-medium">
          Route for <span className="font-mono">{bus.plate}</span>
        </span>

        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Route name"
          className="h-7 w-48"
        />

        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <MapPin className="size-3" />
          {points.length === 0
            ? 'Click the start point'
            : points.length === 1
              ? 'Now click the destination'
              : snapping
                ? 'Following roads…'
                : road?.snapped
                  ? `${(road.distance / 1000).toFixed(1)} km by road · ${Math.round(road.duration / 60)} min`
                  : 'Roads unavailable — straight line'}
        </span>

        <div className="ml-auto flex gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setPoints((p) => p.slice(0, -1))}
            disabled={!points.length}
          >
            <Undo2 /> Undo
          </Button>
          <Button size="sm" onClick={save} disabled={points.length < 2 || saving}>
            <Save /> {saving ? 'Saving…' : 'Save route'}
          </Button>
          <Button size="sm" variant="ghost" onClick={onClose}>
            <X /> Cancel
          </Button>
        </div>

        {error && <p className="w-full text-xs text-destructive">{error}</p>}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[260px_1fr]">
        <aside className="flex flex-col gap-3 overflow-y-auto border-r p-4">
          <h3 className="text-sm font-medium">Stops</h3>

          {points.length < 2 ? (
            <p className="text-xs text-muted-foreground">Draw the route first.</p>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <Input
                  value={stopName}
                  onChange={(e) => setStopName(e.target.value)}
                  placeholder="Stop name"
                  className="h-7"
                />
                <p className="text-[11px] text-muted-foreground">
                  {placingStop
                    ? 'Now click the map to place it.'
                    : 'Name a stop, then click where it is.'}
                </p>
              </div>

              {stops.length === 0 ? (
                <p className="text-xs text-muted-foreground">No stops yet.</p>
              ) : (
                stops.map((s, i) => (
                  <div key={i} className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <MapPin className="size-3 shrink-0 text-muted-foreground" />
                      <span className="truncate text-xs">{s.name}</span>
                    </span>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      onClick={() => setStops((prev) => prev.filter((_, k) => k !== i))}
                    >
                      <X />
                    </Button>
                  </div>
                ))
              )}
            </>
          )}
        </aside>

        <MapContainer center={SRINAGAR} zoom={13} className="h-full w-full">
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          <ClickToAdd onAdd={handleMapClick} />

          {/* The road-following path, or the straight line if OSRM is unreachable. */}
          {line.length > 1 && (
            <Polyline positions={line} pathOptions={{ color: '#2563eb', weight: 5, opacity: 0.8 }} />
          )}

          {/* The clicks themselves, so it is clear what shaped the route. */}
          {points.map((p, i) => (
            <Circle
              key={i}
              center={p}
              radius={15}
              pathOptions={{ color: '#2563eb', weight: 1, opacity: 0.5, fillOpacity: 0.5 }}
            />
          ))}

          {start && (
            <Circle
              center={start}
              radius={40}
              pathOptions={{ color: '#2563eb', weight: 3, fillColor: '#fff', fillOpacity: 1 }}
            >
              <Tooltip>Start</Tooltip>
            </Circle>
          )}

          {end && (
            <Circle
              center={end}
              radius={40}
              pathOptions={{ color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }}
            >
              <Tooltip>Destination</Tooltip>
            </Circle>
          )}

          {/* Stops, snapped onto the route line. */}
          {stops.map((s, i) => (
            <Circle
              key={i}
              center={[s.lat, s.lng]}
              radius={25}
              pathOptions={{ color: '#fff', weight: 2, fillColor: '#6b7280', fillOpacity: 1 }}
            >
              <Tooltip>{s.name}</Tooltip>
            </Circle>
          ))}
        </MapContainer>
      </div>
    </div>
  )
}
