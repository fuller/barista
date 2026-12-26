# Streaming voice implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal** — Let a customer interrupt an acknowledgment naturally, retain every accepted edit and immediately stop capture on demand.

**Architecture** — Keep the ordering actor as the only cart coordinator. Give it a conversation-scoped input session that can pause transcript delivery without releasing its microphone. Start with native spoken replies and a private, opt-in streaming transcription trial. Use the [simulator](2026-12-26-customer-simulator.md) as the comparison harness.

**Tech stack** — React 19, XState 5, TypeScript, Cloudflare Worker, browser audio, Node 22.22.3 and Chromium.

**Spec** — [Staffed café pilot](2026-12-26-cafe-pilot.md). Read [current state machines](../../state-machines.md) and [architecture](../../architecture.md).

## Global constraints

- Preserve `/api/turn` as a text endpoint. Keep 0.85 confidence, 0.15 margin, whole-order validation, 650 ms preparation delay, two-candidate cap, 600-character limit and 5,000 ms quiet closeout. No extra model calls from audio frames.
- Default to native voice. No capture or speech session on page load. Before the first streaming tap, identify the processor and what it receives. No silent failover to another processor. Keep type and menu available.
- No stored customer audio, credentials in the bundle, transcript logs or debug-by-default. Use only consented test recordings or synthetic speech. Keep private samples outside the repo. Restrict the trial to enrolled test devices.
- Eight authored menu corpora, native voice, Stop, reduced motion and demo checkout must remain green. Keep pending UI changes in the working tree intact and stage only task-specific changes.

## Review focus

1. Permission resolves after Stop → immediately close late tracks.
2. Multiple segment finals → one utterance and one submission.
3. Espresso machine noise or the barista's voice → no customer turn.
4. A correction overlaps a reply or network request → no lost first word or wrong target.
5. Device sleeps or loses network mid-turn → no silent restart or abandoned microphone.

### Task 1 • Session lifetime separate from turn lifetime

**Files** — Create `src/adapters/voice-session.ts`, `tests/voice-session.test.mjs`. Adapt `src/adapters/voice.ts` and the resource setup, beginListening and clearResources in `src/application/ordering-machine.ts`.

**Interface** — `createVoiceSession(callbacks: VoiceCallbacks): VoiceSession`. Extend the current VoiceInput lifecycle with `pauseTurn(): void` and `monitorReply(onInterrupt: () => void): void`. Preserve start, finish, stop and dispose. Native pause stops native recognition. Native monitoring does nothing and continues to use turn-taking. Preserve the injected voice factories in existing tests.

- [ ] Add actor tests for Stop before permission resolves, a second tap after Stop at identical cart revision, duplicate final, unmount, and hidden page during reply. Assert `assert.equal(requests.length, 0)` for stale events and `assert.equal(track.readyState, 'ended')` after teardown.
- [ ] Run `node --test tests/voice-session.test.mjs tests/voice-lifecycle.test.mjs tests/ordering-machine.test.mjs`. Expect missing session module.
- [ ] Assign a session generation per conversation and utterance sequence per capture. Invalidate before async cancellation. On spoken submission pause the turn after preparation adoption. On Stop, timeout, failure, manual replacement, store switch, page hide and unmount close all resources. Do not change the native discard versus finish distinction. Keep actor startup free of permission prompts.
- [ ] Rerun the tests. Confirm one permission request per streaming conversation and no automatic restart after explicit Stop. Commit `refactor: separate voice capture sessions from individual turns`.

### Task 2 • Select and integrate one transcription provider

**Files** — Add `experiments/live-voice/audio-trial.mjs`, `src/adapters/streaming-input.ts`, `src/server/voice-session.mjs`, `tests/streaming-input.test.mjs`, `tests/voice-session-api.test.mjs`. Update `src/server/api.mjs`, `scripts/build.mjs`, `src/ui/use-ordering.ts`, `src/ui/App.tsx`, `.env.example`, `docs/deployment.md` and `README.md`.

**Interfaces** — `POST /api/voice/session` with no audio or cart returns `{token, expiresAt, processor}` for one short-lived, transcription-only session. `createStreamingInput(callbacks: VoiceCallbacks, deps: StreamingDependencies): VoiceSession` receives injected media acquisition, session issuance and transport. Expose only availability and processor name in `/api/config`.

- [ ] Before production integration, screen two providers against current vendor documentation for browser streaming, scoped temporary access, partial revisions, explicit utterance endpoints, cancellation, retention controls and billing caps. Exclude unsupported options. Use identical authorized clips, devices and noise conditions. Score command accuracy, first partial, final delay, false endpoints and cost per completed order. Pick the lowest latency among options meeting correctness, data and budget requirements. Record evidence and the decision in the experiment README. If none qualifies, keep native mode and report the blocker.
- [ ] Write tests for disabled service, unauthorized device, wrong origin, rate limit, expired grant, aborted grant, offline, empty partial, revised segments, duplicate segment and late final. Assert zero token requests before a tap, no secret in config, no upstream retry after Stop, and exactly one transcript for “a latte” plus “with oat milk” at utterance end.
- [ ] Run `node --test tests/streaming-input.test.mjs tests/voice-session-api.test.mjs`. Expect missing modules.
- [ ] Implement server-only token issuance in the protected pilot environment. Require authenticated device access, validated origin, a separate issuance quota, no-store responses, fixed upstream destination and provider-side spend ceiling. Fail closed when any control is missing. Limit pilot CSP connections to self and the selected streaming endpoint. Leave public `connect-src 'self'` unchanged.
- [ ] Select the adapter at conversation start from the loaded configuration. Keep the existing actor alive across config refreshes. Request microphone permission from the user gesture. Stream only after consent. Assemble stable segment IDs and revised tails into the complete interim string. Emit one final on a confirmed utterance boundary. Reject oversize utterances without truncation. Show a retry or typing action on disruption.
- [ ] Rerun both suites plus `npm run check && npm run build`. Verify the public build makes zero audio-vendor calls. Commit `feat: gate streaming transcription behind a private pilot`.

