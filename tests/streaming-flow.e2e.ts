import {expect,test} from 'e2e';
import type {Browser} from '@e2e-dev/web';
import {installStoreFixture} from './store-fixture';

type StreamHarness = {
  frames:number; malformed:number; audible:boolean; captures:number; sockets:number; closed:number; nativeStarts:number;
  replays:number; replies:string[]; overlaps:number; tracks:MediaStreamTrack[];
  emit(type:string,text?:string):void; disconnect():void; complete():void;
  releaseWorklet?():void; quota(retryAfterMs?:number):void; nativeFinal(text:string):void;
};
declare global {interface Window {streamFixture:StreamHarness}}

async function install(browser:Browser,localDecisions=false){
  await installStoreFixture(browser);
  await browser.route('https://cloudassets.starbucks.com/**',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'}));
  await browser.route('**/api/config',r=>r.fulfill({json:{localDecisions,voiceStreaming:true,liveAvailable:true,pricing:{available:false}}}));
  await browser.addInitScript(()=>{
    const h:StreamHarness=window.streamFixture={frames:0,malformed:0,audible:false,captures:0,sockets:0,closed:0,nativeStarts:0,
      replays:0,replies:[],overlaps:0,tracks:[],emit(){},disconnect(){},complete(){},quota(){},nativeFinal(){}};
    let speaking=false;
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
      if(speaking)h.overlaps++;
      const audio=new AudioContext();
      const tone=audio.createOscillator();
      const dest=audio.createMediaStreamDestination();
      tone.connect(dest);tone.start();await audio.resume();
      const track=dest.stream.getAudioTracks()[0],stop=track.stop.bind(track);
      track.stop=()=>{stop();tone.stop();void audio.close();};
      h.captures++;h.tracks.push(track);
      return dest.stream;
    }});
    class Socket {
      readyState=1;bufferedAmount=0;onmessage?: (event:{data:string})=>void;onerror?:()=>void;
      constructor(url:URL){
        if(new URL(url).pathname!=='/api/voice')throw Error('Unexpected voice endpoint');
        h.sockets++;
        h.emit=(type,text)=>this.onmessage?.({data:JSON.stringify({type,text})});
        h.disconnect=()=>this.onerror?.();
        h.quota=retryAfterMs=>this.onmessage?.({data:JSON.stringify({type:'error',reason:'rate-limit',retryAfterMs})});
        queueMicrotask(()=>h.emit('ready'));
      }
      send(frame:unknown){
        if(frame==='finish')return;
        if(speaking)h.overlaps++;
        if(!(frame instanceof ArrayBuffer)||frame.byteLength!==1600){h.malformed++;return;}
        h.frames++;
        if(new Int16Array(frame).some(x=>Math.abs(x)>100))h.audible=true;
      }
      close(){this.readyState=3;h.closed++;}
    }
    Object.defineProperty(window,'WebSocket',{configurable:true,value:Socket});
    Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:class{
      onresult?:(event:unknown)=>void;
      onaudiostart?:()=>void;
      start(input?:MediaStreamTrack){
        if(input?.readyState==='live'&&input.kind==='audio')h.replays++;
        if(speaking||h.tracks.filter(track=>track.readyState==='live').length!==(input?1:0))h.overlaps++;
        this.onaudiostart?.();
        h.nativeStarts++;
        h.nativeFinal=transcript=>this.onresult?.({results:[{isFinal:true,0:{transcript}}]});
      }
      abort(){}
    }});
    Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(public text:string){}}});
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
      speak(u:{text:string;onend:()=>void}){
        if(h.tracks.some(track=>track.readyState==='live'))h.overlaps++;
        h.replies.push(u.text);speaking=true;h.complete=()=>{speaking=false;u.onend();};
      },
      cancel(){speaking=false;},
    }});
  });
}

