import {getMenuRecipe} from '../catalog/menu-recipes.mjs';
import {canWarm,warmed} from './food-preparation.mjs';
import {applyCommands} from './order.mjs';
import {resolveDrinkModifierChange} from './drink-ingredients.mjs';
import {matchMenuAddition} from './menu-addition.mjs';
import {readCount} from './drink-requests.mjs';
import {readMenuTargetReply} from './menu-target.mjs';
import {unverifiedMenuInstructions} from './menu-order-instructions.mjs';
import {localAdditions} from './local-additions.mjs';
import {localInstructions, isLocalModifier} from './local-modifiers.mjs';
import {findLocalProduct, localSize, productById} from './local-products.mjs';
import {request,completeOrder,count} from './local-speech.mjs';

function resolvedLine(item,menu){
  const product=productById(menu,item.identity);
  if(!product)return false;
  const notes=unverifiedMenuInstructions(item,product);
  if(!notes.length || warmed(item) && notes.length===1)return true;
  const result=resolveDrinkModifierChange(undefined,{...item,instructions:notes,instructionOrigins:undefined});
  return result.status==='applied'||result.status==='already-satisfied';
}

function target(order,name){
  const items=order.menuItems;
  if(!name || /^(?:it|that|this|that one|this one|mine)$/.test(name))return items.length===1?items[0]:null;
  const reference=name.replace(/^my /,'the ').replace(/^(the )?(small|medium|large)(?= (?:one|drink|item)$)/,(_,prefix,size)=>(prefix??'')+localSize(size).toLowerCase());
  const coffee=/^(?:the )?(?:(hot|iced) )?coffee$/.exec(reference);
  if(coffee){
    const coffees=items.filter(item=>/^(?:(?:480|481|479|873068625|41050):Hot|2123863:Iced)$/.test(item.identity)
      && (!coffee[1] || item.identity.toLowerCase().endsWith(':'+coffee[1])));
    return coffees.length===1?coffees[0]:null;
  }
  const answer=readMenuTargetReply(reference,order,items.map(item=>item.id));
  return items.find(item=>item.id===answer?.targetId);
}

function wholeItem(name,item,menu){
  const ref=name.replace(/^(?:the|my) /,'');
  if(/^(?:it|this|that|that one|this one|(?:first|second|third|fourth|last|hot|iced)(?: one| item| drink)?)$/.test(ref))return true;
  if(/^(?:(?:hot|iced) )?(?:latte|coffee|cold brew|tea|chai|mocha|flat white|americano|macchiato|cappuccino|frappuccino|refresher|sandwich|wrap|bagel|muffin|croissant|cookie|danish|brownie|loaf|juice|cake pop)$/.test(ref))return true;
  return findLocalProduct(menu,ref)?.identity===item.identity;
}

