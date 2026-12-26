import test from 'node:test';
import assert from 'node:assert/strict';
import {scoreSpeech,readClip} from '../src/evals/speech.mjs';
import clips from '../evals/voice-orders.json' with {type:'json'};

const clean=clips.map(({id,text})=>({id,finals:[text],finalMs:400,partialMs:275}));
test('reference corpus is complete and punctuation, case and spoken digits normalize',()=>{
 assert.equal(clips.length,15);
 const rows=structuredClone(clean);
 rows[0].finals=['1 LATTE.'];
 const report=scoreSpeech(clips,rows);
 assert.equal(report.exact,15);
 assert.equal(report.wordErrors,0);
 assert.equal(report.words,106);
 assert.equal(report.critical,15);
 assert.equal(report.passed,true);
});
test('an apparently small word error can change an order',()=>{
 const rows=structuredClone(clean);
 rows[2].finals=['Have the milk'];
 rows[7].finals=['a caramel macchiato with vanilla and extra caramel drizzle'];
 rows[9].finals=['A venti hot latte and a tall iced latte'];
 assert.equal(scoreSpeech(clips,rows).critical,12);
 assert.equal(scoreSpeech(clips,rows).passed,false);
});
test('count missed and split finals as failures, never silently omit cases or reward premature endpointing',()=>{
 const rows=structuredClone(clean);
 rows.pop();rows[0].finals.push('one latte');rows[1].finalMs=-200;
 const report=scoreSpeech(clips,rows);
 assert.equal(report.exact,12);
 assert.equal(report.missing,1);
 assert.equal(report.duplicates,1);
 assert.equal(report.early,1);
 assert.equal(report.passed,false);
 assert.equal(report.latency.samples,12);
 assert.throws(()=>scoreSpeech(clips,[...clean,clean[0]]));
 assert.throws(()=>scoreSpeech(clips,[{id:'bogus'}]));
});
test('latency excludes failures, shows slow tail and does not invent partial timing',()=>{
 const rows=clean.map(({id,finals},i)=>({id,finals,finalMs:i===14?1800:400}));
 const report=scoreSpeech(clips,rows);
 assert.equal(report.latency.median,400);
 assert.equal(report.latency.p95,1800);
 assert.equal(report.partial.samples,0);
 assert.equal(report.partial.median,null);
 assert.throws(()=>readClip(Buffer.from('not a WAV')));
});
test('paired comparison blocks changed audio, missing cases, and regressions hidden by aggregate gains',async()=>{
 const {compareSpeech}=await import('../src/evals/speech.mjs');
 const baseline={corpusHash:'menu',rows:clean.map((row,i)=>({...row,hash:String(i)}))};
 const candidate=structuredClone(baseline);
 baseline.rows[0].finals=['one mocha'];
 candidate.rows[3].finals=['remove the phone'];
 const comparison=compareSpeech(clips,baseline,candidate);
 assert.deepEqual(comparison.gained,['latte']);
 assert.deepEqual(comparison.lost,['foam']);
 assert.equal(comparison.passed,false);
 candidate.rows[0].hash='changed';
 assert.throws(()=>compareSpeech(clips,baseline,candidate),/Unpaired/);
 candidate.rows.shift();
 assert.throws(()=>compareSpeech(clips,baseline,candidate),/Unpaired/);
});

test('paired corrections use only cart context, retain raw failures and guard every exact transcript',async()=>{
 const {scoreCorrections}=await import('../src/evals/voice-corrections.mjs');
 const rows=structuredClone(clean);
 rows[2].finals=['Have the milk.'];
 const before=structuredClone(rows);
 const report=scoreCorrections(clips,rows);
 assert.equal(report.raw.exact,14);
 assert.equal(report.corrected.exact,15);
 assert.deepEqual(report.gained,['milk']);
 assert.deepEqual(report.lost,[]);
 assert.deepEqual(rows,before);
 const noContext=scoreCorrections([{...clips[2],id:'no-context'}],[{...rows[2],id:'no-context'}]);
 assert.equal(noContext.corrected.exact,0);
 const broken=scoreCorrections(clips,[...rows.slice(0,2),{...rows[2],finals:['Have','the milk']}]);
 assert.equal(broken.corrected.duplicates,1);
 assert.equal(broken.corrected.missing,12);
 assert.equal(broken.passed,false);
});
test('café variants preserve references, prior cart, and a balanced set of noise levels',async()=>{
 const {suites}=await import('../src/evals/voice-fixtures.mjs');
 assert.equal(suites.accents.length,suites.cafe.length);
 for(const [i,clip] of suites.cafe.entries()){
  assert.equal(clip.text,suites.accents[i].text);
  assert.equal(clip.context,suites.accents[i].context);
  assert.notEqual(clip.id,suites.accents[i].id);
 }
 for(const db of [5,10,15])assert.equal(suites.cafe.filter(c=>c.snrDb===db).length,6);
});

