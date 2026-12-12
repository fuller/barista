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
const targetFragment=new RegExp(`^(?:the |item\\b|number\\b|#|both\\b|all\\b|either\\b|neither\\b|whichever\\b|that\\b|this\\b|it$|them$|\\d+(?:st|nd|rd|th)?$)|\\b(?:${ordinal}|last|\\d+(?:st|nd|rd|th))\\b|\\b(?:both|either|neither|whichever|that|this) (?:ones?|items?|drinks?)\\b`);
const newAction=/^(?:please )?(?:add|remove|delete|make|change|duplicate|copy|swap|replace|set|undo|clear|confirm|start over)\b/;
const normalized=text=>text.toLowerCase().normalize('NFD').replace(/\p{M}|[®™]/gu,'').replace(/\s+/g,' ').trim().replace(/[.!?]+$/,'');

export function readMenuTargetReply(text,order,eligibleIds){
 const answer=normalized(text).replace(/,? please$/,'');
 if(newAction.test(answer))return undefined;
 const items=order.menuItems??[];
 const position=positionPattern.exec(answer)?.[1];
 if(position){
  const index=position==='last'?items.length-1:/^\d/.test(position)?Number.parseInt(position,10)-1:ordinals.indexOf(position);
  return eligibleIds.includes(items[index]?.id)?items[index].id:null;
 }
 const name=answer.replace(/^the /,'');
 const exact=items.filter(item=>normalized(item.name)===name);
 const matches=exact.length?exact:items.filter(item=>name.length>=3&&` ${normalized(item.name)} `.includes(` ${name} `));
 if(matches.length)return matches.length===1&&eligibleIds.includes(matches[0].id)?matches[0].id:null;
 return targetFragment.test(answer)?null:undefined;
}
