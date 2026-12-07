# Barista drink art direction

Start with a quiet welcome and one prominent voice button. Keep the listening status beside the microphone and typing and menu access nearby. Give the drink the largest visual in the order panel as soon as an item is committed. On narrow screens, stack the order below the conversation and keep the order shortcut accessible.

[Open the editable five-panel storyboard](storyboard.svg)

## Voice and drink

| Moment | What the guest sees |
| --- | --- |
| Welcome | “Hello.” and **Talk to barista**. The order space stays quiet until the first item arrives. |
| Listening | “I’m listening.” next to the active microphone. Essential follow-up questions remain visible. |
| First drink | The committed drink arrives in a warm, simple SVG cutaway. A hot latte pours and fills from the bottom in order of espresso, milk, and foam. |
| Voice correction | The cup changes on commit. An extra shot grows espresso, half milk lowers the milk level, and removing foam exposes headroom. A size change resizes the vessel and updates its capacity label. |
| Price and checkout | **Review order** shows the available price before **Simulate payment**. Label estimates and show a **Demo receipt** after simulation. The flow collects no card details and makes no charge. |

Use warm cream surfaces, forest-green controls, and the existing system type. Make the cups playful and immersive with a soft highlight and layers clear at mobile widths; cups have no faces or humanoid characters. Espresso is deep brown, milk is warm ivory, and foam is nearly white. Iced cold brew shows dark coffee and translucent ice. The ingredient key carries the same labels as the illustration. On a voice commit, animate the SVG pour, fill, or drain and bring the drink into view over 320 ms. Motion follows committed order state; do not loop or animate while idle. With reduced motion, show the final drink immediately. Voice capture and playback follow the voice session independently.

## Size and rendering

Show the selected size and actual cup capacity in US fluid ounces: Venti is 20 fl oz hot and 24 fl oz iced; Trenta is 30 fl oz where offered. Keep source-backed size labels and matched recipe shot counts. Scale the cup with capacity and keep any unfilled space visible when ingredients are reduced. Keep **Illustrative proportions** next to the size. Cup capacity describes the serving size. Ingredient volumes and fill levels are illustrations of composition and accepted customizations.

[Starbucks Cold Brew size reference](https://www.starbucks.com/menu/product/2121255/iced)

Specialty drinks must show a visible drink base and known ingredient cues. Render syrups and sauces as ribbons, fruit inclusions as colored pieces, toppings as drizzle or sprinkles, and named cold foam as a colored cap. Keep the ingredient legend synchronized with removals and replacements. Prefer captured recipe defaults; where only the product name establishes a flavor, show that cue without claiming an exact recipe or proportion. An unknown prepared beverage still needs a visible base rather than an ice-only cup.

Use one code-authored SVG cup visual. Keep composition and cup geometry as pure models, with motion styles in the drink visual stylesheet. Food and packaged items use their existing illustrations.

[Drink composition](../../src/ui/drink-composition.mjs) · [Drink geometry](../../src/ui/drink-geometry.mjs) · [SVG drink visual](../../src/ui/DrinkVisual.tsx) · [Drink motion](../../src/ui/drink-visual.css)
