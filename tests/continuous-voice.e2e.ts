import {enableDebugMode} from './debug-fixture';
import {expect} from 'e2e';
import {test} from '@e2e-dev/web';
import type {Command, TurnRequest} from '../src/contracts';
import {chooseStore} from './store-fixture';

type VoiceHarness={starts:number;stops:number;replies:number;final?:(text:string)=>void;finishReply?:()=>void};
declare global {interface Window {counterVoice:VoiceHarness}}

test('one gesture orders twice, pauses for spoken replies, and End blocks late speech',async({app,browser,screen})=>{
 await browser.addInitScript(()=>{
  const state:VoiceHarness=window.counterVoice={starts:0,stops:0,replies:0};
  class Recognition {
   onresult:((event:unknown)=>void)|null=null;
   start(){state.starts++;state.final=text=>this.onresult?.({results:[{isFinal:true,0:{transcript:text}}]});}
   abort(){state.stops++;}
  }
  Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:Recognition});
  Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{}});
  Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{speak(utterance:{onend:()=>void}){state.replies++;state.finishReply=utterance.onend;},cancel(){}}});
 });
 let calls=0;
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
 await browser.route('**/api/turn',async route=>{
  const input=JSON.parse(route.request.postData??'{}');calls++;
  await route.fulfill({json:{turnId:input.turnId,baseRevision:input.baseRevision,commands:[{type:'add',productId:'latte'}],clarification:null,pending:null}});
 });
 await app.open('/');await chooseStore(screen,{browse:false,typing:false});
 expect(await browser.evaluate(()=>window.counterVoice.starts)).toBe(0);
 await screen.getByRole('button',{name:'Talk to barista'}).click();
 for(let turn=1;turn<=2;turn++){
  await expect.poll(()=>browser.evaluate(()=>window.counterVoice.starts)).toBe(turn);
  await browser.evaluate(()=>{window.counterVoice.final?.('one latte');return null;});
  await expect.poll(()=>browser.evaluate(()=>window.counterVoice.replies)).toBe(turn);
  expect(await browser.evaluate(()=>window.counterVoice.starts)).toBe(turn);
  await expect(screen.getByRole('heading',{name:'Caffè Latte',exact:true})).toHaveCount(turn);
  if(turn===2)await screen.getByRole('button',{name:'End conversation'}).click();
  await browser.evaluate(()=>{window.counterVoice.finishReply?.();return null;});
 }
 await expect(screen.getByRole('button',{name:'Talk to barista'})).toBeVisible();
 expect(await browser.evaluate(()=>window.counterVoice.starts)).toBe(2);
 await screen.getByRole('button',{name:'Talk to barista'}).click();
 await expect.poll(()=>browser.evaluate(()=>window.counterVoice.starts)).toBe(3);
 await browser.evaluate(()=>{
  Object.defineProperty(document,'hidden',{configurable:true,value:true});
  document.dispatchEvent(new Event('visibilitychange'));
  window.counterVoice.final?.('late hidden transcript');
  delete (document as unknown as {hidden?:boolean}).hidden;
  return null;
 });
 await expect(screen.getByRole('button',{name:'Talk to barista'})).toBeVisible();
 expect(await browser.evaluate(()=>window.counterVoice.starts)).toBe(3);
 await expect(screen.getByRole('heading',{name:'Caffè Latte',exact:true})).toHaveCount(2);
 expect(calls).toBe(2);
});

type VoiceFlowHarness = {
  activeMic: number | null;
  speaking: boolean;
  events: string[];
  recognitions: {result(text: string, isFinal: boolean): void; error(): void; end(): void}[];
  replies: {finish(): void; late(): void}[];
};

declare global { interface Window { voiceFlow: VoiceFlowHarness } }

