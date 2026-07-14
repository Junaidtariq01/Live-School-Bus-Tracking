// Walks a GeoJSON LineString at a constant speed, emitting a position every
// tick — the same shape the browser's Geolocation API hands us, so the app
// cannot tell a simulated trip from a real one.

const EARTH_RADIUS_M = 6371000

function toRad(deg) {
  return (deg * Math.PI) / 180
}

/** Great-circle distance in metres. */
function distance([aLat, aLng], [bLat, bLng]) {
  const dLat = toRad(bLat - aLat)
  const dLng = toRad(bLng - aLng)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h))
}

function lerp([aLat, aLng], [bLat, bLng], t) {
  return [aLat + (bLat - aLat) * t, aLng + (bLng - aLng) * t]
}

/**
 * Resample a sparse route into evenly spaced points.
 *
 * The seeded route is only 5 corners; stepping straight through them would
 * teleport the bus. This lays down a point every `stepMetres` along the line
 * so the marker glides.
 *
 * @param {number[][]} coords GeoJSON [lng, lat] pairs
 * @returns {number[][]} [lat, lng] pairs
 */
export function densify(coords, stepMetres) {
  const points = coords.map(([lng, lat]) => [lat, lng])
  if (points.length < 2) return points

  const out = [points[0]]

  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1]
    const to = points[i]
    const segment = distance(from, to)
    const steps = Math.max(1, Math.round(segment / stepMetres))

    for (let s = 1; s <= steps; s++) {
      out.push(lerp(from, to, s / steps))
    }
  }

  return out
}

/**
 * Drive a bus along `coords`, calling `onPosition({ lat, lng, speedKmh })` every
 * `intervalMs`. Returns a stop function.
 *
 * Stops on reaching the destination and calls `onArrived` — a real bus does not
 * teleport back to the start, so the driver is asked what to do next.
 *
 * If `speedingKmh` is given, the bus speeds up to it over the middle third of
 * the route — enough to cross a 60 km/h limit and exercise the alert path.
 *
 * `reverse` drives the route backwards, for the return journey.
 */
export function simulateRoute(
  coords,
  { speedKmh = 30, speedingKmh = null, intervalMs = 2000, reverse = false, onPosition, onArrived }
) {
  const metresPerTick = ((speedKmh * 1000) / 3600) * (intervalMs / 1000)
  const path = densify(coords, metresPerTick)
  if (reverse) path.reverse()

  const speedFrom = Math.floor(path.length * 0.4)
  const speedTo = Math.floor(path.length * 0.6)

  let i = 0
  const timer = setInterval(() => {
    if (i >= path.length) {
      clearInterval(timer)
      onArrived?.()
      return
    }

    const speeding = speedingKmh != null && i >= speedFrom && i < speedTo
    const base = speeding ? speedingKmh : speedKmh

    const [lat, lng] = path[i]
    // Jitter the speed a little so the demo doesn't look like a metronome.
    onPosition({ lat, lng, speedKmh: base + (Math.random() * 8 - 4) })
    i++
  }, intervalMs)

  return () => clearInterval(timer)
}
