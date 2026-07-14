import { useEffect, useRef, useState } from 'react'
import { FlaskConical, Play, Square } from 'lucide-react'
import { startSimulatedTrip, beaconEndTrip } from '@/simulatedTrip'
import { Button } from '@/components/ui/button'

/**
 * Run simulated trips for any number of buses at once.
 *
 * A demo control, not a product feature: it exists so the map can be shown with
 * a whole fleet moving without needing a driver in each bus. The trips it
 * creates are indistinguishable from real ones.
 */
export default function FleetSim({ buses }) {
  // busId -> the running simulation's stop handle.
  const [running, setRunning] = useState({})
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState('')
  const runningRef = useRef({})

  useEffect(() => {
    runningRef.current = running
  }, [running])

  // Close trips down if the component goes away.
  useEffect(() => {
    return () => {
      Object.values(runningRef.current).forEach((sim) => sim.stop())
    }
  }, [])

  // A refresh or a closed tab does not run React cleanup, and cannot await a
  // request on the way out — so the trips would be stranded `active` with
  // nothing driving them. A beacon is delivered even as the page dies.
  useEffect(() => {
    function retire() {
      Object.values(runningRef.current).forEach((sim) => {
        sim.halt()
        beaconEndTrip(sim.tripId)
      })
    }

    window.addEventListener('pagehide', retire)
    return () => window.removeEventListener('pagehide', retire)
  }, [])

  async function toggle(bus) {
    setError('')
    const sim = running[bus.id]

    if (sim) {
      setBusy(bus.id)
      await sim.stop()
      setRunning((prev) => {
        const next = { ...prev }
        delete next[bus.id]
        return next
      })
      setBusy(null)
      return
    }

    setBusy(bus.id)
    try {
      const started = await startSimulatedTrip(bus.id)
      setRunning((prev) => ({ ...prev, [bus.id]: started }))
    } catch (err) {
      setError(err.message)
    }
    setBusy(null)
  }

  const withRoute = buses.filter((b) => b.routes)
  const activeCount = Object.keys(running).length

  return (
    <div className="flex flex-col gap-2">
      <h2 className="flex items-center gap-1.5 text-sm font-medium">
        <FlaskConical className="size-3.5" /> Simulate fleet
        {activeCount > 0 && (
          <span className="text-[11px] font-normal text-muted-foreground">
            {activeCount} running
          </span>
        )}
      </h2>

      {withRoute.length === 0 && (
        <p className="text-xs text-muted-foreground">
          No bus has a route yet. Draw one first.
        </p>
      )}

      {withRoute.map((bus) => {
        const isRunning = Boolean(running[bus.id])

        return (
          <div key={bus.id} className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-mono text-xs font-medium">{bus.plate}</p>
              <p className="truncate text-[11px] text-muted-foreground">
                {bus.routes.name}
              </p>
            </div>

            <Button
              size="xs"
              variant={isRunning ? 'outline' : 'ghost'}
              disabled={busy === bus.id}
              onClick={() => toggle(bus)}
            >
              {isRunning ? <Square /> : <Play />}
              {isRunning ? 'Stop' : 'Run'}
            </Button>
          </div>
        )
      })}

      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
