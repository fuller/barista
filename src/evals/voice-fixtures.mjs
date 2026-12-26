import {execFileSync} from 'node:child_process';
import {readFileSync,mkdirSync} from 'node:fs';
import original from '../../evals/voice-orders.json' with {type:'json'};
import accents from '../../evals/voice-accents.json' with {type:'json'};
import {mixCafe} from './cafe.mjs';
import {readClip} from './speech.mjs';

export const suites={original,accents,cafe:accents.map((clip,i)=>({...clip,id:clip.id+'-cafe',snrDb:[15,10,5][i%3],seed:901+i}))};
const dir='work/voice-eval';
const chatter=[
 ['Daniel','There is an open table over there by the window.'],
 ['Samantha','I was thinking about going for a walk this afternoon.'],
 ['Karen','We could meet here again next Friday morning.'],
];
const file=(suite,i)=>suite==='original'?dir+'/'+String(i+1).padStart(2,'0')+'.wav':dir+'/'+accents[i].id+'.wav';
const background=i=>dir+'/room-'+i+'.wav';
const read=path=>readClip(readFileSync(path));
function say(path,voice,rate,text){
 execFileSync('say',['-v',voice,'-r',String(rate),'-o',path,'--data-format=LEI16@16000',text]);
 read(path);
}
export function generateFixtures(suite){
 mkdirSync(dir,{recursive:true});
 for(const [i,c] of suites[suite].entries())say(file(suite,i),c.voice,c.rate,c.text);
 if(suite!=='original')chatter.forEach(([voice,text],i)=>say(background(i),voice,175,text));
}
export function loadFixtures(suite){
 const tracks=suite==='cafe'?chatter.map((_,i)=>read(background(i)).pcm):null;
 return suites[suite].map((clip,i)=>{
  const {pcm,endMs}=read(file(suite,i));
  return {pcm:tracks?mixCafe(pcm,tracks,clip):pcm,endMs};
 });
}
