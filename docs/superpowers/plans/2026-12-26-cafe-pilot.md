# Barista • From voice demo to staffed pilot

**First milestone** — A customer orders a latte, interrupts the spoken reply to add a shot, halves the milk, removes the foam and reviews the correct price. The original cup updates in place. No echo gets ordered, no edit lands twice, and Stop works mid-sentence. A repeatable test explains exactly where any failure occurred.

**Product boundary** — Start at one fixed counter in a cooperating café with a staff member available. Prove one complete order before widening the menu or removing supervision. Keep the public practice site and the pilot separate. This plan does not authorize collecting customer audio, purchasing services, deploying changes, charging a card or sending an order.

## Critical path

| Sequence | Deliverable | Exit condition |
| --- | --- | --- |
| 1 • Baseline | [Customer simulator](2026-12-26-customer-simulator.md), tasks 1–2 | One command replays a full session, grades every turn and reproduces a failure by ID |
| 2 • Parallel work | Simulator tasks 3–4 and [streaming voice](2026-12-26-streaming-voice.md) tasks 1–2 | Browser receipts agree with the oracle. One streaming adapter accepts real audio behind a disabled flag |
| 3 • Integration | Voice tasks 3–5 | Interruptions, cleanup, noise and pricing pass on a physical target device. Compare identical inputs against native voice |
| 4 • Store truth | One partner store and one POS sandbox | Every pilot option maps to a sellable item and modifier ID. The POS returns availability, tax and the final total |
| 5 • Staffed pilot | Shadow orders, then supervised fulfillment | Staff can take over the same order. No ambiguous transaction is retried blindly |

Steps 1–3 are ready to build. Start partner discovery alongside step 1. Steps 4–5 depend on a merchant, a supported integration and hardware. Treat them as separate projects with acceptance criteria below.

## One interaction, two independent responsibilities

```mermaid
flowchart LR
  Mic[Tap to talk] --> Audio[Speech input]
  Audio -->|partial| Preview[Existing speculative preview]
  Audio -->|final| Actor[XState ordering actor]
  Preview -. exact match only .-> Actor
  Actor --> Decide[Validated decision endpoint]
  Decide -->|question| Actor
  Decide -->|commands| Cart[Commit once]
  Cart --> Cup[Recipe and animated cup]
  Cart --> Quote[Versioned price]
  Actor --> Reply[Spoken response]
  Audio -->|confirmed interruption| Reply
  Quote --> Review[Explicit order review]
  Review -. future pilot .-> POS[Merchant checkout]
```

- The actor owns conversation state and cancellation. Audio providers only recognize or speak words. The decision model cannot set prices, submit orders or charge cards.
- Keep model confidence 0.85, margin 0.15, complete-order validation, existing preparation defaults and five seconds of quiet after “Anything else?”. Silence ends listening and announces the amount. The customer chooses whether to review. Explicit payment remains separate.
- Only the current final utterance may mutate the cart. Partials may reuse the existing preparation path. Preserve the prior cart on uncertainty, ask one targeted question and keep the editable ticket available.
- Keep the mic as the only primary control above the order. Tap once to start, again to stop. Show a stop square throughout the conversation, animate only while listening, and respect reduced motion. Keep transcripts behind debug. Disclose the audio destination before opting into a new service.
- Run on the pinned Node 22.22.3, React 19, XState 5 and existing Worker. No new orchestration framework. Native voice, typing, menu and demo checkout remain usable independently of the experiment.

## Acceptance scorecard

These are proposed targets, not measurements. Report by device, speaker, noise level, order complexity and warm/cold start. Include sample counts, failures and timeouts alongside completed-turn percentiles.