### Task 3 • Interrupt speech without ordering the echo

**Files** — Add `src/adapters/reply-monitor.ts`, `tests/reply-monitor.test.mjs`. Update `src/adapters/streaming-input.ts`, `src/application/ordering-machine.ts`, `tests/ordering-machine.test.mjs` and `tests/continuous-voice.e2e.ts`.

**Interface** — `VOICE.INTERRUPT` carries session and reply generation. Accept only while the matching acknowledgment or clarification is playing. Keep final price closeout terminal.

- [ ] Test recorded reply alone, grinder alone, simultaneous reply plus customer, Stop during interruption and late reply completion. Require zero submissions for echo and noise. For “add an extra shot” require one update, three shots and 650 demo cents. Preserve pending clarification on interrupted questions.
- [ ] Run `node --test tests/reply-monitor.test.mjs tests/ordering-machine.test.mjs`. Expect missing monitor and interruption handling.
- [ ] Enable echo cancellation where supported. While speaking, keep a bounded 250 ms in-memory audio buffer and gate audio locally. Use near-end voice detection on echo-canceled input. Do not rely on transcript string equality. On confirmed interruption cancel output immediately, invalidate its callbacks, restart normal capture with pre-roll once, and keep the latest committed revision. Discard buffered audio on Stop. If echo separation fails on the device, disable interruption and retain half-duplex operation.
- [ ] During submission allow at most one queued utterance in streaming mode. Hold it outside speculation until the first result and matching UI frame arrive. Apply to the updated order only after a successful unambiguous commit. Skip obsolete spoken feedback. If the first turn failed, needs clarification or another edit intervened, discard the queue and ask the customer to repeat. Never silently replace a queued command. Test rapid follow-up, overflow and cancellation.
- [ ] Resume normal five-second silence timing only when eligible. Check native mode remains unchanged. Run the unit tests and `npm run test:e2e -- tests/continuous-voice.e2e.ts tests/voice-closeout.e2e.ts tests/voice-counter.e2e.ts tests/progressive-voice.e2e.ts`. Commit `feat: interrupt replies and serialize overlapping edits`.

### Task 4 • Measure real audio and choose the reply path

**Files** — Add `experiments/live-voice/audio-session.e2e.ts`, `experiments/live-voice/audio.config.ts`, `tests/audio-metrics.test.mjs`, `experiments/live-voice/audio-metrics.mjs`. Extend `experiments/live-voice/README.md`. Keep the existing synthetic suite separately runnable. Extend the loopback server in `experiments/live-voice/server.mjs` with separate private audio trial admission only after simulator task 4 lands.

**Interface** — `summarizeAudioRun(samples) → {counts, latency, correctness, calls, cost}`. Each sample includes journey ID, device, noise cohort, adapter, mode, reference speech boundaries, milestones, expected/actual outcome codes and measured usage. Do not store customer text.

- [ ] Add a timestamp test where the annotated last word ends at 1,000 ms, the service final arrives at 1,350 ms and the cart paints at 1,470 ms. Expect 470 ms, not 120 ms. A timeout must count as failure. Missing price telemetry is unknown, never free.
- [ ] Run `node --test tests/audio-metrics.test.mjs`. Expect missing summarizer.
- [ ] Implement three labeled modes. Synthetic transcript isolates decisions. Replayed audio includes transcription and endpointing. Physical speaker and microphone tests add room acoustics and reply leakage. Use a shared monotonic time base or calibrated external reference. Distinguish first correct frame, animation settled and verified price. Never substitute a recognition callback for a physical speech boundary.
- [ ] Run the unit test. After budget approval run `npm exec -- e2e run --config experiments/live-voice/audio.config.ts --no-cache` on a dedicated loopback pilot harness. Refuse absent caps, missing clips, shared public targets or missing authorization. Compare native and streaming on identical journeys. Physically repeat in quiet, café chatter and grinder conditions with multiple speakers and overlapping replies. Verify the mic actually releases.
- [ ] Keep native output if it meets the audible response and cancellation goals. If it misses, compare one streaming output adapter behind the existing `createVoiceOutput` contract in a separate measured change. Require immediate playback cancellation, purged queued audio and no late callback. Commit `test: measure actual speech through cart and reply`.

### Task 5 • Release gate and rollback

**Files** — Update `docs/testing.md`, `docs/deployment.md`, `docs/state-machines.md` and `tests/voice-session-api.test.mjs`.

- [ ] Test turning off issuance during an active trial. Assert new grants stop, existing bounded sessions end on expiry or Stop, public native mode works, and a typed edit preserves the cart. Run `node --test tests/voice-session-api.test.mjs` and confirm this case fails before adding the rollback path.
- [ ] Define a server-side off switch and document how to terminate active grants through the selected provider, return to native mode on the next explicit tap and verify no new streaming sessions. On a blocker stop the pilot, preserve in-progress carts and keep staff ordering available.
- [ ] Run `npm run check && npm test && npm run eval:menu -- --validate-all && npm run eval:journeys && npm run test:e2e && npm run build && npm run release:check`. Require clean exits. Review paired reports against the [scorecard](2026-12-26-cafe-pilot.md), including errors and cost. Commit `docs: define voice pilot release and rollback`.
- [ ] Roll out only to a staffed test counter after approval. Start with shadow sessions. A successful voice trial does not enable production payment or fulfillment.
