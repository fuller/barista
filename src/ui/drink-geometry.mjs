import { drinkPalette } from './drink-visual.mjs';

export function drinkGeometry({ family, iced, layers, ice, capacity }) {
  const tall = iced || family === 'blended';
  const iceCount = ice === 'extra' ? 5 : ice === 'regular' ? 3 : ice === 'light' ? 1 : 0;
  const cupHeight = family === 'espresso' ? 35 : tall ? 85 : 72;
  const liquidScale = cupHeight / capacity;
  const levels = new Map(layers.map(layer => [layer.kind, layer.height]));
  let bottom = 114;
  const parts = Object.entries(drinkPalette).map(([kind, [label, color]]) => {
    const height = levels.get(kind) ?? 0;
    const displayHeight = height * liquidScale;
    const top = bottom - displayHeight;
    const part = { kind, label, color, height, bottom, top, displayHeight };
    bottom = top;
    return part;
  });
  return { tall, iceCount, liquidScale, parts };
}