for(const [heard,edit,local] of [
  ['Halve the milk.','Halve the milk.',true],
  ['Have the milk.','Halve the milk.'],
  ['Please half the milk in my latte.','Please halve the milk in my latte.'],
  ['Actually, hard the milk for me.','Actually, halve the milk for me.'],
] as const)test(`streamed latte edit “${heard}” halves the milk and reaches checkout after five quiet seconds`,async({browser,app,screen})=>{
  await install(browser,local);
  const phrases=['one hot latte','add an extra shot',edit,'no foam'];
  const received:string[]=[];
  await browser.route('**/api/turn',route=>{
    const input=JSON.parse(route.request.postData!);
    expect(input.text).toBe(phrases[received.length]);
    received.push(input.text);
    const item=input.order.menuItems?.[0];
    const commands=item?[{type:'update-menu',itemId:item.id,changes:{instructions:[...item.instructions,input.text]}}]:
      [{type:'add-menu',identity:'407:Hot',size:'Grande'}];
    return route.fulfill({json:{turnId:input.turnId,baseRevision:input.baseRevision,commands,pending:null,clarification:null}});
  });
  await app.open('/');
  const cart=screen.getByRole('complementary',{name:'Your order'});
  await screen.getByRole('button',{name:'Talk to barista'}).click();
  let baselineMilk=0,previousFrames=0;
  for(const [index,phrase] of phrases.entries()){
    await expect.poll(()=>browser.evaluate(()=>window.streamFixture.frames)).toBeGreaterThan(previousFrames);
    await expect.poll(()=>browser.evaluate(()=>window.streamFixture.audible)).toBe(true);
    await browser.evaluate(phrase=>{
      const h=window.streamFixture;
      h.emit('start');h.emit('partial',phrase.split(' ')[0]);h.emit('final',phrase);
      return null;
    },index===2?heard:phrase);
    await expect.poll(()=>browser.evaluate(()=>window.streamFixture.replies.length)).toBe(index+1);
    await expect(cart.getByRole('heading',{name:'Caffè Latte',exact:true})).toHaveCount(1);
    const cup=await browser.evaluate(()=>{
      const line=document.querySelector('aside [data-item-id]')!;
      const volume=(layer:string)=>Number(line.querySelector('[data-layer="'+layer+'"]')?.getAttribute('data-volume-ml'));
      return {price:line.querySelector('[data-item-price]')?.textContent,espresso:volume('espresso'),milk:volume('milk'),foam:volume('foam')};
    });
    expect(cup.price).toBe(index===0?'$5.25':'$6.50');
    expect(cup.espresso).toBeCloseTo((index===0?2:3)*22.180147,3);
    if(index===1)baselineMilk=cup.milk;
    if(index>=2)expect(cup.milk).toBeCloseTo(baselineMilk/2,3);
    expect(cup.milk).toBeGreaterThan(0);
    if(index===3)expect(cup.foam).toBe(0);
    else expect(cup.foam).toBeGreaterThan(0);
    const paused=await browser.evaluate(()=>{
      const h=window.streamFixture;
      h.emit('partial','barista echo');h.emit('final','barista echo');
      return {frames:h.frames,active:h.tracks.some(t=>t.readyState==='live'),malformed:h.malformed,audible:h.audible};
    });
    previousFrames=paused.frames;
    expect(paused.active).toBe(false);expect(paused.malformed).toBe(0);expect(paused.audible).toBe(true);
    await browser.evaluate(()=>{window.streamFixture.complete();return null;});
  }
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.replies.length),{timeout:12000}).toBe(5);
  expect(await browser.evaluate(()=>window.streamFixture.replies.at(-1))).toContain('$6.50');
  await browser.evaluate(()=>{window.streamFixture.complete();return null;});
  await expect(screen.getByRole('button',{name:'Talk to barista'})).toBeVisible();
  await cart.getByRole('button',{name:'Review order'}).click();
  const review=screen.getByRole('dialog');
  await expect(review.getByText('$6.50',{exact:true})).toBeVisible();
  await review.getByRole('button',{name:'Simulate payment'}).click();
  await expect(cart.getByText('Simulated receipt only. No payment taken or café order placed.')).toBeVisible();
  expect(received).toEqual(local?[]:phrases);
  expect(await browser.evaluate(()=>{const h=window.streamFixture;return [h.sockets,h.closed,h.overlaps,h.nativeStarts];})).toEqual([1,1,0,0]);
});

