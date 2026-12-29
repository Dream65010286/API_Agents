import type { Result } from "./api"

export type StationId =
  | "you"
  | "gateway"
  | "coordinator"
  | "customer-agent"
  | "customer-gateway"
  | "customer-service"
  | "order-agent"
  | "order-gateway"
  | "order-service"

/** refused: a service answered with a 4xx. failed: a 5xx or no answer. */
export type State = "passed" | "refused" | "failed"

export type Visit = {
  station: StationId
  state: State
  /** The step that describes this stop, when the response reported one. */
  step?: Step
}

export type Step = {
  label: string
  status: number
  ms: number | null
  state: State
}

export type Route = { visits: Visit[]; steps: Step[] }

export function stateOf(status: number): State {
  if (status >= 200 && status < 400) return "passed"
  return status >= 400 && status < 500 ? "refused" : "failed"
}

const NAMES = {
  "customer-agent": "customer agent",
  "order-agent": "order agent",
} as const

/** Turn a response into the stations it reached, using only reported data. */
export function buildRoute(result: Result): Route {
  const visits: Visit[] = []
  const steps: Step[] = []
  const visit = (station: StationId, state: State = "passed") =>
    visits.push({ station, state })
  const step = (station: StationId, entry: Step) => {
    steps.push(entry)
    const stop = visits.find((v) => v.station === station)
    if (stop) stop.step = entry
  }

  if (result.status === 0) {
    visit("you", "failed")
    step("you", {
      label: "No response from the web server",
      status: 0,
      ms: result.ms,
      state: "failed",
    })
    return { visits, steps }
  }

  visit("you")

  // Without a trace the coordinator never answered: the gateway did, or the
  // web server did because the gateway was unreachable.
  if (result.trace === null) {
    const state = stateOf(result.status)
    const coordinatorDown = result.passedGateway && state === "failed"
    if (coordinatorDown) visit("gateway")
    visit(coordinatorDown ? "coordinator" : "gateway", state)
    step(coordinatorDown ? "coordinator" : "gateway", {
      label: coordinatorDown
        ? "Gateway could not reach the coordinator"
        : state === "refused"
          ? "Gateway refused the request"
          : "Gateway did not answer",
      status: result.status,
      ms: result.ms,
      state,
    })
    return { visits, steps }
  }

  visit("gateway")
  if (result.trace.length === 0) {
    const state = stateOf(result.status)
    visit("coordinator", state)
    step("coordinator", {
      label: "Coordinator found nothing to look up",
      status: result.status,
      ms: null,
      state,
    })
    return { visits, steps }
  }
  visit("coordinator")

  for (const hop of result.trace) {
    const name = NAMES[hop.agent]
    const branch = hop.agent === "customer-agent" ? "customer" : "order"

    if (hop.step === "discover") {
      const state = stateOf(hop.status)
      visit(hop.agent, state)
      step(hop.agent, {
        label:
          state === "passed"
            ? `Coordinator found the ${name}`
            : `Coordinator could not reach the ${name}`,
        status: hop.status,
        ms: hop.ms,
        state,
      })
      continue
    }

    if (hop.gateway) {
      const { status, ms } = hop.gateway
      const state = stateOf(status)
      // 401 and 429 come from the gateway itself, 0 means it never answered.
      const stoppedAtGateway = status === 0 || status === 401 || status === 429
      visit(`${branch}-gateway`, stoppedAtGateway ? state : "passed")
      if (!stoppedAtGateway) visit(`${branch}-service`, state)
      step(stoppedAtGateway ? `${branch}-gateway` : `${branch}-service`, {
        label: stoppedAtGateway
          ? `Gateway stopped the ${name}’s call`
          : `Gateway called the ${branch} service`,
        status,
        ms,
        state,
      })
    }

    const state = stateOf(hop.status)
    if (!hop.gateway && state !== "passed") {
      const last = visits.find((v) => v.station === hop.agent)
      if (last) last.state = state
    }
    step(hop.agent, {
      label: `${name[0].toUpperCase()}${name.slice(1)} answered ${hop.action}`,
      status: hop.status,
      ms: hop.ms,
      state,
    })
  }

  return { visits, steps }
}
