import { useEffect, useState } from 'react'
import { Route, Clock, Gauge, TrendingUp, TriangleAlert } from 'lucide-react'
import { loadTripSummary } from '@/tripSummary'
import { Card, CardContent } from '@/components/ui/card'

function Stat({ icon: Icon, label, value, alarming }) {
  return (
    <div className="flex items-center justify-between">
      <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Icon className="size-3" /> {label}
      </span>
      <span className={`text-xs font-medium ${alarming ? 'text-destructive' : ''}`}>{value}</span>
    </div>
  )
}

export default function TripSummaryCard({ tripId }) {
  const [summary, setSummary] = useState(null)

  useEffect(() => {
    let cancelled = false
    setSummary(null)
    loadTripSummary(tripId).then((s) => {
      if (!cancelled) setSummary(s)
    })
    return () => {
      cancelled = true
    }
  }, [tripId])

  if (!summary) {
    return <p className="text-xs text-muted-foreground">Loading summary…</p>
  }

  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-2">
        <Stat icon={Route} label="Distance" value={`${summary.distanceKm.toFixed(1)} km`} />
        <Stat icon={Clock} label="Duration" value={`${summary.durationMin.toFixed(0)} min`} />
        <Stat icon={Gauge} label="Average speed" value={`${summary.avgSpeedKmh.toFixed(0)} km/h`} />
        <Stat
          icon={TrendingUp}
          label="Top speed"
          value={`${summary.topSpeedKmh.toFixed(0)} km/h`}
        />
        <Stat
          icon={TriangleAlert}
          label="Overspeeding"
          value={summary.overspeedCount === 0 ? 'None' : `${summary.overspeedCount}×`}
          alarming={summary.overspeedCount > 0}
        />
      </CardContent>
    </Card>
  )
}
