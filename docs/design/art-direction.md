# Barista at the counter

Barista should feel like stepping up to a sunny neighborhood café. Open on a friendly wave, give the guest one obvious way to talk, and let the order grow in view. The brown-skinned barista, arched window, apron and wooden counter establish the place. The barista's posture signals the turn, while the cup shows what the guest ordered and what changed.

[Open the editable SVG storyboard](storyboard.svg)

![Eight storyboard panels showing a café welcome, listening, interpretation, a staged latte pour, a spoken reply, and three drink edits. Desktop and mobile layouts, a motion legend, and the demo checkout sequence follow.](storyboard.svg)

The storyboard uses an example hot latte. It depicts the shipped pose and layer behavior with simplified artwork. The enlarged comparisons, hand-picked layer heights, motion marks, and sample dialogue are direction for future illustration work. In the app, the cross-section lives next to the drink name in the order panel, and the scene has its own small cup for the ready pose.

## Palette, type, and layout

| Material | Source colors |
| --- | --- |
| Page and order | Cream page `#f7f5ef`, order paper `#fffdf8`, cart header `#f4efe4`, cart rule `#e3ddcf` |
| Text and controls | Forest ink and primary action `#163f32`, muted text `#566950`, focus outline `#a66b28` |
| Room | Wall `#fff1d1` to `#edb694`, sky `#f3c9ac` to `#ffe7ad`, sun `#fff1b8`, wood `#c67f56` to `#9b5438` |
| Barista | Skin `#bd7b58`, hair `#412b25`, apron `#416352`, sleeve `#e6ae76`, earring `#edc37b` |
| Latte layers | Espresso `#623622`, milk `#e7bc8d`, foam `#fff0d6`, cold foam `#fff1de` |

Use the existing system sans stack for all interface type. Set hierarchy with weight, size and spacing. The scene's painted BARISTA plaque can use the existing Georgia lettering. The current greeting scales from 40 to 58 px on desktop and uses 40 px at the mobile breakpoint. Keep status, ingredient names, and order details readable when text is enlarged. Preserve visible focus and touch targets.

Keep the desktop conversation left and the order right. Stack the order under the scene and voice controls at 720 px and below. The current illustration keeps its 640:340 aspect ratio and is capped at 489 px, or 320 px at widths of 480 px and below. Keep the face, window, and counter legible at that size. Put the voice button and live status together. Keep typing and menu access visible as secondary controls. Normal view shows the barista, listening status and committed drinks; follow-up questions and price remain readable. Transcript, speculative preview, raw request history and diagnostics require the Debug mode checkbox in settings. Checkout custom requests expand on demand.

## Character

Use natural adult proportions: a narrower jaw, defined neck and shoulders, almond-shaped eyes with eyelids, a modeled nose and restrained smile. Warm light comes from the window on the left; use subtle SVG gradients for skin, shirt and apron, with small shadow shapes under the hair, jaw and hands. Hair follows the skull in swept strands. Hands have distinct fingers and palm creases. Apron seams, pocket stitching and fabric folds supply detail without texture filters.

Keep expressions welcoming and attentive. Listening uses a five-degree head tilt; preparing uses a four-degree dip. The wave and stirring rotate at most five degrees, and the speaking hand moves three degrees. Hide resting forearms when the active pose supplies them. Keep detail legible at mobile size, and preserve the five semantic poses instead of introducing an animation framework.

## Poses and microphone

| Turn | Barista pose | Microphone and order |
| --- | --- | --- |
| Welcome | Upright smile and a small wave | Closed until the guest starts voice. |
| Listening | Head tilt, raised hand, attentive gaze | Open during capture. Interim words appear only in the debug preview. |
| Interpreting | Head dips and hands work near a cup | Capture pauses. Debug previews stay separate from committed order lines. |
| Committed drink | Preparing or presenting, depending on turn state | After a successful commit, render the new layers. The drink animation adds no capture delay. |
| Spoken reply | Open mouth and a small hand gesture | Closed for playback. Essential questions and prices remain visible; other reply text appears only in Debug mode. |
| Next turn or confirmation | Listening pose when capture resumes, otherwise a smile with cup and steam when ready | Resume capture only when the active session permits. Confirmation shows “All set.” |
| Voice closeout after an accepted order | Ask “Anything else?” in the speaking pose, then listen. Use the speaking pose for the closeout, then return to ready. | Listen for five seconds of silence. New speech resets the timer. Close the mic for the price reply, then end the voice conversation. |

