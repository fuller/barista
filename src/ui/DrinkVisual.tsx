import {memo,useEffect,useMemo,useRef,useState} from 'react';
import type {Drink,MenuLine} from '../contracts';
import type {MenuDirectoryProduct} from '../catalog/menu-directory-contracts';
import {drinkComposition} from './drink-composition.mjs';
import {drinkVisual,drinkPalette} from './drink-visual.mjs';
import {DrinkIllustration} from './DrinkIllustration';
import type {DrinkScene} from './drink-scene';
import './drink-visual.css';

declare const __DRINK_SCENE_URL__:string;
let rendererModule:Promise<typeof import('./drink-scene')>|undefined;
const loadRenderer=()=>rendererModule??=import(__DRINK_SCENE_URL__).catch(error=>{rendererModule=undefined;throw error;});
type Props={item:Drink|MenuLine;product?:MenuDirectoryProduct;compact?:boolean};

export const DrinkVisual=memo(function DrinkVisual({item,product,compact=false}:Props){
 const composition=useMemo(()=>drinkComposition(item,product),[item,product]);
 const illustration=useMemo(()=>drinkVisual(item,product),[item,product]);
 const canvas=useRef<HTMLCanvasElement>(null),scene=useRef<DrinkScene|null>(null);
 const latest=useRef(composition);latest.current=composition;
 const [ready,setReady]=useState(false);
 const key=JSON.stringify(composition);
 useEffect(()=>{
  if(!composition.supported||!canvas.current)return;
  let cancelled=false;
  const node=canvas.current;
  loadRenderer().then(module=>module.createDrinkScene(node,latest.current,()=>{scene.current?.dispose();scene.current=null;if(!cancelled)setReady(false);})).then(view=>{
   if(cancelled){view.dispose();return;}
   scene.current=view;view.update(latest.current);setReady(true);
  }).catch(()=>{scene.current?.dispose();scene.current=null;if(!cancelled)setReady(false);});
  return()=>{cancelled=true;scene.current?.dispose();scene.current=null;};
 },[composition.supported]);
 useEffect(()=>{scene.current?.update(composition);},[key]);
 if(!composition.supported)return <DrinkIllustration item={item} product={product} compact={compact}/>;
 const iceCount=composition.ice==='extra'?5:composition.ice==='light'?1:composition.ice==='regular'?3:0;
 const visualKey=[illustration.family,illustration.size,illustration.iced,illustration.ice,illustration.whip,...illustration.layers.map(layer=>`${layer.kind}:${layer.height}`)].join('/');
 return <div className="drink-visual" data-renderer={ready?'three':'svg'} data-drink-family={illustration.family} data-iced={composition.iced} data-size={composition.size} data-ice-count={iceCount} data-visual-key={visualKey} data-compact={compact}>
  <canvas ref={canvas} className="drink-three-canvas" width="288" height="320" aria-hidden="true"/>
  <DrinkIllustration item={item} product={product} compact embedded/>
  {!compact&&<><strong className="drink-size-label">{composition.sizeLabel} · {composition.capacityOz} fl oz</strong>
   <span className="composition-caption">Illustrative proportions</span>
   <div className="drink-composition" aria-label="Drink ingredients">
    {Object.entries(drinkPalette).map(([kind,[label,color]])=>{
     const layer=composition.layers.find(layer=>layer.kind===kind),volume=layer?.volumeMl??0;
     return <span key={kind} className="composition-layer" data-layer={kind} data-volume-ml={volume} data-current-ml="0" hidden={!volume}><span className="composition-swatch" style={{background:layer?.color??color}}/>{kind==='coffee'&&composition.family==='cold-brew'?'Cold brew':kind==='espresso'?'Espresso · '+composition.shots+' '+(composition.shots===1?'shot':'shots'):layer?.label??label}<b>{Math.round(volume/composition.capacityMl*100)}%</b></span>;
    })}
    {iceCount>0&&<span className="composition-layer"><span className="composition-swatch ice-swatch"/>Ice<b>{Math.round(composition.iceFraction*100)}%</b></span>}
   </div>
  </>}
 </div>;
});
