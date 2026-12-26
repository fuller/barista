import {readdir, readFile} from 'node:fs/promises';
import {requestTurn} from '../src/application/turn-client.mjs';
import {createOrder,applyCommands} from '../src/domain/order.mjs';
import {validateMenuCases,gradeMenuResult} from '../src/evals/menu-runner.mjs';

const directory=new URL('../evals/',import.meta.url);
const deferred=Symbol('provider');
const samples=[],failures=[];
let total=0,local=0;
for(const file of (await readdir(directory)).filter(name=>/^menu-.*\.json$/.test(name)).sort()){
 const {cases}=validateMenuCases(JSON.parse(await readFile(new URL(file,directory),'utf8')));
 for(const c of cases){
  const before=c.seedCommands.length?applyCommands(createOrder(),c.seedCommands):createOrder();
  const input={order:before,text:c.text,turnId:c.id,activeItemId:c.activeItemId};
  const original=structuredClone(before);
  total++;
  for(let round=0;round<11;round++){
   const start=performance.now();
   let result;
   try{
    result=await requestTurn(input,{local:true,fetchImpl:()=>{throw deferred;}});
   }catch(error){
    if(error===deferred)break;
    throw error;
   }
   const after=applyCommands(before,result.commands);
   if(round){samples.push(performance.now()-start);continue;}
   local++;
   const grade=gradeMenuResult({before:original,after,result,expected:c.expected,inputMutated:JSON.stringify(before)!==JSON.stringify(original)});
   if(!grade.pass)failures.push({file,id:c.id,failures:grade.failures});
  }
 }
}
samples.sort((a,b)=>a-b);
const percentile=p=>samples[Math.ceil(p*samples.length)-1]??null;
console.log(JSON.stringify({total,local,deferred:total-local,failures,localCartMs:{samples:samples.length,p50:percentile(.5),p95:percentile(.95)}},null,2));
if(failures.length||!local)process.exitCode=1;
