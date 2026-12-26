# Architecture

The React client browses a validated menu snapshot and holds the cart in memory. Customer controls use ui-sdk with the café’s existing CSS theme. SDK fields keep controlled values in React callbacks, store choices support keyboard navigation, and checkout uses SDK dialog focus management. The exported browser `uiAgent` bridge exposes named SDK actions for testing; marked checkout actions require explicit agent approval. The Worker serves content-hashed client scripts/styles with immutable caching and revalidates the HTML entry. It validates API requests. Provider credentials stay on the server. There is no login, real payment processor, database or fulfillment integration. Demo checkout stays in browser memory.

## Code layout

| Directory | Responsibility |
| --- | --- |
| `src/catalog` | Source snapshots, menu validation, product identities |
| `src/domain` | Immutable cart commands, revisions, undo, money |
| `src/application` | Turn coordination, XState actors, quote orchestration |
| `src/adapters` | OpenRouter interpretation, browser speech, Starbucks protocols |
| `src/services` | Private HTTP pricing boundary and public store proxy |
| `src/server` | HTTP validation, admission limits, safe diagnostics |
| `src/ui` | React views, actor subscriptions, query caches |

## Drink changes

The conversation retains the original utterance. Local commands store a verified clause or the corresponding recipe instructions. The cup, estimate and spoken feedback use the same recipe resolver for a given product, size and sequence of edits. It separates product wording from ingredients, including milk before a product name and modifiers shared across items. Relative shot changes start from the running total, stop at zero and flag totals above 12 as unresolved. “Less espresso” removes one shot. Unsupported changes remain visible as requests. The cup drawing limits visible liquid independently of the recipe count.

## Order interpretation

The browser calls `requestTurn` for typed orders, voice previews and final speech. The local interpreter matches the whole request against the bundled menu. `local-products.mjs` indexes names and spoken aliases, rejecting collisions. `local-additions.mjs` groups up to four independent items on an empty cart. `local-interpreter.mjs` resolves named edits, quantity and size changes, removals, undo and confirmation. `local-modifiers.mjs` checks the requested ingredient, amount and direction against the actual recipe change. It leaves unstated sizes unset so recipes and prices use the catalog default. The whole command list must pass `applyCommands` before the cart changes. A pending clarification, uncertain target or unmatched phrase defers the entire turn.

Remote turns send text, the current cart and its latest undo snapshot. Full undo history stays local. The client enforces a 64 KiB limit before sending. The model has no application session between calls.

Product selection keeps source groups and identity choices bounded. On an empty cart, the current profile can combine eligible single beverage additions or batch independent additions after exact clause boundaries are validated: exactly four independent beverage clauses share one 24-question packet; other eligible clause counts use packets of at most two clauses and twelve questions. A four-drink order takes one boundary request and one decision packet when every field is accepted. Packets execute sequentially. Each owning clause must independently pass coverage, action, product-group, identity, copy-count and size confidence checks. Source sizes and the complete command list are validated before one cart commit. Unproven, mixed or dependent requests use the existing group/identity pipeline; pending clarifications skip this shortcut. Detail questions resolve quantity and size. The default `lean-v10` profile skips detail only for eligible confident single-item beverage requests; uncertain applicability gets a selected-product decision. Confidence, margin, coverage and domain validation apply before committing. Dependent clauses use private drafts, and an accepted turn commits once. Clarification or failed validation leaves the cart unchanged.

Current-profile question defaults map ordinary black/brewed coffee to the offered hot Pike Place product, and explicit plain iced coffee to its own offered product. Small, medium and large cup requests map to Tall, Grande and Venti. Roast/package adjectives are not cup sizes, and explicit roast, decaf, Americano, cold-brew or packaged-coffee choices retain precedence. Every selected identity and size must exist in the source menu.

Exact validated decisions can be cached or share pending provider work within one process or Worker isolate. Keys include credentials, model, profile, menu, thresholds and exact body; subscribers cancel independently. Only unresolved requests reach the remote route. Guarded overlap can request an eligible identity alongside routing, consuming only the validated selected branch. Other clauses remain sequential. See [evaluation](evaluation.md) for profiles, comparison commands and limits.

For one confident note-only change with multiple eligible menu lines, the server can ask which item to edit. A pending target carries the proposed request, candidate IDs and cart revision. A unique product name, size, format, position or combination selects a candidate. The customer can also choose a labeled item button. Ambiguous descriptions keep the original change pending. The adapter revalidates the original change with that target and the handler accepts only one matching edit. Ambiguous answers leave the cart unchanged. Stale revisions are rejected. Other retries ask for the complete request.

### Decision engine configuration

