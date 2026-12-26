# Customer simulator implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal** — Reproduce a customer session from the first word through a demo receipt and identify the first wrong turn.

**Architecture** — Replay authored journeys through the real order actor with replaceable transport. Grade each state against independent expected data. Chromium covers the rendered cup and checkout. Audio evaluation plugs into the same journeys in the [voice plan](2026-12-26-streaming-voice.md).

**Tech stack** — Node 22.22.3, node:test, XState 5 SimulatedClock, e2e Chromium, existing JSON graders.

**Spec** — [Staffed café pilot and scorecard](2026-12-26-cafe-pilot.md). Read [evaluation](../../evaluation.md) and [testing](../../testing.md).

## Global constraints

- Offline by default. Zero external requests in CI. Keep tests, fixtures and voice samples out of the deployed Worker bundle.
- Preserve all existing corpora and benchmarks. Existing inspected holdouts are regressions. Reserve unseen speakers and scripts for final evaluation.
- Compare expected identities, variant, quantity, resolved modifiers, ingredient counts, ordered layers, unit cents, subtotal, quote source and revision after every step. Store hand-authored expected values separately from observed data.
- Never count a fixture-driven pass as model or transcription accuracy. Record test mode in every report. Commit only each task's files or hunks.

## Review focus

1. Correct final subtotal hiding an earlier wrong drink → fail at the first mismatch.
2. Two visually similar drinks → target only the selected line.
3. Recognition correction → speculative result never becomes a committed duplicate.
4. Late price → review requires renewed approval.
5. Exhausted budget → skipped scenarios cannot count as passes.

### Task 1 • A runnable four-turn oracle

**Files** — Create `evals/journeys/latte.json`, `src/evals/journey-runner.mjs`, `scripts/evaluate-journeys.mjs`, `tests/journey-runner.test.mjs`. Add `eval:journeys` to `package.json`.

**Interface** — `runJourney(journey, {request, clock}) → Promise<JourneyReport>`. Use the existing TurnRequest and TurnResponse types from `src/contracts.ts`. Journey contains id, menuVersion and steps. Each step carries text, recorded response payload without runtime IDs, expected in the menu grader format and expected subtotalCents. Report includes id, mode, passed, firstFailure, steps and counts.

- [ ] Write tests for four accepted revisions, a wrong third-turn price despite a correct fourth-turn fixture, and a wrong menu version before any request. Assert `assert.equal(report.firstFailure.step, 3)` for the price mutation.
- [ ] Run `node --test tests/journey-runner.test.mjs`. Expect missing runner.
- [ ] Implement replay by adapting the actor harness in `tests/ordering-machine.test.mjs`. Drive callbacks, frame acknowledgments and timers. Inject recorded commands with the actual turn ID and base revision. Use `gradeMenuResult` in `src/evals/menu-runner.mjs` on each transition. Never apply the same commands a second time. Fail on unexpected extra requests or unmatched steps.
- [ ] Add `npm run eval:journeys -- --id latte` to print a per-step results table and exit nonzero on a mismatch. Validate expected ingredient details against the existing local customization corpus and the following independent fixture.

| Final utterance | Hot Grande 407:Hot | Milk | Foam | Demo cents |
| --- | --- | --- | --- | ---: |
| One latte | 2 shots | Standard | Present | 525 |
| Add an extra shot | 3 shots | Record post-shot layer | Present | 650 |
| Halve the milk | 3 shots | Half post-shot layer | Present | 650 |
| Remove the foam | 3 shots | Unchanged from turn 3 | Absent | 650 |

- [ ] Rerun the test and CLI. Expect all green and zero external requests. Commit `test: replay and grade latte edits per turn`.

### Task 2 • Corrections, ambiguity and deterministic variation

**Files** — Extend task 1 runner, tests and CLI. Add `evals/journeys/counter.json`, `tests/support/journey-decisions.mjs` and `tests/journey-decisions.test.mjs`.

**Interface** — `expandJourney(journey, seed, count) → Journey[]`. Support interim, final, late final, reply end, advancing the clock, manual edit and Stop. Each has explicit time, expected revision, expected pending status and allowed request count.

