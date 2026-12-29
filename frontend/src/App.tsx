import { useRef, useState } from "react"

import { RouteMap } from "@/components/route-map"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { ask, type Order, type Result } from "@/lib/api"
import { buildRoute, type State } from "@/lib/route"

const EXAMPLES = [
  {
    name: "Customer and latest order",
    query: "Find customer C001 and tell me their latest order status",
  },
  { name: "One order", query: "What is the status of order O1001?" },
  { name: "Unknown customer", query: "Show customer C999" },
  { name: "Question without an ID", query: "Where is my package?" },
]

const BADGE: Record<State, "default" | "outline" | "destructive"> = {
  passed: "default",
  refused: "outline",
  failed: "destructive",
}

function advice(status: number) {
  if (status === 429) return "Wait 10 seconds, then ask again."
  if (status === 404)
    return "The sample data has customers C001 and C002, and orders O1001 to O1003."
  if (status === 400)
    return "Include an ID such as C001 or O1001. With a customer ID, also use the word customer or order."
  if (status === 401) return "Check CLIENT_API_KEY in the .env file."
  return "A service is down. Run docker compose ps to see which one."
}

const amount = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2 })

function OrderFacts({ order }: { order: Order }) {
  const date = new Date(order.order_date).toLocaleDateString("en-GB", {
    dateStyle: "long",
  })
  return (
    <>
      <p className="text-2xl font-semibold">
        Order {order.order_id} is {order.status.toLowerCase()}
      </p>
      <p>
        Placed on {date} by customer {order.customer_id}, total{" "}
        {amount.format(order.total_amount)}.
      </p>
    </>
  )
}

function Answer({ result }: { result: Result }) {
  if (stateIsError(result)) {
    return (
      <Alert
        variant={
          result.status >= 400 && result.status < 500
            ? "default"
            : "destructive"
        }
      >
        <AlertTitle>{result.error ?? fallbackError(result.status)}</AlertTitle>
        <AlertDescription>{advice(result.status)}</AlertDescription>
      </Alert>
    )
  }
  return (
    <div className="flex flex-col gap-3">
      {result.order && <OrderFacts order={result.order} />}
      {result.customer && (
        <p className={result.order ? undefined : "text-2xl font-semibold"}>
          {result.customer.name}, {result.customer.email}
        </p>
      )}
    </div>
  )
}

const stateIsError = (r: Result) => r.status < 200 || r.status >= 400

function fallbackError(status: number) {
  if (status === 429) return "Too many requests"
  if (status === 401) return "The gateway rejected the API key"
  return "The request did not get an answer"
}

export default function App() {
  const [query, setQuery] = useState(EXAMPLES[0].query)
  const [pending, setPending] = useState(false)
  const [asked, setAsked] = useState<{ id: number; result: Result } | null>(
    null
  )
  const nextId = useRef(0)

  async function run(question: string, copies = 1) {
    setQuery(question)
    setPending(true)
    const results = await Promise.all(
      Array.from({ length: copies }, () => ask(question))
    )
    // For a burst, show the request that was turned away.
    const result = results.find((r) => r.status === 429) ?? results[0]
    setAsked({ id: ++nextId.current, result })
    setPending(false)
  }

  const route = asked && buildRoute(asked.result)

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-10 px-5 py-10 md:py-14">
      <header className="flex flex-col gap-3">
        <h1 className="max-w-[20ch] text-4xl leading-[1.05] font-extrabold tracking-tight text-balance md:text-6xl">
          Ask about an order and follow the request
        </h1>
        <p className="max-w-[60ch] text-lg text-muted-foreground">
          A coordinator picks the agents it needs. They fetch the data through
          an API gateway. The map shows where each request went, or where it
          stopped.
        </p>
      </header>

      <section aria-label="Ask" className="flex flex-col gap-4">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (query.trim() && !pending) void run(query.trim())
          }}
        >
          <Field>
            <FieldLabel htmlFor="question">Your question</FieldLabel>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="question"
                name="question"
                autoComplete="off"
                spellCheck={false}
                maxLength={300}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-describedby="question-help"
                className="h-11 bg-card"
              />
              <Button type="submit" disabled={pending} className="h-11 px-6">
                {pending && <Spinner data-icon="inline-start" />}
                Ask
              </Button>
            </div>
            <FieldDescription id="question-help">
              Questions are matched by keywords and IDs, not by a language
              model.
            </FieldDescription>
          </Field>
        </form>
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Examples"
        >
          {EXAMPLES.map((example) => (
            <Button
              key={example.name}
              variant="outline"
              disabled={pending}
              onClick={() => void run(example.query)}
            >
              {example.name}
            </Button>
          ))}
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => void run("Show customer C001", 6)}
          >
            6 requests at once
          </Button>
        </div>
      </section>

      <section aria-label="Route map" className="border-y border-input py-6">
        <RouteMap key={asked?.id} route={route} />
      </section>

      <div>
        {asked && route ? (
          <div className="grid gap-10 md:grid-cols-[2fr_3fr]">
            <section aria-live="polite" className="flex flex-col gap-4">
              <h2 className="text-xl font-bold">Answer</h2>
              <Answer result={asked.result} />
              {asked.result.correlationId && (
                <p className="text-sm text-muted-foreground">
                  Search the logs for{" "}
                  <span
                    translate="no"
                    className="font-semibold break-all text-foreground select-all"
                  >
                    {asked.result.correlationId}
                  </span>
                </p>
              )}
            </section>
            <section className="flex min-w-0 flex-col gap-4">
              <h2 className="text-xl font-bold">
                {Math.round(asked.result.ms)} ms in total
              </h2>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Step</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Time</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {route.steps.map((step, index) => (
                    <TableRow key={index}>
                      <TableCell className="whitespace-normal">
                        {step.label}
                      </TableCell>
                      <TableCell>
                        <Badge variant={BADGE[step.state]}>
                          {step.status || "No answer"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {step.ms === null ? "" : `${step.ms.toFixed(1)} ms`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="text-sm text-muted-foreground">
                Times are measured by the services. An agent’s time includes its
                call through the gateway. The map replays the route slower than
                it happened.
              </p>
            </section>
          </div>
        ) : (
          <p className="text-muted-foreground">
            Ask a question or pick an example to see the answer and its route.
          </p>
        )}
      </div>
    </main>
  )
}
