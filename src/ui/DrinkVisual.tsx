import { memo, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Drink, MenuLine } from '../contracts';
import type { MenuDirectoryProduct } from '../catalog/menu-directory-contracts';
import { drinkVisual } from './drink-visual.mjs';
import { drinkGeometry } from './drink-geometry.mjs';
import {drinkComposition} from './drink-composition.mjs';
import {loadMaterials} from './drink-textures.mjs';
import fallback from './drink-materials.json' with {type:'json'};
import './drink-visual.css';

type Props = { item: Drink | MenuLine; product?: MenuDirectoryProduct; compact?: boolean };

const pourInterval = 180;
const mug = 'M34 36H119L114 82Q111 108 91 113H63Q41 109 39 85Z';
const glass = 'M43 24H116L106 109Q105 115 99 115H60Q54 115 53 109Z';
const cubes = [
  [53, 36, -12], [80, 43, 18], [58, 62, 8], [84, 69, -13], [69, 84, 18],
];

function IngredientPour({kind,height,color,stage}:{kind:string;height:number;color:string;stage:number}) {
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
  return <path ref={path} data-pour-ingredient={kind} className="drink-pour" d="M72 0Q76 18 76 47L77 114H80L79 47Q79 15 78 0Z" fill={color} stroke="#ac8256" strokeOpacity=".28" strokeWidth=".5" style={{animationDelay:`${initial.current.stage*pourInterval}ms`,animationName:initial.current.height?'drink-pour':'none'}}/>;
}

