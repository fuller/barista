# Barista

A text and browser-voice ordering simulator using a recorded Starbucks public menu. Choose a café, talk to the barista, and watch your order take shape. Typing and the full menu remain available. No payment or café submission. Not affiliated with Starbucks.

[Try the live app](https://barista-order-lab.andrew-fuller.workers.dev).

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

Conversational ordering uses OpenRouter and sends text and relevant cart context to the configured model. The default is `perplexity/pplx-decider-v1.3:free`; provider calls can incur charges. Without a configured provider, manual menu controls remain available.

## What to expect

- The first store returned for ZIP **11201** is selected automatically. **Change store** opens ZIP, city, and **Use my location** search; changing stores keeps your cart and requests new prices. Location permission is requested only after clicking that button. Failed default lookups leave manual search available.
- The menu is a recorded snapshot, not current store inventory.
- Customization requests remain literal text unless resolved by the recipe model. They do not establish a verified café recipe.
- Stored illustrative USD prices appear immediately. Verified store quotes are requested automatically through an optional HTTP service; unavailable live quotes retain clearly labeled demo estimates. See [pricing setup](docs/pricing.md).
- One tap starts a voice conversation. After an accepted order, the barista asks “Anything else?” and listens. Five quiet seconds trigger a price readback and end the conversation; speech pauses the timer until it ends. Recognition pauses during final interpretation and replies; leaving the page or a speech error stops it. Browser speech recognition depends on browser and service availability. Stable interim text may be interpreted before speech finishes; only final matching speech can update the cart. Audio is not stored by this application.
- Speech transcripts, speculative previews, request history and diagnostics are hidden by default. Enable **Debug mode** in **Conversation settings & details** to inspect them. Follow-up questions, errors, price readback and editable order controls remain accessible. Checkout requests can be expanded for review.
- An illustrated barista follows the conversation state. Drink sketches distinguish typical espresso, milk, and foam layers; they are illustrative, not verified recipes. New drinks fill in stages. Structured ingredient edits and clear accepted requests such as “extra shot,” “half the milk,” or “no foam” adjust the matching layers. Later explicit corrections take precedence; unsupported or ambiguous requests remain textual. These symbolic amounts do not establish a verified café recipe or price. All animation respects reduced motion.
- Ordering starts immediately while the default store loads in the background. Change store is optional; demo prices and checkout work even when store lookup fails. Demo checkout reviews the cart, available price and optional store. Only **Simulate payment** creates a demo receipt; no card details, real charge, or café submission are involved. Confirming an order does not mark it paid.
- The cart lives in browser memory. Reloading clears it. Confirmation only confirms the simulated cart.

## Develop

```sh
npm test
npm run check
npm run build
npm run test:e2e
npm run eval:menu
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
