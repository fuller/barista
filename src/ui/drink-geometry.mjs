import { drinkPalette } from './drink-visual.mjs';

export function drinkGeometry({ family, iced, layers, ice, capacity, iceVolumeMl=0 }) {
  const tall = iced || family === 'blended';
  const iceCount = ice === 'extra' ? 5 : ice === 'regular' ? 3 : ice === 'light' ? 1 : 0;
  const cupHeight = family === 'espresso' ? 35 : tall ? 85 : 72;
  const liquidScale = cupHeight / capacity;
  const levels = new Map(layers.map(layer => [layer.kind, layer]));
  const liquid=layers.reduce((sum,layer)=>sum+layer.height,0),displacement=liquid>0?(liquid+iceVolumeMl)/liquid:1;
  let bottom = 114;
  const parts = Object.entries(drinkPalette).map(([kind, [label, color]]) => {
    const layer=levels.get(kind),height=layer?.height??0;
    color=layer?.color??color;label=layer?.label??label;
    const displayHeight = height * liquidScale*displacement;
    const top = bottom - displayHeight;
    const part = { kind, label, color, height, bottom, top, displayHeight };
    bottom = top;
    return part;
  });
  return { tall, iceCount, liquidScale, parts };
}