test('one voice conversation corrects a latte and ignores stale speech callbacks', async ({app, browser, screen}) => {
  await browser.addInitScript(() => {
    const state: VoiceFlowHarness = window.voiceFlow = {
      activeMic: null, speaking: false, events: [], recognitions: [], replies: [],
    };

    class Recognition {
      private readonly id = state.recognitions.length + 1;
      onresult?: (event: {results: {isFinal: boolean; 0: {transcript: string}}[]}) => void;
      onerror?: (event: {error: string}) => void;
      onend?: () => void;

      start() {
        if (state.activeMic !== null || state.speaking) state.events.push('overlap');
        state.activeMic = this.id;
        state.events.push('start:' + this.id);
        const {onresult, onerror, onend} = this;
        state.recognitions.push({
          result: (transcript, isFinal) => onresult?.({results: [{isFinal, 0: {transcript}}]}),
          error: () => onerror?.({error: 'network'}),
          end: () => onend?.(),
        });
      }

      abort() {
        if (state.activeMic === this.id) state.activeMic = null;
        state.events.push('abort:' + this.id);
      }
    }

    Object.defineProperty(window, 'SpeechRecognition', {configurable: true, value: Recognition});
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {configurable: true, value: class {}});
    Object.defineProperty(window, 'speechSynthesis', {configurable: true, value: {
      speak({onend, onerror}: {onend: () => void; onerror: () => void}) {
        if (state.activeMic !== null || state.speaking) state.events.push('overlap');
        state.speaking = true;
        state.events.push('speak:' + (state.replies.length + 1));
        state.replies.push({
          finish() {
            state.speaking = false;
            onend();
          },
          late() {
            onend();
            onerror();
          },
        });
      },
      cancel() {
        state.speaking = false;
        state.events.push('cancel');
      },
    }});
  });

  const latte = 'A Grande iced latte with oat milk and an extra shot';
  const correction = 'Actually, make that Venti';
  const coldBrew = 'Add a cold brew';
  const modifiers = ['oat milk', 'extra shot'];
  const requests: TurnRequest[] = [];
  await browser.route('**/api/config', route => route.fulfill({json: {liveAvailable: true, pricing: {available: false}}}));
  await browser.route('**/api/turn', async route => {
    const input: TurnRequest = JSON.parse(route.request.postData ?? '{}');
    requests.push(input);
    const commands: Extract<Command, {type: 'add-menu' | 'update-menu'}>[] = [];
    if (input.text === latte) commands.push({type: 'add-menu', identity: '407:Iced', size: 'Grande', instructions: modifiers});
    if (input.text === correction) commands.push({type: 'update-menu', itemId: 'menu-1', changes: {size: 'Venti'}});
    if (input.text === coldBrew) commands.push({type: 'add-menu', identity: '2121255:Iced'});
    await route.fulfill({json: {turnId: input.turnId, baseRevision: input.baseRevision, commands, clarification: null, pending: null, source: 'test'}});
  });

  const voiceState = () => browser.evaluate(() => {
    const {activeMic, speaking, events} = window.voiceFlow;
    return {activeMic, speaking, events};
  });
  const say = (index: number, text: string) => browser.evaluate(({index, text}) => {
    window.voiceFlow.recognitions[index].result(text, true);
    return null;
  }, {index, text});
  const emitStale = (index: number, lateReply: boolean) => browser.evaluate(({index, lateReply}) => {
    const {recognitions, replies} = window.voiceFlow;
    recognitions[index].result('Echo from a stale microphone', false);
    recognitions[index].result('Echo from a stale microphone', true);
    recognitions[index].error();
    recognitions[index].end();
    if (lateReply) replies[index].late();
    return null;
  }, {index, lateReply});
  const finishReply = (index: number) => browser.evaluate(index => {
    window.voiceFlow.replies[index].finish();
    return null;
  }, index);

  await app.open('/');
  await chooseStore(screen, {browse: false, typing: false});
  await enableDebugMode(screen);
  const cart = screen.getByRole('complementary', {name: 'Your order'});
  const talk = screen.getByRole('button', {name: 'Talk to barista'});
  const end = screen.getByRole('button', {name: 'End conversation'});
  const events: string[] = [];

  expect(await voiceState()).toEqual({activeMic: null, speaking: false, events});
  await talk.click();
  const turns = [
    {text: latte, size: 'Grande', cartSize: 1},
    {text: correction, size: 'Venti', cartSize: 1},
    {text: coldBrew, size: 'Venti', cartSize: 2},
  ];

  for (const [index, turn] of turns.entries()) {
    const mic = index + 1;
    events.push('start:' + mic);
    const listening = {activeMic: mic, speaking: false, events};
    await expect.poll(voiceState).toEqual(listening);
    if (index > 0) {
      await emitStale(index - 1, true);
      expect(await voiceState()).toEqual(listening);
      expect(requests).toHaveLength(index);
    }

    await say(index, turn.text);
    events.push('abort:' + mic, 'speak:' + mic);
    const speaking = {activeMic: null, speaking: true, events};
    await expect.poll(voiceState).toEqual(speaking);
    await emitStale(index, false);
    expect(await voiceState()).toEqual(speaking);
    expect(requests.map(request => request.text)).toEqual(turns.slice(0, mic).map(turn => turn.text));
    await expect(cart.getByRole('heading', {name: /iced caffè latte/i})).toHaveCount(1);
    await expect(cart.getByText(turn.size, {exact: true}).first()).toBeVisible();
    await expect(cart.getByText(modifiers.join(' · '), {exact: true})).toBeVisible();
    await expect(cart.getByRole('heading', {name: /iced caffè latte|cold brew/i})).toHaveCount(turn.cartSize);

    if (index < turns.length - 1) await finishReply(index);
  }

  const originalLine = {id: 'menu-1', identity: '407:Iced', size: 'Grande', quantity: 1, instructions: modifiers};
  const initialRevision = requests[0].baseRevision;
  expect(requests[1]).toMatchObject({
    baseRevision: initialRevision + 1,
    order: {revision: initialRevision + 1, menuItems: [originalLine]},
  });
  expect(requests[2]).toMatchObject({
    baseRevision: initialRevision + 2,
    order: {revision: initialRevision + 2, menuItems: [{...originalLine, size: 'Venti'}]},
  });

  await end.click();
  events.push('cancel');
  await expect(talk).toBeVisible();
  await emitStale(2, true);
  expect(await voiceState()).toEqual({activeMic: null, speaking: false, events});
  expect(requests).toHaveLength(3);
  await expect(cart.getByRole('heading', {name: /iced caffè latte|cold brew/i})).toHaveCount(2);
  await expect(cart.getByText('Venti', {exact: true}).first()).toBeVisible();
  await expect(cart.getByText(modifiers.join(' · '), {exact: true})).toBeVisible();
});
