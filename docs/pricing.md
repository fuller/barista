# Pricing

The UI shows stored **demo estimates** immediately, then requests verified store prices automatically. The versioned `src/catalog/data/demo-price-book.json` contains illustrative USD amounts for all 313 recorded product identities and 789 size entries. These are not current Starbucks prices. Demo estimates show a subtotal; tax and final total remain unknown. Recognized extra espresso shots add $1.25 each above the selected size’s included recipe. Additional syrup pumps cost $0.20, sauce pumps $0.25, inclusion scoops $0.50, topping portions $0.60, and cold foam portions $1.25. Sweeteners and milk substitutions have zero surcharge in the demo book. These illustrative rates are shared with structured-cart estimates. Milk and hot-foam reductions carry no charge or discount. Corrections, removals and replacements update the resolved ingredients; charges multiply by item quantity. Included recipe ingredients are not charged again. For example, a Grande Caramel Macchiato includes three vanilla pumps and regular caramel drizzle: adding two pumps estimates only two extras; removing vanilla or drizzle never discounts the base price; restoring defaults restores the included portions. Unknown recipes and unresolved wording retain the customization caution; these estimates do not establish actual Starbucks surcharges.

`src/domain/demo-pricing.mjs` calculates estimates independently of model output. The book validates its default amounts against the matching source size, including espresso sizes sold under names such as Doppio. Demo estimates use the same resolved size for base price and included ingredients. When a default cannot be resolved to an offered size, its line stays unpriced.

Pricing and cup ingredient labels share `src/domain/drink-ingredients.mjs`, which applies the scoped instruction history to exact drink-and-size defaults from the bundled full-menu recipe snapshot. Dynamic source ingredient metadata covers seasonal flavors, sauces, foams and toppings as well as the original ingredient vocabulary. Included quantities come from the source recipe rather than optional customization choices. Retained customization requests are interpreted against the product originally named in each request, then applied to the current drink's recipe after a product or size change. A complete validated live cart quote replaces the estimate. Partial or failed live quotes retain the whole-cart estimate; the application never mixes demo amounts into a verified total. Demo prices never enter the verified quote cache.

## HTTP service

Store lookup and live pricing use an authenticated Node HTTP service. Chrome is not required. Set `PRICING_SERVICE_TOKEN` to the same random secret of 32–512 characters in the service and application. Set the application's `STARBUCKS_PRICING_URL` to its origin. For local development, use `http://127.0.0.1:4174`, then run `npm run pricing:service` and `npm run dev` in separate terminals. See [deployment](deployment.md#pricing-service).

Store search is a small cached proxy for a fixed public Starbucks location endpoint. Searches share pending requests and cache sanitized public metadata for five minutes, up to 64 searches per layer. They never create guest sessions. The application validates and signs selected store identities for 24 hours. Without a service configured, local store lookup uses direct HTTP.

Opening the page and confirming a store create no pricing session. The first uncached cart quote creates an HttpOnly caller cookie and initializes an isolated anonymous upstream cookie jar. The service owns those jars in memory, serializes each caller's requests and cookie updates, and reuses guest state. Pending quotes, including active work, are limited to four per caller and 32 globally. Excess work returns a bounded retry hint; cancelled queued requests immediately release capacity, and disconnects abort abandoned upstream work. Restarting the service discards sessions. Secrets and cookies never reach client responses or logs.

Starbucks can reject guest creation or pricing, including HTTP 429. The service honors cooldowns and performs no automatic retries. When the quote API returns 429, the browser pauses live requests across cart edits and disables **Refresh prices**. It honors `Retry-After` from one second to one hour, defaulting to one minute. Fresh verified prices for the exact cart and store stay visible until expiry. Other carts show demo estimates.

When the pause ends, the browser checks the current nonempty cart once if live pricing is enabled and it needs a quote. A second 429 pauses requests again. After that wait, use **Refresh prices** to retry the same cart.

## Quote integrity and coverage

`POST /api/quote` verifies the signed store selection and resolves trusted size SKUs. Exact base configurations and a conservative plain-order grammar can be quoted. Unresolved literal modifiers remain unavailable for live pricing. Every menu item stays orderable. Live pricing accepts at most 50 lines and 100 units.

The protocol validates requested SKU and modifier echoes, quantities, USD currency, integer cents, arithmetic, expiry and complete tax. Unsupported fees, incomplete responses and mismatched configurations cannot produce a verified total. No checkout or purchase operation exists.

The private service accepts only rebuilt quote configurations, not arbitrary URLs. Its input is `{storeNumber, fulfillment?, items:[{itemId, sku, quantity, modifiers?:[{sku,quantity}]}]}`. Standard recipes use empty `childItems`; changes require actual source option SKUs. A modifier quantity describes the selected total, not an additional count. The recorded protocol fixture demonstrates parsing, not current prices.

## Caching

Server quotes are isolated by caller, store, fulfillment, SKU, quantity and modifiers. Pending requests coalesce with at most 32 active subscribers per configuration. Cancelled subscribers detach immediately; the last cancellation aborts the shared producer. Expiry never exceeds upstream lifetime or five minutes. Cancellation does not cancel another subscriber's shared work. A cleared session cannot be repopulated by late work.

Quote requests send current lines with empty undo history. A line can retain the original product, size and count for each request after edits. The server and quote cache check every retained request against the product and the shape at the time of the request. Recognized plain orders and exact size or count edits can use the current SKU and quantity. Ingredient requests and unknown wording stay on estimates. Undoing or removing those requests can make the item eligible again. A partial quote identifies the affected line and reason while keeping the whole cart estimated.

Only complete quotes without menu request text persist in the tab cache, up to 32 entries and 512 KiB. Older cache records are cleared on startup. Custom text and incomplete results stay in memory. The UI explains when a partial quote leaves the entire cart on estimated pricing. Keys include caller namespace, source menu version, store and exact ordered configurations. Revision/history changes or new line IDs may reuse the same cart quote only after validation and row remapping. Corrupt, expired or mismatched records are discarded. Demo estimates are calculated locally and never persisted as verified quotes.

**Refresh prices** bypasses both cache layers. A failed refresh never extends old expiry. Product-detail reads deduplicate identities and use at most four concurrent requests. Cart commits do not wait for pricing.

## Verification

Default tests use deterministic fixtures and never contact Starbucks. `npm run pricing:probe -- --live` makes one ordinary guest attempt and, only on success, one quote. It prints safe status and normalized money, never credentials or provider bodies. Unavailable results exit with code 2 and are not live passes.
