import { memo, useId, useLayoutEffect, useRef } from 'react';
import type { Drink, MenuLine } from '../contracts';
import type { MenuDirectoryProduct } from '../catalog/menu-directory-contracts';
import { drinkVisual } from './drink-visual.mjs';
import { drinkGeometry } from './drink-geometry.mjs';
import {drinkComposition} from './drink-composition.mjs';
import './drink-visual.css';

type Props = { item: Drink | MenuLine; product?: MenuDirectoryProduct; compact?: boolean };

const mug = 'M34 36H119L114 82Q111 108 91 113H63Q41 109 39 85Z';
const glass = 'M43 24H116L106 109Q105 115 99 115H60Q54 115 53 109Z';
const cubes = [
  [53, 36, -12], [80, 43, 18], [58, 62, 8], [84, 69, -13], [69, 84, 18],
];

function IngredientPour({kind,height,top,color,stage}:{kind:string;height:number;top:number;color:string;stage:number}) {
  const path=useRef<SVGPathElement>(null);
  const initial=useRef({height,stage});
  const previous=useRef(height);
  useLayoutEffect(()=>{
    const before=previous.current;
    previous.current=height;
    const node=path.current;
    if(!node||height===before)return;
    node.getAnimations().forEach(animation=>animation.cancel());
    if(height<before||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const animation=node.animate([{opacity:0,transform:'scaleY(0)'},{opacity:.85,transform:'scaleY(1)',offset:.22},{opacity:.85,transform:'scaleY(1)',offset:.65},{opacity:0,transform:'scaleY(1)'}],{duration:560,easing:'ease-in-out'});
    return()=>animation.cancel();
  },[height]);
  return <path ref={path} data-pour-ingredient={kind} className="drink-pour" d={`M75 2V${Math.max(24,top)}`} stroke={color} strokeWidth="5" strokeLinecap="round" style={{animationDelay:`${initial.current.stage*180}ms`,animationName:initial.current.height?'drink-pour':'none'}}/>;
}

export const DrinkVisual = memo(function DrinkVisual({ item, product, compact = false }: Props) {
  const clip = useId();
  const shine = useId();
  const base = drinkVisual(item, product);
  const composition=drinkComposition(item,product);
  const visual=composition.supported?{...base,iced:composition.iced,ice:composition.ice,whip:composition.whip,size:composition.size,capacity:composition.capacityMl,iceVolumeMl:composition.iceVolumeMl,layers:composition.layers.map(layer=>({...layer,height:layer.volumeMl}))}:base;
  const { family, iced, layers, ice, whip, size } = visual;
  const { tall, iceCount, parts } = drinkGeometry(visual);
  const outline = tall ? glass : mug;
  const activeParts = parts.filter(layer => layer.height > 0);
  const surfaceTop=activeParts.length?Math.min(...activeParts.map(layer=>layer.top)):114;
  const surfaceRadius=(tall?22:23)+(tall?14:19)*Math.max(0,Math.min(1,(114-surfaceTop)/(tall?90:78)));
  const accents = composition.accents;
  const liquidAccents = accents.filter(accent => ['sauces', 'syrups', 'flavor', 'inclusions', 'sweeteners'].includes(accent.group));
  const toppings = accents.filter(accent => accent.group === 'toppings');
  const visualKey = [family, size, iced, ice, whip, ...layers.map(layer => `${layer.kind}:${layer.height}:${layer.label}:${layer.color}`),
    ...composition.baseIngredients, ...accents.map(accent => `${accent.group}:${accent.id}:${'quantity' in accent ? accent.quantity : ''}`)].join("/");
  const key = [...new Set([...layers.map(layer => layer.kind === 'coffee' && family === 'cold-brew' ? 'Cold brew' : layer.label),
    ...composition.baseIngredients, ...liquidAccents.map(accent => accent.label), ...(iceCount ? ['Ice'] : []), ...(whip ? ['Whip'] : []),
    ...toppings.map(accent => accent.label)])];

  return (
    <div className="drink-visual" data-renderer="svg" data-drink-family={family} data-iced={iced} data-size={size} data-capacity-ml={composition.supported?composition.capacityMl:undefined} data-capacity-oz={composition.supported?composition.capacityOz:undefined} data-visual-key={visualKey} data-compact={compact}>
      <svg viewBox="0 0 160 134" aria-hidden="true" focusable="false">
        <defs>
          <clipPath id={clip}><path d={outline} /></clipPath>
          <linearGradient id={shine} x2="1" y2=".65">
            <stop stopColor="#fff5d8" stopOpacity=".48" />
            <stop offset=".43" stopColor="#fff7e7" stopOpacity=".04" />
            <stop offset="1" stopColor="#492f21" stopOpacity=".18" />
          </linearGradient>
        </defs>
        <ellipse cx="80" cy="117" rx="59" ry="10" fill="#653820" opacity=".16" />
        {family === 'food' ? (
          <g stroke="#744c36" strokeWidth="1.55" strokeLinejoin="round">
            <ellipse cx="80" cy="106" rx="55" ry="11" fill="#e8cfab" />
            <path d="M71 53Q71 46 80 46Q89 46 89 53L86 59H74Z" fill="#d0965d" />
            <path d="M36 102Q39 57 80 57Q121 57 124 102Z" fill="#dfac73" />
            <path d="M47 91Q52 73 69 67M79 66L86 66" fill="none" stroke="#ffddab" strokeLinecap="round" strokeWidth="2.5" />
            <path d="M32 100Q80 104 128 100V105Q80 111 32 105Z" fill="#e5be8c" />
          </g>
        ) : family === 'packaged-coffee' ? (
          <g stroke="#744c36" strokeWidth="1.55" strokeLinejoin="round">
            <path d="M55 30H105L110 105Q111 114 103 115H57Q49 114 50 105Z" fill="#bd8958" />
            <path d="M55 30H105V37H55ZM51 103Q79 109 109 103V110Q79 117 51 110Z" fill="#a16c44" />
            <path d="M61 54Q79 51 99 54L101 91Q80 95 59 91Z" fill="#ead0a5" />
            <ellipse cx="80" cy="73" rx="8" ry="11" transform="rotate(35 80 73)" fill="#895436" />
            <path d="M86 65Q80 68 80 73Q80 78 74 81" fill="none" stroke="#eac48d" />
          </g>
        ) : (
          <>
            {!tall && (
              <g>
                <ellipse cx="76" cy="114" rx="59" ry="10" fill="#ead3ae" stroke="#895d41" strokeWidth="1.5" />
                <path d="M113 51Q146 38 145 62Q144 78 116 83L117 74Q136 71 136 62Q136 54 116 60Z" fill="#e5bd8e" stroke="#87543a" strokeWidth="1.7" />
              </g>
            )}
            <path d={outline} fill={tall ? '#e7dcc6' : '#f0d5ac'} />
            <g className="drink-pours">
              {parts.map(layer => <IngredientPour key={layer.kind} kind={layer.kind} height={layer.height} top={layer.top} color={layer.color} stage={Math.max(0, activeParts.findIndex(active => active.kind === layer.kind))}/>)}
            </g>
            <g clipPath={`url(#${clip})`}>
              {parts.map(layer => (
                <g className="drink-visual-layer" key={layer.kind} data-layer={layer.kind} data-layer-height={layer.height} data-volume-ml={layer.height} data-layer-active={layer.height > 0} style={{transform: `translateY(${layer.bottom}px)`, opacity: layer.height ? 1 : 0}}>
                  <g className="drink-visual-fluid" style={{transform: `scaleY(${layer.displayHeight})`, animationDelay: `${Math.max(0, activeParts.findIndex(active => active.kind === layer.kind)) * 180}ms`}}>
                    <rect x="30" y="-1" width="94" height="1.01" fill={layer.color}/>
                  </g>
                  <path className="drink-layer-surface" d="M33 0Q52 -2 74 0T121 0" style={{transform: `translateY(${-layer.displayHeight}px)`}} fill="none" stroke="#fff3da" strokeOpacity=".48" strokeWidth="1.3"/>
                </g>
              ))}
              {activeParts.length > 0 && liquidAccents.slice(0, 6).map((accent, index) => {
                const y = surfaceTop + (114 - surfaceTop) * (.24 + index * .1);
                const x = 63 + index % 3 * 12;
                const id = `${accent.group}:${accent.id}`;
                if (['inclusions', 'sweeteners'].includes(accent.group)) {
                  const count = 'quantity' in accent ? Math.min(7, Math.max(2, Math.ceil(Number(accent.quantity) * 2))) : 3;
                  return <g key={id} className="drink-ingredient-accent" data-ingredient={id} fill={accent.color} opacity=".92">
                    {Array.from({ length: count }, (_, dot) => <rect key={dot} x={x + (dot % 3) * 8 - 7} y={y + dot * 4}
                      width={dot % 2 ? 3 : 4} height={3} rx="1" transform={`rotate(${dot * 22} ${x} ${y})`} />)}
                  </g>;
                }
                const width = 'quantity' in accent ? Math.min(4, 1 + Number(accent.quantity) * .55) : 2.8;
                return <path key={id} className="drink-ingredient-accent" data-ingredient={id} d={`M51 ${y}Q62 ${y - 10} 78 ${y - 2}T111 ${y - 4}`}
                  stroke={accent.color} opacity=".76" strokeWidth={width} strokeLinecap="round" fill="none" />;
              })}
              {!!iceCount && cubes.slice(0, iceCount).map(([x, y, angle]) => (
                <g className="drink-visual-layer" key={x + y} transform={`rotate(${angle} ${x + 9} ${y + 9})`}>
                  <rect x={x} y={y} width="18" height="16" rx="4" fill="#e1efdd" fillOpacity=".52" stroke="#fcfff0" strokeOpacity=".82" strokeWidth="1.3" />
                  <path d={`M${x + 4} ${y + 10}v-4q0-2 2-2h6`} fill="none" stroke="#fffdf2" strokeOpacity=".78" />
                </g>
              ))}
              <path d={outline} fill={`url(#${shine})`} />
              <path d={tall ? 'M51 33L60 103M109 44L103 97' : 'M42 43L47 83M110 55L106 89'} fill="none" stroke="#fff5dc" strokeWidth="2.4" strokeLinecap="round" opacity=".52" />
            </g>
            <path d={outline} fill="none" stroke="#744b36" strokeWidth="1.7" strokeLinejoin="round" />
            {activeParts.length>0&&<g clipPath={`url(#${clip})`}><ellipse className="drink-top-surface" cx={tall?79.5:76.5} cy="0" rx={surfaceRadius} ry="4.5" style={{transform:`translateY(${surfaceTop}px)`,animationDelay: `${activeParts.length * 180}ms`}} fill={layers.at(-1)?.color??'#ebd4b3'} stroke="#fff4df" strokeOpacity=".5" strokeWidth="1"/></g>}
            <path d={tall ? 'M43 24Q79 19 116 24Q82 31 43 24Z' : 'M34 36Q76 27 119 36Q80 46 34 36Z'} fill="none" stroke="#84583e" strokeWidth="1.3" />
            {whip && <path data-layer="whip" d={tall
              ? 'M52 23Q52 17 63 17Q60 12 73 12Q70 8 85 5Q90 8 83 12Q99 11 97 17Q107 16 108 23Q78 28 52 23Z'
              : 'M43 36Q43 29 58 28Q56 23 69 23Q66 17 84 14Q90 17 83 22Q101 21 99 28Q109 27 112 35Q79 44 43 36Z'}
              fill="#fff0d7" stroke="#a27a5b" strokeWidth="1.3" />}
            {(whip || activeParts.length > 0) && toppings.slice(0, 5).map((accent, index) => {
              const y = whip ? (tall ? 20 : 32) : surfaceTop;
              const x = 58 + index * 8;
              const id = `${accent.group}:${accent.id}`;
              return accent.id.includes('drizzle')
                ? <path key={id} className="drink-ingredient-accent" data-ingredient={id} d={`M${x} ${y}q8 -5 15 -2t16 0`} fill="none"
                  stroke={accent.color} strokeWidth="2" strokeLinecap="round" />
                : <g key={id} className="drink-ingredient-accent" data-ingredient={id} fill={accent.color}>
                  <circle cx={x} cy={y} r="1.8" /><circle cx={x + 8} cy={y - 2} r="1.5" /><circle cx={x + 15} cy={y + 1} r="1.7" />
                </g>;
            })}
            {!tall && !whip && <path className="drink-steam" d="M67 28Q62 23 68 18Q73 13 67 8M84 26Q79 22 85 16Q89 11 85 6" fill="none" stroke="#a67958" strokeWidth="1.35" strokeLinecap="round" opacity=".56" />}
          </>
        )}
      </svg>
      {!compact&&composition.supported&&<strong className="drink-size-label">{composition.sizeLabel} · {composition.capacityOz} fl oz</strong>}
      {!compact && key.length > 0 && <span className="drink-visual-key">{key.join(' · ')}</span>}
      {!compact&&composition.supported&&<span className="composition-caption">{composition.recipeUnavailable ? 'Recipe details unavailable' : 'Illustrative proportions'}</span>}
    </div>
  );
});