- [ ] Add negative tests. An ambiguous “make it oat milk” after hot and iced lattes preserves both lines until “the second one”. A stale answer after removal must not change the other line. Revised interim, empty withdrawal, repeated final, Stop, and late response must never duplicate a drink. Assert no closeout at 4,999 ms and correct review at 5,000 ms of uninterrupted quiet after replies.
- [ ] Run `node --test tests/journey*.test.mjs`. Expect missing event and seed support.
- [ ] Reuse the mocked provider pattern from `tests/target-clarification-http.test.mjs` for ambiguous targeting through `handleApi`. Keep ordinary recorded responses in replay mode. Use these ten core scenarios: latte edits, ambiguous oat milk, stale target after removal, large black coffee, American/Americana with cold brew, trenti and half syrup, four local modifiers, unsupported change, undo and a network failure followed by retry.
- [ ] Generate 100 seeded schedules per authored journey by varying pause placement, partial revisions and callback delays. Preserve authored meaning. Explicitly label cases crossing timeout boundaries. Persist only seed, case ID and failing step in CI output.
- [ ] Run `npm run eval:journeys -- --seed 42 --count 100` twice. Require identical normalized results, unchanged baselines and no external calls. Rerun unit tests. Commit `test: cover ambiguous edits and interrupted customer journeys`.

### Task 3 • One rendered order and receipt

**Files** — Create `tests/customer-journey.e2e.ts`, extract reusable checks from `tests/drink-making.e2e.ts` into `tests/support/cup-checks.ts`. Reuse `tests/store-fixture.ts` and the checkout interaction in `tests/demo-checkout.e2e.ts`.

**Interface** — `readCup(browser, itemId) → Promise<CupSnapshot>` returns node identity continuity, displayed size, ingredient labels, layer heights, price and animation state.

- [ ] Write a debug-off journey at 390 and 1440 px. Assert a single persistent cup, espresso growth, milk halving to three decimal places and zero foam. Check the ticket and receipt against 650 cents. Add a second case where a newer verified test quote arrives during review and requires fresh approval.
- [ ] Run `npm run test:e2e -- tests/customer-journey.e2e.ts`. Expect missing cup checks.
- [ ] Share the fixture from task 1. Check transition start before waiting for settled layers. Run reduced motion separately. No animation completion shortcut during performance sampling. Verify five seconds of silence never simulates payment. Require an explicit click and exactly one receipt.
- [ ] Run `npm run test:e2e -- tests/customer-journey.e2e.ts tests/drink-making.e2e.ts tests/demo-checkout.e2e.ts`. Require a clean exit including runner teardown. Commit `test: verify rendered ingredients through demo checkout`.

### Task 4 • Compare real decisions at fixed cost

**Files** — Extend `experiments/live-voice/voice-cart.live.e2e.ts`, `experiments/live-voice/server.mjs`, `experiments/live-voice/README.md`. Create `scripts/compare-journeys.mjs`, `tests/compare-journeys.test.mjs`.

**Interface** — `compareJourneys(before, after) → {comparable, regressions, metrics}`. Pair on journey ID, input schedule, menu, model, profile, device and cache state. Allow only the declared experiment variable to differ.

- [ ] Add tests for baseline 2 versus candidate 3 upstream calls on the same four-drink schedule, wrong-price fast result, absent case, and budget exhaustion. Expect regression, regression, incomplete and incomplete respectively.
- [ ] Run `node --test tests/compare-journeys.test.mjs`. Expect missing comparator.
- [ ] Preserve the 14-case benchmark as the default. Add a separate opt-in journey selection. Count upstream calls at the guarded server, including canceled work. Record input/output tokens when reported, otherwise unknown. Distinguish HTTP turns from provider requests. Use fresh processes for cold runs. Keep evidence under ignored `work/`.
- [ ] Pass comparator tests and `npm run eval:menu -- --validate-all`. With an approved budget, follow [the existing loopback instructions](../../../experiments/live-voice/README.md) for paired runs using the same explicit `LIVE_VOICE_MAX_REQUESTS`. Compare exact cart, unnecessary questions, p50/p95, failures, tokens and calls. Do not publish p95 from a single run as a production estimate.
- [ ] Require no newly wrong outcomes and no extra provider attempts on the fixed transcript schedules. Commit `test: compare bounded real-model journeys`.