test('quota hands the existing conversation to native speech without another tap',async({app,browser,screen})=>{
  await install(browser,true);
  await app.open('/');
  await screen.getByRole('button',{name:'Talk to barista'}).click();
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.frames)).toBeGreaterThan(0);
  await browser.evaluate(()=>{
    const h=window.streamFixture;
    h.emit('start');h.emit('partial','one mocha');h.quota();h.emit('final','one mocha');
    return null;
  });
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.nativeStarts),{timeout:2500}).toBe(1);
  await expect(screen.getByRole('button',{name:'End conversation'})).toBeVisible();
  await expect(screen.getByText('Listening with browser speech.')).toBeVisible();
  expect(await browser.evaluate(()=>window.streamFixture.replays)).toBe(1);
  await browser.evaluate(()=>{window.streamFixture.nativeFinal('One latte.');return null;});
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.replies.length)).toBe(1);
  await expect(screen.getByRole('heading',{name:'Caffè Latte',exact:true})).toBeVisible();
  await browser.evaluate(()=>{window.streamFixture.complete();return null;});
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.nativeStarts)).toBe(2);
  await browser.evaluate(()=>{window.streamFixture.nativeFinal('Add an extra shot.');return null;});
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.replies.length)).toBe(2);
  expect(await browser.evaluate(()=>Array.from(document.querySelectorAll('aside [data-item-price]'),node=>node.textContent))).toEqual(['$6.50']);
  await browser.evaluate(()=>{window.streamFixture.complete();return null;});
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.nativeStarts)).toBe(3);
  await browser.evaluate(()=>{window.streamFixture.nativeFinal('could you have the milk please');return null;});
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.replies.length)).toBe(3);
  await browser.evaluate(()=>{window.streamFixture.complete();return null;});
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.nativeStarts)).toBe(4);
  await browser.evaluate(()=>{window.streamFixture.nativeFinal('remove the phone please');return null;});
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.replies.length)).toBe(4);
  const cup=await browser.evaluate(()=>{
    const line=document.querySelector('aside [data-item-id]')!;
    const ml=(layer:string)=>Number(line.querySelector('[data-layer="'+layer+'"]')?.getAttribute('data-volume-ml'));
    return {espresso:ml('espresso'),milk:ml('milk'),foam:ml('foam'),price:line.querySelector('[data-item-price]')?.textContent};
  });
  expect(cup.espresso).toBeCloseTo(66.54,2);
  expect(cup.milk).toBeCloseTo(169.46,2);
  expect(cup.foam).toBe(0);
  expect(cup.price).toBe('$6.50');
  await browser.evaluate(()=>{window.streamFixture.complete();return null;});
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.nativeStarts)).toBe(5);
  await screen.getByRole('button',{name:'End conversation'}).click();
  await browser.evaluate(()=>{window.streamFixture.nativeFinal('One mocha.');return null;});
  expect(await browser.evaluate(()=>{const h=window.streamFixture;return [h.nativeStarts,h.sockets,h.closed,h.overlaps,document.querySelectorAll('aside [data-item-id]').length];})).toEqual([5,1,1,0,1]);
  await app.open('/');
  await screen.getByRole('button',{name:'Talk to barista'}).click();
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.nativeStarts)).toBe(1);
  expect(await browser.evaluate(()=>window.streamFixture.sockets)).toBe(0);
});

test('quota between turns waits for the barista, keeps the cart and closes out on silence',async({app,browser,screen})=>{
  await install(browser,true);
  await app.open('/');
  await screen.getByRole('button',{name:'Talk to barista'}).click();
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.frames)).toBeGreaterThan(0);
  await browser.evaluate(()=>{window.streamFixture.emit('final','A latte.');return null;});
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.replies.length)).toBe(1);
  expect(await browser.evaluate(()=>{
    const h=window.streamFixture;
    h.quota();
    return h.nativeStarts;
  })).toBe(0);
  await browser.evaluate(()=>{window.streamFixture.complete();return null;});
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.nativeStarts)).toBe(1);
  await browser.evaluate(()=>{window.streamFixture.nativeFinal('Add an extra shot.');return null;});
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.replies.length)).toBe(2);
  await browser.evaluate(()=>{window.streamFixture.complete();return null;});
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.replies.length),{timeout:10000}).toBe(3);
  expect(await browser.evaluate(()=>window.streamFixture.replies.at(-1))).toContain('$6.50');
  await browser.evaluate(()=>{window.streamFixture.complete();return null;});
  await expect(screen.getByRole('button',{name:'Talk to barista'})).toBeVisible();
  expect(await browser.evaluate(()=>{const h=window.streamFixture;return [h.nativeStarts,h.sockets,h.closed,h.overlaps];})).toEqual([2,1,1,0]);
});

