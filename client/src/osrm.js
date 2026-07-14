// Snap a set of clicked points to the real road network.
//
// Uses the public OSRM demo server: free, no key, but explicitly a demo — rate
// limited and no uptime guarantee. That is acceptable here because it is only
// called when a route is *drawn*, and the road-following path is then stored in
// `routes.path_geojson`. The live tracking and the simulator read that column
// and never touch the network.

const OSRM = 'https://router.project-osrm.org/route/v1/driving'

/**
 * @param {number[][]} points Leaflet-order [lat, lng] pairs, start first.
 * @returns {Promise<{coordinates: number[][], distance: number, duration: number, snapped: boolean}>}
 *   `coordinates` are GeoJSON-order [lng, lat]. `snapped` is false if OSRM could
 *   not be reached and the straight line through the clicks was used instead.
 */
export async function snapToRoads(points) {
  // OSRM wants lng,lat pairs separated by semicolons.
  const path = points.map(([lat, lng]) => `${lng},${lat}`).join(';')
  const url = `${OSRM}/${path}?overview=full&geometries=geojson`

  const straightLine = {
    coordinates: points.map(([lat, lng]) => [lng, lat]),
    distance: 0,
    duration: 0,
    snapped: false,
  }

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) return straightLine

    const body = await res.json()
    if (body.code !== 'Ok' || !body.routes?.length) return straightLine

    const route = body.routes[0]
    return {
      coordinates: route.geometry.coordinates,
      distance: route.distance,
      duration: route.duration,
      snapped: true,
    }
  } catch {
    // Offline, blocked, rate-limited, timed out — keep the user's clicks rather
    // than failing the save outright.
    return straightLine
  }
}

/**
 * How long the drive from the start of the route to each stop takes, by road.
 *
 * Routes *through* the stops as waypoints: OSRM returns one leg per hop, and
 * the running total of those legs is the arrival time at each stop. Asked once
 * when the route is drawn and stored, so a parent's ETA is a lookup at runtime
 * with no network call to fail.
 *
 * @param {number[]} start Leaflet-order [lat, lng] — the route's origin.
 * @param {{lat: number, lng: number}[]} stops In travel order.
 * @returns {Promise<(number|null)[]>} Minutes to each stop, aligned with `stops`.
 *   All null if OSRM could not be reached.
 */
export async function stopEtas(start, stops) {
  if (stops.length === 0) return []

  const waypoints = [
    `${start[1]},${start[0]}`,
    ...stops.map((s) => `${s.lng},${s.lat}`),
  ].join(';')

  try {
    const res = await fetch(`${OSRM}/${waypoints}?overview=false`, {
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) return stops.map(() => null)

    const body = await res.json()
    if (body.code !== 'Ok' || !body.routes?.length) return stops.map(() => null)

    let cumulativeSeconds = 0
    return body.routes[0].legs.map((leg) => {
      cumulativeSeconds += leg.duration
      return Math.round(cumulativeSeconds / 60)
    })
  } catch {
    return stops.map(() => null)
  }
}
