import {createHash} from 'node:crypto';
import {chmodSync,lstatSync,mkdirSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import menu from '../src/catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {resolveDrinkModifierChange} from '../src/domain/drink-ingredients.mjs';
import {quoteDemoOrder} from '../src/domain/demo-pricing.mjs';
import {warmed} from '../src/domain/food-preparation.mjs';
import {unverifiedMenuInstructions} from '../src/domain/menu-order-instructions.mjs';
import {applyCommands,createOrder} from '../src/domain/order.mjs';
import {validSample} from '../src/domain/speech-sample.mjs';

const root='work/speech';
const inbox=join(root,'inbox');
const review=join(root,'review');
const outputs=[join(root,'dev.json'),join(root,'holdout.json')];
const products=new Map(menu.products.map(product=>[product.identity,product]));
const hash=value=>createHash('sha256').update(value).digest('hex');
const record=value=>value && typeof value==='object' && !Array.isArray(value);

function requireValid(valid){
  if(!valid)throw new Error('Invalid speech review');
}

function directory(path){
  if(!lstatSync(path,{throwIfNoEntry:false}))mkdirSync(path,{mode:0o700});
  requireValid(lstatSync(path).isDirectory());
  if(path!=='work')chmodSync(path,0o700);
}

function read(path){
  const stat=lstatSync(path);
  requireValid(stat.isFile() && stat.nlink===1 && stat.size<=1024*1024);
  chmodSync(path,0o600);
  return JSON.parse(readFileSync(path,'utf8'));
}

function save(path,value){
  writeFileSync(path,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
}

function samples(){
  const unique=new Map();
  for(const name of readdirSync(inbox).sort()){
    if(!name.endsWith('.json'))continue;
    const path=join(inbox,name);
    const sample=read(path);
    requireValid(validSample(sample));
    const id=hash(JSON.stringify(sample.turns));
    if(!unique.has(id))unique.set(id,{texts:sample.turns,paths:[]});
    unique.get(id).paths.push(path);
  }
  return [...unique.keys()].sort().map(id=>[id,unique.get(id)]);
}

function validateCart(order){
  requireValid(quoteDemoOrder(order).unpricedItemCount===0);
  for(const item of order.menuItems??[]){
    const product=products.get(item.identity);
    const notes=unverifiedMenuInstructions(item,product);
    if(!notes.length)continue;
    if(product.productType==='Food'){
      requireValid(notes.length===1 && warmed(item));
    }else{
      requireValid(product.productType==='Beverage');
      const result=resolveDrinkModifierChange(undefined,{...item,instructions:notes,instructionOrigins:undefined});
      requireValid(['applied','already-satisfied'].includes(result.status));
    }
  }
}

function replay(order,commands){
  requireValid(Array.isArray(commands) && commands.length>0 && commands.length<=100);
  let result;
  for(const [index,command] of commands.entries()){
    requireValid(['add-menu','update-menu','remove','duplicate','confirm','undo','clear'].includes(command.type));
    if(Object.hasOwn(command,'changes'))requireValid(record(command.changes));
    result=applyCommands(order,commands.slice(0,index+1));
    validateCart(result);
  }
  return result;
}

function approvedTurns(label,texts){
  requireValid(record(label) && Object.keys(label).length===2 && label.status==='approved');
  requireValid(Array.isArray(label.turns) && label.turns.length===texts.length);
  let order=createOrder();
  return label.turns.map((turn,index)=>{
    requireValid(record(turn) && Object.keys(turn).length===2 && turn.text===texts[index]);
    if(turn.expected===null)requireValid(index===texts.length-1);
    else order=replay(order,turn.expected);
    return [turn.text,turn.expected];
  });
}

export function reviewSamples(action){
  requireValid(action==='prepare' || action==='build');
  directory('work');
  directory(root);
  for(const path of [...outputs,join(root,'dev-failures.json')])rmSync(path,{force:true});
  directory(inbox);
  directory(review);
  const splits=[[],[]];
  const queue=samples();
  let received=0;
  for(const [id,{texts,paths}] of queue){
    const file=join(review,id+'.json');
    const label=lstatSync(file,{throwIfNoEntry:false})?read(file):undefined;
    if(label?.status==='discard'){
      writeFileSync(file,'{"status":"discard"}\n',{mode:0o600});
      for(const path of paths)rmSync(path);
      continue;
    }
    received++;
    if(action==='prepare'){
      if(!label)save(file,{status:'pending',turns:texts.map(text=>({text,expected:'pending'}))});
      continue;
    }
    if(label.status==='pending')continue;
    const turns=approvedTurns(label,texts);
    const split=parseInt(hash(texts[0].replace(/[^a-z0-9]/g,'')).slice(0,8),16)%5===0?1:0;
    splits[split].push({id,turns});
  }
  if(action==='build'){
    try{
      outputs.forEach((path,index)=>save(path,splits[index]));
    }catch(error){
      for(const path of outputs)rmSync(path,{force:true});
      throw error;
    }
  }
  return {received,dev:splits[0],holdout:splits[1]};
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url))try{
  const {received,dev,holdout}=reviewSamples(process.argv[2]);
  console.log(JSON.stringify({received,...(process.argv[2]==='build'?{dev:dev.length,holdout:holdout.length}:{})}));
}catch{
  console.error('Speech review failed. Check private samples, labels and permissions.');
  process.exitCode=1;
}
