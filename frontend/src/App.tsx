import { ArrowRightIcon } from "lucide-react"
import { useRef, useState } from "react"

import { RouteMap } from "@/components/route-map"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { ask, type Result } from "@/lib/api"
import { buildRoute, stateOf, type State, type Visit } from "@/lib/route"
import { cn } from "@/lib/utils"

const EXAMPLES = [
  {
    name: "Customer and order",
    query: "Customer C001 and latest order",
  },
  { name: "One order", query: "What is the status of order O1001?" },
  { name: "Unknown customer", query: "Show customer C999" },
  { name: "No ID", query: "Where is my package?" },
  { name: "6 at once", query: "Show customer C001", copies: 6 },
]

const TINT: Record<State, string> = {
  passed: "bg-background",
  refused: "bg-tint-refused",
  failed: "bg-tint-failed",
}

const amount = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2 })
const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "long" })

/** One sentence to read first, one to read next. */
function describe(result: Result): [string, string] {
  const { status, order, customer, error } = result
  if (stateOf(status) === "passed") {
    const person = customer && `${customer.name}, ${customer.email}`
    if (!order) return [customer?.name ?? "Done", customer?.email ?? ""]
    return [
      `Order ${order.order_id} is ${order.status.toLowerCase()}.`,
      `Placed on ${day.format(new Date(order.order_date))}, total ${amount.format(order.total_amount)}. ${person ?? `Customer ${order.customer_id}`}.`,
    ]
  }
  if (status === 429)
    return ["Too many requests.", "Wait 10 seconds, then ask again."]
  if (status === 404)
    return [
      `${error ?? "Not found"}.`,
      "Try customers C001 and C002, or orders O1001 to O1003.",
    ]
  if (status === 400)
    return [
      "The question needs an ID.",
      "Include one such as C001 or O1001. With a customer ID, also use the word customer or order.",
    ]
  if (status === 401)
    return ["The gateway rejected the key.", "Check CLIENT_API_KEY in .env."]
  return [
    `${error ?? "No answer"}.`,
    "Run docker compose ps to see which service is down.",
  ]
}

export default function App() {
  const [query, setQuery] = useState(EXAMPLES[0].query)
  const [pending, setPending] = useState(false)
  const [asked, setAsked] = useState<{ id: number; result: Result } | null>(
    null
  )
  const [inspected, setInspected] = useState<Visit | null>(null)
  const nextId = useRef(0)

  async function run(question: string, copies = 1) {
    if (!question || pending) return
    setQuery(question)
    setPending(true)
    const results = await Promise.all(
      Array.from({ length: copies }, () => ask(question))
    )
    // For a burst, show the request that was turned away.
    const result = results.find((r) => r.status === 429) ?? results[0]
    setInspected(null)
    setAsked({ id: ++nextId.current, result })
    setPending(false)
  }

  const result = asked?.result
  // The map restarts when the route changes, so keep it stable between renders.
  const [route, setRoute] = useState<{
    id: number
    value: ReturnType<typeof buildRoute>
  } | null>(null)
  if (asked && route?.id !== asked.id)
    setRoute({ id: asked.id, value: buildRoute(asked.result) })

  const [headline, detail] = result ? describe(result) : ["", ""]
  const step = inspected?.step

  return (
    <div
      className={cn(
        "min-h-svh transition-colors duration-700",
        TINT[result ? stateOf(result.status) : "passed"]
      )}
    >
      <main className="mx-auto flex max-w-5xl flex-col gap-12 px-6 py-8 md:gap-14 md:py-12">
        <h1 className="font-medium">
          Ask about an order. Watch where the request goes.
        </h1>

        <form
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            void run(query.trim())
          }}
        >
          <div className="flex items-center gap-4">
            <textarea
              name="question"
              aria-label="Your question"
              aria-describedby="question-help"
              autoComplete="off"
              spellCheck={false}
              rows={1}
              maxLength={200}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing)
                  return
                event.preventDefault()
                void run(query.trim())
              }}
              className="field-sizing-content min-w-0 flex-1 resize-none rounded-lg bg-transparent text-3xl leading-tight font-semibold tracking-tight caret-primary outline-offset-8 focus-visible:outline-2 focus-visible:outline-ring md:text-5xl md:leading-[1.1]"
            />
            <Button
              type="submit"
              data-ask
              aria-label="Ask"
              disabled={pending}
              className="size-14 shrink-0 rounded-full md:size-16 [&_svg]:size-6!"
            >
              {pending ? <Spinner /> : <ArrowRightIcon />}
            </Button>
          </div>
          <div
            className="-ml-2.5 flex flex-wrap gap-x-1 gap-y-1 text-muted-foreground"
            role="group"
            aria-label="Examples"
          >
            {EXAMPLES.map((example) => (
              <Button
                key={example.name}
                type="button"
                variant="ghost"
                onClick={() => void run(example.query, example.copies)}
              >
                {example.name}
              </Button>
            ))}
          </div>
        </form>

        <RouteMap
          key={asked?.id ?? 0}
          route={route?.value ?? null}
          onInspect={setInspected}
        />

        <section className="flex min-h-40 flex-col gap-6">
          <div aria-live="polite" className="flex flex-col gap-2">
            {result ? (
              <>
                <p className="text-2xl font-semibold tracking-tight md:text-3xl">
                  {headline}
                </p>
                <p className="max-w-[60ch] text-muted-foreground">{detail}</p>
              </>
            ) : (
              <p id="question-help" className="text-muted-foreground">
                Press the arrow, or try an example. Questions are matched by
                keywords and IDs, not by a language model.
              </p>
            )}
          </div>

          {result && route && (
            <details className="group text-sm">
              <summary className="w-fit cursor-pointer rounded-sm text-muted-foreground outline-offset-4 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
                {step
                  ? `${step.label}: ${step.status || "no answer"}${step.ms === null ? "" : ` in ${step.ms.toFixed(1)} ms`}`
                  : `${Math.round(result.ms)} ms in total, ${route.value.steps.length} ${route.value.steps.length === 1 ? "step" : "steps"}`}
              </summary>
              <div className="flex max-w-2xl flex-col gap-4 pt-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-0">Step</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="pr-0 text-right">Time</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {route.value.steps.map((entry, index) => (
                      <TableRow key={index}>
                        <TableCell className="pl-0 whitespace-normal">
                          {entry.label}
                        </TableCell>
                        <TableCell>{entry.status || "No answer"}</TableCell>
                        <TableCell className="pr-0 text-right">
                          {entry.ms === null ? "" : `${entry.ms.toFixed(1)} ms`}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <p className="text-muted-foreground">
                  Times are measured by the services. An agent’s time includes
                  its call through the gateway. The dot travels slower than the
                  request did.
                </p>
                {result.correlationId && (
                  <p className="text-muted-foreground">
                    Search the logs for{" "}
                    <span
                      translate="no"
                      className="break-all text-foreground select-all"
                    >
                      {result.correlationId}
                    </span>
                  </p>
                )}
              </div>
            </details>
          )}
        </section>
      </main>
    </div>
  )
}
