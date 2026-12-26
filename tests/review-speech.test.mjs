import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,readdirSync,rmSync,statSync,symlinkSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const script=fileURLToPath(new URL('../scripts/review-speech.mjs',import.meta.url));
const latte={type:'add-menu',identity:'407:Hot',size:'Grande',instructions:['oatmilk']};
const sample=(...turns)=>({version:1,consent:true,turns});
const read=file=>JSON.parse(readFileSync(file,'utf8'));
const write=(file,data)=>writeFileSync(file,JSON.stringify(data));

function fixture(t){
  const cwd=mkdtempSync(join(tmpdir(),'speech-test-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const root=join(cwd,'work/speech'), inbox=join(root,'inbox'), review=join(root,'review');
  mkdirSync(inbox,{recursive:true});
  function run(action,success=true){
    const result=spawnSync(process.execPath,[script,action],{cwd,encoding:'utf8'});
    const output=result.stdout+result.stderr;
    assert.equal(result.status,success?0:1,output);
    assert.doesNotMatch(output,/latte|secret|croissant|@|\.json/i);
  }
  const reviews=()=>readdirSync(review).map(name=>join(review,name));
  const outputs=['dev','holdout'].map(split=>join(root,split+'.json'));
  const rows=()=>outputs.flatMap(read);
  return {inbox,root,review,run,reviews,outputs,rows};
}

test('prepare deduplicates, preserves edits and exports approved turns only',t=>{
  const {inbox,run,reviews,outputs,rows}=fixture(t);
  const turns=['grande oat latte','make that grande','another latte'];
  for(const name of ['a','b'])write(join(inbox,name+'.json'),sample(...turns));
  run('prepare');
  assert.equal(reviews().length,1);
  const [file]=reviews();
  assert.deepEqual(read(file),{status:'pending',turns:turns.map(text=>({text,expected:'pending'}))});
  const labels=[[latte],[{type:'update-menu',itemId:'menu-1',changes:{size:'Grande'}}],null];
  const record={status:'approved',turns:turns.map((text,i)=>({text,expected:labels[i]}))};
  write(file,record);
  write(join(inbox,'c.json'),sample('one hot mocha'));
  run('prepare');
  assert.deepEqual(read(file),record);
  run('build');
  assert.deepEqual(rows().map(row=>row.turns),[turns.map((text,i)=>[text,labels[i]])]);
  for(const path of [file,...outputs])assert.equal(statSync(path).mode&0o077,0);
  write(file,{...record,status:'discard'});
  run('build');
  assert.deepEqual(rows(),[]);
  assert.deepEqual(read(file),{status:'discard'});
  assert.deepEqual(readdirSync(inbox),['c.json']);
  write(join(inbox,'a.json'),sample(...turns));
  run('prepare');
  assert.deepEqual(readdirSync(inbox),['c.json']);
});

test('normalized openings stay together across incremental builds',t=>{
  const {inbox,run,reviews,outputs}=fixture(t);
  const openings=['tall','grande','venti'].flatMap(size=>['oat','almondmilk','soy','whole'].flatMap(milk=>
    ['latte','mocha','coffee','tea'].map(drink=>[size,milk,drink].join(' '))));
  openings.forEach((text,i)=>write(join(inbox,i+'.json'),sample(text)));
  function build(){
    run('prepare');
    for(const file of reviews()){
      const record=read(file);
      record.status='approved';
      record.turns.forEach(turn=>turn.expected=[latte]);
      write(file,record);
    }
    run('build');
    return outputs.map(path=>read(path).map(row=>row.turns[0][0]));
  }
  const before=build();
  assert.ok(before.every(group=>group.length));
  openings.forEach((text,i)=>write(join(inbox,'alt'+i+'.json'),sample(text,'another latte')));
  const after=build();
  for(const [index,group] of before.entries()){
    assert.equal(after[index].length,group.length*2);
    for(const opening of group)assert.equal(after[index].filter(text=>text===opening).length,2);
  }
});

test('invalid input, altered labels, unsafe instructions and withdrawn consent fail closed',t=>{
  const {run,inbox,reviews,outputs}=fixture(t);
  const source=join(inbox,'secret.json'), text='grande oat latte';
  for(const value of [{...sample(text),consent:false},{...sample(text),secret:true},sample('secret@example.com')]){
    write(source,value);
    run('prepare',false);
  }
  write(source,sample(text));
  run('prepare');
  const [file]=reviews();
  const approve=(expected,raw=text)=>write(file,{status:'approved',turns:[{text:raw,expected}]});
  approve([latte]);
  run('build');
  approve([latte],'another latte');
  run('build',false);
  assert.ok(outputs.every(path=>!existsSync(path)));
  for(const expected of ['pending',[],[{type:['clear']}],[{type:'remove',itemId:'menu-1'}],
    [{...latte,price:1}],[{...latte,instructions:['secret']}],[{...latte,instructions:['secret']},{type:'clear'}],
    [{type:'add-menu',identity:'1033:Single',instructions:['secret']}]]){
    approve(expected);
    run('build',false);
  }
  approve([{type:'add-menu',identity:'1033:Single',instructions:['warmed']}]);
  run('build');
  write(source,{...sample(text),consent:false});
  run('build',false);
  assert.ok(outputs.every(path=>!existsSync(path)));
});

test('deferrals must end dialogue and links cannot redirect review writes',t=>{
  const {run,inbox,review,reviews}=fixture(t);
  write(join(inbox,'a.json'),sample('latte','another latte'));
  symlinkSync(inbox,review);
  run('prepare',false);
  assert.equal(readdirSync(inbox).length,1);
  rmSync(review);
  run('prepare');
  const [file]=reviews();
  const record=read(file);
  record.status='approved';
  record.turns[0].expected=null;
  record.turns[1].expected=[latte];
  write(file,record);
  run('build',false);
});

test('real eval CLI scores only reviewed labels and never prints private utterances or identifiers',t=>{
  const {inbox,run,reviews,root}=fixture(t);
  const benchmark=fileURLToPath(new URL('../scripts/benchmark-speech.mjs',import.meta.url));
  const score=split=>spawnSync(process.execPath,[benchmark,split],{cwd:join(root,'../..'),encoding:'utf8'});
  write(join(inbox,'fixture.json'),sample('one latte','add an extra shot','halve the milk','remove the foam'));
  run('prepare');
  assert.notEqual(score('dev').status,0);
  const [file]=reviews();
  const data=read(file);
  data.status='approved';
  const expected=[
    [{type:'add-menu',identity:'407:Hot'}],
    ...[['extra shot'],['extra shot','light milk'],['extra shot','light milk','no foam']].map(instructions=>[
      {type:'update-menu',itemId:'menu-1',changes:{instructions}},
    ]),
  ];
  data.turns.forEach((turn,i)=>turn.expected=expected[i]);
  write(file,data);
  run('build');
  const split=read(join(root,'dev.json')).length?'dev':'holdout';
  const result=score(split);
  assert.equal(result.status,0,result.stderr);
  assert.doesNotMatch(result.stdout+result.stderr,/latte|milk|shot|foam|[0-9a-f]{64}/i);
  const report=JSON.parse(result.stdout);
  assert.equal(report.correct,4);
  assert.equal(report.whole,1);
  assert.equal(report.localPct,100);
  data.turns[0].expected=[{type:'add-menu',identity:'408:Hot'}];
  write(file,data);
  const failed=score(split);
  assert.notEqual(failed.status,0);
  assert.doesNotMatch(failed.stdout+failed.stderr,/latte|milk|shot|foam|[0-9a-f]{64}/i);
  data.status='discard';
  write(file,data);
  assert.notEqual(score(split).status,0);
  assert.equal(read(join(root,split+'.json')).length,0);
});

test('private inbox importer accepts only opt-in canonical content, never KV paths or metadata',async t=>{
  const {pullSamples}=await import('../scripts/pull-speech.mjs');
  const {root,inbox}=fixture(t);
  const key='speech:v1:12345678-1111-4111-8111-111111111111';
  const source=sample('one latte');
  const run=(name,value)=>pullSamples(root,async()=>[{name,metadata:{address:'private'}}],async keys=>{
    assert.deepEqual(keys,[key]);
    return {[key]:{value:JSON.stringify(value)}};
  });
  await assert.rejects(run('../unsafe',source));
  await assert.rejects(run(key,sample('my name is alice')));
  assert.equal(readdirSync(inbox).length,0);
  await run(key,source);
  await run(key,source);
  const [name]=readdirSync(inbox);
  assert.equal(readdirSync(inbox).length,1);
  assert.match(name,/^[0-9a-f]{64}\.json$/);
  assert.deepEqual(read(join(inbox,name)),source);
  assert.equal(statSync(join(inbox,name)).mode&0o777,0o600);
});
