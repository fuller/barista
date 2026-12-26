import {getMenuRecipe} from '../catalog/menu-recipes.mjs';
import {blackCoffee} from './menu-order-instructions.mjs';
import { resolveDrinkModifierChange } from './drink-ingredients.mjs';
import { readCount } from './drink-requests.mjs';

const milk = /^(?:use )?(oat|almond|soy|coconut|whole|skim|nonfat|2%) ?milk$/;
const amount = /^(no|light|regular|extra) (ice|foam|milk foam|whipped cream)$/;
const plural = '(?:two|three|four|five|six|seven|eight|[2-8])';
const shots = new RegExp('^(?:(an?|one|1) (extra )?(?:espresso )?shot|(' + plural + ') (extra )?(?:espresso )?shots)$');
const flavor = '(vanilla|hazelnut|caramel|classic|brown sugar|peppermint|sugar-free vanilla|cinnamon dolce)';
const pumps = new RegExp('^(?:(a|one|1) pump|(' + plural + ') pumps)(?: of)? ' + flavor + '(?: syrup)?$');
const syrup = new RegExp('^(no|extra) ' + flavor + ' syrup$');

function modifier(phrase) {
  phrase=phrase.replace(/^(?:just )?a little (ice|foam|whip)$/,'light $1')
    .replace(/^(?:add )?(?:another|one more) shot of espresso$/,'extra shot')
    .replace(/^(?:add )?(?:vanilla cold foam|vanilla sweet cream foam)$/,'vanilla sweet cream cold foam')
    .replace(/^add (vanilla|hazelnut|sugar free vanilla)$/,'$1 syrup')
    .replace(/^(no|extra) classic$/,'$1 classic syrup');
  if(/^(?:add )?milk$/.test(phrase))return {text:'milk',group:'milk',label:'milk',fromZero:true};
  if(/^(?:no strawberries|no berries)$/.test(phrase))return {text:'no strawberry inclusions',group:'inclusions',id:'strawberry',quantity:0};
  const sugars=/^(?:a|one|two|three|four|[1-4]) sugars?$/.exec(phrase);
  if(sugars){
    const quantity=readCount(phrase.split(' ')[0]);
    return {text:quantity+(quantity===1?' packet sugar':' packets sugar'),group:'sweeteners',id:'sugar',quantity,fromZero:true};
  }
  phrase=phrase.replace(/^add (a splash of .+)$/,'$1').replace(/^(\w+ shots? of espresso) added$/,'$1').replace(/^throw in /,'add ').replace(/^(?:add )?(?:another|one more) (?:espresso )?shot$/,'extra shot')
    .replace(/^((?:add )?(?:an? |one |two |three |four |[1-4] )?(?:extra )?shots?) of espresso$/,'$1');
  phrase=phrase.replace(/^(?:go )?easy (?:on )?(?:the )?(ice|foam|whip)$/,'light $1')
    .replace(/^(oat|soy|almond|coconut|skim|nonfat)$/,'$1 milk')
    .replace(/^leave (?:the )?(whip|whipped cream) on$/,'whipped cream');
  if(/^(?:skip|remove|take out) (?:the )?extra shot$/.test(phrase))
    return {text:'remove the extra shot',group:'shots',increment:-1,extraOnly:true};
  const addShot=/^add (a|an|one|1|two|three|four|[2-4]) (?:espresso )?(shots?)$/.exec(phrase);
  if(addShot)phrase=addShot[1]+' extra '+addShot[2];
  const splash=/^(?:a )?(?:splash of|little) (.+)$/.exec(phrase);
  if(splash){
    if(splash[1]==='milk')return {text:'light milk',group:'milk',label:'milk',amount:'light',fromZero:true};
    const choice=milk.exec(splash[1]);
    if(!choice)return null;
    const name=choice[1]==='skim'?'nonfat':choice[1];
    return {text:'light '+name+' milk',group:'milk',label:name+'milk',amount:'light'};
  }
  const text = phrase.replace(/^hold (?:the )?/,'no ').replace(/^add extra /,'extra ')
    .replace(/^(?:less|light on the) (ice|foam|whip)$/,'light $1').replace(/^(?:remove|without|skip|omit) (?:the )?/, 'no ')
    .replace(/^(?:add )?(?:an? )?extra (?:espresso )?shot$/, 'one extra shot')
    .replace(/^(?:add )?whip(?:ped cream)?$/, 'whipped cream')
    .replace(/ whip$/, ' whipped cream')
    .replace('sugar free vanilla', 'sugar-free vanilla');
  const choice = milk.exec(text);
  if (choice) {
    const name = choice[1] === 'skim' ? 'nonfat' : choice[1];
    return { text:name + ' milk', group:'milk', label:name + 'milk' };
  }
  if (/^(?:half|halve) (?:the )?milk$/.test(text)) return { text, group:'milk', amount:'light' };
  const level = amount.exec(text === 'whipped cream' ? 'regular whipped cream' : text);
  if (level) {
    const [, requested, ingredient] = level;
    const group = ingredient === 'ice' ? 'ice' : ingredient === 'whipped cream' ? 'toppings' : 'milkFoam';
    const id = group === 'toppings' ? 'whipped-cream' : group;
    return { text, group, id, amount:requested === 'no' ? 'none' : requested };
  }
  const shot = shots.exec(text.replace(/^(\w+ (?:espresso )?shots?) (?:in )?total$/,'$1'));
  if (shot) {
    const count = readCount(shot[1] ?? shot[3]);
    if (shot[2] || shot[4]) {
      return { text:count === 1 ? 'extra shot' : count + ' extra shots', group:'shots', increment:count };
    }
    return { text:count === 1 ? '1 shot' : count + ' shots', group:'shots', quantity:count };
  }
  const pump = pumps.exec(text.replace(/^add /,''));
  if (pump) {
    const quantity = readCount(pump[1] ?? pump[2]);
    const name = pump[3] === 'caramel' ? 'caramel syrup' : pump[3];
    const note = quantity + (quantity === 1 ? ' pump ' : ' pumps ') + name;
    if(text.startsWith('add '))return {text:'add '+note,group:'syrups',label:pump[3]+' syrup',increment:quantity};
    return { text:note, group:'syrups', label:pump[3] + ' syrup', quantity };
  }
  const topping=/^(?:(no|extra|light|add) )?(caramel drizzle|vanilla sweet cream cold foam|chocolate cream cold foam|salted caramel cream cold foam)$/.exec(text);
  if(topping){
    const group=topping[2].endsWith('foam')?'coldFoams':'toppings';
    const amount=({no:'none',extra:'extra',light:'light'})[topping[1]]??'regular';
    return {text:text.replace(/^add /,''),group,label:topping[2],amount};
  }
  const named=/^(?:add )?(.+ (syrup|sauce))$/.exec(text);
  if(named && (syrup.test('extra '+named[1]) || /^(?:white chocolate mocha|mocha) sauce$/.test(named[1])))
    return {text:named[1],group:named[2]==='sauce'?'sauces':'syrups',label:named[1],quantity:1,fromZero:true};
  const change = syrup.exec(text);
  if (change) {
    const delta = change[1] === 'no' ? {quantity:0} : {increment:1};
    return { text, group:'syrups', label:change[2] + ' syrup', ...delta };
  }
  return null;
}

