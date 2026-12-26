import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {loadFixtures,suites} from '../src/evals/voice-fixtures.mjs';
import recorded from '../evals/cafe-replay.json' with {type:'json'};

const clips=new Map();
if(process.env.CAFE_REPLAY_AUDIO!=='0' && existsSync('work/voice-eval/01.wav') && existsSync('work/voice-eval/room-0.wav')){
  for(const suite of ['original','cafe']){
    for(const [i,{pcm}] of loadFixtures(suite).entries()){
      const {id}=suites[suite][i];
      if(!Object.hasOwn(recorded,id))continue;
      if(createHash('sha256').update(pcm).digest('hex')!==recorded[id].hash)throw Error('Mismatched recorded PCM for '+id);
      clips.set(id,pcm.toString('base64'));
    }
  }
}
if(process.env.CAFE_REPLAY_AUDIO==='1'&&!clips.size)throw Error('Missing original and accent WAVs in work/voice-eval');

export function replayTurns(edit){
  return ['latte','shot',edit,'foam','finish'].map(id=>({id,audio:clips.get(id)??'',final:recorded[id].final}));
}