For closeout, state the available price and call a demo subtotal an estimate. If a price is unavailable, say so and omit a dollar amount. The order remains available for the guest to confirm explicitly.

The shipped scene uses five poses, in priority order `speaking`, `preparing`, `listening`, `ready`, and `idle`. The voice session controls the microphone. Art follows the session and order state, with no microphone or order changes driven by an animation.

## Cup and motion

For a new latte, fill bottom-up in the order espresso, milk, foam. Active layers start 180 ms apart. The pour stream runs for 560 ms, fill grows over 620 ms, and the top surface appears over 300 ms after the layer starts. On an edit, layer positions and height transitions run for 480 ms and opacity transitions run for 360 ms. Show a stream only for a growing ingredient. The wave runs once for 1 s, prep uses two 600 ms gestures, and ready steam runs for 1.2 s. During speech, the hand loops at 1.25 s and the mouth at 460 ms.

An extra shot grows espresso. Half milk selects a light-milk illustration. Removing foam makes that layer disappear. As the affected layer changes, the layers above it can move vertically while retaining their thickness in this latte sequence. Display amounts are symbolic. They account for cup space, and they convey relative change without asserting ounces, recipe ratios, or what a café will prepare.

Under reduced motion, show the current pose and final cup immediately, with no streams, repeated gestures, or layer transitions. Keep text feedback present. Treat motion as decoration so an animation ending never gates input, commit, or playback.

## Demo checkout

**Review order** opens the price review before the guest chooses **Simulate payment**. Label demo pricing as an estimate and keep the simulation disclosure visible at the decision point. The resulting **Demo receipt** acknowledges the simulation. Review alone does not confirm or pay. Simulated payment confirms the cart and records the demo receipt. The flow takes no card details and makes no charge.

## Source ownership

- [App.tsx](../../src/ui/App.tsx) selects poses from order and voice state. [CafeScene.tsx](../../src/ui/CafeScene.tsx) draws the room and character. [cafe-scene.css](../../src/ui/cafe-scene.css) owns pose transitions and gestures, and [styles.css](../../src/ui/styles.css) owns the counter layout and typography.
- [OrderPanel.tsx](../../src/ui/OrderPanel.tsx) passes the committed line to [DrinkVisual.tsx](../../src/ui/DrinkVisual.tsx). For structured drinks, the fields on the committed drink are authoritative. For menu lines, the committed per-item request history in `instructions` is authoritative for modifiers. [drink-visual-requests.mjs](../../src/ui/drink-visual-requests.mjs) projects supported instructions in order. Recognition drafts, assistant copy, and conversation transcripts stay outside this projection.
- [drink-visual.mjs](../../src/ui/drink-visual.mjs) maps the line to a visual family and ingredient amounts. [drink-geometry.mjs](../../src/ui/drink-geometry.mjs) fits those amounts into the cup. [DrinkVisual.tsx](../../src/ui/DrinkVisual.tsx) and [drink-visual.css](../../src/ui/drink-visual.css) render and move stable ingredient layers. Keep this path local and deterministic, with no model calls for art. See [testing](../testing.md) for the ingredient coverage and voice sequence.
- [DemoCheckout.tsx](../../src/ui/DemoCheckout.tsx) renders price review and the demo receipt. [OrderPanel.tsx](../../src/ui/OrderPanel.tsx) hosts checkout, and [App.tsx](../../src/ui/App.tsx) owns the simulated payment state separately from the ordering actor and its confirmed cart.

The counter headline follows the turn: “Hello.” at rest, “I’m listening.” during capture, “Coming right up.” during interpretation, and the existing question or receipt after completion. Mobile guests get a persistent order/price shortcut after the first item. Estimated pricing shows the subtotal and before-tax qualification; final totals appear only when verified. Per-item request details stay closed until the guest explicitly expands Edit item; debug mode remains the only automatic transcript view.
