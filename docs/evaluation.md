# Evaluation

Eight authored corpora exercise full-menu identity, size, quantity, literal requests, prior history and atomic clarification:

| Corpus | Cases | Role |
| --- | ---: | --- |
| `evals/menu-selection-dev.json` | 27 | Development regression |
| `evals/menu-selection-holdout.json` | 12 | Consumed holdout regression |
| `evals/menu-single-copy-regression.json` | 12 | Targeted quantity regression |
| `evals/menu-cart-context-regression.json` | 10 | Authored large-cart development regression |
| `evals/menu-singleton-modifier-regression.json` | 4 | Bare modifier follow-ups and ambiguous targets |
| `evals/menu-coffee-language-regression.json` | 11 | Everyday coffee names, cup sizes, and explicit roast/product overrides |
| `evals/menu-local-customization-regression.json` | 12 | Recipe journeys, local flavor requests, exact specialty names, final corrections and atomic ambiguity |
| `evals/menu-four-drink-packet-regression.json` | 9 | Four-drink batching, repeated products, local conjunctions, counts/sizes and atomic invalid requests |

The local customization corpus includes hand-authored drink outcomes. The grader checks espresso shots, ordered layer labels, ingredient accents and quantities, estimated unit cents, and whether the notes describe only the plain product. This last check establishes instruction eligibility only. The offline HTTP journeys also check SKU resolution, and Chromium exercises the animated SVG, microphone state, subtotal and simulated receipt.

The holdout has been inspected and must not be described as blind. These small corpora do not establish general model accuracy, physical voice accuracy, recipe correctness, pricing or real fulfillment.

## Reproduce

```sh
npm run eval:menu
npm run eval:menu -- --validate-all
npm run eval:menu -- --live --profile lean-v10 --split dev --max-requests 160 --output work/new-dev.json
npm run eval:menu -- --live --profile lean-v10 --corpus evals/menu-single-copy-regression.json --max-requests 160 --output work/new-target.json
npm run eval:menu -- --live --profile lean-v10 --corpus evals/menu-cart-context-regression.json --max-requests 160 --output work/new-cart.json
npm run eval:menu -- --live --profile lean-v10 --corpus evals/menu-singleton-modifier-regression.json --max-requests 30 --output work/new-modifiers.json
npm run eval:menu -- --live --profile lean-v10 --corpus evals/menu-local-customization-regression.json --max-requests 45 --output work/new-local-customization.json
npm run eval:menu -- --live --profile lean-v10 --split holdout --max-requests 160 --output work/new-holdout.json
npm run benchmark:menu -- --live --profile lean-v10 --control-profile lean-v9 --max-requests 250 --scheduling guarded-overlap --control-scheduling guarded-overlap --output work/new-latency.json
node scripts/compare-menu-evals.mjs baseline.json candidate.json
```

Default evaluation validates the selected corpus without inference. CI uses `--validate-all` to validate all 97 cases across the eight corpora without inference. Live evaluation reads `OPENROUTER_API_KEY` from the environment or repository `.env`; `DECISION_MODEL` or `--model` selects the model. Live runs can incur charges. Use unique output files under ignored `work/`. Existing report files are never overwritten. Do not run concurrent provider benchmarks. Restart the server before calling a browser observation cold. Missing usage remains unknown, not zero.

Evaluation defaults to 160 physical requests and concurrency 3; `--max-requests` accepts 0–5000 and `--concurrency` accepts 1–3. Latency benchmarks allow 1–250 requests total across conditions, capped at 150 for `--split holdout`. Budget exhaustion can leave cases unrun; errors and skipped cases are never passes.

Reports retain corpus, grader, source and harness fingerprints. The source fingerprint covers the `src/` tree, evaluation entry point and report writer, package manifest and lockfile. Compare matching cases, models, menus and complete coverage. Source changes, errors, unsafe mutations and passing-case regressions prevent a sound promotion claim. Different harness versions require review even when their golds match.

## Interpreting results

Use `lean-v10` for the current adapter; `lean-v9` and `lean-v8` remain comparison profiles. The current adapter retains literal requests and complete cart fields. Uncertain size or quantity applicability prompts clarification. Final answers require probability 0.85 and margin 0.15; unsupported recipe amounts are not inferred.

