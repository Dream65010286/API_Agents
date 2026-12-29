import { useEffect, useRef, useState, useSyncExternalStore } from "react"

import type { Route, State, StationId, Visit } from "@/lib/route"
import { cn } from "@/lib/utils"

type Point = [x: number, y: number]

const LABELS: Record<StationId, string> = {
  you: "You",
  gateway: "Gateway",
  coordinator: "Coordinator",
  "customer-agent": "Customer agent",
  "customer-gateway": "Gateway",
  "customer-service": "Customer service",
  "order-agent": "Order agent",
  "order-gateway": "Gateway",
  "order-service": "Order service",
}
const STATIONS = Object.keys(LABELS) as StationId[]

/** Each station and the one a request reaches it from. */
const PARENT: Partial<Record<StationId, StationId>> = {
  gateway: "you",
  coordinator: "gateway",
  "customer-agent": "coordinator",
  "customer-gateway": "customer-agent",
  "customer-service": "customer-gateway",
  "order-agent": "coordinator",
  "order-gateway": "order-agent",
  "order-service": "order-gateway",
}

const WIDE: Record<StationId, Point> = {
  you: [11, 130],
  gateway: [115, 130],
  coordinator: [225, 130],
  "customer-agent": [375, 60],
  "customer-gateway": [502, 60],
  "customer-service": [630, 60],
  "order-agent": [375, 200],
  "order-gateway": [502, 200],
  "order-service": [630, 200],
}
const TALL: Record<StationId, Point> = {
  you: [11, 20],
  gateway: [11, 85],
  coordinator: [11, 150],
  "customer-agent": [11, 250],
  "customer-gateway": [11, 315],
  "customer-service": [11, 380],
  "order-agent": [190, 250],
  "order-gateway": [190, 315],
  "order-service": [190, 380],
}

function trackPath([x1, y1]: Point, [x2, y2]: Point, wide: boolean) {
  if (x1 === x2 || y1 === y2) return `M${x1} ${y1}L${x2} ${y2}`
  return wide
    ? `M${x1} ${y1}C${x1 + 90} ${y1} ${x2 - 90} ${y2} ${x2} ${y2}`
    : `M${x1} ${y1}C${x1} ${y1 + 60} ${x2} ${y2 - 60} ${x2} ${y2}`
}

type Leg = { track: StationId; back: boolean; arrives?: number }

/** The packet's journey: out along each branch, back again, then home. */
function journey(visits: Visit[]): Leg[] {
  const legs: Leg[] = []
  let at: StationId = "you"
  const retreat = (goal: StationId) => {
    while (at !== goal && PARENT[at]) {
      legs.push({ track: at, back: true })
      at = PARENT[at]!
    }
  }
  visits.forEach(({ station }, index) => {
    if (station === "you") return
    retreat(PARENT[station]!)
    legs.push({ track: station, back: false, arrives: index })
    at = station
  })
  if (visits.every((v) => v.state === "passed")) retreat("you")
  return legs
}

const OUT_MS = 230
const BACK_MS = 90

const FILL: Record<State, string> = {
  passed: "fill-primary",
  refused: "fill-refused",
  failed: "fill-destructive",
}
const STROKE: Record<State, string> = {
  passed: "stroke-primary",
  refused: "stroke-refused",
  failed: "stroke-destructive",
}

const wideQuery = window.matchMedia("(min-width: 768px)")
const stillQuery = window.matchMedia("(prefers-reduced-motion: reduce)")
const subscribe = (notify: () => void) => {
  wideQuery.addEventListener("change", notify)
  return () => wideQuery.removeEventListener("change", notify)
}

