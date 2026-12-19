import {clarification} from '../adapters/clarification.mjs';
import {eligibleMenuTargetIds,isUnspecifiedMenuCustomization,MENU_TARGET_QUESTION,readMenuTargetReply,REPEAT_MENU_CHANGE} from '../domain/menu-target.mjs';

const stale=()=>Object.assign(new Error('The order changed. Please repeat your request.'),{status:409});

export async function interpretInput(input,adapter,context={}, {replayLegacySlots=true}={}){
 const {order,text}=input;
 let {pending}=input;
 if(pending&&/^cancel[.!?]?$/i.test(text.trim()))return {...clarification('Cancelled. What would you like next?',{mode:'retry',stage:'conversation',reason:'field_unrepresented'}),pending:null,source:'application'};
 if(pending&&pending.revision!==order.revision)throw stale();
 if(pending?.kind==='menu-target'){
  const eligibleIds=eligibleMenuTargetIds(order);
  if(eligibleIds.length<2||eligibleIds.length!==pending.targetIds.length||eligibleIds.some((id,index)=>id!==pending.targetIds[index]))throw stale();
  const {targetId,question}=readMenuTargetReply(text,order,eligibleIds)??{};
  if(question){
   return {...clarification(question,{mode:'slot',policy:'slots-v1',stage:'conversation',reason:'ambiguous_target',field:'target'}),pending:{...pending,question},source:'application'};
  }
  if(targetId){
   const result=await adapter.interpretTurn({...input,text:pending.originalText,activeItemId:undefined,pending:null,targetClarificationId:targetId},context);
   const [command]=result.commands;
   if(result.commands.length!==1||command.type!=='update-menu'||command.itemId!==targetId||result.clarification){
    return {...result,...clarification(REPEAT_MENU_CHANGE,{mode:'retry',stage:result.diagnostics?.stage??'conversation',reason:result.diagnostics?.reason??'field_unrepresented',field:result.diagnostics?.field}),pending:null};
   }
   return {...result,pending:null};
  }
  pending=null;
 }else if(pending&&pending.targetIds.some(id=>![...order.items,...(order.menuItems??[])].some(i=>i.id===id))){
  throw stale();
 }
 const isNew=/^(add |remove |delete |undo\b|clear\b|start over\b|confirm\b)/i.test(text.trim());
 let effectiveText=text;let clarificationContext;
 if(replayLegacySlots&&pending&&!isNew){
  const original=pending.originalText;
  const replacesPumpAmount=/half (?:(?:the )?flavou?r|sweet|(?:the )?pumps?)|less sweet|sweeter/i.test(original)&&/\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)\s+(?:syrup )?pumps?\b/i.test(text);
  if(replacesPumpAmount){
   clarificationContext={supersededField:'pumps',originalText:original,question:pending.question,answers:[...pending.answers,text]};
   effectiveText=`${original} ${pending.answers.join(' ')} Correction to the syrup pump request: ${text}. This answer replaces the earlier syrup amount; preserve the original drink and target.`;
  }else effectiveText=`${original} ${pending.answers.join(' ')} ${text}`;
 }
 const interpretation=await adapter.interpretTurn({...input,pending,text:effectiveText,clarificationContext},context);
 const {diagnostics}=interpretation;
 const genericRetry=interpretation.clarification&&interpretation.commands.length===0&&
  !interpretation.pending&&diagnostics?.stage==='decision'&&diagnostics.reason==='decision_low_confidence'&&!diagnostics.field;
 if(!pending&&!input.activeItemId&&genericRetry&&isUnspecifiedMenuCustomization(text)){
  const targetIds=eligibleMenuTargetIds(order);
  if(targetIds.length>=2){
   const question=MENU_TARGET_QUESTION;
   return {...interpretation,...clarification(question,{mode:'slot',policy:'slots-v1',stage:'conversation',reason:'ambiguous_target',field:'target'}),pending:{kind:'menu-target',originalText:text,question,revision:order.revision,answers:[],targetIds},source:'application'};
  }
 }
 const nextPending=interpretation.pending??(replayLegacySlots&&interpretation.clarification&&interpretation.clarificationMode!=='retry'?{originalText:pending&&!isNew?pending.originalText:text,question:interpretation.clarification,revision:order.revision,answers:pending&&!isNew?[...pending.answers,text]:[],targetIds:pending&&!isNew?pending.targetIds:[...order.items,...(order.menuItems??[])].map(i=>i.id)}:null);
 return {...interpretation,pending:nextPending};
}