| Measure | Definition | Initial target |
| --- | --- | --- |
| Tap feedback | Tap to first visible starting or active state | p95 under 50 ms |
| Preview | Stable partial received to first visible preview, eligible turns only | p95 under 250 ms. Report coverage separately |
| Correct cart | Independently marked end of speech to first painted correct item, edits, cup target and immediate price | p95 under 500 ms. Time verified quotes separately |
| Interruption | Actual customer speech onset to audible reply stopping | p95 under 150 ms |
| Spoken response | End of speech to first audible response, replies enabled | p95 under 700 ms |
| Exact orders | Every required field and price correct at review / all in-scope sessions, counting failed sessions | ≥99.5% pilot goal |
| Unnecessary questions | Clearly answerable turns that asked a question / clearly answerable turns | <2%. Separately count missed required questions |
| Independent completion | Sessions completed without staff / all eligible starts including abandonment | ≥95% pilot goal |
| Efficiency | All upstream attempts including canceled calls, tokens, audio seconds and spend per completed order | No additional decision calls on identical transcript schedules. Report speech spend separately |

**Release blockers** — Any observed echo order, stale write, unapproved payment, duplicate ticket, incorrect charged amount or lost confirmed order stops rollout. Require all scripted safety cases to pass. Never infer production accuracy from synthetic repetitions. Use a fresh, untouched natural-speech sample, report uncertainty and investigate failures before expanding. A small pilot only establishes feasibility.

## First evaluation set

- Author 10 core journeys and generate 100 timing variations for each. These 1,000 replays test state consistency. They are not 1,000 independent customers.
- For the first device comparison, use 5 consenting speakers × 4 scripts × 3 acoustic conditions = 60 sessions per input path. Scripts cover the latte correction, ambiguous second drink, a four-drink order and an interruption. Counterbalance path order. Score each microphone path against the same human-authored intent. Show results by cohort and keep failed trials in the denominator.
- Cap the first paid run at the smaller of the approved budget or the configured request and audio limits. Stop on the first safety blocker. A missing approval blocks paid trials only. Repeatable offline and local tests come first.
- Advance to supervised shadow testing only with no safety blockers, correct reference tickets for every core script, successful staff recovery drills, and no unexplained accuracy or cost regression. Report any missed latency target before expanding. Measure unaided completion only in the subsequent assisted pilot, where staff intervene when needed.

## From demo to a real counter

1. **Menu and pricing.** Pin a kiosk to its actual store. Import a versioned merchant catalog with allowed combinations, defaults, sizes, sold-out state and cents. Map each resolved order to canonical POS lines. Route unresolved instructions, allergen questions without verified information and absent items to staff. Show an estimated subtotal immediately. Require a current authoritative quote for the exact store and revision before payment. Requote on change and request approval for any price change.
2. **Staff handoff first.** Offer Help at any point. After two failed attempts on the same question, show staff the current ticket, pending question and quote status. Stop capture, transfer ownership once and keep edits synchronized. Test the staff claim, disconnect and resume paths. Keep raw voice and full transcripts out of the staff ticket.
3. **Transaction service.** Establish a durable checkout ID and server-side state before initiating payment. Use the partner's sandbox and payment terminal. Bind approval to the reviewed order and amount. Track payment, order acceptance and kitchen acknowledgment independently. Use unique operation keys and reconcile uncertain outcomes with provider records before retry. Test decline, double tap, timeout after authorization, device restart, cancellation, refund and lost kitchen acknowledgment. Staff must be able to resolve each uncertain state. Display a pickup number only after acceptance.
4. **Pilot.** First compare with independently entered staff tickets with writes disabled. Then enable sandbox orders on staff devices. Next, with merchant approval, require staff confirmation on each real ticket. Roll back to staffed ordering on a blocker. Clear personal session data between customers. Monitor correction rate, handoffs, order time, remakes and cost against the same store's staffed baseline.
5. **Later.** Add additional languages with their own scored cohorts, then catalog-grounded recommendations and opt-in preferences. Do not expand these while basic corrections or store reconciliation fail.

**Decisions before paid testing** — Choose the target device and speaker placement, permitted audio processors and retention terms, a hard test spend cap, and a merchant sandbox. Offline work can start immediately.