test('quota leaves typing available when native recognition is missing',async({app,browser,screen})=>{
  await install(browser,true);
  await browser.addInitScript(()=>{
    for(const name of ['SpeechRecognition','webkitSpeechRecognition'])Object.defineProperty(window,name,{configurable:true,value:undefined});
  });
  await app.open('/');
  await screen.getByRole('button',{name:'Talk to barista'}).click();
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.frames)).toBeGreaterThan(0);
  await browser.evaluate(()=>{window.streamFixture.quota(1500);return null;});
  await expect(screen.getByText(/voice limit reached.*type/i)).toBeVisible();
  const talk=screen.getByRole('button',{name:'Talk to barista'});
  await talk.click();
  expect(await browser.evaluate(()=>window.streamFixture.sockets)).toBe(1);
  await expect.poll(()=>browser.evaluate(()=>Number(localStorage.getItem('barista.voice.retryAt'))<=Date.now())).toBe(true);
  await talk.click();
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.captures)).toBe(2);
  await screen.getByRole('button',{name:'End conversation'}).click();
  await screen.getByRole('button',{name:'Type instead'}).click();
  await expect(screen.getByRole('textbox',{name:'Tell us your order'})).toBeVisible();
});

test('stream disconnect requires another tap for native fallback and End releases the microphone',async({app,browser,screen})=>{
  await install(browser);
  let requests=0;
  await browser.route('**/api/turn',route=>{requests++;return route.fulfill({status:400,json:{error:'unexpected turn'}});});
  await app.open('/');
  const talk=screen.getByRole('button',{name:'Talk to barista'});
  const end=screen.getByRole('button',{name:'End conversation'});
  await talk.click();
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.frames)).toBeGreaterThan(0);
  await end.click();
  await expect(talk).toBeVisible();
  await browser.evaluate(()=>{window.streamFixture.emit('final','late order');return null;});
  expect(await browser.evaluate(()=>window.streamFixture.closed)).toBe(1);
  await talk.click();
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.captures)).toBe(2);
  await browser.evaluate(()=>{window.streamFixture.disconnect();return null;});
  await expect(screen.getByText(/tap the mic to repeat using browser speech/i)).toBeVisible();
  expect(await browser.evaluate(()=>{const h=window.streamFixture;return [h.nativeStarts,h.tracks.filter(t=>t.readyState==='live').length];})).toEqual([0,0]);
  await talk.click();
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.nativeStarts)).toBe(1);
  await end.click();
  await expect(talk).toBeVisible();
  expect(await browser.evaluate(()=>document.querySelectorAll('aside [data-item-id]').length)).toBe(0);
  expect(requests).toBe(0);
});

test('server cooldown skips streaming on the first tap and retries only on a fresh conversation',async({app,browser,screen})=>{
  await install(browser,true);
  await browser.route('**/api/config',r=>r.fulfill({json:{localDecisions:true,voiceStreaming:true,voiceCooldownMs:2000,liveAvailable:true,pricing:{available:false}}}));
  await app.open('/');
  const talk=screen.getByRole('button',{name:'Talk to barista'});
  await talk.click();
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.nativeStarts)).toBe(1);
  expect(await browser.evaluate(()=>window.streamFixture.sockets)).toBe(0);
  await expect.poll(()=>browser.evaluate(()=>Number(localStorage.getItem('barista.voice.retryAt'))<=Date.now())).toBe(true);
  expect(await browser.evaluate(()=>window.streamFixture.sockets)).toBe(0);
  await screen.getByRole('button',{name:'End conversation'}).click();
  await talk.click();
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.frames)).toBeGreaterThan(0);
  await screen.getByRole('button',{name:'End conversation'}).click();
});

test('the mic stays cancellable and only signals listening once the worklet captures audio',async({app,browser,screen})=>{
  await install(browser,true);
  await browser.addInitScript(()=>{
    window.AudioContext=class extends AudioContext{
      constructor(options?:AudioContextOptions){
        super(options);
        const load=this.audioWorklet.addModule.bind(this.audioWorklet);
        this.audioWorklet.addModule=async (...args)=>{
          await new Promise<void>(resolve=>{window.streamFixture.releaseWorklet=resolve;});
          return load(...args);
        };
      }
    };
  });
  await app.open('/');
  await screen.getByRole('button',{name:'Talk to barista'}).click();
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.captures)).toBe(1);
  const button=screen.getByRole('button',{name:'End conversation'});
  await expect(button).toBeVisible();
  const before=await browser.evaluate(()=>document.querySelector('.talk-button')?.getAttribute('data-listening'));
  await browser.evaluate(()=>{window.streamFixture.releaseWorklet!();return null;});
  expect(before).toBe(null);
  await expect.poll(()=>browser.evaluate(()=>window.streamFixture.frames)).toBeGreaterThan(0);
  await expect(button).toHaveAttribute('data-listening','true');
  await button.click();
});