function formInstructions(item,product,next){
  const notes=unverifiedMenuInstructions(item,product).flatMap(note=>{
    const addition=matchMenuAddition(request(note).body.replace(/^i(?:'ll| will) (?:have|take|do|get) /,''),{products:[product]});
    if(!addition)return [note];
    return [addition.milk,addition.detail].filter(word=>word!=='none');
  });
  return localInstructions({...item,identity:next.identity,name:next.name},notes);
}

function edit(body,input,menu){
  const {order,activeItemId,text}=input;
  if(order.items.length || !order.menuItems?.length)return;
  if(/^(?:(?:it|that|this) )?(?:warmed|heated)(?: up)?$|^(?:warm|heat) (?:it|that) up$/.test(body)){
    const food=order.menuItems.filter(canWarm);
    if(food.length!==1)return;
    const [item]=food;
    if(activeItemId && activeItemId!==item.id || warmed(item) || item.quantity!==1 || !resolvedLine(item,menu))return;
    return {type:'update-menu',itemId:item.id,changes:{instructions:[...item.instructions,'warmed']}};
  }
  const relative=/^(one|two|three|four|five|six|[1-9]) (.+) instead of (one|two|three|four|five|six|[1-9])$/.exec(body);
  const namedCount=relative??/^make (?:it|that|this) (one|two|three|four|five|six|[1-9]) (.+)$/.exec(body);
  if(namedCount){
    const quantity=readCount(namedCount[1]);
    const named=findLocalProduct(menu,namedCount[2],quantity);
    if(named){
      const lines=order.menuItems.filter(line=>line.identity===named.identity);
      if(lines.length!==1)return;
      const [item]=lines;
      if(relative && item.quantity!==readCount(relative[3]) || item.quantity===quantity || activeItemId && activeItemId!==item.id || !resolvedLine(item,menu))return;
      return {type:'update-menu',itemId:item.id,changes:{quantity}};
    }
  }
  const remove=/^(?:remove|drop|scratch|cancel|skip|delete|take off|forget) (.+)$/.exec(body);
  const ordinalEdit=/^make (the (?:first|second|third|fourth|last) one) (?:with )?(.+)$/.exec(body);
  if(ordinalEdit && isLocalModifier(ordinalEdit[2])){
    if(order.menuItems.some(item=>item.quantity!==1))return;
    body=ordinalEdit[2]+' on '+ordinalEdit[1];
  }
  const update=/^(?:make|change|switch) ((?:the|my) .+?) (?:to |an? )(.+)$/.exec(body)
    ?? /^(?:make|change|switch) (it|that|this|both of those|both|(?:the|my) .+?) (?:to )?(?:an? )?(.+)$/.exec(body);
  const trailingSize=/^(?:make|change|switch) ((?:the|my) .+?) (?:to )?(?:an? )?(short|tall|grande|venti|trenta|small|medium|large)$/.exec(body);
  const suffix=/^(.+?) (?:on|in|to|from|for) ((?:the|my) .+|it|mine|that(?: one)?|this one)$/.exec(body);
  const deleting=remove&&!isLocalModifier(body)&&!suffix;
  const both=update?.[1].startsWith('both');
  const copies=update && /^(?:it|that|this)$/.test(update[1]) && /^(\w+) (slices|sandwiches|cookies|lattes|coffees|bagels|croissants|cake pops|wraps|muffins)$/.exec(update[2]);
  const noun=copies && (copies[2]==='slices'?'loaf':copies[2].replace(/ches$/,'ch').replace(/s$/,''));
  const name=deleting?remove[1]:both?null:noun?noun:suffix?.[2]??trailingSize?.[1]??update?.[1];
  let item=target(order,name);
  if(!item && /^(?:make (?:it|that)|(?:change|switch) (?:it|that) to) (?:an? )?(?:short|tall|grande|venti|trenta|small|medium|large|hot|iced)$/.test(body)){
    const beverages=order.menuItems.filter(line=>productById(menu,line.identity)?.productType==='Beverage');
    if(beverages.length===1)item=beverages[0];
  }
  if(!item || activeItemId && activeItemId!==item.id || !resolvedLine(item,menu))return;
  if(deleting){
    if(item.quantity!==1 || !wholeItem(name,item,menu))return;
    return {type:'remove',itemId:item.id};
  }
  const change=changes=>({type:'update-menu',itemId:item.id,changes});
  let value=(suffix?.[1]??trailingSize?.[2]??update?.[2]??body).replace(/^(?:with|put|i do want) /,'')
    .replace(/^leave out (?:the )?/,'no ').replace(/(?: for me| instead| actually)$/,'');
  value=value.replace(/^an? (?=(?:short|tall|grande|venti|trenta|small|medium|large)(?:$|, | with ))/,'');
  if(!update && /^(?:an?|one|\d+) (?:espresso )?shot$/.test(value))return;
  const number=count.exec(copies?copies[1]:value.replace(/^i need /,''));
  if(number && (copies || !value.endsWith(' slices')) && (update || / of (?:those|them)$/.test(value))){
    const quantity=readCount(number[1]);
    if(quantity!==item.quantity && !both)return change({quantity});
    return;
  }
  if(both ? item.quantity!==2 : item.quantity!==1)return;
  const product=productById(menu,item.identity);
  if(product.productType!=='Beverage')return;
  if(update && /^(?:hot|iced)$/.test(value)){
    const identity=item.identity.split(':')[0]+(value==='iced'?':Iced':':Hot');
    const next=productById(menu,identity);
    if(!next||identity===item.identity||item.size&&!next.sizes.some(s=>s.sizeCode===item.size))return;
    const instructions=formInstructions(item,product,next);
    if(instructions)return change({identity,instructions});
    return;
  }
  const swap=/^((?:oat|soy|almond|coconut|whole|nonfat)(?: ?milk)?) instead of (\w+?)(?: ?milk)?$/.exec(value);
  if(swap){
    const milk=resolveDrinkModifierChange(undefined,item).changes.find(change=>change.group==='milk');
    const base=getMenuRecipe(item.identity,item.size)?.ingredients.find(i=>i.group==='milk');
    const current=milk?.label??base?.label;
    if(!current || milk?.quantity===0)return;
    if(swap[2]==='regular'?current!==base?.label:current.toLowerCase().replaceAll(' ','')!==swap[2]+'milk')return;
    value=swap[1];
  }
  if(update && /^(?:vanilla|hazelnut|caramel|sugar free vanilla)(?: syrup)?$/.test(value)){
    if(!value.endsWith(' syrup'))value+=' syrup';
    const syrups=resolveDrinkModifierChange(undefined,item).changes.filter(x=>x.group==='syrups');
    if(syrups.length){
      const [prior]=syrups;
      if(syrups.length!==1 || prior.quantity!==1 || prior.includedQuantity!==0 || item.instructions.length!==1
        || item.instructions[0]!==prior.label.toLowerCase() || item.instructions[0]===value)return;
      const instructions=localInstructions({...item,instructionOrigins:undefined},[value]);
      if(instructions)return change({instructions});
      return;
    }
  }
  if(/^\w+ pumps?$/.test(value)){
    const syrups=resolveDrinkModifierChange(undefined,item).changes.filter(x=>x.group==='syrups' && x.quantity);
    if(syrups.length!==1)return;
    value+=' '+syrups[0].label.toLowerCase();
  }
  if(update && /^(?:double|triple|quad)$/.test(value) && !item.identity.startsWith('410:'))value=({double:2,triple:3,quad:4})[value]+' shots';
  if(/^(?:extra|no|light) drizzle$/.test(value) && item.identity.startsWith('413:'))value=value.replace('drizzle','caramel drizzle');
  const parts=value.split(/, (?:with )?| and | with /);
  const size=localSize(both?parts[0].replace(/s$/,''):parts[0]);
  if(size){
    if(!product.sizes.some(s=>s.sizeCode===size))return;
    parts.shift();
    if(parts[0]==='hot'||parts[0]==='iced'){
      if(product.formCode.toLowerCase()!==parts.shift())return;
    }
    if(!parts.length){
      if(size===item.size)return;
      if(trailingSize && !unverifiedMenuInstructions({...item,size,instructions:[text],instructionOrigins:undefined},product).length)
        return change({size,instructions:[...item.instructions,text]});
      return change({size});
    }
  }
  if(parts.length>1 && /^(?:add|remove|halve) /.test(parts[0]))return;
  const instructions=localInstructions({...item,...(size?{size}:{})},parts,item,parts.length===1&&!size?text:undefined);
  if(instructions)return change({...(size?{size}:{}),instructions});
}

function replacement(body,order,menu,source){
  if(order.items.length)return;
  const preserve=/,? same size and milk$/.test(body);
  const name=body.replace(/,? same size and milk$/,'').replace(/^(?:make it |make that )?(?:an?|the) /,'').replace(/ instead$/,'');
  const size=localSize(name.split(' ')[0]);
  const product=findLocalProduct(menu,name);
  const next=product??(size && findLocalProduct(menu,name.slice(name.indexOf(' ')+1)));
  if(!next)return;
  const lines=(source?[source]:order.menuItems).filter(line=>productById(menu,line.identity)?.productType===next.productType);
  if(lines.length!==1)return;
  const [item]=lines;
  if(item.quantity!==1)return;
  const previous=productById(menu,item.identity);
  const changes={};
  if(item.identity!==next.identity){
    if(item.size&&!next.sizes.some(s=>s.sizeCode===item.size))return;
    const sameDrink=item.identity.split(':')[0]===next.identity.split(':')[0];
    if(!sameDrink && (preserve || unverifiedMenuInstructions(item,previous).length))return;
    changes.identity=next.identity;
    changes.instructions=sameDrink?formInstructions(item,previous,next):[];
    if(!changes.instructions)return;
  }
  if(!product && size && size!==item.size && next.sizes.some(s=>s.sizeCode===size))changes.size=size;
  if(!product && !changes.size && item.size!==size)return;
  if(changes.identity && !changes.instructions.length && !unverifiedMenuInstructions({
    identity:next.identity,size:changes.size??item.size,quantity:item.quantity,instructions:[name]
  },next).length)changes.instructions=[name];
  if(Object.keys(changes).length)return {type:'update-menu',itemId:item.id,changes};
}

function commandsFor(input,menu){
  const {text,order}=input;
  const {body,correcting,adding}=request(text);
  if(!body)return null;
  if(/^(?:undo(?: that(?: last (?:change|thing))?| the last change)?|never mind,? undo that)$/.test(body))return [{type:'undo'}];
  const singleDrink=/^(?:i'm|we're) (?:good|all set) with just the drink$/.test(body) && !order.items.length && order.menuItems?.length===1 && order.menuItems[0].quantity===1 && /:(Hot|Iced)$/.test(order.menuItems[0].identity);
  if(singleDrink || completeOrder(body) || /^no,? (?:thanks|thank you)$/.test(text.trim().toLowerCase().replace(/[.!]+$/,''))){
    if(order.confirmed || order.menuItems?.some(item=>!resolvedLine(item,menu)))return null;
    return [{type:'confirm'}];
  }
  const shared=/^(?:make )?(both|those)(?: of (?:them|those))? (.+)$/.exec(body);
  if(shared && !input.activeItemId && !order.items.length && order.menuItems?.length){
    const quantity=order.menuItems.reduce((n,line)=>n+line.quantity,0);
    if(shared[1]==='both'?quantity!==2:quantity<2)return null;
    if(order.menuItems.length===1 && quantity===2){
      const command=edit('make both '+shared[2],input,menu);
      return command?[command]:null;
    }
    if(!localSize(shared[2]) || order.menuItems.some(item=>item.quantity!==1))return null;
    const updates=order.menuItems.map(item=>edit('make it '+shared[2],{...input,order:{...order,menuItems:[item]}},menu));
    return updates.every(Boolean)?updates:null;
  }
  const reference=/^((?:the|my) .+?) (?:with |without )(.+)$/.exec(body);
  if(reference && order.menuItems?.length){
    const change=body.includes(' without ')?'no '+reference[2]:reference[2];
    const command=edit(change+' on '+reference[1],input,menu);
    return command?[command]:null;
  }
  const espresso=/^(one|two|three|four|[1-4]) shots? of espresso$/.exec(body);
  if(espresso){
    if(order.items.length || order.menuItems?.length || input.activeItemId)return null;
    const size=['','single','double','triple','quad'][readCount(espresso[1])];
    return localAdditions(size+' espresso',text,menu);
  }
  const split=body.split(/ and add |[.] and |(?<=^\w+),? and (?=(?:an?|one|two|the|let me get|i'll take) )/);
  if(split.length===2 && !input.activeItemId){
    const first=edit(split[0],{...input,text:split[0]},menu);
    const extra=split[1].replace(/ instead$/,'');
    const additions=first && localAdditions(extra,extra,menu);
    if(additions?.length===1)return [first,...additions];
  }
  const quantity=correcting && /^(one|two|three|four|[1-4]) (croissant|cookie|latte|coffee|muffin|bagel|sandwich)(?:es|s)?$/.exec(body);
  if(quantity && !order.items.length && order.menuItems?.length){
    const item=target(order,quantity[2]);
    if(!item || input.activeItemId && input.activeItemId!==item.id || !resolvedLine(item,menu))return null;
    if(item.quantity===readCount(quantity[1]))return null;
    return [{type:'update-menu',itemId:item.id,changes:{quantity:readCount(quantity[1])}}];
  }
  const counted=correcting && /^(?:one|two|three|four|five|six|[1-9]) .+/.test(body);
  const command=edit(counted?'make it '+body:body,input,menu);
  if(command)return [command];
  if(input.activeItemId)return null;
  if(order.menuItems?.length){
    const only=target(order);
    if(/^a second one (?:just )?like (?:it|that)$/.test(body)){
      if(order.items.length || only?.quantity!==1 || !resolvedLine(only,menu))return null;
      return [{type:'update-menu',itemId:only.id,changes:{quantity:2}}];
    }
    if(!order.items.length && only?.quantity===1 && /^(?:one more|another)| same size$/.test(body) && resolvedLine(only,menu)){
      if(/^(?:one more|another)(?: one)? (?:just )?(?:like that|like this|of those)$/.test(body)){
        const {identity,size}=only;
        const instructions=unverifiedMenuInstructions(only,productById(menu,identity));
        return [{type:'add-menu',identity,...(size?{size}:{}),quantity:1,instructions:[...instructions]}];
      }
      const sameSize=/^(.+?),? same size$/.exec(body);
      if(sameSize && only.size && !correcting){
        const additions=localAdditions(sameSize[1],sameSize[1],menu);
        if(additions?.length!==1)return null;
        const [add]=additions;
        const product=productById(menu,add.identity);
        if(add.size || !product.sizes.some(s=>s.sizeCode===only.size) || unverifiedMenuInstructions({...add,size:null},product).length)return null;
        return [{...add,size:only.size,instructions:[]}];
      }
    }
    const named=/^(?:(?:change|switch) (.+?) to|(?:replace|swap) (.+?) (?:for|with)) (.+)$/.exec(body);
    if(named){
      const name=named[1]??named[2];
      const source=target(order,name);
      if(!source && /^(it|that|this)$/.test(name)){
        const swap=replacement(named[3],order,menu);
        return swap?[swap]:null;
      }
      if(!source || !wholeItem(name,source,menu))return null;
      const swap=replacement(named[3],order,menu,source);
      return swap?[swap]:null;
    }
    if(/^(?:make (?:that|it) (?:the |a )?lemonade version|the one with lemonade|make (?:it|that) a lemonade refresher, same size)$/.test(body)){
      const item=target(order);
      if(!item || item.quantity!==1 || !/:(?:Iced)$/.test(item.identity) || !/(?:refresher|tea)$/i.test(item.name))return null;
      const variant=request(item.name).body.replace(/ (refresher|tea)$/,(_,type)=>type==='tea'?' tea lemonade':' lemonade refresher');
      const next=findLocalProduct(menu,variant);
      if(!next || item.size && !next.sizes.some(s=>s.sizeCode===item.size))return null;
      const instructions=formInstructions(item,productById(menu,item.identity),next);
      if(!instructions)return null;
      return [{type:'update-menu',itemId:item.id,changes:{identity:next.identity,instructions}}];
    }
    const makeNamed=/^make ((?:the|my) .+?) an? (.+)$/.exec(body);
    if(makeNamed){
      const source=target(order,makeNamed[1]);
      if(!source || !wholeItem(makeNamed[1],source,menu))return null;
      const swap=replacement(makeNamed[2],order,menu,source);
      return swap?[swap]:null;
    }
    if(correcting && !adding && !/^(?:add|i will take|i'll take|let me get) /.test(body) || body.endsWith(' instead')){
      const swap=replacement(body,order,menu);
      return swap?[swap]:null;
    }
    if(/\bwithout\b/.test(body) && !/^(?:add|an?|one|another) /.test(body))return null;
  }
  const phrase=order.menuItems?.length?body:body.replace(/^make mine /,'').replace(/ instead$/,'');
  const additions=localAdditions(phrase,text,menu);
  if(!adding && additions?.length===1 && localSize(body.split(' ')[0]) && order.menuItems?.some(line=>line.identity===additions[0].identity))return null;
  if(additions && /\bone of the\b/.test(body) && order.menuItems?.some(item=>additions.some(c=>c.identity===item.identity)))return null;
  if(additions?.length>1 && (order.items.length || order.menuItems?.length && !adding && !body.startsWith('add ')))return null;
  return additions;
}

export function interpretLocal(input,menu){
  if(typeof input?.text!=='string'||input.text.length>600||!input.order||!Array.isArray(menu?.products)
    ||input.pending||input.clarificationContext||input.targetClarificationId)return null;
  try{
    const commands=commandsFor(input,menu);
    if(!commands)return null;
    applyCommands(input.order,commands);
    return commands;
  }catch{
    return null;
  }
}