The HTTP handler validates incoming orders and enforces admission limits. The decision engine in `src/application/decision-engine.mjs` owns provider selection, the decision cache, cooldowns and output validation. The browser and structured adapter share the catalog matcher in `src/domain/menu-addition.mjs`.

| Setting | Behavior |
| --- | --- |
| `DECISION_LOCAL_ENABLED` | On by default with Decider. Set to `false` to evaluate the remote route alone. |
| `DECISION_MODEL` | Defaults to `perplexity/pplx-decider-v1.3:free`. This adapter uses OpenRouter decisions and extractions. |
| `DECISION_FALLBACK_MODEL` | Empty by default. Set a tested OpenRouter structured-output chat model to enable a single backup attempt. Both adapters use the server's `OPENROUTER_API_KEY`. |

A provider 429 pauses that model in the current process or Worker isolate. The default pause is 15 seconds when no usable retry delay arrives. A final turn may use the backup on a provider 429, timeout, network failure or upstream 5xx. The backup accepts only independently matched single additions. It must agree with the source item, quantity, size and supported modifiers. It never recovers an invalid command, low-confidence selection, pending clarification, caller cancellation or app rate limit. A preview cannot trigger a backup request. An exact in-flight preview that encounters a provider 429 can hand the request back to the final turn once. With a backup configured, the primary and backup deadlines are eight and five seconds respectively.