/** Decorative for assistive tech: the step list carries the same facts. */
export function RouteMap({
  route,
  onInspect,
}: {
  route: Route | null
  onInspect: (visit: Visit | null) => void
}) {
  const wide = useSyncExternalStore(subscribe, () => wideQuery.matches)
  const points = wide ? WIDE : TALL
  const visits = route?.visits ?? []
  const tracks = useRef(new Map<StationId, SVGPathElement>())
  const live = useRef(new Map<StationId, SVGPathElement>())
  const packet = useRef<SVGGElement>(null)
  /** Index of the last visit the packet has reached. */
  const [reached, setReached] = useState(0)

  useEffect(() => {
    if (!route) return
    const legs = journey(route.visits)
    let frame = 0
    let leg = 0
    let started: number | null = null

    const place = ({ track, back }: Leg, progress: number) => {
      const path = tracks.current.get(track)
      if (!path) return
      const at = back ? 1 - progress : progress
      const { x, y } = path.getPointAtLength(at * path.getTotalLength())
      packet.current?.setAttribute("transform", `translate(${x} ${y})`)
      if (!back)
        live.current
          .get(track)
          ?.style.setProperty("stroke-dashoffset", String(1 - progress))
    }

    const tick = (now: number) => {
      started ??= now
      while (leg < legs.length) {
        const current = legs[leg]
        const length = stillQuery.matches ? 0 : current.back ? BACK_MS : OUT_MS
        const progress = length ? Math.min((now - started) / length, 1) : 1
        place(current, progress)
        if (progress < 1) break
        if (current.arrives !== undefined) setReached(current.arrives)
        started += length
        leg += 1
      }
      if (leg < legs.length) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [route, wide])

  const last = visits.at(-1)
  const stopped =
    last && last.state !== "passed" && reached >= visits.length - 1
      ? last.state
      : null
  const [homeX, homeY] = points.you

  return (
    <svg
      viewBox={wide ? "0 0 700 255" : "0 0 340 400"}
      className="w-full max-w-3xl overflow-visible"
      aria-hidden
      style={{ "--lean": wide ? "7px, 0" : "0, 7px" } as React.CSSProperties}
      onPointerLeave={() => onInspect(null)}
    >
      <g fill="none" strokeWidth={2.5}>
        {STATIONS.map((id) => {
          const from = PARENT[id]
          if (!from) return null
          const d = trackPath(points[from], points[id], wide)
          const visit = visits.find((v) => v.station === id)
          return (
            <g key={id}>
              <path
                ref={(node) => {
                  if (node) tracks.current.set(id, node)
                }}
                d={d}
                className="stroke-track"
              />
              {visit && (
                <path
                  ref={(node) => {
                    if (node) live.current.set(id, node)
                  }}
                  d={d}
                  pathLength={1}
                  strokeDasharray="1 2"
                  strokeDashoffset={1}
                  className={STROKE[visit.state]}
                />
              )}
            </g>
          )
        })}
      </g>

      {STATIONS.map((id) => {
        const [x, y] = points[id]
        const index = visits.findIndex((v) => v.station === id)
        const visit = index >= 0 && index <= reached ? visits[index] : null
        const missed = route && !visit
        // Upper branch labels sit above the track, clear of the curve.
        const above = id.startsWith("customer")
        return (
          <g
            key={id}
            onPointerEnter={() => onInspect(visit?.step ? visit : null)}
          >
            {/* Larger hover target than the dot itself. */}
            <rect
              x={wide ? x - 60 : x - 18}
              y={wide && above ? y - 56 : y - 28}
              width={wide ? 120 : 160}
              height={wide ? 84 : 56}
              fill="transparent"
            />
            <circle
              cx={x}
              cy={y}
              r={7}
              data-reached={visit ? "" : undefined}
              data-stopped={visit && visit.state !== "passed" ? "" : undefined}
              className={cn(
                "station-dot",
                visit ? FILL[visit.state] : "fill-track"
              )}
            />
            <text
              x={wide ? x : x + 20}
              y={wide ? (above ? y - 38 : y + 32) : y + 5}
              textAnchor={wide ? (id === "you" ? "start" : "middle") : "start"}
              dx={wide && id === "you" ? -11 : 0}
              className={cn(
                "text-[16px] font-medium transition-colors duration-300",
                missed ? "fill-muted-foreground" : "fill-foreground"
              )}
            >
              {LABELS[id]}
            </text>
            {visit?.step?.ms != null && id !== "you" && (
              <text
                x={wide ? x : x + 20}
                y={wide ? (above ? y - 20 : y + 50) : y + 22}
                textAnchor={wide ? "middle" : "start"}
                className="fill-muted-foreground text-[14px]"
              >
                {visit.step.ms.toFixed(1)} ms
              </text>
            )}
          </g>
        )
      })}

      <g
        ref={packet}
        transform={`translate(${homeX} ${homeY})`}
        className="pointer-events-none"
      >
        <g
          className={cn(
            "packet-body",
            stopped ? "packet-stopped" : !route && "packet-home"
          )}
        >
          <circle r={stopped ? 13 : 11} className={FILL[stopped ?? "passed"]} />
          {stopped && (
            <path
              d="M-4.5 -4.5l9 9m0 -9l-9 9"
              strokeWidth={2.5}
              strokeLinecap="round"
              className="stroke-background"
            />
          )}
        </g>
      </g>
    </svg>
  )
}
