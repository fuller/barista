# Evaluation

## Streaming speech

Run `npm run eval:voice` to check the 15 original reference cases offline. Use `--suite accents` for 18 additional utterances across six macOS English voices (US, UK, Ireland, India, South Africa and Australia). The `cafe` suite mixes the same 18 recordings with three synthetic conversations, equipment noise, steam and cup impacts. Each voice gets one example at 5, 10 and 15 dB whole-clip signal-to-noise ratio. Within each voice, each level uses a different phrase. Compare each noisy clip to its own clean recording.

Generate once on macOS with the selected voices installed. The generator writes speech to WAV files. Live evaluation streams PCM from those files without opening the microphone or playing audio through speakers. Preserve the WAV files in ignored `work/voice-eval/` to repeat a comparison. The accents command generates the source and background files for both new suites. Only use approved synthetic audio, mono 16 kHz PCM16, at most ten seconds per clip.

```sh
npm run eval:voice -- --generate
npm run eval:voice -- --suite accents --generate
VOICE_STREAMING=true npm run dev
```

In a second terminal run each suite independently. Each sends at most 90 seconds through the relay on port 4173, including two seconds of trailing silence per turn. There are no decision calls.

```sh
npm run eval:voice -- --live
npm run eval:voice -- --suite accents --live
npm run eval:voice -- --suite cafe --live
```

Reports retain interim text, raw finals, clip and vocabulary hashes, exact matches, critical phrases, word error rate, timing and every correction. Both scores use the same provider output. The corrector sees only speech for the current turn and prior cart state. Older captures without partials can only replay final text. It runs on interim and final speech before request reuse. Typed text stays literal. Missing, split and premature finals fail. A nonzero exit is intentional if any corrected case misses or the transport fails. After a missing or split final, the runner can start one fresh connection for the remaining cases. It never retries a failed clip. Unplayed cases stay in the denominator.

- Recheck local corrections offline with `npm run eval:voice -- --suite cafe --rescore path/to/report.json`.
- Compare recorded corrected transcripts with `npm run eval:voice -- --suite cafe --compare-corrected before.json after.json`. This preserves the rules used during each run. Both comparison commands use original provider timing. Check the separate local processing times for any added delay.
- Compare raw recognition releases with `npm run eval:voice -- --suite cafe --compare before.json after.json`. The comparator requires matching audio hashes, flags lost exact matches and compares latency on jointly correct clips.
- Measure final latency from the last audible sample of the clean reference. This excludes connection setup. Partial timing starts at clip onset. Local processing time is measured separately and added to the paired estimate. At these sample counts, each suite’s p95 is its slowest valid final.

These small synthetic sets measure transcription. Test real speakers and hardware separately. The Chromium checks in `tests/streaming-flow.e2e.ts` use a synthetic microphone with controlled transcripts and decisions to verify corrections, cup layers, prices, checkout and native fallback.

## Everyday conversations

The offline suite grades each spoken turn against an expected cart, including item targets, quantities, preparation, ingredients, cup layers, demo line prices, subtotal and confirmation. A `null` expectation requires deferral. The real cart carries forward after a correct local action. A missed or incorrect action resets the next turn to the expected cart so one error cannot hide another.

| Command | What it measures |
| --- | --- |
| `npm run benchmark:everyday` | 2,507 turns in 1,281 hand-written synthetic visits across `evals/everyday-*.json`. Use `-- --dev --verbose` to list misses on older sets or `-- --recent` for the latest two. |
| `npm run benchmark:everyday -- --sample 20261215` | 500 seeded visits. Openings exclude normalized duplicates from the written sets and development seed 20261214. A new seed tests new combinations within the same grammar. |
| `npm run eval:counter` | Correction, negation, background speech, ambiguity, modifier, pricing and undo tests, including 1,263 counter scenarios. |
| `npm run eval:replay` | Silent Chromium replay of saved speech finals through checkout. Checks microphone handoff, cup volumes, prices, frame timing and zero remote decisions. Set `CAFE_REPLAY_AUDIO=1` to require matching local audio from both voice generation commands, or `0` for transcripts alone. |
| `npm run eval:shadow` | Reproducible sample of synthetic local commits. For a paid comparison, set `OPENROUTER_API_KEY` and append `-- --live --max-requests 20`. The cap counts physical calls. |

CI requires zero wrong local actions and at least 85% correct local turns overall, on the recent pair and on the seeded sample. Every turn counts, including required deferrals. `precisionPct` measures correctness among accepted turns. `whole` counts visits completed entirely locally. The new-phrasing count ignores case, punctuation and whitespace. Both written sets and fixed seeds become regression tests once inspected. Measure unfamiliar speech with separately authored visits collected before examining parser behavior. Record first-pass results separately from reruns.

