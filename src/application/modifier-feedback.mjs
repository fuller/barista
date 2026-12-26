import {warmed} from '../domain/food-preparation.mjs';
import directory from '../catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {unverifiedMenuInstructions} from '../domain/menu-order-instructions.mjs';
import {resolveDrinkModifierChange} from '../domain/drink-ingredients.mjs';

function describe({label,quantity,unit,amount}){
 if(quantity===0)return 'no '+label;
 if(unit&&quantity!=null)return quantity+' '+unit+(quantity===1?'':'s')+' of '+label;
 return amount&&amount!=='regular'?amount+' '+label:label;
}

export function activeModifierLabels(item){
 if(warmed(item))return ['Warmed'];
 return resolveDrinkModifierChange(undefined,item).changes.map(describe);
}

export function modifierFeedback(before,after,commands){
 const feedback=[];
 for(const item of after.menuItems??[]){
  const previous=before.menuItems?.find(line=>line.id===item.id);
  if(previous){
   if(!commands.some(command=>command.type==='update-menu'&&command.itemId===item.id&&command.changes.instructions))continue;
  }else if(!commands.some(command=>command.type==='add-menu'&&command.identity===item.identity))continue;
  if(warmed(item)){
   if(!previous || !warmed(previous))feedback.push(item.name+' — Warmed.');
   continue;
  }
  const outcome=resolveDrinkModifierChange(previous,item);
  if(outcome.status==='none')continue;
  if(outcome.status==='unresolved'&&!outcome.changes.length){
   const previousNotes=previous?.instructions??[];
   const from=previousNotes.every((text,index)=>item.instructions[index]===text)?previousNotes.length:0;
   const product=directory.products.find(product=>product.identity===item.identity);
   if(!unverifiedMenuInstructions(item,product,from).length)continue;
  }
  const details=outcome.changes.map(describe);
  if(outcome.status==='unresolved')details.push('I couldn’t apply every request. Please check the item');
  if(outcome.status==='already-satisfied')details.push('already made that way');
  feedback.push(item.name+' — '+details.join(', ')+'.');
 }
 return feedback.join(' ');
}