export function isLocalModifier(phrase) {
  return modifier(phrase) !== null;
}

const labelKey = label => label.toLowerCase().replace(/[ -]/g, '');

function matches(request, change, item) {
  if (request.fromZero && change.previousQuantity!==0) return false;
  if (request.extraOnly && !(change.previousQuantity>change.includedQuantity)) return false;
  if (request.id && change.id !== request.id) return false;
  if (request.group==='shots' && !change.previousQuantity && !/^466:(Hot|Iced)$/.test(item.identity)) return false;
  if (request.group==='milk' && !change.previousQuantity && !(request.label && blackCoffee(item))) return false;
  if (request.label && labelKey(change.label) !== labelKey(request.label)) return false;
  if (request.amount && change.amount !== request.amount) return false;
  if (request.quantity !== undefined && change.quantity !== request.quantity) return false;
  if (request.increment && change.quantity !== change.previousQuantity + request.increment) return false;
  return true;
}

export function localInstructions(item, phrases, previous, spoken) {
  const instructions = [...(previous?.instructions ?? [])];
  if (instructions.length + phrases.length > 20) return null;
  if (!phrases.length) return instructions;
  const expected = new Map();
  for (const phrase of phrases) {
    const request = modifier(phrase);
    if (!request) return null;
    const key = request.group==='toppings' ? request.id ?? request.label : request.group;
    if (expected.has(key)) return null;
    expected.set(key, request);
    instructions.push(request.text);
  }
  function verified(notes) {
    const result = resolveDrinkModifierChange(previous, {...item, instructions:notes});
    if (!previous && result.status==='already-satisfied' && expected.size===1 && expected.get('milk')?.label){
      const base=getMenuRecipe(item.identity,item.size)?.ingredients.find(i=>i.group==='milk');
      return !!base && labelKey(base.label)===labelKey(expected.get('milk').label);
    }
    if (result.status !== 'applied' || result.changes.length !== expected.size) return false;
    return [...expected.values()].every(request => result.changes.some(change =>
      change.group === request.group && matches(request, change, item)));
  }
  if (spoken) {
    const original = [...(previous?.instructions ?? []), spoken];
    if (verified(original)) return original;
  }
  return verified(instructions) ? instructions : null;
}
