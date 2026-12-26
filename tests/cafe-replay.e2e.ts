import {expect,test} from 'e2e';
import {installStoreFixture} from './store-fixture';
import {replayTurns} from '../scripts/replay-cafe.mjs';

type Replay = {
  listen:(audio:string,final:string)=>void;
  emit:(type:string,text?:string)=>void;
  endReply:()=>void;
  replies:string[];
  framesToCartMs:number[];
  captures:number;
  overlaps:number;
  frames:number;
  track?:MediaStreamTrack;
};
declare global {interface Window {cafeReplay:Replay}}

for(const edit of ['gb-halve-cafe','in-halve-cafe','au-halve-cafe']){
  const turns=replayTurns(edit);
  const mode=turns[0].audio?'recorded PCM + saved finals':'saved finals only';
  test(`offline ${mode} · ${edit} · latte to checkout`,async({app,browser,screen})=>{
    await installStoreFixture(browser);
    await browser.route('https://cloudassets.starbucks.com/**',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'}));
    await browser.route('**/api/config',route=>route.fulfill({json:{localDecisions:true,liveAvailable:false,voiceStreaming:true,pricing:{available:false}}}));
    let remote=0;
    await browser.route('**/api/turn',route=>{remote++;return route.fulfill({status:400,json:{error:'Expected local decision'}});});
    await installReplay(browser);
    await app.open('/');
    const cart=screen.getByRole('complementary',{name:'Your order'});
    await screen.getByRole('button',{name:'Talk to barista'}).click();
    let fullMilk=0;
    for(const [index,turn] of turns.entries()){
      await expect.poll(()=>browser.evaluate(()=>window.cafeReplay.captures)).toBe(index+1);
      await browser.evaluate(({audio,final})=>{window.cafeReplay.listen(audio,final);return null;},turn);
      await expect.poll(()=>browser.evaluate(()=>window.cafeReplay.replies.length),{timeout:8000}).toBe(index+1);
      await expect(cart.getByRole('heading',{name:'Caffè Latte',exact:true})).toHaveCount(1);
      const cup=await browser.evaluate(()=>{
        const lines=document.querySelectorAll('aside [data-item-id]');
        const line=lines[0];
        const volume=(layer:string)=>Number(line.querySelector('[data-layer="'+layer+'"]')?.getAttribute('data-volume-ml'));
        const h=window.cafeReplay;
        h.emit('start');h.emit('partial','One latte');h.emit('final','One latte.');
        return {frames:h.frames,count:lines.length,price:line.querySelector('[data-item-price]')?.textContent,espresso:volume('espresso'),
          milk:volume('milk'),foam:volume('foam'),live:h.track?.readyState==='live',reply:h.replies.at(-1)};
      });
      if(turn.audio)expect(cup.frames).toBeGreaterThan(0);
      expect(cup.count).toBe(1);
      expect(cup.live).toBe(false);
      expect(cup.price).toBe(index===0?'$5.25':'$6.50');
      expect(cup.espresso).toBeCloseTo((index===0?2:3)*22.180147,3);
      if(index===1)fullMilk=cup.milk;
      if(index>=2)expect(cup.milk).toBeCloseTo(fullMilk/2,3);
      expect(cup.milk).toBeGreaterThan(0);
      if(index>=3)expect(cup.foam).toBe(0);
      else expect(cup.foam).toBeGreaterThan(0);
      if(index===4)expect(cup.reply).toContain('$6.50');
      if(index<4)await expect.poll(()=>browser.evaluate(()=>window.cafeReplay.framesToCartMs.length)).toBe(index+1);
      await browser.evaluate(()=>{window.cafeReplay.endReply();return null;});
    }
    await expect(screen.getByRole('button',{name:'Talk to barista'})).toBeVisible();
    await cart.getByRole('button',{name:'Review order'}).click();
    const review=screen.getByRole('dialog');
    await expect(review.getByText('$6.50',{exact:true})).toBeVisible();
    await review.getByRole('button',{name:'Simulate payment'}).click();
    await expect(cart.getByText('Simulated receipt only. No payment taken or café order placed.')).toBeVisible();
    const latency=await browser.evaluate(()=>window.cafeReplay.framesToCartMs);
    console.log(edit,'saved final to cart frame (ms)',latency);
    expect(Math.max(...latency)).toBeLessThan(500);
    expect(remote).toBe(0);
    expect(await browser.evaluate(()=>window.cafeReplay.overlaps)).toBe(0);
  });
}

async function installReplay(browser:import('@e2e-dev/web').Browser){
  await browser.addInitScript(()=>{
    const h:Replay=window.cafeReplay={captures:0,frames:0,overlaps:0,framesToCartMs:[],replies:[],listen(){},emit(){},endReply(){}};
    let speaking=false;
    let utterance:SpeechSynthesisUtterance|undefined;
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
      if(speaking)h.overlaps++;
      const ctx=new AudioContext();
      const dest=ctx.createMediaStreamDestination();
      await ctx.resume();
      const track=h.track=dest.stream.getAudioTracks()[0];
      const stop=track.stop.bind(track);
      track.stop=()=>{stop();void ctx.close();};
      h.listen=(audio,final)=>{
        const bytes=Uint8Array.from(atob(audio),c=>c.charCodeAt(0));
        const pcm=new Int16Array(bytes.buffer);
        const buffer=ctx.createBuffer(1,Math.max(1600,pcm.length),16000);
        const channel=buffer.getChannelData(0);
        pcm.forEach((sample,i)=>{channel[i]=sample/32768;});
        const source=ctx.createBufferSource();
        source.buffer=buffer;
        source.connect(dest);
        h.frames=0;
        source.start();
        source.onended=()=>{
          h.emit('start');
          const signature=()=>Array.from(document.querySelectorAll('aside [data-item-id] [data-volume-ml]'),
            layer=>layer.getAttribute('data-volume-ml')).join(',');
          const previous=signature();
          const start=performance.now();
          h.emit('final',final);
          function observe(){
            if(signature()!==previous){
              requestAnimationFrame(()=>h.framesToCartMs.push(performance.now()-start));
            }else if(performance.now()-start<1000)requestAnimationFrame(observe);
          }
          if(h.captures<=4)requestAnimationFrame(observe);
        };
      };
      h.captures++;
      return dest.stream;
    }});
    class Relay {
      readyState=1;
      bufferedAmount=0;
      onmessage?:(event:{data:string})=>void;
      constructor(){
        h.emit=(type,text)=>this.onmessage?.({data:JSON.stringify({type,text})});
        queueMicrotask(()=>h.emit('ready'));
      }
      send(frame:ArrayBuffer){
        if(speaking)h.overlaps++;
        if(frame.byteLength!==1600)throw Error('Malformed PCM frame');
        if(new Int16Array(frame).some(x=>Math.abs(x)>100))h.frames++;
      }
      close(){this.readyState=3;}
    }
    Object.defineProperty(window,'WebSocket',{value:Relay});
    Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class{constructor(public text:string){}}});
    Object.defineProperty(window,'speechSynthesis',{value:{
      speak(reply:SpeechSynthesisUtterance){
        if(h.track?.readyState==='live')h.overlaps++;
        speaking=true;
        h.replies.push(reply.text);
        utterance=reply;
      },
      cancel(){speaking=false;utterance=undefined;},
    }});
    h.endReply=()=>{speaking=false;utterance?.onend?.(new Event('end') as SpeechSynthesisEvent);};
  });
}