Exact requests can reuse validated answers or share an in-flight provider call within one process or Worker isolate. Cart routing remains live. `totalRequests` counts physical provider dispatches; `inflightHits` counts successful pending joins. A warm-cache result measures exact reuse, not performance on unique customer requests. Provider prompt-cache hits require separate evidence.

Latency benchmarks compare control, cold and warm conditions. They measure model work through atomic cart application, excluding microphone endpointing and browser paint. No production accuracy or latency guarantee follows from these authored regression suites.

## Progressive voice preparation

After 650 ms of stable interim recognition text, the browser can prepare an interpretation without committing the cart. Final speech adopts it only when trim-normalized text and cart revision match. Changed or withdrawn interim text cancels the stale candidate. One replacement preparation is allowed per microphone session, with the same debounce and exact-match validation. If matching preparation is pending, final speech waits for that request.

The [opt-in synthetic voice checks](../experiments/live-voice/README.md) exercise real-provider integration and request reuse. Their synthetic recognition events and next-frame callbacks do not measure microphone latency or physical display paint.

## Independent addition batching

The current `lean-v10` profile can combine eligible single beverage additions or independent additions on an empty cart into sequential packets. Exactly four independent beverage clauses use one 24-question packet after boundary validation, targeting two calls total. Other clause counts retain packets of at most two clauses and twelve questions. Group, identity, count, size and coverage remain independently gated at the existing confidence and margin. Unsupported sizes, incomplete responses, shared dependencies and uncertainty cannot produce partial commits. Nonapplicable packets fall back to the ordinary pipeline; batching is skipped when its fallback reservation cannot fit the unchanged 20-attempt turn budget. That budget counts cache and shared-request hits as well as network calls.

The opt-in [real voice benchmark](../experiments/live-voice/README.md) covers the reported add/duplicate and ingredient-boundary failures, source ownership, different quantities/sizes, shared modifications and fixed-cadence voice preparation. Default evaluation validation makes no provider calls. Live timing uses synthetic recognition events with real inference; physical ASR and physical paint are excluded.

## Preparation and packet experiments

```sh
node scripts/benchmark-voice-preparation.mjs
node scripts/benchmark-voice-preparation.mjs --live --scheduling guarded-overlap --max-requests 100
node scripts/benchmark-add-parallelism.mjs
node scripts/benchmark-add-parallelism.mjs --live --repeats 1 --max-requests 150 --output work/new-parallel-add.json
node scripts/benchmark-add-parallelism.mjs --live --experiment packet-size --repeats 2 --max-requests 220 --pace-ms 1000 --output work/new-four-drink-packet.json
```

The voice runner compares 650 ms and 300 ms preparation using ten scripted recognition timelines: short finals, endpoint delays, pauses before modifiers, corrections, changing punctuation, ambiguous targets, withdrawn speech and stale cart revisions. Both arms use the production preparation actor, real model interpretation in live mode and atomic command validation. Counts include cancelled requests, since cancellation does not establish that a provider did no work. Physical speech recognition, browser paint, the Worker proxy and decision caching are excluded. `pass` describes correctness; `rolloutRecommended` also requires complete comparable coverage, lower median latency, no extra requests and no extra discarded requests.

The addition runner compares adapter `addBatchConcurrency: 1` and `2` using single, paired and three-to-five-drink requests, local/shared modifiers and unsupported sizes in early/late packets. Two concurrent packets retain source ordering and validate before any cart mutation. An early rejected packet can waste one sibling dispatch. This remains benchmark-only opt-in: production defaults to sequential packets. Repeats alternate condition order; reports preserve each trial, dispatch count, golden failures and source fingerprint. A request-budget cutoff is incomplete evidence and prevents rollout. The 20-attempt turn budget, 0.85 confidence and 0.15 margin remain unchanged.

The packet-size experiment compares two-clause and four-clause packets at concurrency one against the four-drink corpus. It records actual question counts and requires the local-modifier case to reach 24 questions and reduce three calls to two on every repeat. Rollout also requires complete golden accuracy, exact ordered instruction parity, no per-case call increase and lower median latency for successful packet reductions. Pacing applies only between trials and is excluded from measured latency. Invalid or dependent orders may require the existing fallback pipeline.
