import {isDeepStrictEqual} from 'node:util';
import {quoteDemoOrder} from '../domain/demo-pricing.mjs';
import {resolveDrinkModifierChange} from '../domain/drink-ingredients.mjs';
import menu from '../catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {unverifiedMenuInstructions} from '../domain/menu-order-instructions.mjs';
import {drinkComposition} from '../ui/drink-composition.mjs';
const action = ({type,itemId}) => [type,itemId];

function facts(order,commands) {
  const items = order.menuItems ?? [];
  const quote = quoteDemoOrder(order);
  const prices = quote.items.map(({itemId,quantity,unitCents,totalCents,lines})=>
    [itemId,quantity,unitCents,totalCents,lines[0]?.amountCents,lines.slice(1)]);
  return {
    actions: commands.map(action), revision: order.revision, confirmed: order.confirmed,
    lines: items.map(({id,identity,size,quantity})=>[id,identity,size,quantity]),
    legacy: order.items,
    foodNotes: items.map(item=>{
      const product=menu.products.find(product=>product.identity===item.identity);
      return product.productType==='Food'?unverifiedMenuInstructions(item,product):[];
    }),
    ingredients: items.map(item=>resolveDrinkModifierChange(undefined,item).changes),
    unresolved: items.map(item=>{
      const product=menu.products.find(product=>product.identity===item.identity);
      const notes=unverifiedMenuInstructions(item,product);
      return resolveDrinkModifierChange(undefined,{...item,instructions:notes,instructionOrigins:undefined}).unresolved;
    }),
    cups: items.map(item=>drinkComposition(item)), prices, subtotal:quote.subtotalCents,
  };
}

export function cartDifferences(order,commands,gold,expected){
  if(!expected)return ['must defer'];
  const actual=facts(order,commands);
  const wanted=facts(gold,expected);
  return Object.keys(wanted).filter(k=>!isDeepStrictEqual(actual[k],wanted[k]));
}
