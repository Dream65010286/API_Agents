import { describe, expect, it } from "vitest"

import type { Hop, Result } from "./api"
import { buildRoute } from "./route"

const result = (over: Partial<Result>): Result => ({
  status: 200,
  ms: 40,
  passedGateway: true,
  correlationId: "id",
  trace: null,
  tools: [],
  customer: null,
  order: null,
  error: null,
  ...over,
})
const hop = (over: Partial<Hop>): Hop => ({
  step: "delegate",
  agent: "customer-agent",
  action: "get_customer",
  status: 200,
  ms: 10,
  gateway: { status: 200, ms: 8 },
  ...over,
})
const discover = hop({ step: "discover", action: null, gateway: null })
const end = (r: Result) => buildRoute(r).visits.at(-1)

describe("buildRoute", () => {
  it("reaches the service when everything succeeds", () => {
    const route = buildRoute(result({ trace: [discover, hop({})] }))
    expect(route.visits.map((v) => v.station)).toEqual([
      "you",
      "gateway",
      "coordinator",
      "customer-agent",
      "customer-gateway",
      "customer-service",
    ])
    expect(route.visits.every((v) => v.state === "passed")).toBe(true)
  })

  it.each([
    ["not found", 404, { status: 404, ms: 1 }, "customer-service", "refused"],
    [
      "rate limited",
      429,
      { status: 429, ms: 1 },
      "customer-gateway",
      "refused",
    ],
    ["service down", 502, { status: 503, ms: 1 }, "customer-service", "failed"],
    ["gateway silent", 504, { status: 0, ms: 1 }, "customer-gateway", "failed"],
  ])("stops in the right place: %s", (_, status, gateway, station, state) => {
    const trace = [discover, hop({ status, gateway })]
    expect(end(result({ status, trace }))).toMatchObject({ station, state })
  })

  it("attaches the measured time to the stop it belongs to", () => {
    const { visits } = buildRoute(result({ trace: [discover, hop({})] }))
    const ms = (id: string) => visits.find((v) => v.station === id)?.step?.ms
    expect(ms("customer-agent")).toBe(10)
    expect(ms("customer-service")).toBe(8)
  })

  it("stops at an agent that is down", () => {
    const trace = [hop({ ...discover, status: 0 })]
    expect(end(result({ status: 502, trace }))).toMatchObject({
      station: "customer-agent",
      state: "failed",
    })
  })

  it("stops at the coordinator when the question has no ID", () => {
    expect(end(result({ status: 400, trace: [] }))).toMatchObject({
      station: "coordinator",
      state: "refused",
    })
  })

  it("tells the entry gateway, coordinator and web server apart", () => {
    expect(end(result({ status: 429 }))?.station).toBe("gateway")
    expect(end(result({ status: 504 }))?.station).toBe("coordinator")
    expect(end(result({ status: 502, passedGateway: false }))?.station).toBe(
      "gateway"
    )
    expect(end(result({ status: 0 }))?.station).toBe("you")
  })
})
