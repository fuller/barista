import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));

function runMenu(cwd,args){
 return spawnSync(process.execPath,['scripts/evaluate-menu.mjs',...args],{
  cwd,encoding:'utf8',env:{OPENROUTER_API_KEY:'offline-fixture',DECISION_MODEL:'offline/fixture'},
 });
}

test('evaluation source fingerprint changes for batch and target runtime modules',async t=>{
 const project=await fs.mkdtemp(path.join(os.tmpdir(),'barista-menu-fingerprint-'));
 t.after(()=>fs.rm(project,{recursive:true,force:true}));
 const files=['src','scripts','package.json','package-lock.json','evals/menu-selection-dev.json'];
 await Promise.all(files.map(file=>fs.cp(path.join(root,file),path.join(project,file),{recursive:true})));

 function fingerprint(name){
  const result=runMenu(project,['--live','--max-requests','0','--limit','1','--output',`${name}.json`]);
  assert.equal(result.status,1,result.stderr);
  const {manifest,summary}=JSON.parse(result.stdout);
  assert.equal(summary.requests,0);
  assert.equal(manifest.sourceChangedDuringRun,false);
  return manifest.sourceSHA;
 }

 const original=fingerprint('original');
 assert.equal(fingerprint('repeat'),original);
 for(const file of ['src/adapters/menu-add-batch.mjs','src/domain/menu-target.mjs']){
  await t.test(file,async()=>{
   const module=path.join(project,file),bytes=await fs.readFile(module);
   try{
    await fs.appendFile(module,'\n');
    assert.notEqual(fingerprint(path.basename(file,'.mjs')),original);
   }finally{
    await fs.writeFile(module,bytes);
   }
  });
 }
});

test('CI validation checks all eight menu corpora without provider calls',()=>{
 const result=runMenu(root,['--validate-all']);
 assert.equal(result.status,0,result.stderr);
 const report=JSON.parse(result.stdout);
 assert.equal(report.inferenceCalls,0);
 assert.equal(report.validatedCases,97);
 assert.deepEqual(Object.fromEntries(report.corpora.map(({file,validatedCases})=>[file,validatedCases])),{
  'menu-selection-dev.json':27,
  'menu-selection-holdout.json':12,
  'menu-single-copy-regression.json':12,
  'menu-cart-context-regression.json':10,
  'menu-singleton-modifier-regression.json':4,
  'menu-coffee-language-regression.json':11,
  'menu-local-customization-regression.json':12,
  'menu-four-drink-packet-regression.json':9,
 });
});
