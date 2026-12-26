const digits=['zero','one','two','three','four','five','six','seven','eight','nine'];
function words(s){
 return (s.toLowerCase().replace(/['’]/g,'').match(/\p{L}[\p{L}\p{M}]*|\p{N}+/gu)??[]).map(t=>digits[t]??t);
}
function distance(ref,hyp){
 let row=Array.from({length:hyp.length+1},(_,i)=>i);
 for(const a of ref){
  const next=[row[0]+1];
  for(const [j,b] of hyp.entries())next.push(Math.min(next[j]+1,row[j+1]+1,row[j]+Number(a!==b)));
  row=next;
 }
 return row.at(-1);
}
function stats(values){
 const sorted=values.filter(Number.isFinite).sort((a,b)=>a-b),n=sorted.length;
 return {samples:n,median:n?(sorted[(n-1)>>1]+sorted[n>>1])/2:null,p95:n?sorted[Math.ceil(.95*n)-1]:null};
}
export function scoreSpeech(clips,rows){
 const ids=new Set(clips.map(c=>c.id));
 if(!clips.length||ids.size!==clips.length)throw Error('Invalid corpus');
 const byId=new Map();
 for(const row of rows){
  if(!ids.has(row.id)||byId.has(row.id))throw Error('Unknown or repeated clip');
  byId.set(row.id,row);
 }
 const cases=clips.map(({id,cohort,text,critical})=>{
  const {finals=[],finalMs,partialMs}=byId.get(id)??{};
  const ref=words(text),hyp=words(finals.join(' '));
  const wordErrors=distance(ref,hyp);
  const status=finals.length>1?'duplicate':!hyp.length?'missing':!Number.isFinite(finalMs)?'untimed':finalMs<0?'early':'final';
  const ok=status==='final';
  const phrase=words(critical).join(' ');
  if(!phrase||!(' '+ref.join(' ')+' ').includes(' '+phrase+' '))throw Error('Bad reference '+id);
  return {id,cohort,status,wordErrors,words:ref.length,exact:ok&&wordErrors===0,
   critical:ok&&(' '+hyp.join(' ')+' ').includes(' '+phrase+' '),finalMs:ok?finalMs:null,partialMs:partialMs??null};
 });
 const count=f=>cases.filter(f).length;
 const sum=key=>cases.reduce((n,c)=>n+c[key],0);
 return {total:cases.length,exact:count(c=>c.exact),critical:count(c=>c.critical),missing:count(c=>c.status==='missing'),
  duplicates:count(c=>c.status==='duplicate'),early:count(c=>c.status==='early'),wordErrors:sum('wordErrors'),words:sum('words'),
  wer:sum('wordErrors')/sum('words'),latency:stats(cases.map(c=>c.finalMs)),partial:stats(cases.map(c=>c.partialMs)),
  passed:cases.every(c=>c.exact),cases};
}

export function readClip(wav){
 if(wav.toString('ascii',0,4)!=='RIFF'||wav.toString('ascii',8,12)!=='WAVE')throw Error('Expected WAV');
 let pcm,valid=false;
 for(let p=12;p+8<=wav.length;){
  const n=wav.readUInt32LE(p+4),tag=wav.toString('ascii',p,p+4);
  p+=8;
  if(p+n>wav.length)throw Error('Truncated WAV');
  if(tag==='fmt '&&n>=16)valid=wav.readUInt16LE(p)===1&&wav.readUInt16LE(p+2)===1&&wav.readUInt32LE(p+4)===16000&&wav.readUInt16LE(p+14)===16;
  if(tag==='data')pcm=wav.subarray(p,p+n);
  p+=n+(n%2);
 }
 if(!valid||!pcm?.length||pcm.length%2||pcm.length>320000)throw Error('Expected up to 10s of mono PCM16 at 16 kHz');
 let end=pcm.length;
 while(end&&Math.abs(pcm.readInt16LE(end-2))<33)end-=2;
 if(!end)throw Error('No reference speech');
 return {pcm,endMs:end/32};
}

export function compareSpeech(clips,before,after){
 const comparable=run=>!run.failed&&run.rows.length===clips.length&&
  run.rows.every((row,i)=>row.id===clips[i].id&&row.hash);
 if(!comparable(before)||!comparable(after)||before.corpusHash!==after.corpusHash||
    before.rows.some((row,i)=>row.hash!==after.rows[i].hash))throw Error('Unpaired speech runs');
 const a=scoreSpeech(clips,before.rows),b=scoreSpeech(clips,after.rows);
 const lost=[],gained=[],pairs=[];
 for(const [i,x] of a.cases.entries()){
  const y=b.cases[i];
  if(x.exact&&!y.exact)lost.push(x.id);
  if(!x.exact&&y.exact)gained.push(x.id);
  if(x.exact&&y.exact)pairs.push(y.finalMs-x.finalMs);
 }
 return {lost,gained,werDelta:b.wer-a.wer,matchedLatencyDelta:stats(pairs),
  passed:!lost.length&&b.wordErrors<=a.wordErrors&&b.latency.samples===b.total};
}
