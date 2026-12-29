export type Hop = {
  step: "discover" | "delegate"
  agent: "customer-agent" | "order-agent"
  action: string | null
  /** HTTP status from the agent; 0 when it did not answer. */
  status: number
  ms: number
  /** The agent's own call back through the gateway; status 0 when no answer. */
  gateway: { status: number; ms: number } | null
}

export type Order = {
  order_id: string
  customer_id: string
  order_date: string
  status: string
  total_amount: number
}

export type Customer = { customer_id: string; name: string; email: string }

type Answer = {
  decision?: { selected_tools: string[] }
  customer?: Customer | null
  order?: Order | null
  latest_order?: Order | null
  trace?: Hop[]
  correlation_id?: string
  detail?: {
    error: string
    message: string
    trace?: Hop[]
    correlation_id?: string
  }
}

export type Result = {
  /** 0 when the browser got no response at all. */
  status: number
  ms: number
  /** True when the response carries the gateway's correlation ID header. */
  passedGateway: boolean
  correlationId: string | null
  trace: Hop[] | null
  tools: string[]
  customer: Customer | null
  order: Order | null
  error: string | null
}

export async function ask(query: string): Promise<Result> {
  const started = performance.now()
  let response: Response | null = null
  let body: Answer = {}

  try {
    response = await fetch("/api/agent/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    })
    body = await response.json().catch(() => ({}))
  } catch {
    // No response: reported as status 0 below.
  }

  // Not every error body is ours (the gateway and the proxy have their own).
  const detail =
    typeof body.detail === "object" && !Array.isArray(body.detail)
      ? body.detail
      : undefined
  const header = response?.headers.get("X-Correlation-ID") ?? null

  return {
    status: response?.status ?? 0,
    ms: performance.now() - started,
    passedGateway: header !== null,
    correlationId: body.correlation_id ?? detail?.correlation_id ?? header,
    trace: body.trace ?? detail?.trace ?? null,
    tools: body.decision?.selected_tools ?? [],
    customer: body.customer ?? null,
    order: body.order ?? body.latest_order ?? null,
    error: detail?.message ?? null,
  }
}
