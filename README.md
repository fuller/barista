# Barista

A text and browser-voice ordering simulator using a recorded Starbucks public menu. Talk to the barista and watch your order take shape. You can change the default café anytime. Typing and the full menu remain available. No payment or café submission. Not affiliated with Starbucks.

[Try the live app](https://barista-order-lab.andrew-fuller.workers.dev).

## Give a demo

Open **Guided examples** beneath the microphone. Pick **Build a latte**, **Two drinks**, or **One sentence**. Use **Next step** to explain each change or **Play** to advance automatically. **Replay** starts over. The examples use saved OpenRouter commands and call counts, the real cart reducer, and local demo prices. They need no API key and leave the current order untouched.

For a live conversation with predictable estimates, select **Conversation settings & details → Use demo prices only**. Clear it to resume automatic store quotes. Debug mode shows the configured decision provider and model.

## Run locally

Use Node 22.22.3 (pinned in `.node-version`) or Node 24.8+:

```sh
git clone https://github.com/fuller/barista.git
cd barista
npm ci
cp .env.example .env
# Set OPENROUTER_API_KEY in .env.
npm run dev
```

Open http://127.0.0.1:4173. Restart after source or configuration changes. Keep credentials on the server; never commit `.env`.

With `VOICE_STREAMING=true` and an OpenRouter key, tapping the mic sends audio through the app server to Inworld via OpenRouter. Turn off **Stream audio to Inworld via OpenRouter** under conversation settings to use browser recognition where available. On a provider rate limit, the app uses browser recognition where available until the retry time. Supported Chromium browsers also switch when startup exceeds 3.5 seconds. They pass up to five seconds of buffered microphone audio to browser recognition so it can hear the start of the order. Audio stays in memory only during the turn. If the handoff cannot preserve the full request, repeat it when prompted. Typing remains available.

The browser handles exact menu names and common edits locally. Try “one latte,” “add an extra shot,” “halve the milk,” and “remove the foam.” The same cup updates with each turn. Debug mode shows the decision route, elapsed time, request count and reported model cost. Audio transcription and store pricing run separately.

More complex orders send text and cart context to the configured model. The default is `perplexity/pplx-decider-v1.3:free`. Without a key, local orders, browser speech where supported and menu controls remain available. The optional backup model is off by default.

Set `DECISION_MODEL` to switch compatible models. For a different provider, [register a decision adapter](docs/architecture.md#decision-engine-configuration) and set `DECISION_PROVIDER`. Restart after changing either setting.

## What to expect

- The first store returned for ZIP **11201** is selected automatically. **Change store** opens ZIP, city, and **Use my location** search; changing stores keeps your cart and requests new prices. Location permission is requested only after clicking that button. Failed default lookups leave manual search available.
- The menu is a recorded snapshot, not current store inventory.
- Customization requests remain literal text unless resolved by the recipe model. They do not establish a verified café recipe.
- Stored illustrative USD prices appear immediately. Verified store quotes are requested automatically through an optional HTTP service; unavailable live quotes retain clearly labeled demo estimates. See [pricing setup](docs/pricing.md).
- One tap starts a voice conversation. After an accepted order, the barista asks “Anything else?” and listens. Five quiet seconds trigger a price readback and end the conversation; speech pauses the timer until it ends. Recognition pauses during final interpretation and replies; leaving the page or a speech error stops it. Browser speech recognition depends on browser and service availability. Stable interim text may be interpreted before speech finishes; only final matching speech can update the cart. Audio is not stored by this application.
- Speech transcripts, speculative previews, request history and diagnostics are hidden by default. Enable **Debug mode** in **Conversation settings & details** to inspect them. Follow-up questions, errors, price readback and editable order controls remain accessible. Checkout requests can be expanded for review.
- The microphone shows when the app is listening. Animated cups illustrate recipe proportions and reflect accepted changes. Reduced motion is supported.
- Voice example sharing is disabled. [Ordering benchmarks](docs/evaluation.md#everyday-conversations) use synthetic café conversations and generated speech.
- Ordering starts immediately while the default store loads in the background. Change store is optional; demo prices and checkout work even when store lookup fails. Demo checkout reviews the cart, available price and optional store. Only **Simulate payment** creates a demo receipt; no card details, real charge, or café submission are involved. Confirming an order does not mark it paid.
- The cart lives in browser memory. Reloading clears it. Confirmation only confirms the simulated cart.

## Develop

```sh
npm test
npm run check
npm run build
npm run test:e2e
npm run eval:menu
npm run benchmark:everyday
npm run benchmark:everyday -- --sample 20261215
npm run eval:replay
```

Tests use deterministic fixtures. `eval:menu` validates evaluation cases without inference; live evaluations require explicit `--live`.

## Documentation

| Guide | Purpose |
| --- | --- |
| [Architecture](docs/architecture.md) | Code layout, decision pipeline, and data flow |
| [Art direction](docs/design/art-direction.md) | Café storyboard, illustration rules, and motion |
| [State machines](docs/state-machines.md) | Voice and ordering states, events, and cancellation |
| [Testing](docs/testing.md) | Local checks and test coverage |
| [Evaluation](docs/evaluation.md) | Model quality, token, and latency evaluation |
| [Pricing](docs/pricing.md) | Demo estimates, live pricing service and coverage |
| [Deployment](docs/deployment.md) | Cloudflare configuration and CI deployment |
| [Data](docs/data.md) | Menu provenance and refresh |
| [Contributing](CONTRIBUTING.md) | Contribution workflow |
| [Security](SECURITY.md) | Reporting vulnerabilities and deployment boundaries |

Code licensing and upstream content are separate: see [LICENSE](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md).
