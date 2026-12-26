import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstat,writeFile,unlink} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {validSample} from '../src/domain/speech-sample.mjs';
import {reviewSamples} from './review-speech.mjs';

const exec=promisify(execFile);
const root='work/speech';
const prefix='speech:v1:';

export async function pullSamples(directory,list,get){
  const inbox=join(directory,'inbox');
  if(!(await lstat(inbox)).isDirectory())throw Error();
  const records=await list();
  if(!Array.isArray(records))throw Error();
  for(let i=0;i<records.length;i+=100){
    const keys=records.slice(i,i+100).map(row=>row.name);
    if(keys.some(key=>typeof key!=='string'||!/^speech:v1:[a-f0-9-]{36}$/.test(key)))throw Error();
    const batch=await get(keys);
    for(const key of keys){
      const row=batch[key];
      if(row===null||row?.value===null)continue;
      const sample=JSON.parse(row.value);
      if(!validSample(sample))throw Error();
      const id=createHash('sha256').update(JSON.stringify(sample.turns)).digest('hex');
      try{
        await writeFile(join(inbox,id+'.json'),JSON.stringify(sample),{flag:'wx',mode:0o600});
      }catch(error){
        if(error.code!=='EEXIST')throw error;
      }
    }
  }
}

async function pull(mode){
  if(!['--remote','--local'].includes(mode)||process.argv.length!==3)throw Error();
  reviewSamples('prepare');
  const wrangler=fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js',import.meta.url));
  async function kv(...args){
    const {stdout}=await exec(process.execPath,[wrangler,'kv',...args,'--binding','SPEECH_SAMPLES',mode],
      {maxBuffer:16*1024*1024,env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
    return JSON.parse(stdout);
  }
  await pullSamples(root,()=>kv('key','list','--prefix',prefix),async keys=>{
    const file=join(root,crypto.randomUUID()+'.keys');
    await writeFile(file,JSON.stringify(keys),{flag:'wx',mode:0o600});
    try{return await kv('bulk','get',file);}
    finally{await unlink(file);}
  });
  const {received}=reviewSamples('prepare');
  console.log('Unique examples in private inbox',received);
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  pull(process.argv[2]).catch(()=>{
    console.error('Import failed. Check --local or --remote, the private KV binding and Wrangler access.');
    process.exitCode=1;
  });
}
