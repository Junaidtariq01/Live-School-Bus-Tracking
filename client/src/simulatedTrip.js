import { supabase } from './supabaseClient'
import { simulateRoute } from './simulateRoute'
import { SPEED_LIMIT_KMH } from './constants'

/**
 * Run a simulated trip for one bus, end to end.
 *
 * Writes the same `trips`, `pings` and `alerts` rows a real driver's phone
 * would — nothing downstream can tell the difference. Returns a stop function
 * that halts the feed and closes the trip.
 */
export async function startSimulatedTrip(busId, { onPing } = {}) {
  const { data: bus, error: busError } = await supabase
    .from('buses')
    .select('id, plate, routes(id, path_geojson)')
    .eq('id', busId)
    .single()

  if (busError) throw busError

  const coords = bus.routes?.path_geojson?.coordinates
  if (!coords?.length) throw new Error(`${bus.plate} has no route to simulate.`)

  // One active trip per bus: close anything already running for it.
  await supabase
    .from('trips')
    .update({ status: 'cancelled', ended_at: new Date().toISOString() })
    .eq('bus_id', busId)
    .eq('status', 'active')

  const { data: trip, error: tripError } = await supabase
    .from('trips')
    .insert({ bus_id: busId, route_id: bus.routes.id, status: 'active' })
    .select()
    .single()

  if (tripError) throw tripError

  // One alert per crossing of the limit, not one per ping above it.
  let overspeeding = false

  async function sendPing(lat, lng, speedKmh) {
    await supabase.from('pings').insert({
      trip_id: trip.id,
      lat,
      lng,
      speed_kmh: speedKmh,
    })

    onPing?.(trip.id)

    const over = speedKmh > SPEED_LIMIT_KMH
    if (over && !overspeeding) {
      overspeeding = true
      await supabase.from('alerts').insert({
        trip_id: trip.id,
        type: 'overspeed',
        detail: `${speedKmh.toFixed(0)} km/h in a ${SPEED_LIMIT_KMH} km/h zone`,
      })
    } else if (!over && overspeeding) {
      overspeeding = false
    }
  }

  // Buses on a fleet demo should not all overspeed in lockstep, so stagger
  // which ones misbehave and where.
  const willSpeed = Math.random() < 0.5

  let stopFeed = simulateRoute(coords, {
    speedKmh: 28 + Math.random() * 8,
    speedingKmh: willSpeed ? 72 : null,
    intervalMs: 2000,
    onPosition: ({ lat, lng, speedKmh }) => sendPing(lat, lng, speedKmh),
    // Turn round and come back, so a fleet demo keeps running.
    onArrived: () => {
      stopFeed = simulateRoute(coords, {
        speedKmh: 28 + Math.random() * 8,
        speedingKmh: willSpeed ? 72 : null,
        intervalMs: 2000,
        reverse: true,
        onPosition: ({ lat, lng, speedKmh }) => sendPing(lat, lng, speedKmh),
      })
    },
  })

  return {
    tripId: trip.id,
    plate: bus.plate,
    async stop() {
      stopFeed?.()
      await supabase
        .from('trips')
        .update({ status: 'completed', ended_at: new Date().toISOString() })
        .eq('id', trip.id)
    },
    /** Halt the feed. Used on unload, where nothing async can be awaited. */
    halt() {
      stopFeed?.()
    },
  }
}

/**
 * Close a trip while the page is being torn down.
 *
 * A normal request is abandoned when the tab goes away — which is how a refresh
 * used to strand a trip as `active` with nothing feeding it, leaving a bus on
 * the dashboard going nowhere until the staleness check caught up a minute
 * later. `sendBeacon` is the one request a browser guarantees to deliver during
 * unload.
 *
 * It can only send a POST, though, and updating a row through PostgREST needs a
 * PATCH. Hence the `end_trip` function (migration 0008): PostgREST exposes it
 * at /rpc/end_trip, which *is* a POST, and it does the update server-side.
 */
export function beaconEndTrip(tripId) {
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY
  const url = `${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/end_trip?apikey=${key}`

  // sendBeacon cannot set headers, so the key rides in the query string. It is
  // the publishable key, which is public by design.
  const blob = new Blob([JSON.stringify({ trip_id: tripId })], {
    type: 'application/json',
  })

  return navigator.sendBeacon(url, blob)
}