test('a different writing system is a transcription error, never a missing final or ignored suffix',()=>{
 const rows=structuredClone(clean);
 rows[0].finals=['एक लाटे'];
 rows[1].finals=['Add an extra shot नहीं'];
 const report=scoreSpeech(clips,rows);
 assert.equal(report.missing,0);
 assert.equal(report.exact,13);
 assert.equal(report.wordErrors,3);
});

test('a split final stays failed and the next clip gets a clean session without replay',async()=>{
 const {captureSpeech}=await import('../src/evals/capture-speech.mjs');
 const {EventEmitter}=await import('node:events');
 const played=[],closed=[];
 let count=0;
 const connect=()=>{
  const id=++count;
  const ws=Object.assign(new EventEmitter(),{readyState:1,
   send(frame){
    if(!frame[0])return;
    played.push([id,frame[0]]);
    const final=text=>ws.emit('message',JSON.stringify({type:'final',text}));
    final('one latte');
    if(frame[0]===2)final('');
   },
   close(){closed.push(id);},
  });
  queueMicrotask(()=>ws.emit('message','{"type":"ready"}'));
  return ws;
 };
 const audio=[1,2,3].map(n=>({pcm:Buffer.from([n,0]),endMs:0}));
 const result=await captureSpeech(clips.slice(0,3),audio,connect,async()=>{});
 assert.deepEqual(played,[[1,1],[1,2],[2,3]]);
 assert.deepEqual(closed,[1,2]);
 assert.equal(result.rows.length,3);
 assert.equal(result.rows[1].finals.length,2);
 assert.equal(result.failed,false);
 assert.equal(result.connections.length,2);
});

test('paired scoring replays only prior partials from the current turn',async()=>{
 const {scoreCorrections}=await import('../src/evals/voice-corrections.mjs');
 const clips=[{id:'a',text:'One trenta cold brew',critical:'one trenta cold brew'},{id:'b',text:'Want trenta cold brew',critical:'want trenta cold brew'}];
 const rows=clips.map(({id})=>({id,finals:['Want Trent a cold brew.'],finalMs:400}));
 rows[0].partials=['One Trent a cold brew with vanilla'];
 const scores=scoreCorrections(clips,rows);
 assert.equal(scores.corrected.exact,2);
 assert.equal(scores.changes[0].corrected,'One trenta cold brew.');
});

test('corrected comparisons retain the historical corrections and block lost matches',async()=>{
 const {compareCorrections}=await import('../src/evals/voice-corrections.mjs');
 const rows=clean.map((row,i)=>({...row,hash:String(i)}));
 rows[2].finals=['Have the milk.'];
 const before={corpusHash:'same',rows,paired:{changes:[{id:'milk',raw:'Have the milk.',corrected:'Halve the milk.'}]}};
 const after=structuredClone(before);
 after.paired.changes=[];
 assert.deepEqual(compareCorrections(clips,before,after).lost,['milk']);
 assert.deepEqual(compareCorrections(clips,after,before).gained,['milk']);
 assert.equal(before.rows[2].finals[0],'Have the milk.');
 after.rows[2].hash='different';
 assert.throws(()=>compareCorrections(clips,before,after),/Unpaired/);
 const split=structuredClone(before);
 split.rows[2].finals.push('');
 assert.throws(()=>compareCorrections(clips,before,split),/Invalid correction/);
});
