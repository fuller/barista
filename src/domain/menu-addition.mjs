import {getMenuRecipe} from '../catalog/menu-recipes.mjs';
import {readCount} from './drink-requests.mjs';

const normalize=value=>value.normalize('NFD').replace(/[®™]|\p{M}/gu,'').replaceAll('’',"'").toLowerCase().trim().replace(/\s+/g,' ');
const sizes=new Map([['short','Short'],['tall','Tall'],['grande','Grande'],['venti','Venti'],['trenta','Trenta'],['small','Tall'],['medium','Grande'],['large','Venti']]);
const milkPattern=/^(?:(?:oat|soy|almond|coconut|whole|nonfat|skim) ?milk)$/;
const detailPattern=/^(?:(?:an? |one )?extra (?:espresso )?shot|(?:two|three|2|3) extra shots|(?:no|light|extra|less) (?:foam|ice|whip)|(?:one|two|three|[1-3]) pumps? (?:of )?(?:vanilla|hazelnut))$/;

export function menuProductNames(product){
  const name=normalize(product.name);
  const variants=new Set([name,name.replace(/^(iced )?caffe /,'$1')]);
  if(product.identity==='480:Hot')for(const alias of ['coffee','black coffee','regular coffee','brewed coffee'])variants.add(alias);
  if(product.formCode==='Hot'&&!name.startsWith('hot ')){
   for(const variant of [...variants])variants.add('hot '+variant);
  }
  if(product.formCode==='Iced'&&!name.startsWith('iced '))variants.add('iced '+name);
  return variants;
}

function productNames(products){
 const index=new Map();
 for(const product of products){
  if(!['Hot','Iced','Single'].includes(product.formCode)||!['Beverage','Food'].includes(product.productType))continue;
  for(const variant of menuProductNames(product)){
   index.set(variant,index.has(variant)?null:product);
  }
 }
 return index;
}

const indexes=new WeakMap();

export function matchMenuAddition(text,menu){
 if(typeof text!=='string'||text.length>600)return;
 if(!indexes.has(menu))indexes.set(menu,productNames(menu.products));
 const names=indexes.get(menu);
 let phrase=normalize(text).replace(/[.!]+$/,'').replace(/,? (?:please|thanks|thank you|to go)$/,'')
  .replace(/^please,? /,'').replace(/^(?:(?:can|could|may) i (?:please )?(?:get|have|order)|i(?:'d| would) like|i want|add|order|give me) /,'');
 const count=/^(a|an|one|two|three|four|five|six|seven|eight|nine|ten|[1-9]\d?|100) /.exec(phrase);
 const quantity=count?readCount(count[1]):1;
 if(count)phrase=phrase.slice(count[0].length);
 const size=sizes.get(phrase.split(' ')[0])??null;
 if(size)phrase=phrase.slice(phrase.indexOf(' ')+1);
 const [head,...notes]=phrase.split(/ (?:with |and )|, (?:with )?/);
 const prefix=/^((?:iced |hot )?)((?:oat|soy|almond|coconut|whole|nonfat|skim) ?milk) (.+)$/.exec(head);
 const name=prefix?prefix[1]+prefix[3]:head;
 const product=names.has(name)?names.get(name):(quantity>1&&name.endsWith('s')?names.get(name.slice(0,-1)):null);
 if(!product||size&&!product.sizes.some(entry=>entry.sizeCode===size))return;
 if(prefix)notes.unshift(prefix[2]);
 if(notes.length&&product.productType!=='Beverage')return;
 let milk='none',detail='none';
 for(const note of notes){
  if(milkPattern.test(note)&&milk==='none')milk=note;
  else if(detailPattern.test(note)&&detail==='none')detail=note;
  else return;
 }
 if(notes.length){
  const ingredients=getMenuRecipe(product.identity,size)?.ingredients??[];
  if(milk!=='none'&&!ingredients.some(i=>i.group==='milk'))return;
  if(detail.endsWith(' ice')&&!ingredients.some(i=>i.group==='ice'))return;
  if(detail.endsWith(' foam')&&!ingredients.some(i=>i.group==='milkFoam'))return;
  if(detail.endsWith(' whip')&&!ingredients.some(i=>i.id==='whipped-cream'))return;
  if(/shots?$/.test(detail)&&!ingredients.some(i=>i.group==='shots'))return;
 }
 return {product,size,quantity,milk,detail};
}
