# Voice and ordering state machines

The client uses XState 5 and `@xstate/react`. The executable definitions are [ordering-machine.ts](../src/application/ordering-machine.ts) and [voice-preparation.machine.ts](../src/application/voice-preparation.machine.ts).

## Ownership

The ordering actor allows input before store resolution and owns the committed cart, pending clarification, conversation, errors, metrics, draft transcript and preview. React subscribes through [use-ordering.ts](../src/ui/use-ordering.ts); loading and listening indicators come from machine tags. React keeps input text, connection fetching, media-query/dialog state, and DOM refs.

The root callback actor creates the native speech input/output and preparation machine. Its cleanup disposes those resources, clears timers, cancels owned work and invalidates timing. Each final submission runs in a promise actor: leaving `submitting` aborts its transport and ignores late completion. Manual edits, new microphone sessions and replacement submissions invalidate old work.

Manual commands are applied and validated once before interrupting active work. A private per-actor result authorizes the internal commit transition and is consumed once; forged or replayed events cannot update the cart or cancel a request. Invalid manual edits preserve the active turn.

The order domain still validates immutable commands. Model confidence, coverage and complete-order validation remain on the server. Pricing still runs independently through TanStack Query and the browser pricing service.

## Ordering states

| State | Meaning |
| --- | --- |
| `idle` | Ready for typed input, microphone input or manual changes. |
| `listening.capture.active.capturing` | Accepting speech; no speculative request currently pending. |
| `listening.capture.active.preparing` | One speculative interpretation is pending. |
| `listening.capture.active.preview` | A hypothetical result is available; the cart is unchanged. |
| `submitting` | Waiting for the final typed/spoken turn, including adopted prepared work. |
| `settled` | Immediate routing after accepting a response. |
| `speaking`, `afterReply` | Play an accepted acknowledgement and wait for its matching committed frame before listening. |
| `listening.closeoutTimer` | Wait for an accepted order, count quiet time, or suspend the countdown during detected speech. |
| `closeout` | Stop capture, speak the price, then release the voice session without payment or automatic cart confirmation. |
| `clarifying` | A revision-bound pending question exists. Retry prompts without a pending slot return to `idle`. |
| `failed` | The turn failed; cart contents remain unchanged and new input is allowed. |

`busy` tags `submitting`; `listening` tags active capture; `preparing` tags pending preparation. The parallel timer does not restart capture. These modes are not duplicated as React state.

## Main events

| Events | Effect |
| --- | --- |
| `STORE.CHANGED` | Cancel requests, speech and clarification; retain the cart and set an explicitly selected store. |
| `STORE.RESOLVED` | Accept the initial background default only while no store is set; retain voice, requests, clarification and cart, and clear an older live quote. |
| `ORDER.SUBMIT`, `VOICE.FINAL` | Validate input and start or adopt a final request. |
| `VOICE.START`, `VOICE.INTERIM`, `VOICE.FINISH`, `VOICE.ERROR` | Coordinate a native recognition session and its draft. Finishing preserves final-result eligibility. |
| `ORDER.COMMIT`, `ORDER.RESET` | Apply valid manual changes and invalidate older work. |
| `REQUEST.CANCEL`, `CLARIFICATION.CANCEL` | Cancel owned work; question cancellation also clears its pending slot. |
| `CONNECTION.CHANGED`, `REPLIES.CHANGED` | Update external connection availability or speech preference. |
| `VOICE.SPEECH_STARTED`, `VOICE.SPEECH_ENDED` | Suspend the quiet countdown during speech and resume with five seconds on speech end. |
| `PRICE.CHANGED` | Publish a verified total snapshot for the current revision/store, with expiry. |
| `UI.LAYOUT_COMMITTED`, `UI.FRAME_PAINTED` | Publish local timing only for the matching turn and committed cart revision. |

## Preparation and request ownership

Preparation moves through `idle`, `waiting`, `debouncing`, `pending`, `ready`, `failed`, and `invalidated`. Unchanged trimmed interim text keeps its original 650 ms debounce deadline. Corrections before dispatch restart that timer. Each microphone session allows at most two preparation attempts, with one active candidate. After dispatch, changed interim text aborts the stale candidate and restarts the 650 ms debounce if one attempt remains. Withdrawn or oversized text clears the candidate and waits for valid text. After both attempts are spent, further changes enter `invalidated` until a new microphone session begins. A mismatched or failed preparation can still use one ordinary final request, for at most three HTTP turns per session.

Only an exact trimmed final transcript with the same cart revision can take pending or ready work. Taking returns the original turn ID, promise and abort controller, then resets preparation to `idle`. The final submission owns those resources from that point, so preparation cleanup cannot abort adopted work. A failure observed before adoption allows an ordinary final request. Failure after adoption is reported without an automatic retry.

Final responses must match the submitted turn ID and base revision. Commands are validated before committing. Cancelled or superseded invocations cannot commit a cart, publish a preview/timing sample, or speak an acknowledgement.

## Lifetime and testing

Actors are local in-memory state. Promises, abort controllers and native resources are not durable cart persistence. OpenRouter receives explicit context on every call; the actors do not create a model-side session.

Transition tests cover cleanup, request budgets, correlation and failure paths. Browser tests exercise React Strict Mode and native timer binding. See [testing](testing.md) for commands and coverage.

## Continuous conversation

`CONVERSATION.START` is an explicit user gesture. It enters listening and keeps the conversation enabled across accepted turns. Final speech stops recognition during submission. A spoken reply invokes a cancellable speech actor; listening resumes only after both reply completion and the matching cart frame. Latest completed timing remains available across automatic resumption. A clarification may resume listening without a cart commit.

`CONVERSATION.END` is idempotent when no conversation is active and does not cancel unrelated typed work. End, page hiding, store changes, manual edits, connection loss, recognition errors and disposal release resources. Muting an active reply cancels synthesis before reopening the microphone. A reply that never completes times out after 20 seconds, stops synthesis and ends the conversation; late callbacks cannot restart it. There is no page-load microphone request or silent retry loop after speech errors.

Modifier acknowledgements use the resolved recipe change, distinguishing applied, already satisfied and unrecognized edits. After an accepted voice cart change, the acknowledgement asks “Anything else?”. The silence timer is armed only for a nonempty resolved cart, not a pending clarification. Five quiet seconds stop capture and speculative work before speaking a price. Continuous speech suspends the timer, and speech end starts a fresh five seconds. Native no-speech can close capture without an unbounded recognition restart loop. Readback validates the verified quote’s revision, store and expiry; otherwise it computes the same demo subtotal shown in the cart and labels it estimated before tax. Unavailable pricing is spoken without inventing an amount. Readback ends voice, preserves the cart, and offers demo checkout. Cart confirmation and simulated payment are separate actions.
