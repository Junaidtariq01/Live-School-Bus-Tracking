import { useEffect, useState } from 'react'
import { supabase } from './supabaseClient'

/**
 * The most recent alerts, newest first.
 *
 * Alerts are joined back to their bus so a parent can be shown only their own
 * child's. Polls as well as subscribing, for the same reason useLiveTrips does:
 * realtime replication may not be enabled on the table.
 */
export function useAlerts(limit = 20) {
  const [alerts, setAlerts] = useState([])

  useEffect(() => {
    let cancelled = false

    async function load() {
      const { data } = await supabase
        .from('alerts')
        .select('id, type, detail, created_at, trip_id, trips(bus_id, status, buses(plate))')
        .order('created_at', { ascending: false })
        .limit(limit)

      if (cancelled || !data) return

      // Only alerts for a trip that is still running. Once a trip ends its
      // alerts belong to history — they are on the trip summary — and leaving
      // them in the live feed makes a finished journey look like an ongoing
      // problem. Filtered here rather than in the query: an embedded filter in
      // PostgREST nulls the join instead of dropping the row.
      setAlerts(data.filter((a) => a.trips?.status === 'active'))
    }

    load()

    const channel = supabase
      .channel(`alerts-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'alerts' }, load)
      // A trip ending retires its alerts, so the feed has to react to that too.
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'trips' }, load)
      .subscribe()

    const poll = setInterval(load, 10000)

    return () => {
      cancelled = true
      clearInterval(poll)
      supabase.removeChannel(channel)
    }
  }, [limit])

  return alerts
}
