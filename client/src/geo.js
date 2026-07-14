// Small geometry helpers shared by the route editor and the live map.
// All points are Leaflet-order [lat, lng].

const EARTH_RADIUS_M = 6371000
const toRad = (d) => (d * Math.PI) / 180

/** Great-circle distance in metres. */
export function distanceM([aLat, aLng], [bLat, bLng]) {
  const dLat = toRad(bLat - aLat)
  const dLng = toRad(bLng - aLng)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h))
}

/**
 * Project `p` onto the segment a→b, returning the closest point on it.
 *
 * Works in flat lat/lng space with a cosine correction on longitude. Over the
 * few hundred metres a route segment spans, the error is negligible — and far
 * smaller than the tolerance we compare against.
 */
function closestOnSegment(p, a, b) {
  const scale = Math.cos(toRad(p[0]))
  const ax = a[1] * scale
  const ay = a[0]
  const bx = b[1] * scale
  const by = b[0]
  const px = p[1] * scale
  const py = p[0]

  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  if (lenSq === 0) return a

  // How far along a→b the projection falls, clamped to the segment.
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq
  t = Math.max(0, Math.min(1, t))

  return [ay + t * dy, (ax + t * dx) / scale]
}

/**
 * Snap a clicked point onto the route line.
 *
 * A stop clicked slightly off the road lands exactly on the route, which keeps
 * the map honest and makes "has the bus reached it" reliable. Returns the
 * snapped point and how far along the route it sits, so stops can be ordered.
 */
export function snapToLine(point, line) {
  if (line.length === 0) return { point, seq: 0 }
  if (line.length === 1) return { point: line[0], seq: 0 }

  let best = { point: line[0], distance: Infinity, seq: 0 }
  let travelled = 0

  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]
    const b = line[i]
    const candidate = closestOnSegment(point, a, b)
    const d = distanceM(point, candidate)

    if (d < best.distance) {
      best = {
        point: candidate,
        distance: d,
        // Metres from the start of the route — a natural sort key.
        seq: Math.round(travelled + distanceM(a, candidate)),
      }
    }

    travelled += distanceM(a, b)
  }

  return { point: best.point, seq: best.seq }
}

/**
 * Work out the bus's speed from two consecutive GPS fixes.
 *
 * The browser exposes `coords.speed` from the GPS chip, but on real devices it
 * is very often null — at low speed, on a poor fix, or simply because the
 * platform does not populate it. Overspeed detection depends on having a speed,
 * so when the browser will not give us one we derive it: distance travelled
 * between fixes, over the time between them.
 *
 * Returns null when it cannot be trusted: too little time elapsed (the result
 * would explode), or an implausible value from a GPS jump.
 *
 * @param {{lat: number, lng: number, at: number}} from Previous fix (`at` in ms).
 * @param {{lat: number, lng: number, at: number}} to Current fix.
 */
export function speedBetween(from, to) {
  const seconds = (to.at - from.at) / 1000

  // Two fixes on top of each other in time tell us nothing, and dividing by a
  // near-zero interval produces nonsense.
  if (seconds < 1) return null

  const metres = distanceM([from.lat, from.lng], [to.lat, to.lng])
  const kmh = (metres / seconds) * 3.6

  // A stationary bus jittering on a poor fix can appear to move a few metres a
  // second. Anything above a plausible road speed is a GPS jump, not a bus.
  if (kmh > 150) return null

  return kmh
}

/** How close the bus must come for a stop to count as reached. */
export const STOP_REACHED_M = 60

/** True once any ping on the trail has come within STOP_REACHED_M of the stop. */
export function hasReached(stop, trail) {
  return trail.some((p) => distanceM(p, [stop.lat, stop.lng]) <= STOP_REACHED_M)
}
