import { Fragment, useEffect, useMemo, useRef } from 'react'
import { MapContainer, TileLayer, Circle, Marker, Polyline, Tooltip, useMap } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { SPEED_LIMIT_KMH } from '@/constants'
import { hasReached } from '@/geo'

const SRINAGAR = [34.0837, 74.8302]

// A bus glyph and the plate, instead of Leaflet's blue pin. Leaflet injects
// this HTML outside React, so the icon is an inline SVG string (not a lucide
// component) and the styling lives in index.css. The size must be real, or the
// marker collapses to nothing.
const ICON_W = 96
const ICON_H = 26

// lucide's `bus` glyph, inlined.
const BUS_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/>
  <path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/>
  <circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/>
</svg>`

function plateIcon(plate, { speeding, focused }) {
  const classes = [
    'bus-plate-icon',
    speeding && 'is-speeding',
    focused && 'is-focused',
  ].filter(Boolean).join(' ')

  return L.divIcon({
    className: classes,
    html: `<span>${BUS_SVG}${plate}</span>`,
    iconSize: [ICON_W, ICON_H],
    iconAnchor: [ICON_W / 2, ICON_H / 2],
  })
}

/**
 * Take the jitter out of the drawn trail with a moving average.
 *
 * Purely cosmetic, and deliberately render-only: the raw pings stay in the
 * database untouched, so the speed readout, the overspeed threshold and the
 * trip summary's distance all keep reading exactly what was recorded. Only the
 * line on the screen is smoothed.
 */
function smooth(points, window = 3) {
  if (points.length < window) return points

  const half = Math.floor(window / 2)

  return points.map((point, i) => {
    // Leave the endpoints alone so the line still starts and ends on the bus.
    if (i < half || i >= points.length - half) return point

    let lat = 0
    let lng = 0
    for (let k = i - half; k <= i + half; k++) {
      lat += points[k][0]
      lng += points[k][1]
    }
    return [lat / window, lng / window]
  })
}

/**
 * Frame the buses on screen — but only when *which* buses are shown changes,
 * never on every ping. Refitting per ping would re-zoom the map continuously
 * (and steadily pull back as the trail grows), fighting the user's own pan and
 * zoom. So: fit once per set of buses, then leave the viewport alone.
 */
function FitToTrips({ trips }) {
  const map = useMap()
  const key = trips.map((t) => t.id).sort().join(',')
  const fittedRef = useRef(null)

  useEffect(() => {
    // Only refit when the set of buses changes — not on every ping, which
    // would re-zoom continuously and fight the user's own panning.
    if (fittedRef.current === key) return

    // Frame the planned route *and* where the bus actually is. Framing only
    // the route hides a bus that has wandered off it — which is precisely the
    // case you most need to see.
    const points = trips.flatMap((t) => [...(t.planned ?? []), ...t.trail])
    if (points.length === 0) return

    fittedRef.current = key
    map.fitBounds(L.latLngBounds(points).pad(0.2))
  }, [key, trips, map])

  return null
}

/**
 * Fly to one bus when it is selected in the sidebar.
 *
 * Separate from FitToTrips on purpose: that one deliberately holds the viewport
 * still, so focusing has to be its own explicit action. Keyed on `focusNonce`
 * rather than the id, so clicking the same bus twice zooms to it again after
 * you have panned away.
 */
function FocusTrip({ trips, focusTripId, focusNonce }) {
  const map = useMap()

  useEffect(() => {
    if (!focusTripId) return

    const trip = trips.find((t) => t.id === focusTripId)
    const at = trip?.trail.at(-1)
    if (!at) return

    map.flyTo(at, 16, { duration: 0.8 })
    // Only when the selection changes — not as the bus moves, which would
    // yank the map on every ping.
  }, [focusNonce]) // eslint-disable-line react-hooks/exhaustive-deps

  return null
}

// A Leaflet map created inside a hidden tab measures itself as 0x0 and stays
// blank once shown. Re-measure whenever the container resizes.
function ResizeOnShow() {
  const map = useMap()
  useEffect(() => {
    const el = map.getContainer()
    const ro = new ResizeObserver(() => map.invalidateSize())
    ro.observe(el)
    return () => ro.disconnect()
  }, [map])
  return null
}

export default function TripMap({ trips, focusTripId = null, focusNonce = 0, onSelectTrip }) {
  return (
    <MapContainer
      center={SRINAGAR}
      zoom={13}
      zoomControl={false}
      className="h-full w-full"
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />

      {trips.map((trip) => {
        const at = trip.trail.at(-1)
        const planned = trip.planned ?? []
        const speeding = (trip.last?.speed_kmh ?? 0) > SPEED_LIMIT_KMH
        const focused = trip.id === focusTripId

        return (
          <Fragment key={trip.id}>
            {/* The route the bus is meant to follow: a faint dashed guide, so
                the solid trail above it reads as "where it actually went". */}
            {planned.length > 1 && (
              <>
                <Polyline
                  positions={planned}
                  pathOptions={{ color: '#2563eb', weight: 4, opacity: 0.45, dashArray: '8 8' }}
                />

                {/* Start: hollow. End: filled. */}
                <Circle
                  center={planned[0]}
                  radius={45}
                  pathOptions={{ color: '#2563eb', weight: 3, opacity: 1, fillColor: '#fff', fillOpacity: 1 }}
                >
                  <Tooltip>Start — {trip.routes?.name ?? 'route'}</Tooltip>
                </Circle>

                <Circle
                  center={planned.at(-1)}
                  radius={45}
                  pathOptions={{ color: '#fff', weight: 3, opacity: 1, fillColor: '#2563eb', fillOpacity: 1 }}
                >
                  <Tooltip>End — {trip.routes?.name ?? 'route'}</Tooltip>
                </Circle>
              </>
            )}

            {/* The path actually driven. A white casing underneath keeps it
                legible against colourful map tiles. */}
            {trip.trail.length > 1 && (
              <>
                <Polyline
                  positions={smooth(trip.trail)}
                  pathOptions={{ color: '#fff', weight: 7, opacity: 0.9, lineJoin: 'round', lineCap: 'round' }}
                />
                <Polyline
                  positions={smooth(trip.trail)}
                  pathOptions={{
                    color: speeding ? '#dc2626' : '#111827',
                    weight: 4,
                    opacity: 1,
                    lineJoin: 'round',
                    lineCap: 'round',
                  }}
                />
              </>
            )}

            {/* Stops along the route: grey until the bus reaches them. */}
            {(trip.stops ?? []).map((stop) => {
              const reached = hasReached(stop, trip.trail)
              return (
                <Circle
                  key={stop.id}
                  center={[stop.lat, stop.lng]}
                  radius={30}
                  pathOptions={{
                    color: '#fff',
                    weight: 2,
                    fillColor: reached ? '#16a34a' : '#6b7280',
                    fillOpacity: 1,
                  }}
                >
                  <Tooltip>{stop.name}</Tooltip>
                </Circle>
              )
            })}

            {/* No marker until the first fix arrives. */}
            {at && (
              <Marker
                position={at}
                icon={plateIcon(trip.buses?.plate ?? 'Bus', { speeding, focused })}
                eventHandlers={{ click: () => onSelectTrip?.(trip.id) }}
              >
                <Tooltip direction="top" offset={[0, -16]}>
                  {trip.buses?.driver_name ?? 'Unknown driver'}
                  {speeding && ` — ${trip.last.speed_kmh.toFixed(0)} km/h`}
                </Tooltip>
              </Marker>
            )}
          </Fragment>
        )
      })}

      <FitToTrips trips={trips} />
      <FocusTrip trips={trips} focusTripId={focusTripId} focusNonce={focusNonce} />
      <ResizeOnShow />
    </MapContainer>
  )
}
