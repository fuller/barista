import {correctTranscript,speechLead} from '../application/transcript.mjs';
import {applyCommands,createOrder} from '../domain/order.mjs';
import {compareSpeech,scoreSpeech} from './speech.mjs';

const empty=createOrder();
const latte=applyCommands(empty,[{type:'add-menu',identity:'407:Hot',size:'Grande'}]);
const pair=applyCommands(latte,[{type:'add-menu',identity:'407:Iced',size:'Venti'}]);
const priorOrders=new Map([['shot',latte],['milk',latte],['foam',latte],['target',pair],['resize',latte]]);

export function priorOrder(clip){
 return clip.context==='latte'?latte:priorOrders.get(clip.id)??empty;
}

export function scoreCorrections(clips,rows){
 const raw=scoreSpeech(clips,rows);
 const orders=new Map(clips.map(clip=>[clip.id,priorOrder(clip)]));
 const changes=[],costs=[];
 const candidate=rows.map(row=>{
  if(row.finals?.length!==1)return row;
  const [text]=row.finals,order=orders.get(row.id);
  let lead='';
  for(const partial of row.partials??[])lead=speechLead(correctTranscript(partial.trim(),order,false,lead),lead);
  const start=performance.now();
  const result=correctTranscript(text.trim(),order,false,lead);
  const ms=performance.now()-start;
  costs.push(ms);
  if(result!==text.trim())changes.push({id:row.id,raw:text,corrected:result});
  return {...row,finals:[result],finalMs:Number.isFinite(row.finalMs)&&row.finalMs>=0?row.finalMs+ms:row.finalMs};
 });
 const corrected=scoreSpeech(clips,candidate);
 const gained=[],lost=[],regressed=[];
 for(const [i,before] of raw.cases.entries()){
  const after=corrected.cases[i];
  if(!before.exact&&after.exact)gained.push(before.id);
  if(before.exact&&!after.exact)lost.push(before.id);
  if((before.critical&&!after.critical)||after.wordErrors>before.wordErrors)regressed.push(before.id);
 }
 costs.sort((a,b)=>a-b);
 const processingMs={samples:costs.length,p50:costs[Math.ceil(costs.length*.5)-1]??null,p95:costs[Math.ceil(costs.length*.95)-1]??null};
 return {raw,corrected,changes,gained,lost,regressed,processingMs,passed:!regressed.length&&!lost.length&&corrected.passed};
}

function recordedCorrections(run){
 if(!Array.isArray(run.paired?.changes))throw Error('Missing recorded corrections');
 const changes=new Map(run.paired.changes.map(change=>[change.id,change]));
 if(changes.size!==run.paired.changes.length)throw Error('Invalid correction list');
 const rows=run.rows.map(row=>{
  const change=changes.get(row.id);
  if(!change)return row;
  if(row.finals.length!==1 || change.raw!==row.finals[0] || typeof change.corrected!=='string')throw Error('Invalid correction for '+row.id);
  changes.delete(row.id);
  return {...row,finals:[change.corrected]};
 });
 if(changes.size)throw Error('Invalid correction list');
 return {...run,rows};
}

export function compareCorrections(clips,before,after){
 return compareSpeech(clips,recordedCorrections(before),recordedCorrections(after));
}
