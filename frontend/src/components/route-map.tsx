import type { Route, State, StationId } from "@/lib/route"
import { cn } from "@/lib/utils"

type Point = [x: number, y: number]
type Layout = {
  viewBox: string
  stations: Record<StationId, Point>
  label: (
    id: StationId,
    point: Point
  ) => {
    x: number
    y: number
    anchor: "start" | "middle"
  }
  className: string
}

const LABELS: Record<StationId, string> = {
  you: "Your browser",
  gateway: "Gateway",
  coordinator: "Coordinator",
  "customer-agent": "Customer agent",
  "customer-gateway": "Gateway",
  "customer-service": "Customer service",
  "order-agent": "Order agent",
  "order-gateway": "Gateway",
  "order-service": "Order service",
}

const TRACKS: [StationId, StationId][] = [
  ["you", "gateway"],
  ["gateway", "coordinator"],
  ["coordinator", "customer-agent"],
  ["customer-agent", "customer-gateway"],
  ["customer-gateway", "customer-service"],
  ["coordinator", "order-agent"],
  ["order-agent", "order-gateway"],
  ["order-gateway", "order-service"],
]

const WIDE: Layout = {
  viewBox: "0 0 1000 250",
  className: "hidden w-full md:block",
  stations: {
    you: [70, 125],
    gateway: [235, 125],
    coordinator: [400, 125],
    "customer-agent": [575, 60],
    "customer-gateway": [745, 60],
    "customer-service": [915, 60],
    "order-agent": [575, 190],
    "order-gateway": [745, 190],
    "order-service": [915, 190],
  },
  label: (id, [x, y]) => ({
    x,
    y: id.startsWith("customer") ? y - 24 : y + 36,
    anchor: "middle",
  }),
}

const TALL: Layout = {
  viewBox: "0 0 380 480",
  className: "mx-auto w-full max-w-md md:hidden",
  stations: {
    you: [150, 25],
    gateway: [150, 100],
    coordinator: [150, 175],
    "customer-agent": [45, 280],
    "customer-gateway": [45, 365],
    "customer-service": [45, 450],
    "order-agent": [235, 280],
    "order-gateway": [235, 365],
    "order-service": [235, 450],
  },
  label: (_, [x, y]) => ({ x: x + 24, y: y + 6, anchor: "start" }),
}

/** Straight out of the station, then a 45 degree turnout onto the branch. */
function trackPath([x1, y1]: Point, [x2, y2]: Point, vertical: boolean) {
  if (x1 === x2 || y1 === y2) return `M${x1} ${y1}L${x2} ${y2}`
  if (vertical) return `M${x1} ${y1}V${y1 + 22}L${x2} ${y2 - 28}V${y2}`
  const bend = Math.abs(y2 - y1)
  return `M${x1} ${y1}H${x1 + 35}L${x1 + 35 + bend} ${y2}H${x2}`
}

const STROKE: Record<State, string> = {
  passed: "stroke-primary",
  refused: "stroke-refused",
  failed: "stroke-destructive",
}
const FILL: Record<State, string> = {
  passed: "fill-primary",
  refused: "fill-refused",
  failed: "fill-destructive",
}

function Diagram({ layout, route }: { layout: Layout; route: Route | null }) {
  const vertical = layout === TALL
  const order = new Map(route?.visits.map((v, i) => [v.station, i]))
  const states = new Map(route?.visits.map((v) => [v.station, v.state]))
  const delay = (n: number) => ({ "--order": n }) as React.CSSProperties

  return (
    <svg viewBox={layout.viewBox} className={layout.className} aria-hidden>
      <g fill="none" strokeWidth={10} className="stroke-track">
        {TRACKS.map(([from, to]) => (
          <path
            key={from + to}
            d={trackPath(layout.stations[from], layout.stations[to], vertical)}
          />
        ))}
      </g>
      <g fill="none" strokeWidth={10}>
        {TRACKS.map(([from, to]) => {
          const state = states.get(to)
          if (!state) return null
          return (
            <path
              key={from + to}
              pathLength={1}
              d={trackPath(
                layout.stations[from],
                layout.stations[to],
                vertical
              )}
              className={cn("track-live", STROKE[state])}
              style={delay(order.get(to)! - 1)}
            />
          )
        })}
      </g>
      {(Object.keys(LABELS) as StationId[]).map((id) => {
        const [x, y] = layout.stations[id]
        const state = states.get(id)
        const label = layout.label(id, [x, y])
        return (
          <g key={id}>
            <circle
              cx={x}
              cy={y}
              r={11}
              strokeWidth={4}
              className="fill-card stroke-foreground"
            />
            {state && (
              <g className="station-live" style={delay(order.get(id)!)}>
                {state === "passed" ? (
                  <circle cx={x} cy={y} r={6} className={FILL[state]} />
                ) : (
                  <>
                    <rect
                      x={x - 16}
                      y={y - 16}
                      width={32}
                      height={32}
                      rx={4}
                      className={FILL[state]}
                    />
                    <path
                      d={`M${x - 7} ${y - 7}l14 14m0 -14l-14 14`}
                      strokeWidth={4}
                      className="stroke-card"
                    />
                  </>
                )}
              </g>
            )}
            <text
              x={label.x}
              y={label.y}
              textAnchor={label.anchor}
              className={cn(
                "text-[17px] font-semibold",
                route && !state ? "fill-muted-foreground" : "fill-foreground"
              )}
            >
              {LABELS[id]}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

/** Decorative: the step table next to it carries the same facts as text. */
export function RouteMap({ route }: { route: Route | null }) {
  return (
    <>
      <Diagram layout={WIDE} route={route} />
      <Diagram layout={TALL} route={route} />
    </>
  )
}