Timings cover the client decision and applying commands after transcription. Append `--loopback` to include an immediate local HTTP reply on deferred turns. Use `--baseline work/before` with a trusted prior tree containing `work/before/src` to compare both versions on the same inputs. The benchmark requires every previously correct turn to remain local. Deferred turns can entail multiple provider requests. Timings exclude capture, model inference, rendering and store lookup. The replay measures saved final to the frame after a cup changes, including any UI scheduling delay.

## Private speech evaluations

Bind a dedicated private Cloudflare KV namespace as `SPEECH_SAMPLES` in the Worker. Forks must replace the namespace ID or remove the binding. The option stays hidden without KV. To try it locally, build and run `npx wrangler dev --local` with the Worker configuration.

Before the first order, turn on **Help improve voice ordering** in conversation settings. Speak the order, end the conversation, then select **Review voice example**. Check every turn for names and private details. Choose **Share example** or **Discard**. Starting over clears the draft. The app never submits an example automatically.

The browser filters final microphone transcripts before contextual correction. Typed edits, mixed input, unrecognized words, suspicious numbers or more than 12 turns block sharing the entire example. Each turn is limited to 300 characters. The Worker revalidates the filtered text and stores only the turns, consent flag and format version under a random key for 30 days. No audio, cart, store, IP or customer identifier goes into the sample. Network services still see connection metadata and normal voice and decision processing is unchanged. Filtering cannot guarantee anonymity. Treat all examples as private.

### Review and score

1. On an authorized private workstation, run `npm run speech:pull -- --remote` after deployment, or use `--local` for local KV. This deduplicates into `work/speech/inbox/` and prepares one label file per conversation in `work/speech/review/`. For previously imported samples, run `npm run speech:review -- prepare`.
2. Inspect each pending file. Set `status` to `discard` for private, unclear or unusable examples. The next preparation or build erases matching local inbox text and replaces the label with a discard marker to block reimport. KV copies expire separately. Leave unfinished reviews pending.
3. Label each turn from the customer's words independently of the parser. Keep the text and order intact. Use menu identities from [the catalog](../src/catalog/data/starbucks-menu-directory.json) and include all remaining instructions on edits. Use `null` only on a final turn where the app must defer. Set `status` to `approved` once the whole conversation has been checked.

Example label for two turns

```json
{
  "status": "approved",
  "turns": [
    {"text": "one latte", "expected": [{"type": "add-menu", "identity": "407:Hot"}]},
    {"text": "add an extra shot", "expected": [{"type": "update-menu", "itemId": "menu-1", "changes": {"instructions": ["extra shot"]}}]}
  ]
}
```

```sh
npm run speech:review -- build
npm run eval:speech -- dev
npm run eval:speech -- holdout
```

Each score rebuilds the approved splits. Normalized opening phrases stay together in an approximate 80/20 split. Tune on dev only. Inspect private `work/speech/dev-failures.json` before the next import, build or score clears it. Reserve holdout for a release check. Keep all local copies private and delete them when no longer needed. The KV expiry does not delete local files. Never commit, upload, or paste examples into issues.

The offline replay checks actions, ingredients, cup composition and demo prices after each turn. It restores the labeled cart after a miss to isolate the next turn. The console reports aggregates only. Require zero incorrect local actions and at least 85% correct local turns, counting deferrals in the denominator. Track whole conversations separately. An empty split cannot pass. These results describe unique, filtered, voluntarily shared transcripts. They cannot establish microphone transcription accuracy or coverage across all customers.

## Routing and backup models

Run `npm run benchmark:routing` offline. It grades local commits against the menu corpora and counts deferred cases separately. Any wrong local commit fails the check. The timing sample includes local request handling and applying commands to the cart. It excludes transcription, networking, rendering and live pricing.

For a live backup comparison, set `OPENROUTER_API_KEY` on the server. Replace both model IDs below with eligible chat models. The command can incur charges. It stops testing each candidate on its first provider error or timeout.

```sh
npm run benchmark:backup -- --live --max-requests 20 --model vendor/model-a --model vendor/model-b
```

Each model gets four rejection controls and up to ten positive cases. Check the number actually completed before comparing latency and cost. The grader checks identity, size, quantity, literal instructions, resolved ingredient changes and demo subtotal. A missing cost means the provider did not report a complete cost. The offline tests use fixture responses and cannot establish real model accuracy.

## Menu decisions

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
