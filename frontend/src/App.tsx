import { ArrowUpIcon } from "lucide-react"
import { useRef, useState } from "react"

import { RouteMap } from "@/components/route-map"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Message, MessageContent, MessageFooter } from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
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
import {
  buildRoute,
  stateOf,
  type Route,
  type State,
  type Visit,
} from "@/lib/route"
import { cn } from "@/lib/utils"

const EXAMPLES = [
  "Customer C001 and latest order",
  "What is the status of order O1001?",
  "Show customer C999",
]

const TINT: Record<State, string> = {
  passed: "bg-panel",
  refused: "bg-tint-refused",
  failed: "bg-tint-failed",
}

const amount = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2 })
const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "long" })

type Turn = {
  id: number
  question: string
  /** Missing while the answer is on its way. */
  answer?: { result: Result; route: Route }
}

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
    "One of the services is down. The map shows where the request stopped.",
  ]
}

function Steps({ result, route }: { result: Result; route: Route }) {
  return (
    <div className="flex max-w-3xl flex-col gap-4 text-sm">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-0">Step</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="pr-0 text-right">Time</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {route.steps.map((step, index) => (
            <TableRow key={index}>
              <TableCell className="pl-0 whitespace-normal">
                {step.label}
              </TableCell>
              <TableCell>{step.status || "No answer"}</TableCell>
              <TableCell className="pr-0 text-right">
                {step.ms === null ? "" : `${step.ms.toFixed(1)} ms`}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-muted-foreground">
        {Math.round(result.ms)} ms in total. An agent’s time includes its call
        through the gateway. The dot travels slower than the request did.
        {result.correlationId && (
          <>
            {" "}
            Search the logs for{" "}
            <span
              translate="no"
              className="break-all text-foreground select-all"
            >
              {result.correlationId}
            </span>
          </>
        )}
      </p>
    </div>
  )
}

export default function App() {
  const [draft, setDraft] = useState("")
  const [turns, setTurns] = useState<Turn[]>([])
  const [shownId, setShownId] = useState<number | null>(null)
  const [inspected, setInspected] = useState<Visit | null>(null)
  const nextId = useRef(1)

  const pending = turns.some((turn) => !turn.answer)
  const shown = turns.find((turn) => turn.id === shownId)?.answer

  function show(id: number) {
    setInspected(null)
    setShownId(id)
  }

  async function send(question: string, copies = 1) {
    if (!question || pending) return
    const id = nextId.current++
    setDraft("")
    setTurns((all) => [...all, { id, question }])
    const results = await Promise.all(
      Array.from({ length: copies }, () => ask(question))
    )
    // For a burst, show the request that was turned away.
    const result = results.find((r) => r.status === 429) ?? results[0]
    const answer = { result, route: buildRoute(result) }
    setTurns((all) =>
      all.map((turn) => (turn.id === id ? { ...turn, answer } : turn))
    )
    show(id)
  }

  return (
    <main className="grid lg:h-svh lg:grid-cols-[6fr_7fr]">
      <section
        aria-labelledby="chat-title"
        className="flex h-[78svh] min-h-0 flex-col gap-5 px-6 py-6 md:px-10 md:py-8 lg:h-svh"
      >
        <h1 id="chat-title" className="text-2xl font-semibold tracking-tight">
          Order help
        </h1>

        <MessageScrollerProvider autoScroll>
          <MessageScroller className="flex-1">
            <MessageScrollerViewport>
              <MessageScrollerContent aria-live="polite" className="pb-4">
                <MessageScrollerItem messageId="hello">
                  <Message>
                    <MessageContent>
                      <Bubble variant="muted">
                        <BubbleContent className="text-base">
                          Hi. Which customer or order would you like to look up?
                          Include an ID, such as C001 or O1001.
                        </BubbleContent>
                      </Bubble>
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>

                {turns.map((turn, index) => {
                  const [headline, detail] = turn.answer
                    ? describe(turn.answer.result)
                    : []
                  return (
                    <MessageScrollerItem
                      key={turn.id}
                      messageId={String(turn.id)}
                      scrollAnchor={index > 0}
                      className="flex flex-col gap-3"
                    >
                      <Message align="end">
                        <MessageContent>
                          <Bubble align="end">
                            <BubbleContent className="text-base">
                              {turn.question}
                            </BubbleContent>
                          </Bubble>
                        </MessageContent>
                      </Message>
                      <Message>
                        <MessageContent>
                          <Bubble variant="muted">
                            <BubbleContent className="text-base">
                              {turn.answer ? (
                                <>
                                  <p className="text-lg font-semibold">
                                    {headline}
                                  </p>
                                  <p>{detail}</p>
                                </>
                              ) : (
                                <Spinner aria-label="Looking it up" />
                              )}
                            </BubbleContent>
                          </Bubble>
                          {turn.answer && turns.length > 1 && (
                            <MessageFooter>
                              <Button
                                variant="link"
                                size="xs"
                                className="px-0"
                                aria-pressed={turn.id === shownId}
                                disabled={turn.id === shownId}
                                onClick={() => show(turn.id)}
                              >
                                {turn.id === shownId
                                  ? "Route is on the map"
                                  : "Show route"}
                              </Button>
                            </MessageFooter>
                          )}
                        </MessageContent>
                      </Message>
                    </MessageScrollerItem>
                  )
                })}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </MessageScrollerProvider>

        <div className="flex flex-col gap-3">
          <div
            role="group"
            aria-label="Example questions"
            className="flex flex-wrap gap-2"
          >
            {EXAMPLES.map((example) => (
              <Button
                key={example}
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => void send(example)}
              >
                {example}
              </Button>
            ))}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void send(draft.trim())
            }}
          >
            <Input
              name="question"
              aria-label="Your question"
              placeholder="Ask about an order…"
              autoComplete="off"
              spellCheck={false}
              maxLength={200}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              className="h-12 rounded-full px-5 text-base md:text-base"
            />
            <Button
              type="submit"
              data-ask
              aria-label="Send"
              disabled={pending}
              className="size-12 shrink-0 rounded-full [&_svg]:size-5!"
            >
              {pending ? <Spinner /> : <ArrowUpIcon />}
            </Button>
          </form>
        </div>
      </section>

      <section
        aria-labelledby="route-title"
        className={cn(
          "flex min-w-0 flex-col gap-10 px-6 py-6 transition-colors duration-700 md:px-10 md:py-8 lg:overflow-y-auto",
          TINT[shown ? stateOf(shown.result.status) : "passed"]
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            id="route-title"
            className="text-2xl font-semibold tracking-tight"
          >
            Behind the answer
          </h2>
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => void send("Show customer C001", 6)}
          >
            Send 6 at once to hit the limit
          </Button>
        </div>

        <div className="flex flex-col gap-3">
          <RouteMap
            key={shownId ?? 0}
            route={shown?.route ?? null}
            onInspect={setInspected}
          />
          <p className="min-h-5 text-sm text-muted-foreground">
            {inspected?.step
              ? `${inspected.step.label}: ${inspected.step.status || "no answer"}`
              : shown
                ? "Point at a stop to see what happened there."
                : "Ask a question to see which services it reaches. Questions are matched by keywords and IDs, not by a language model."}
          </p>
        </div>

        {shown && <Steps result={shown.result} route={shown.route} />}
      </section>
    </main>
  )
}
