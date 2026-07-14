import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from './supabaseClient'

const LiveTripsContext = createContext({ trips: [], loading: true, error: '' })

// How long a trip can go without a ping before it is treated as abandoned.
// Comfortably longer than a slow GPS fix (watchPosition's timeout is 15s), but
// short enough that a bus nobody is driving disappears promptly.
const ABANDONED_AFTER_MS = 90_000

/** Read the live fleet. Must be under a <LiveTripsProvider>. */
export function useLiveTrips() {
  return useContext(LiveTripsContext)
}

/**
 * Single source of truth for "what buses are moving right now".
 *
 * Held once at the app root and shared, so School and Parent render the same
 * positions from one query and one realtime subscription — a ping the driver
 * writes lands on both simultaneously.
 */
export function LiveTripsProvider({ children }) {
  const [trips, setTrips] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false

    async function load() {
      try {
        const { data: activeTrips, error: tripsError } = await supabase
          .from('trips')
          .select(
            'id, started_at, bus_id, buses(id, plate, driver_name), routes(id, name, planned_minutes, path_geojson, stops(id, name, lat, lng, seq, eta_minutes))'
          )
          .eq('status', 'active')
          .order('started_at', { ascending: false })

        if (tripsError) throw tripsError

        const ids = activeTrips.map((t) => t.id)

        // Skip the ping query when nothing is running: `.in()` against a uuid
        // column with an empty list is not a valid filter.
        let pings = []
        if (ids.length > 0) {
          const { data, error: pingsError } = await supabase
            .from('pings')
            .select('trip_id, lat, lng, speed_kmh, captured_at')
            .in('trip_id', ids)
            .order('captured_at', { ascending: true })

          if (pingsError) throw pingsError
          pings = data ?? []
        }

        if (cancelled) return

        // A trip is only really running if it is still reporting. A driver
        // closing the tab, or a simulation stopped by a page reload, leaves the
        // row `active` forever with nothing feeding it — and the dashboard then
        // shows a bus that is going nowhere. Trust the pings, not the status.
        const now = Date.now()
        const stale = []

        const live = activeTrips.filter((trip) => {
          const own = pings.filter((p) => p.trip_id === trip.id)
          const lastSeen = own.length
            ? new Date(own.at(-1).captured_at)
            : new Date(trip.started_at)

          if (now - lastSeen > ABANDONED_AFTER_MS) {
            stale.push(trip.id)
            return false
          }
          return true
        })

        // Close them out, so the state converges instead of the UI having to
        // keep hiding them.
        if (stale.length > 0) {
          supabase
            .from('trips')
            .update({ status: 'cancelled', ended_at: new Date().toISOString() })
            .in('id', stale)
            .then(() => {})
        }

        setTrips(
          live.map((trip) => {
            const own = pings.filter((p) => p.trip_id === trip.id)
            // GeoJSON stores [lng, lat]; Leaflet wants [lat, lng].
            const planned = (trip.routes?.path_geojson?.coordinates ?? []).map(
              ([lng, lat]) => [lat, lng]
            )
            // In travel order. Whether each has been *reached* is derived from
            // the trail at render time, not stored here — the trail grows with
            // every realtime ping, and a cached flag would go stale.
            const stops = [...(trip.routes?.stops ?? [])].sort((a, b) => a.seq - b.seq)

            return {
              ...trip,
              planned,
              stops,
              trail: own.map((p) => [p.lat, p.lng]),
              last: own.at(-1) ?? null,
            }
          })
        )
        setError('')
      } catch (err) {
        if (cancelled) return
        console.error('useLiveTrips: load failed', err)
        setError(err.message ?? String(err))
      } finally {
        // Always land, even on the throw path: a stuck `loading` is
        // indistinguishable from a slow network and hides the real failure.
        if (!cancelled) setLoading(false)
      }
    }

    load()

    // A trip starting or ending changes which buses exist; a ping moves one.
    // The name is unique per mount: supabase.channel() returns the same object
    // for a given name, and re-registering handlers on an already-subscribed
    // channel throws — which StrictMode's double-mount would otherwise trigger.
    const channel = supabase
      .channel(`live-trips-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trips' }, load)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'pings' }, (payload) => {
        const { trip_id, lat, lng, speed_kmh, captured_at } = payload.new
        setTrips((prev) =>
          prev.map((t) =>
            t.id === trip_id
              ? { ...t, trail: [...t.trail, [lat, lng]], last: { lat, lng, speed_kmh, captured_at } }
              : t
          )
        )
      })
      .subscribe()

    // Realtime tells us about a trip starting or ending the instant it happens
    // — but only if replication is enabled for `trips`. Poll as well so the
    // roster still self-corrects if it isn't, rather than showing a bus that
    // stopped driving ten minutes ago.
    const poll = setInterval(load, 10000)

    return () => {
      cancelled = true
      clearInterval(poll)
      supabase.removeChannel(channel)
    }
  }, [])

  return (
    <LiveTripsContext.Provider value={{ trips, loading, error }}>
      {children}
    </LiveTripsContext.Provider>
  )
}
