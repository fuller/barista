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

## Order interpretation

The browser sends text, the current cart and its latest undo snapshot to the server. Full undo history stays local. The model has no application session between calls.

Product selection keeps source groups and identity choices bounded. On an empty cart, the current profile can combine eligible single beverage additions or batch independent additions after exact clause boundaries are validated: exactly four independent beverage clauses share one 24-question packet; other eligible clause counts use packets of at most two clauses and twelve questions. A four-drink order takes one boundary request and one decision packet when every field is accepted. Packets execute sequentially. Each owning clause must independently pass coverage, action, product-group, identity, copy-count and size confidence checks. Source sizes and the complete command list are validated before one cart commit. Unproven, mixed or dependent requests use the existing group/identity pipeline; pending clarifications skip this shortcut. Detail questions resolve quantity and size. The default `lean-v10` profile skips detail only for eligible confident single-item beverage requests; uncertain applicability gets a selected-product decision. Confidence, margin, coverage and domain validation apply before committing. Dependent clauses use private drafts, and an accepted turn commits once. Clarification or failed validation leaves the cart unchanged.

Current-profile question defaults map ordinary black/brewed coffee to the offered hot Pike Place product, and explicit plain iced coffee to its own offered product. Small, medium and large cup requests map to Tall, Grande and Venti. Roast/package adjectives are not cup sizes, and explicit roast, decaf, Americano, cold-brew or packaged-coffee choices retain precedence. Every selected identity and size must exist in the source menu.

Exact validated decisions can be cached or share pending provider work within one process or Worker isolate. Keys include credentials, model, profile, menu, thresholds and exact body; subscribers cancel independently. Cart routing runs live. Guarded overlap can request an eligible identity alongside routing, consuming only the validated selected branch. Other clauses remain sequential. See [evaluation](evaluation.md) for profiles, comparison commands and limits.

## Client lifecycle

[XState actors](state-machines.md) own voice, speculative preparation, final submission and cancellation. React renders actor state and keeps view-only state. The default interface is a voice-first counter with a greeting and visible order cards; typing and the full menu are secondary controls. Manual edits, cancellation and replacement turns invalidate stale responses. Normal presentation uses typed question/price notices; conversation transcripts, speculative previews and technical diagnostics render only after enabling the local Debug mode checkbox. This changes presentation, not recognition, preparation, provider payloads or cart validation.

The café scene renders only the existing actor state; it owns no conversation logic. Drink illustrations come from a pure visual mapper over catalog identity and structured modifiers. A conservative presentation-only projector reads explicit accepted per-item ingredient requests, with later corrections taking precedence. Unsupported or ambiguous wording stays textual. Stable SVG layers fill, drain and resize without altering cart commands or prices; each pour owns its animation so unrelated changes do not restart it. Memoized SVG components add no provider requests or dependencies, and motion respects the browser’s reduced-motion preference.

Stable interim speech can prepare an interpretation without changing the cart. One replacement preparation is allowed after a transcript correction; each microphone session has at most two preparation attempts and one active candidate. Only matching final text and an unchanged revision can adopt it. One explicit Talk gesture starts an ongoing conversation. The actor stops recognition for final interpretation and spoken replies, then resumes only after the reply ends and the committed cart frame is recorded. End, microphone errors, page hiding, store changes and manual edits stop the conversation. Reply timeouts leave the microphone closed. After an accepted voice order, five quiet seconds trigger a current-price readback and close the conversation. Speech suspends the countdown; speech end starts a fresh quiet interval. Readback uses a revision/store/expiry-matched verified total or an explicitly estimated demo subtotal, without making model calls. Speech synthesis uses accepted acknowledgements. See the state-machine guide for states, events and resource ownership.

Demo checkout is a separate view and receipt state from `Order.confirmed`. Review stops the voice session and requires a current cart and price. A local store is optional for demo checkout; verified live prices still require a signed store selection. Only the explicit local simulation button creates a demo payment receipt. Cart, store and price changes invalidate a stale receipt or review; no card details or payment requests are collected.

## Menu and pricing

Catalog and menu queries start with bundled snapshots, revalidate with exact HTTP ETags, and reuse the validated query data on a matching body-free 304 response. Changed 200 responses undergo full validation; manual refresh still revalidates. Source synchronization validates snapshots before atomic replacement; UI refresh rereads the local snapshot. See [data](data.md).

Generic menu lines preserve source identity, size, quantity and literal customization requests. Those requests do not establish a computed recipe. Money is independent of model output. A versioned local price book provides clearly labeled demo estimates; estimated tax and final totals remain null.

The café is usable immediately with local demo estimates. In the background, `/api/stores?q=11201` selects the first returned default store without cancelling active speech, requests or clarification. The token stays in memory; a new visit fetches fresh metadata. **Change store** cancels the default lookup and opens manual ZIP/city or nearby search with café confirmation. Lookup failure keeps ordering and demo checkout available without opening the picker or retrying automatically. This is a cached HTTP-only lookup with bounded query validation and shared pending requests; it creates no guest session and has no browser fallback. **Use my location** requests browser geolocation only after a click. Coordinates are rounded to four decimal places and sent as `lat`/`lng`; permission denial, unavailable location and timeout retain manual search. Late location callbacks cannot replace a newer search. The server signs normalized store identities for 24 hours, so later Worker requests can verify selections without a shared database. Store selection never gates manual additions, typed orders, voice input or demo checkout. Only live price requests wait for a resolved, signed store. Explicitly changing a store preserves the cart and cancels older work. Background default resolution preserves a review or receipt when its price is unchanged.

Demo prices render synchronously from the local price book. TanStack Query requests live quotes in the background. Only a complete validated live quote replaces the estimate; failures and partial results keep the demo subtotal visible.

Pricing sessions start on the first uncached cart quote after adding an item. Page load and store confirmation create no pricing cookie or guest session. The same-origin `/api/quote` verifies the selected store, resolves trusted size SKUs and calls an authenticated HTTP service. That service owns bounded per-caller upstream cookie jars in one Node process. It uses ordinary API requests, serializes cookie updates and respects access-denial cooldowns. No Chrome runtime is involved.

Verified quotes are cached independently of cart commits. Exact configurations reuse whole quotes only through their original expiry; money, store, caller namespace and configuration are revalidated before remapping rows. Demo data never enters this cache. Explicit refresh bypasses both layers. Product-detail reads deduplicate identities and use at most four concurrent requests. Unresolved modifiers remain unavailable for live quotes. See [pricing](pricing.md) for contracts, coverage and setup.
