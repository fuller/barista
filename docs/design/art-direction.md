# Barista drink art direction

Start with a quiet welcome and one prominent voice button. Keep the listening status beside the microphone and typing and menu access nearby. Give the drink the largest visual in the order panel as soon as an item is committed. On narrow screens, stack the order below the conversation and keep the order shortcut accessible.

[Open the editable five-panel storyboard](storyboard.svg)

## Voice and drink

| Moment | What the guest sees |
| --- | --- |
| Welcome | “Hello.” and **Talk to barista**. The order space stays quiet until the first item arrives. |
| Listening | “I’m listening.” next to the active microphone. Essential follow-up questions remain visible. |
| First drink | The committed drink arrives in a clear 3D cutaway. A hot latte fills from the bottom in order of espresso, milk, and foam. |
| Voice correction | The cup changes on commit. An extra shot grows espresso, half milk lowers the milk level, and removing foam exposes headroom. A size change resizes the vessel and updates its capacity label. |
| Price and checkout | **Review order** shows the available price before **Simulate payment**. Label estimates and show a **Demo receipt** after simulation. The flow collects no card details and makes no charge. |

Use warm cream surfaces, forest-green controls, and the existing system type. Give the glass a soft highlight and the layers enough contrast to read at mobile widths. Espresso is deep brown, milk is warm ivory, and foam is nearly white. Iced cold brew shows dark coffee and translucent ice. The ingredient key carries the same labels as the illustration. Keep animation tied to committed order state. With reduced motion, show the final drink immediately. Voice capture and playback follow the voice session independently.

## Size and rendering

Show the selected size and capacity in US fluid ounces. Tall is 12 fl oz, Grande is 16, and Venti is 20 hot or 24 iced. Trenta is 30 fl oz where offered. Scale the cup with capacity and keep any unfilled space visible when ingredients are reduced. Keep **Illustrative proportions** next to the size. Cup capacity describes the serving size. Ingredient volumes and fill levels are illustrations of composition and accepted customizations.

[Starbucks Cold Brew size reference](https://www.starbucks.com/menu/product/2121255/iced)

The original Blender meshes are in [public/assets/drinks](../../public/assets/drinks). Rebuild both with `blender --background --factory-startup --python-exit-code 1 --python scripts/create-drink-assets.py`. Each cup is open toward +Z, with an interior height of 1 and radii of 0.34 at the base and 0.46 at the rim. Serve the GLBs and the Three.js module as content-hashed assets. Share one WebGL context across drinks and stop drawing once motion settles. Keep the SVG illustration available when the browser cannot render WebGL or load the models. Food and packaged items use their existing illustrations.

[Blender export source](../../scripts/create-drink-assets.py) · [Drink composition](../../src/ui/drink-composition.mjs) · [3D renderer](../../src/ui/drink-scene.ts) · [SVG illustration](../../src/ui/DrinkIllustration.tsx)