Use [the routing and backup checks](evaluation.md#routing-and-backup-models) before enabling a paid model. Set a provider spending cap. A second model on the same account can share the same quota.

To install another engine, implement the `DecisionAdapter` contract in `src/contracts.ts` and register its factory in `src/adapters/registry.mjs`. The server can also inject a registry when creating its handler, which lets tests and alternate deployments use different adapters.

```js
const registry = createRegistry({
  alternate: {
    configure: env => env.ALTERNATE_API_KEY
      ? { apiKey: env.ALTERNATE_API_KEY }
      : null,
    create: createAlternateAdapter
  }
});
const handleApi = createApiHandler({ registry });
```

Use this handler for the server API and set `DECISION_PROVIDER=alternate`, its `DECISION_MODEL` and its server-only credential. `configure` returns a provider-specific configuration object (or `null` if unavailable), and `create` receives it alongside the model, menu profile, scheduling and decision cache. The adapter's `interpretTurn(input, { signal })` returns commands or clarification and honors cancellation. The engine coordinates clarifications and checks every command against the submitted cart. `/api/config` reports availability for the selected provider while keeping credentials private. Provider, model and credentials are selected on the server.

## Client lifecycle

[XState actors](state-machines.md) own voice, speculative preparation, final submission and cancellation. React renders actor state and keeps view-only state. The default interface is a voice-first counter with a microphone toggle and visible order cards; typing and the full menu are secondary controls. Manual edits, cancellation and replacement turns invalidate stale responses. Normal presentation uses typed question/price notices; conversation transcripts, speculative previews and technical diagnostics render only after enabling the local Debug mode checkbox. This changes presentation, not recognition, preparation, provider payloads or cart validation.

The counter renders actor status and committed drinks without an avatar. `src/ui/DrinkVisual.tsx` is the sole code-authored SVG drink visual. `src/ui/drink-composition.mjs` and `src/ui/drink-geometry.mjs` are pure models over catalog identity, serving size, matched recipe defaults and accepted per-item requests. Cup capacities and available recipe shot counts come from source data; displayed ingredient volumes remain clearly illustrative estimates. Half milk leaves room, removed foam disappears, and plain cold brew contains coffee and ice. `src/ui/drink-visual.css` animates pour, fill, or drain only when a voice commit changes the drink; arrival takes 320 ms and there is no idle motion. Reduced motion displays the final composition immediately. This path is local and makes no model requests or use of extra libraries or GPU rendering.

When streaming is enabled, an AudioWorklet converts mono input to 16 kHz PCM16 and posts 50 ms frames. A same-origin WebSocket carries the frames to a fixed Inworld relay. Only the server holds the upstream key. The relay sends an English language hint and immediately forwards spoken finals. It discards one trailing blank after a spoken final only while the input remains silent and no new turn is evident. The menu supplies up to 100 terms within a 2,000-character budget. The ordering actor pauses capture for decisions and replies, then starts a new capture on the warm connection. Another turn needs a new speech-start signal. Stop, rejection, timeout and closeout release the socket. On an upstream 429, the relay and browser remember a retry deadline, using 15 minutes when the provider omits a reset time and capping the wait at one day. Each Node process or Worker isolate has its own deadline. The browser stores only the timestamp locally and rechecks it on the next conversation.

On supported Chromium browsers, a quota error or a 3.5-second startup timeout transfers capture to browser recognition. The actor cancels speculative work. A five-second in-memory buffer feeds the original microphone samples into a private media track once native capture starts, then continues in order at the same delay. This adds replay time on the first affected turn. No audio is routed to speakers. Expired history requires a repeat. If the barista is speaking, the switch waits for the next listening turn. Other transport failures require another tap. Permission denial never triggers a fallback capture. Run `npm run benchmark:handoff` to compare historical connection timings and synthetic replay fidelity.

Voice corrections use the active cart and a short phrase retained from interim speech within the same turn. Restoring a dropped opening requires a matching size and drink prefix. An empty partial clears that evidence. The final controls all modifiers. Typed orders and pending clarification answers bypass correction. Stable interim speech can prepare an interpretation without changing the cart. One replacement preparation is allowed after a transcript correction; each microphone session has at most two preparation attempts and one active candidate. Only matching final text and an unchanged revision can adopt it. One explicit Talk gesture starts an ongoing conversation. The actor stops recognition for final interpretation and spoken replies, then resumes only after the reply ends and the committed cart frame is recorded. End, microphone errors, page hiding, store changes and manual edits stop the conversation. Reply timeouts leave the microphone closed. After an accepted voice order, five quiet seconds trigger a current-price readback and close the conversation. Speech suspends the countdown; speech end starts a fresh quiet interval. Readback uses a revision/store/expiry-matched verified total or an explicitly estimated demo subtotal, without making model calls. Speech synthesis uses accepted acknowledgements. See the state-machine guide for states, events and resource ownership.

Demo checkout is a separate view and receipt state from `Order.confirmed`. Review stops the voice session and requires a current cart and price. A local store is optional for demo checkout; verified live prices still require a signed store selection. Only the explicit local simulation button creates a demo payment receipt. Before confirmation, a changed amount needs explicit re-review. The receipt freezes the reviewed quote. A late price cannot reopen simulated payment. Changing the cart or choosing a different store starts a new review. No card details or payment requests are collected.

## Menu and pricing

Catalog and menu queries start with bundled snapshots, revalidate with exact HTTP ETags, and reuse the validated query data on a matching body-free 304 response. Changed 200 responses undergo full validation; manual refresh still revalidates. Build checks bind the recipe and price data to the bundled directory version. An open tab keeps its directory if a different version arrives. Source synchronization validates snapshots before atomic replacement. UI refresh rereads the local snapshot. See [data](data.md).

Generic menu lines preserve source identity, size, quantity and customization requests. Those requests do not establish a computed recipe. Money is independent of model output. A shared ingredient resolver applies per-item instructions to the versioned full-menu recipe store for fallback surcharge estimates and cup ingredient labels; ambiguous wording never establishes a verified charge. A versioned local price book provides clearly labeled demo estimates; estimated tax and final totals remain null.

The café is usable immediately with local demo estimates. In the background, `/api/stores?q=11201` selects the first returned default store without cancelling active speech, requests or clarification. The token stays in memory; a new visit fetches fresh metadata. **Change store** cancels the default lookup and opens manual ZIP/city or nearby search with café confirmation. Lookup failure keeps ordering and demo checkout available without opening the picker or retrying automatically. This is a cached HTTP-only lookup with bounded query validation and shared pending requests; it creates no guest session and has no browser fallback. Manual searches send the entered text or rounded coordinates in a same-origin `POST /api/stores` JSON body for forwarding to the Starbucks store finder. **Use my location** requests browser geolocation only after a click and rounds coordinates to four decimal places. Permission denial, unavailable location and timeout retain manual search. Late location callbacks cannot replace a newer search. The server signs normalized store identities for 24 hours, so later Worker requests can verify selections without a shared database. Store selection never gates manual additions, typed orders, voice input or demo checkout. Only live price requests wait for a resolved, signed store. Explicitly changing a store preserves the cart and cancels older work. Background default resolution preserves a review or receipt when its price is unchanged.

Demo prices render synchronously from the local price book. TanStack Query requests live quotes in the background. Only a complete validated live quote replaces the estimate; failures and partial results keep the demo subtotal visible.

Pricing sessions start on the first uncached cart quote after adding an item. Page load and store confirmation create no pricing cookie or guest session. The same-origin `/api/quote` verifies the selected store, resolves trusted size SKUs and calls an authenticated HTTP service. That service owns bounded per-caller upstream cookie jars in one Node process. It uses ordinary API requests, serializes cookie updates and respects access-denial cooldowns. No Chrome runtime is involved.

Verified quotes are cached independently of cart commits. Exact configurations reuse whole quotes only through their original expiry; money, store, caller namespace and configuration are revalidated before remapping rows. Demo data never enters this cache. Explicit refresh bypasses both layers. Product-detail reads deduplicate identities and use at most four concurrent requests. Unresolved modifiers remain unavailable for live quotes. See [pricing](pricing.md) for contracts, coverage and setup.
