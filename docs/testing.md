# Testing

Run from the repository root after `npm ci`:

```sh
npm test
npm run check
npm run build
npm run test:e2e
npm run eval:menu -- --validate-all
```

Unit tests cover domain validation, provider protocol handling, cancellation, source data, speculative voice preparation and evaluation harnesses. Progressive voice browser regressions exercise completed/in-flight adoption, corrections, failed preparation, withdrawn hypotheses, manual edits, recognition errors, and transcript limits. Browser tests use a deterministic server fixture, not real inference. The pinned browser runtime may download Chromium. Mocked tests establish application behavior, not model accuracy.

The [state machines](state-machines.md) have transition tests in `tests/ordering-machine.test.mjs` and `tests/voice-preparation-machine.test.mjs`. They cover actor cleanup, request transfer, stale responses, revision correlation and native timer binding. Browser regressions exercise the React Strict Mode integration.

CI validates all eight active model corpora without provider calls. Live runs require `--live`, consume request budgets and can incur charges. Count only completed passing cases as passes. [Evaluation corpora and commands](evaluation.md)

Store tests cover HTTP-only lookup, bounded caches, request coalescing, cooldowns and signed selection. Pricing tests cover demo-book completeness, integer money, unknown tax, configured-SKU protocols, lazy sessions, per-caller serialization, cancellation and response sanitization. UI tests verify immediate estimates while live requests are pending or failing, complete live replacement and exclusion of demo data from verified caches. Cache tests cover store/revision/configuration correlation, expiry, corrupt storage, caller-scope rotation, undo/re-add reuse and explicit refresh bypass. The opt-in `npm run pricing:probe -- --live` attempts an ordinary guest session and quote; no operation submits an order. See [pricing](pricing.md).

An optional synthetic browser-voice integration check lives in [experiments/live-voice](../experiments/live-voice/README.md). It uses real interpretation and requires a separately running configured server. It does not measure physical speech recognition or display paint.

## Drink animation checks

`tests/drink-animation-matrix.e2e.ts` exercises the finite visual modes: staged filling, pours, draining, removal/restoration, size and temperature changes, ice, cold foam, whip, non-drink fallbacks and reduced motion. Browser assertions sample actual SVG transforms, opacity and animation timelines. Seeded rapid edits check final state and cleanup after removal and undo. Voice/cart lifecycle tests cover stale responses and microphone/reply exclusion.

The renderer uses `src/ui/drink-geometry.mjs`, which is tested directly against family/temperature examples and ice boundaries. `tests/drink-visual-fuzz.test.mjs` runs 2,048 reproducible cases over structured modifiers and per-item histories. Failures report seed and case index. Properties include finite dimensions, stable unrelated ingredient heights, ingredient removal, separate cold foam, immutable inputs and ignored quoted/negated wording. This covers the supported visual domain; it is not exhaustive coverage of natural language.

```sh
node --test tests/drink-geometry.test.mjs tests/drink-visual-fuzz.test.mjs tests/drink-visual-requests.test.mjs
npm exec -- e2e run tests/drink-animation-matrix.e2e.ts tests/drink-making.e2e.ts --no-cache
```

These tests make no model calls. Physical microphone transcription and acoustic feedback require a real-device check.

## Interaction benchmark

Run `npm run benchmark:interactions` for deterministic manual and voice latency samples. Results go to `work/interaction-manual.json` and `work/interaction-voice.json`. Manual samples exercise 30 additions and 30 size changes with a 30-item cart. Voice samples revise interim speech and use a fixed 200 ms mocked inference delay, checking that only the matching final drink reaches the cart. Reports include median, p95 and HTTP turn counts.

These measure synthetic DOM-event/final-transcript to cart DOM at an animation frame. They do not measure physical paint, field INP, microphone recognition latency or live provider speed. Compare runs on the same hardware and browser without concurrent benchmark workloads. Timing is reported rather than enforced as a brittle shared-runner threshold; correctness assertions still fail the run.

Voice closeout tests use simulated clocks and browser speech callbacks to verify the five-second pause, continuous speech, current quote readback, stale prices, cancellation and microphone exclusion. Demo checkout tests verify explicit simulation, accurate review, stale-cart protection and a receipt that is distinct from order confirmation. These flows make no payment requests.

`tests/debug-mode.e2e.ts` verifies the normal view contains no speech transcript or speculative preview, toggling debug does not restart recognition or send extra turns, and muted questions and price notices remain usable. Tests that inspect raw transcripts or diagnostics explicitly enable debug through `tests/debug-fixture.ts`.
