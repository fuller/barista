import {resolveDrinkModifierChange} from '../domain/drink-ingredients.mjs';

function describe({label,quantity,unit,amount}){
 if(quantity===0)return 'no '+label;
 if(unit&&quantity!=null)return quantity+' '+unit+(quantity===1?'':'s')+' of '+label;
 return amount&&amount!=='regular'?amount+' '+label:label;
}

export function activeModifierLabels(item){
 return resolveDrinkModifierChange(undefined,item).changes.map(describe);
}

export function modifierFeedback(before,after,commands){
 const feedback=[];
 for(const item of after.menuItems??[]){
  const previous=before.menuItems?.find(line=>line.id===item.id);
  if(previous){
   if(!commands.some(command=>command.type==='update-menu'&&command.itemId===item.id&&command.changes.instructions))continue;
  }else if(!commands.some(command=>command.type==='add-menu'&&command.identity===item.identity))continue;
  const outcome=resolveDrinkModifierChange(previous,item);
  if(outcome.status==='none')continue;
  const changedBase=!previous||previous.size!==item.size||previous.quantity!==item.quantity||previous.identity!==item.identity;
  if(changedBase&&!outcome.changes.length&&!item.instructions.slice(previous?.instructions.length??0).some(text=>/\b(with|without|no|extra|light|half|pumps?|shots?|scoops?)\b/i.test(text)))continue;
  const details=outcome.changes.map(describe);
  if(outcome.status==='unresolved')details.push('I couldn’t apply every request. Please check the item');
  if(outcome.status==='already-satisfied')details.push('already made that way');
  feedback.push(item.name+' — '+details.join(', ')+'.');
 }
 return feedback.join(' ');
}
