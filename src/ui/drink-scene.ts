import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import type {drinkComposition} from './drink-composition.mjs';
declare const __DRINK_HOT_URL__:string;
declare const __DRINK_ICED_URL__:string;
type Composition=ReturnType<typeof drinkComposition>;
type Layer={kind:string;label:string;color:string;volumeMl:number;fraction:number};
export type DrinkScene={update:(value:Composition)=>void;dispose:()=>void};
type View={canvas:HTMLCanvasElement;context:CanvasRenderingContext2D;scene:THREE.Scene;camera:THREE.PerspectiveCamera;group:THREE.Group;cup:THREE.Group;iced:boolean;layers:Map<string,THREE.Mesh<THREE.CylinderGeometry,THREE.MeshStandardMaterial>>;values:Map<string,number>;from:Map<string,number>;composition:Composition;started:number;capacityMl:number;fromCapacityMl:number;iceVolumeMl:number;fromIceVolumeMl:number;dirty:boolean;visible:boolean;rows:Map<string,HTMLElement>;stream:THREE.Mesh<THREE.CylinderGeometry,THREE.MeshBasicMaterial>;ice:THREE.Group;whip:THREE.Group;onFailure:()=>void};
const views=new Set<View>(),models=new Map<boolean,Promise<THREE.Group>>();
let renderer:THREE.WebGLRenderer|undefined,frame=0,task=0;
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease=(value:number)=>1-Math.pow(1-value,3);
const clamp=(value:number)=>Math.max(0,Math.min(1,value));
const radius=(height:number)=>.34+.12*height;
const integral=(height:number)=>.34*.34*height+.34*.12*height*height+.12*.12/3*height**3;
function heightAt(fraction:number){
 let low=0,high=1;
 for(let index=0;index<18;index++){const mid=(low+high)/2;if(integral(mid)<clamp(fraction)*integral(1))low=mid;else high=mid;}
 return (low+high)/2;
}
function getRenderer(){
 if(renderer)return renderer;
 renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'});
 renderer.setSize(288,320,false);renderer.setPixelRatio(1);renderer.setClearColor(0x000000,0);
 renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.2;
 renderer.domElement.addEventListener('webglcontextlost',event=>{event.preventDefault();cancelAnimationFrame(frame);clearTimeout(task);frame=0;task=0;for(const view of views)view.onFailure();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelAnimationFrame(frame);clearTimeout(task);frame=0;task=0;}else schedule();});
 matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',()=>{for(const view of views)view.dirty=true;schedule();});
 return renderer;
}
function loadCup(iced:boolean){
 let model=models.get(iced);
 if(!model){
  model=fetch(iced?__DRINK_ICED_URL__:__DRINK_HOT_URL__).then(response=>{if(!response.ok)throw Error('Cup unavailable');return response.arrayBuffer();}).then(bytes=>new GLTFLoader().parseAsync(bytes,'')).then(gltf=>gltf.scene).catch(error=>{models.delete(iced);throw error;});
  models.set(iced,model);
 }
 return model;
}
function schedule(){if(!frame&&!task&&!document.hidden)frame=requestAnimationFrame(()=>{frame=0;task=window.setTimeout(()=>{task=0;draw(performance.now());},0);});}
function draw(now:number){
 frame=0;let again=false;
 for(const view of views){
  if(!view.visible)continue;
  const elapsed=now-view.started,animate=!reduced();
  const sizeProgress=animate?ease(clamp(elapsed/460)):1;
  view.capacityMl=view.fromCapacityMl+(view.composition.capacityMl-view.fromCapacityMl)*sizeProgress;
  view.iceVolumeMl=view.fromIceVolumeMl+(view.composition.iceVolumeMl-view.fromIceVolumeMl)*sizeProgress;
  if(Math.abs(view.capacityMl-view.composition.capacityMl)<=.01)view.capacityMl=view.composition.capacityMl;
  if(Math.abs(view.iceVolumeMl-view.composition.iceVolumeMl)<=.01)view.iceVolumeMl=view.composition.iceVolumeMl;
  const target=view.composition;
  const ordered:Layer[]=target.layers;
  const keys=[...new Set([...ordered.map(layer=>layer.kind),...view.values.keys()])];
  let changing=Math.abs(view.capacityMl-target.capacityMl)>.01||Math.abs(view.iceVolumeMl-target.iceVolumeMl)>.01,streamLayer:Layer|undefined;
  for(const [index,kind] of keys.entries()){
   const layer=ordered.find(layer=>layer.kind===kind),destination=layer?.volumeMl??0,from=view.from.get(kind)??0;
   const increasing=destination>from+.01;
   const delay=increasing?index*280:0;
   const progress=animate?clamp((elapsed-delay)/(increasing?300:320)):1;
   let value=from+(destination-from)*ease(progress);
   if(Math.abs(value-destination)<=.01)value=destination;
   view.values.set(kind,value);
   if(Math.abs(value-destination)>.01){changing=true;if(increasing&&progress>0)streamLayer=layer;}
  }
  if(!view.dirty&&!changing&&view.canvas.dataset.renderState!=='animating')continue;
  const liquidTotal=[...view.values.values()].reduce((sum,value)=>sum+value,0);
  const occupied=liquidTotal+view.iceVolumeMl,fit=Math.min(1,view.capacityMl/Math.max(occupied,.001));
  const displaced=liquidTotal>0?occupied/liquidTotal:1;
  for(const [kind,value] of view.values){const row=view.rows.get(kind);if(row)row.dataset.currentMl=String(value*fit);}
  let bottom=0;
  for(const kind of keys){
   const layer=ordered.find(layer=>layer.kind===kind),volume=view.values.get(kind)??0;
   let mesh=view.layers.get(kind);
   if(!mesh&&layer){
    const material=new THREE.MeshStandardMaterial({color:layer.color,roughness:kind.toLowerCase().includes('foam')?.92:.28,metalness:0});
    const geometry=new THREE.CylinderGeometry(1,1,1,32);
    geometry.userData.vertices=new Float32Array(geometry.getAttribute('position').array);geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(),.75);
    const normals=geometry.getAttribute('normal');for(let i=0;i<normals.count;i++)if(Math.abs(normals.getY(i))<.5){const n=new THREE.Vector3(normals.getX(i),-.12,normals.getZ(i)).normalize();normals.setXYZ(i,n.x,n.y,n.z);}
    mesh=new THREE.Mesh(geometry,material);mesh.renderOrder=1;
    view.layers.set(kind,mesh);view.group.add(mesh);
   }
   if(!mesh)continue;
   const low=heightAt(bottom),high=heightAt(bottom+volume*fit/view.capacityMl*displaced),height=high-low;
   mesh.visible=volume>.01&&height>.00001;
   if(mesh.visible){const points=mesh.geometry.getAttribute('position'),base=mesh.geometry.userData.vertices as Float32Array;for(let i=0;i<points.count;i++){const unit=base[i*3+1]+.5,r=radius(low+unit*height)-.009;points.setXYZ(i,base[i*3]*r,(unit-.5)*height,base[i*3+2]*r);}points.needsUpdate=true;mesh.position.y=(low+high)/2;}
   bottom+=volume*fit/view.capacityMl*displaced;
  }
  view.stream.visible=Boolean(streamLayer)&&changing&&animate;
  if(streamLayer){
   const end=heightAt(Math.min(bottom,.97)),height=1.65-end;
   view.stream.material.color.set(streamLayer.color);view.stream.scale.set(1,height,1);view.stream.position.set(Math.sin(now*.006)*.025,end+height/2,0);
  }
  const count=target.ice==='extra'?5:target.ice==='light'?1:target.ice==='regular'?3:0;
  const positions=[[-.17,.13,.12],[.16,.08,.04],[-.02,.0,-.18],[.1,-.2,.18],[-.2,-.22,-.03]];
  view.ice.children.forEach((cube,index)=>{cube.visible=index<count;const p=positions[index];cube.position.set(p[0],Math.max(.17,heightAt(occupied*fit/view.capacityMl)-.12+p[1]),p[2]);});
  view.whip.visible=Boolean(target.whip);view.whip.position.y=heightAt(occupied*fit/view.capacityMl)+.02;
  view.group.scale.setScalar(Math.cbrt(view.capacityMl/(29.5735295625*16)));
  if(target.iced)view.group.scale.multiply(new THREE.Vector3(.88,1.28,.88));
  const gpu=getRenderer();gpu.render(view.scene,view.camera);
  view.context.clearRect(0,0,288,320);view.context.drawImage(gpu.domElement,0,0);
  view.canvas.dataset.renderState=changing?'animating':'settled';
  view.dirty=false;again||=changing;
 }
 if(again)schedule();
}
export async function createDrinkScene(canvas:HTMLCanvasElement,composition:Composition,onFailure:()=>void):Promise<DrinkScene>{
 const model=await loadCup(Boolean(composition.iced));
 const context=canvas.getContext('2d',{alpha:true});if(!context)throw Error('Canvas unavailable');
 const gpu=getRenderer();if(gpu.getContext().isContextLost())throw Error('3D unavailable');
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(32,288/320,.1,20),group=new THREE.Group();
 camera.position.set(1.4,1.6,3);camera.lookAt(0,.67,0);
 scene.add(new THREE.HemisphereLight(0xfff9ec,0x655545,2.4));
 const key=new THREE.DirectionalLight(0xfff3dc,3.5);key.position.set(-3,5,4);scene.add(key);
 const fill=new THREE.DirectionalLight(0xffffff,1.6);fill.position.set(3,2,-2);scene.add(fill);
 const cup=model.clone(true);canvas.dataset.cupForm=composition.iced?'iced':'hot';group.add(cup);scene.add(group);
 const shadow=new THREE.Mesh(new THREE.CircleGeometry(.58,48),new THREE.MeshBasicMaterial({color:0x71513c,transparent:true,opacity:.1,depthWrite:false}));
 shadow.rotation.x=-Math.PI/2;shadow.position.y=-.05;group.add(shadow);
 const stream=new THREE.Mesh(new THREE.CylinderGeometry(.012,.016,1,12),new THREE.MeshBasicMaterial({color:0xdec9ad}));group.add(stream);
 const ice=new THREE.Group(),iceMaterial=new THREE.MeshStandardMaterial({color:0xeaf7fa,transparent:true,opacity:.62,roughness:.12,metalness:.1,depthWrite:false});
 for(let index=0;index<5;index++){const cube=new THREE.Mesh(new THREE.BoxGeometry(.27,.26,.26),iceMaterial);cube.rotation.set(index*.3,.4+index*.5,.2);ice.add(cube);}
 group.add(ice);
 const whip=new THREE.Group(),whipMaterial=new THREE.MeshStandardMaterial({color:0xfff8e9,roughness:.95});
 for(let index=0;index<3;index++){const ring=new THREE.Mesh(new THREE.TorusGeometry(.22-index*.07,.065,8,32),whipMaterial);ring.rotation.x=Math.PI/2;ring.scale.z=.65;ring.position.y=index*.09;whip.add(ring);}
 group.add(whip);
 await gpu.compileAsync(scene,camera);
 const view:View={canvas,context,scene,camera,group,cup,iced:Boolean(composition.iced),layers:new Map(),values:new Map(),from:new Map(),composition,started:performance.now(),capacityMl:composition.capacityMl,fromCapacityMl:composition.capacityMl,iceVolumeMl:0,fromIceVolumeMl:0,dirty:true,visible:false,rows:new Map(Array.from(canvas.parentElement?.querySelectorAll<HTMLElement>('.composition-layer[data-layer]')??[],row=>[row.dataset.layer!,row])),stream,ice,whip,onFailure};
 views.add(view);
 const observer=new IntersectionObserver(entries=>{view.visible=entries[0].isIntersecting;if(view.visible){view.dirty=true;schedule();}},{rootMargin:'100px'});observer.observe(canvas.parentElement??canvas);
 schedule();
 return {
  update(value){
   if(JSON.stringify(value)===JSON.stringify(view.composition)&&view.from.size)return;
   if(Boolean(value.iced)!==view.iced){const iced=Boolean(value.iced);view.iced=iced;void loadCup(iced).then(model=>{if(!views.has(view)||view.iced!==iced)return;view.group.remove(view.cup);view.cup=model.clone(true);view.canvas.dataset.cupForm=iced?'iced':'hot';view.group.add(view.cup);view.dirty=true;schedule();}).catch(()=>{if(views.has(view)&&view.iced===iced)onFailure();});}
   view.from=new Map(view.values);view.fromCapacityMl=view.capacityMl;view.fromIceVolumeMl=view.iceVolumeMl;view.composition=value;view.started=performance.now();view.dirty=true;schedule();
  },
  dispose(){observer.disconnect();views.delete(view);for(const mesh of view.layers.values()){mesh.geometry.dispose();mesh.material.dispose();}stream.geometry.dispose();stream.material.dispose();shadow.geometry.dispose();shadow.material.dispose();for(const cube of ice.children)(cube as THREE.Mesh).geometry.dispose();iceMaterial.dispose();for(const ring of whip.children)(ring as THREE.Mesh).geometry.dispose();whipMaterial.dispose();if(!views.size){cancelAnimationFrame(frame);clearTimeout(task);frame=0;task=0;}},
 };
}
