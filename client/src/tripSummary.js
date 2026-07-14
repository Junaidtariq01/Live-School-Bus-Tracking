import { supabase } from './supabaseClient'
import { SPEED_LIMIT_KMH } from './constants'

const EARTH_RADIUS_M = 6371000
const toRad = (d) => (d * Math.PI) / 180

function metresBetween(a, b) {
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h))
}

/**
 * Summarise a finished trip from the pings it recorded.
 *
 * Derived rather than stored: the pings are the record of what happened, so
 * there is nothing to keep in sync and no migration needed.
 */
export async function loadTripSummary(tripId) {
  const { data: pings, error } = await supabase
    .from('pings')
    .select('lat, lng, speed_kmh, captured_at')
    .eq('trip_id', tripId)
    .order('captured_at', { ascending: true })

  if (error) throw error
  if (!pings?.length) {
    return { distanceKm: 0, durationMin: 0, avgSpeedKmh: 0, topSpeedKmh: 0, overspeedCount: 0, pings: 0 }
  }

  let distanceM = 0
  for (let i = 1; i < pings.length; i++) {
    distanceM += metresBetween(pings[i - 1], pings[i])
  }

  const startedAt = new Date(pings[0].captured_at)
  const endedAt = new Date(pings.at(-1).captured_at)
  const durationMin = (endedAt - startedAt) / 60000

  const speeds = pings.map((p) => p.speed_kmh).filter((s) => s != null)
  const topSpeedKmh = speeds.length ? Math.max(...speeds) : 0

  // Average over the distance actually covered, not the mean of the readings:
  // a bus idling at a stop would otherwise drag the average down misleadingly.
  const avgSpeedKmh = durationMin > 0 ? distanceM / 1000 / (durationMin / 60) : 0

  // Count crossings of the limit, not readings above it, to match how alerts
  // are raised.
  let overspeedCount = 0
  let over = false
  for (const s of speeds) {
    if (s > SPEED_LIMIT_KMH && !over) {
      overspeedCount++
      over = true
    } else if (s <= SPEED_LIMIT_KMH) {
      over = false
    }
  }

  return {
    distanceKm: distanceM / 1000,
    durationMin,
    avgSpeedKmh,
    topSpeedKmh,
    overspeedCount,
    pings: pings.length,
  }
}

/** Completed trips, newest first. `busId` scopes it to one bus (for a parent). */
export async function loadCompletedTrips({ busId = null, limit = 10 } = {}) {
  let query = supabase
    .from('trips')
    .select('id, started_at, ended_at, bus_id, buses(plate, driver_name), routes(name)')
    .in('status', ['completed', 'cancelled'])
    .order('started_at', { ascending: false })
    .limit(limit)

  if (busId) query = query.eq('bus_id', busId)

  const { data, error } = await query
  if (error) throw error
  return data ?? []
}
