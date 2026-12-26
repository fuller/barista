import {resolveDrinkModifierChange} from '../domain/drink-ingredients.mjs';

const orderLead = /^(?:(?:can i (?:get|have)|could i (?:get|have)|i(?:'d|’d| would) like|i want|make(?: (?:it|that))?|want|give me|please add|add) )?(?:(?:a|an|one|two|three|four|another|\d+) )?/i;
const sizeError = /^(?:trent a|trend to|trenti)(?= (?:cold brews?|iced (?:coffees?|teas?)|pink drinks?)\b)/i;
const macchiatoError = /^((?:(?:tall|grande|venti|hot|iced) ){0,2}caramel )(?:marshmallow|marshyato)(?=[.!?]?$| (?:to go|please|thanks|thank you|without|with (?:no|extra|an extra|vanilla|light|oat|almond|soy|whole|nonfat|half))\b)/i;
const milkEdit = /^((?:actually|please),? |(?:could|can|would) you (?:please )?)?(have|half|hard) the milk(?: (?:in my latte|for me))?(?:,? please)?[.!]?$/i;

function singleMilkDrink(order,text) {
  const {items,menuItems=[]}=order;
  if(order.confirmed || items.length+menuItems.length!==1)return false;
  const latteTarget=/\bin my latte\b/i.test(text);
  if(items.length){
    const [drink]=items;
    return (!latteTarget || drink.productId==='latte') && drink.quantity===1 && drink.milk!=='none' && drink.milkAmount!=='none' && !drink.onSide.includes('milk');
  }
  const [line]=menuItems;
  if(latteTarget && !/\blatte\b/i.test(line.name))return false;
  return line.quantity===1 && /\b(?:latte|cappuccino|mocha|flat white|caramel macchiato)\b/i.test(line.name)
    && !line.instructions.some(text=>/\bon (?:the )?side\b|\b(?:no|without|remove|skip|omit) (?:[\w%]+ )?milk\b/i.test(text));
}

export function speechLead(text,previous=''){
  if(!text || text.length>600)return '';
  const lead=/^(one|make it a) (grand(?:e| de| day)?|trenta) ([a-z]+)\b/i.exec(text);
  if(lead)return lead[0].replace(/\bgrand(?: de| day)?\b/i,'grande');
  return /^(?:make a|want) /i.test(text)?previous:'';
}

export function correctTranscript(text,order,clarifying=false,previous='') {
  if(clarifying || !text || text.length>600)return text;
  if(/^remove the phone(?:,? please)?[.!]?$/i.test(text) && singleMilkDrink(order,text)){
    const item=order.menuItems?.[0];
    if(!item?.identity.endsWith(':Hot'))return text;
    const removal=resolveDrinkModifierChange(item,{...item,instructions:[...item.instructions,'no foam']});
    if(removal.status==='applied' && removal.changes.some(change=>change.group==='milkFoam' && change.previousQuantity>0)){
      return text.replace(/phone/i,'foam');
    }
  }
  if(/\b(?:have|half|hard) the milk\b/i.test(text) && singleMilkDrink(order,text)){
    const command=text.replace(/^(?=(?:could|can|would) you )(.+)\?$/i,'$1');
    const match=milkEdit.exec(command);
    if(match){
      const [,prefix,verb]=match;
      if(!prefix && verb.toLowerCase()!=='have')return text;
      return text.replace(verb,verb[0]==='H'?'Halve':'halve');
    }
  }
  if(!/\b(?:trent a|trend to|trenti|marshmallow|marshyato|grand)\b/i.test(text))return text;
  const corrected=text.split(/( and )/i).map((clause,i)=>{
    if(i%2)return clause;
    const lead=orderLead.exec(clause)[0];
    const drink=clause.slice(lead.length).replace(sizeError,'trenta');
    if((i>0 && !lead) || /^(?:please )?add $/i.test(lead)
      || /\b(?:to|in|on|for) (?:my|the|that|this|our|a|an)\b/i.test(clause))return lead+drink;
    const sized=drink.replace(/^grand(?: de| day)? (?=caramel )/i,'grande ');
    const named=sized.replace(macchiatoError,'$1macchiato');
    if(sized!==drink && !/^grande caramel macchiato\b/i.test(named))return clause;
    return lead+named;
  }).join('');
  if(!previous || corrected===text)return corrected;
  const match=/^(want|make a) ((?:trenta|grande) (?:cold brew|iced coffee|iced tea|pink drink|caramel macchiato))\b/i.exec(corrected);
  if(!match)return corrected;
  const [,heard,drink]=match;
  const lead=heard.toLowerCase()==='want'?'One':'Make it a';
  if(lead==='Make it a' && (order.items.length || order.menuItems?.length))return corrected;
  if(speechLead(previous).toLowerCase()!==speechLead(lead+' '+drink).toLowerCase())return corrected;
  return lead+corrected.slice(heard.length);
}
