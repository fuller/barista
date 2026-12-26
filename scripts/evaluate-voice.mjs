import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {captureSpeech} from '../src/evals/capture-speech.mjs';
import WebSocket from 'ws';
import {generateFixtures,loadFixtures,suites} from '../src/evals/voice-fixtures.mjs';
import {compareCorrections,scoreCorrections} from '../src/evals/voice-corrections.mjs';
import {scoreSpeech,compareSpeech} from '../src/evals/speech.mjs';
import {voicePrompts} from '../src/catalog/voice-prompts.mjs';
import {voiceUrl} from '../src/server/voice-relay.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');
const dir='work/voice-eval';
const args=process.argv.slice(2);
const suite=args[0]==='--suite'?args.splice(0,2)[1]:'original';
if(!Object.hasOwn(suites,suite))throw Error('Choose original, accents or cafe');
const clips=suites[suite];
if(args.length===2&&args[0]==='--rescore'){
 const run=JSON.parse(readFileSync(args[1],'utf8'));
 if(run.corpusHash!==hash(JSON.stringify(clips)))throw Error('Corpus changed');
 const report=scoreCorrections(clips,run.rows);
 console.log(JSON.stringify(report,null,2));
 process.exit(!run.failed&&report.passed?0:1);
}
if(args.length===3&&['--compare','--compare-corrected'].includes(args[0])){
 const runs=args.slice(1).map(file=>JSON.parse(readFileSync(file,'utf8')));
 if(runs[0].corpusHash!==hash(JSON.stringify(clips)))throw Error('Corpus changed');
 const compare=args[0]==='--compare'?compareSpeech:compareCorrections;
 const comparison=compare(clips,...runs);
 console.log(comparison);
 process.exit(comparison.passed?0:1);
}
if(args.length>1||!['--generate','--live',undefined].includes(args[0]))throw Error('Use --generate or --live');
const clean=scoreSpeech(clips,clips.map(c=>({id:c.id,finals:[c.text],finalMs:0})));
if(!clean.passed)throw Error('Invalid corpus');
if(!args.length){
 console.log('Validated '+clips.length+' speech cases. No audio sent.');
}else if(args[0]==='--generate'){
 generateFixtures(suite);
 console.log('Generated '+clips.length+' synthetic speech fixtures locally.');
}else{
 const audio=loadFixtures(suite);
 const bytes=audio.reduce((n,c)=>n+c.pcm.length+64000,0);
 if(bytes>32000*90)throw Error('90 second audio limit exceeded');
 const url='http://127.0.0.1:4173';
 const config=await fetch(url+'/api/config',{redirect:'error',signal:AbortSignal.timeout(5000)}).then(r=>r.json());
 if(!config.voiceStreaming)throw Error('Start the local server with VOICE_STREAMING=true');
 const connect=()=>new WebSocket(url.replace('http:','ws:')+'/api/voice',{origin:url,handshakeTimeout:10000});
 const {rows,connections,readyMs,failed}=await captureSpeech(clips,audio,connect);
 const paired=scoreCorrections(clips,rows);
 const {cases,...metrics}=paired.raw;
 const result={suite,connections,paired,language:'en',mode:'synthetic-streaming',model:new URL(voiceUrl).searchParams.get('model'),vocabularyHash:hash(JSON.stringify(voicePrompts)),corpusHash:hash(JSON.stringify(clips)),readyMs,failed,metrics,cases,rows};
 const path=dir+'/report-'+suite+'-'+Date.now()+'.json';
 writeFileSync(path,JSON.stringify(result,null,2),{flag:'wx'});
 console.log({path,readyMs,failed,raw:metrics.exact,corrected:paired.corrected.exact,rawWER:metrics.wer,correctedWER:paired.corrected.wer,gained:paired.gained,regressed:paired.regressed,latency:metrics.latency,processingMs:paired.processingMs});
 if(failed||!paired.passed)process.exitCode=1;
}