export const DrinkVisual = memo(function DrinkVisual({ item, product, compact = false }: Props) {
  const clip = useId();
  const shine = useId();
  const shadow = useId();
  const crystal = useId();
  const blend = useId();
  const base = drinkVisual(item, product);
  const composition=drinkComposition(item,product);
  const visual=composition.supported?{...base,iced:composition.iced,ice:composition.ice,whip:composition.whip,size:composition.size,capacity:composition.capacityMl,iceVolumeMl:composition.iceVolumeMl,layers:composition.layers.map(layer=>({...layer,height:layer.volumeMl}))}:base;
  const { family, iced, layers, ice, whip, size } = visual;
  const { tall, iceCount, parts } = drinkGeometry(visual);
  const outline = tall ? glass : mug;
  const activeParts = parts.filter(layer => layer.height > 0);
  const surfaceTop=activeParts.length?Math.min(...activeParts.map(layer=>layer.top)):114;
  const firstFill = useRef(activeParts.map(part => part.kind)).current;
  const finishDelay = firstFill.length * pourInterval;
  const surfaceRadius=(tall?22:23)+(tall?14:19)*Math.max(0,Math.min(1,(114-surfaceTop)/(tall?90:78)));
  const coffee = activeParts.find(part => part.kind === 'espresso' || part.kind === 'coffee');
  const surface = activeParts.at(-1);
  const foamy = surface?.kind === 'foam' || surface?.kind === 'coldFoam';
  const textured = iced || foamy || Boolean(coffee && activeParts.some(part => part.kind === 'milk'));
  const [materials,setMaterials]=useState(fallback);
  useEffect(()=>{
    if(!textured)return;
    let mounted=true;
    loadMaterials().then((result:typeof fallback|null)=>{if(mounted && result)setMaterials(result);});
    return ()=>{mounted=false;};
  },[textured]);
  const accents = composition.accents;
  const liquidAccents = accents.filter(accent => ['sauces', 'syrups', 'flavor', 'inclusions', 'sweeteners'].includes(accent.group));
  const toppings = accents.filter(accent => accent.group === 'toppings');
  const visualKey = [family, size, iced, ice, whip, ...layers.map(layer => `${layer.kind}:${layer.height}:${layer.label}:${layer.color}`),
    ...composition.baseIngredients, ...accents.map(accent => `${accent.group}:${accent.id}:${'quantity' in accent ? accent.quantity : ''}`)].join("/");
  const key = [...new Set([...layers.map(layer => layer.kind === 'coffee' && family === 'cold-brew' ? 'Cold brew' : layer.label),
    ...composition.baseIngredients, ...liquidAccents.map(accent => accent.label), ...(iceCount ? ['Ice'] : []), ...(whip ? ['Whip'] : []),
    ...toppings.map(accent => accent.label)])];

  return (
    <div className="drink-visual" data-renderer="svg" data-textures={materials===fallback?'svg':'webgpu'} data-drink-family={family} data-iced={iced} data-size={size} data-capacity-ml={composition.supported?composition.capacityMl:undefined} data-capacity-oz={composition.supported?composition.capacityOz:undefined} data-visual-key={visualKey} data-compact={compact}>
      <svg viewBox="0 0 160 134" aria-hidden="true" focusable="false">
        <defs>
          <clipPath id={clip}><path d={outline} /></clipPath>
          <radialGradient id={shadow}>
            <stop stopColor="#442517" stopOpacity=".36"/>
            <stop offset=".52" stopColor="#603d26" stopOpacity=".19"/>
            <stop offset="1" stopColor="#825636" stopOpacity="0"/>
          </radialGradient>
          <linearGradient id={shine}>
            <stop stopColor="#542e19" stopOpacity=".34"/>
            <stop offset=".06" stopColor="#fff" stopOpacity=".46"/>
            <stop offset=".14" stopColor="#fff" stopOpacity=".05"/>
            <stop offset=".23" stopColor="#fff6de" stopOpacity=".28"/>
            <stop offset=".49" stopColor="#fff" stopOpacity="0"/>
            <stop offset=".82" stopColor="#461f0e" stopOpacity=".21"/>
            <stop offset=".94" stopColor="#fffae9" stopOpacity=".38"/>
            <stop offset="1" stopColor="#482a17" stopOpacity=".44"/>
          </linearGradient>
          {coffee && <linearGradient id={blend} x2="0" y2="1">
            <stop stopColor="#e3a36a" stopOpacity=".12"/>
            <stop offset=".55" stopColor="#c37439" stopOpacity=".35"/>
            <stop offset=".9" stopColor="#975225" stopOpacity=".62"/>
            <stop offset="1" stopColor={coffee.color} stopOpacity=".87"/>
          </linearGradient>}
          {iceCount>0 && <linearGradient id={crystal} x2=".8" y2="1">
            <stop stopColor="white" stopOpacity=".92"/>
            <stop offset=".46" stopColor="#fffbed" stopOpacity=".23"/>
            <stop offset=".52" stopColor="#bbd4d2" stopOpacity=".52"/>
            <stop offset="1" stopColor="#fffdf9" stopOpacity=".58"/>
          </linearGradient>}
        </defs>
        <ellipse cx="84" cy="117" rx="73" ry="13" fill={`url(#${shadow})`}/>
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
                <ellipse cx="76" cy="114" rx="59" ry="10" fill="#e6dfcf" stroke="#bbad94" strokeWidth=".85" />
                <path d="M113 51Q146 38 145 62Q144 78 116 83L117 74Q136 71 136 62Q136 54 116 60Z" fill={`url(#${shine})`} stroke="#675949" strokeWidth="1.65" />
              </g>
            )}
            <path d={outline} fill={tall ? '#e3eeec' : '#edf1ed'} />
            <g className="drink-pours">
              {parts.map(layer => <IngredientPour key={layer.kind} kind={layer.kind} height={layer.height} color={layer.color} stage={Math.max(0, activeParts.findIndex(active => active.kind === layer.kind))}/>)}
            </g>
            <g clipPath={`url(#${clip})`}>
              {parts.map(layer => (
                <g className="drink-visual-layer" key={layer.kind} data-layer={layer.kind} data-layer-height={layer.height} data-volume-ml={layer.height} data-layer-active={layer.height > 0} style={{transform: `translateY(${layer.bottom}px)`, opacity: layer.height ? 1 : 0, animationDelay: `${Math.max(0, firstFill.indexOf(layer.kind)) * pourInterval}ms`}}>
                  <g className="drink-visual-fluid" style={{transform: `scaleY(${layer.displayHeight})`}}>
                    <rect x="30" y="-1" width="94" height="1.01" fill={layer.color}/>
                    {coffee && layer.kind==='milk' && <>
                      <path d="M30 -1H124V0H30Z" fill={`url(#${blend})`}/>
                      <image className="milk-swirls" data-material="latte" href={materials.latte} x="30" y="-1" width="94" height="1" preserveAspectRatio="none" opacity={iced ? .82 : .32}/>
                    </>}
                    {layer.height>0 && (layer.kind==='foam'||layer.kind==='coldFoam') &&
                      <image data-material="foam" href={materials.foam} x="30" y="-1" width="94" height="1" preserveAspectRatio="none"/>}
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
              {!!iceCount && <g className="drink-ice" style={{transform:`translateY(${Math.min(23,Math.max(0,surfaceTop-33))}px)`}}>
               {cubes.slice(0, iceCount).map(([x, y, angle],index) => (
                <g className="drink-cube" style={{animationDelay:`${finishDelay+index*65}ms`}} key={x + y} transform={`rotate(${angle} ${x + 9} ${y + 9})`}>
                  <rect x={x} y={y} width="18" height="16" rx="4" fill={`url(#${crystal})`} stroke="#fcfff0" strokeOpacity=".82" strokeWidth=".85" />
                  <path d={`M${x+2} ${y+12}l4-3 7 2 3-6v8l-3 1H5Z`} fill="#fff" opacity=".38"/>
                  <path d={`M${x + 4} ${y + 10}v-4q0-2 2-2h6`} fill="none" stroke="#fffdf2" strokeOpacity=".78" />
                </g>
               ))}
              </g>}
              {iced && <image data-material="condensation" className="drink-dew" href={materials.condensation} x="43" y="28" width="73" height="82" preserveAspectRatio="none" style={{animationDelay:`${finishDelay}ms`}}/>}
              <path d={outline} fill={`url(#${shine})`} />
            </g>
            {surface && <g clipPath={`url(#${clip})`}>
              <g className="drink-top-surface" style={{transform:`translateY(${surfaceTop}px)`,animationDelay:`${finishDelay}ms`}}>
                <ellipse cx={tall?79.5:76.5} cy="0" rx={surfaceRadius} ry="4.5" fill={surface.color} stroke="#fff4df" strokeOpacity=".65" strokeWidth=".8"/>
                {foamy && <g className="microfoam" fill="#fff" stroke="#c09868" strokeWidth=".28">
                  {[[-.77,0,1],[-.68,1,.64],[-.6,-1,.5],[-.45,2,.84],[-.32,1,.42],[.32,-2,.72],[.57,1,.48],[.65,0,1.2],[.73,1,.65],[.8,-1,.47]].map(([x,y,r])=>
                    <circle key={x} cx={(tall?79.5:76.5)+surfaceRadius*x} cy={y} r={r}/>)}
                </g>}
                <ellipse className="pour-ripple" cx="78" cy="0" rx={surfaceRadius*.68} ry="3" fill="none" stroke="#fff" strokeWidth=".85" style={{animationDelay:`${finishDelay}ms`}}/>
              </g>
            </g>}
            <g className="glass-wall" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <path d={outline} stroke="#51473d" strokeWidth="1.65"/>
              <path d={tall?'M46 27L56 107Q57 112 62 112H98Q102 112 103 108L113 27':'M37 39L42 84Q44 105 64 110H90Q108 106 111 82L116 39'} stroke="white" strokeOpacity=".8" strokeWidth="1.45"/>
              <path d={tall?'M50 33L57 91M109 40L105 76':'M42 45L46 80M110 48L107 75'} stroke="#fff" strokeWidth="3.2" strokeOpacity=".72"/>
              <path d={tall?'M56 109Q80 114 103 109':'M53 106Q77 113 101 106'} stroke="#fffdf3" strokeWidth="2.8" strokeOpacity=".76"/>
              <ellipse cx={tall?79.5:76.5} cy={tall?24:36} rx={tall?36.5:42.5} ry={tall?4.2:5.6} stroke="#6d5e51" strokeWidth="1.38" fill="#fff" fillOpacity=".18"/>
              <path d={tall?'M48 24Q65 28 88 27':'M39 36Q55 41 87 40'} stroke="white" strokeWidth="1.65"/>
            </g>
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
            {!iced && !tall && !whip && activeParts.length>0 && <g fill="none" stroke="#a67958" strokeWidth="1.35" strokeLinecap="round">
              <path className="drink-steam" style={{animationDelay:`${finishDelay}ms`}} d="M67 28Q62 23 68 18Q73 13 67 8"/>
              <path className="drink-steam" style={{animationDelay:`${finishDelay+310}ms`}} d="M84 26Q79 22 85 16Q89 11 85 6"/>
            </g>}
          </>
        )}
      </svg>
      {!compact&&composition.supported&&<strong className="drink-size-label">{composition.sizeLabel} · {composition.capacityOz} fl oz</strong>}
      {!compact && key.length > 0 && <span className="drink-visual-key">{key.join(' · ')}</span>}
      {!compact&&composition.supported&&<span className="composition-caption">{composition.recipeUnavailable ? 'Recipe details unavailable' : 'Illustrative proportions'}</span>}
    </div>
  );
});
