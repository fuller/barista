import menuDirectory from '../catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {projectDrinkCompositionRequest,withoutDrinkTarget} from './drink-requests.mjs';

export const MENU_TARGET_QUESTION='Which item should I change? You can say its name or position.';
export const REPEAT_MENU_CHANGE='Please repeat the full change and name the item it applies to.';

export function canAppendMenuRequest(item){
 return item.instructions.length<20;
}

export function eligibleMenuTargetIds(order){
 if(order.items.length)return [];
 return (order.menuItems??[]).filter(canAppendMenuRequest).map(item=>item.id);
}

const ordinals=['first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth'];
const ordinal=ordinals.join('|');
const positionPattern=new RegExp(`^(?:the )?(?:item |number )?#?(${ordinal}|last|[1-9]\\d?(?:st|nd|rd|th)?|100(?:th)?)(?: (?:one|item|drink))?$`);
const newAction=/^(?:actually[, ]+)?(?:(?:can|could|would) you )?(?:add|remove|delete|make|change|duplicate|copy|swap|replace|set|undo|clear|confirm|start over|order|get me|give me|(?:can|could|may) i (?:get|have|order)|i (?:want|would like)|i'd like)\b/;
const countOrder=/^(?:[1-9]\d?|100|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|another) (?!of\b|or\b|and\b|more$|that\b|these\b|those\b|(?:.* )?ones?$|items?$|drinks?$)\p{L}/u;
const normalized=text=>text.toLowerCase().normalize('NFD').replace(/\p{M}|[®™]/gu,'').replace(/\s+/g,' ').trim().replace(/[.!?]+$/,'');
const singularPronoun='(?:it|(?:this|that)(?: (?:one|item|drink))?)';
const pronounEdit=new RegExp(`^(?:(?:can|could|would) you(?: please)? )?(?:make ${singularPronoun}(?: with)?|(?:change|switch) ${singularPronoun} to|give ${singularPronoun}) (.+)$`);

export function isUnspecifiedMenuCustomization(text){
 const answer=normalized(text).replace(/^please,? /,'').replace(/,? please$/,'');
 const request=pronounEdit.exec(answer)?.[1];
 if(!request||withoutDrinkTarget(request)!==request)return false;
 return Boolean(projectDrinkCompositionRequest({},request))||/^(?:decaf|half[- ]caf|extra hot)$/.test(request);
}

const products=new Map(menuDirectory.products.map(product=>[product.identity,product]));
const sizes=[...new Set(menuDirectory.products.flatMap(product=>[
 ...product.sizes.map(entry=>normalized(entry.sizeCode)),normalized(product.defaultSize?.displayName??''),
]))].filter(Boolean).sort((a,b)=>b.length-a.length);

function describe(item){
 const product=products.get(item.identity);
 const size=item.size??product?.defaultSize?.displayName??'';
 const form=['Hot','Iced'].includes(product?.formCode)?product.formCode.toLowerCase():'';
 const name=normalized(item.name);
 const base=form&&name.startsWith(form+' ')?name.slice(form.length+1):name;
 return {item,size,form,name,base};
}

function label({item,size,form,name}){
 const prefix=form&&!name.startsWith(form+' ')?form[0].toUpperCase()+form.slice(1):'';
 return [size,prefix,item.name].filter(Boolean).join(' ');
}

export function menuTargetLabel(item){
 return label(describe(item));
}

function targetDescription(answer){
 let name=answer;
 let size,form;
 for(let i=0;i<2;i++){
  const formPrefix=/^(hot|iced)(?: |$)/.exec(name)?.[1];
  const sizePrefix=sizes.find(value=>name===value||name.startsWith(value+' '));
  if(!form&&formPrefix){
   form=formPrefix;
   name=name.slice(form.length).trim();
  }else if(!size&&sizePrefix){
   size=sizePrefix;
   name=name.slice(size.length).trim();
  }else break;
 }
 if((size||form)&&/^(?:one|item|drink)$/.test(name))name='';
 return {name,size,form};
}

function ambiguousQuestion(matches,candidates,items){
 if(matches.length<2||matches.length>4)return MENU_TARGET_QUESTION;
 const sameProduct=matches.every(({base,form})=>base===matches[0].base&&form);
 const labels=matches.map(item=>{
  const distinguishable=sameProduct&&!candidates.some(other=>!matches.includes(other)&&other.size===item.size&&other.form===item.form);
  return distinguishable?[item.size,item.form].filter(Boolean).join(' '):label(item);
 });
 const choices=labels.map((name,index)=>labels.indexOf(name)===labels.lastIndexOf(name)?name:`item ${items.indexOf(matches[index].item)+1} (${name})`);
 return `Which item should I change? ${choices.slice(0,-1).join(', ')} or ${choices.at(-1)}?`;
}

export function readMenuTargetReply(text,order,eligibleIds){
 const answer=normalized(text).replace(/^please,? /,'').replace(/,? please$/,'');
 if(newAction.test(answer))return null;
 const items=order.menuItems??[];
 const position=positionPattern.exec(answer)?.[1];
 if(position){
  const index=position==='last'?items.length-1:/^\d/.test(position)?Number.parseInt(position,10)-1:ordinals.indexOf(position);
  return eligibleIds.includes(items[index]?.id)?{targetId:items[index].id}:{question:MENU_TARGET_QUESTION};
 }
 const query=answer.replace(/^the /,'');
 const candidates=items.filter(item=>eligibleIds.includes(item.id)).map(describe);
 const exact=items.filter(item=>normalized(item.name)===query);
 if(exact.length){
  const matches=candidates.filter(({item})=>exact.includes(item));
  return exact.length===1&&matches.length===1?{targetId:matches[0].item.id}:{question:ambiguousQuestion(matches,candidates,items)};
 }
 const {name,size,form}=targetDescription(query);
 if(!size&&countOrder.test(answer))return null;
 const matches=candidates.filter(item=>
  (!size||size===normalized(item.size))&&(!form||form===item.form)&&
  (name?name===item.base||name.length>=3&&` ${item.base} `.includes(` ${name} `):Boolean(size||form))
 );
 return matches.length===1?{targetId:matches[0].item.id}:{question:ambiguousQuestion(matches,candidates,items)};
}
