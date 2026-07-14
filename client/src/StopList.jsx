import { hasReached } from '@/geo'

const clock = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

/**
 * The stops along a trip's route, in travel order.
 *
 * A stop turns green once the bus has passed within range of it. That is
 * derived from the trail on every render rather than cached, so it updates the
 * moment a new ping lands.
 *
 * `startedAt` turns each stop's stored offset (minutes from the start of the
 * route, measured by OSRM) into a real arrival time.
 * `highlightStopId` marks the one a particular child gets off at.
 */
export default function StopList({ stops, trail, startedAt, highlightStopId }) {
  if (!stops?.length) return null

  const departedAt = startedAt ? new Date(startedAt) : null

  return (
    <ol className="flex flex-col">
      {stops.map((stop, i) => {
        const reached = hasReached(stop, trail)
        const last = i === stops.length - 1
        const mine = stop.id && stop.id === highlightStopId

        const arrival =
          departedAt && stop.eta_minutes != null
            ? new Date(departedAt.getTime() + stop.eta_minutes * 60000)
            : null

        return (
          <li key={stop.id ?? i} className="flex gap-2.5">
            {/* The dot, and the line joining it to the next stop. */}
            <div className="flex flex-col items-center">
              <span
                className={`mt-1 size-2.5 shrink-0 rounded-full ring-2 ${
                  reached
                    ? 'bg-green-600 ring-green-600/25'
                    : 'bg-muted-foreground/40 ring-transparent'
                }`}
              />
              {!last && (
                <span
                  className={`w-px flex-1 ${reached ? 'bg-green-600/40' : 'bg-muted-foreground/20'}`}
                />
              )}
            </div>

            <div className="flex flex-1 items-baseline justify-between gap-2 pb-3">
              <span
                className={`text-xs ${
                  reached || mine ? 'font-medium text-foreground' : 'text-muted-foreground'
                }`}
              >
                {stop.name}
                {mine && <span className="ml-1 text-[10px] text-muted-foreground">· your stop</span>}
              </span>

              {/* Once the bus is past a stop, its predicted time is history —
                  show it as reached instead of a stale prediction. */}
              <span
                className={`shrink-0 text-[10px] tabular-nums ${
                  reached ? 'text-green-700 dark:text-green-500' : 'text-muted-foreground'
                }`}
              >
                {reached ? 'Reached' : arrival ? clock(arrival) : ''}
              </span>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
