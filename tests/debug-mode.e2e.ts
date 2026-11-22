import {expect, test} from 'e2e';
import type {Browser} from '@e2e-dev/web';
import type {TurnRequest} from '../src/contracts';
import {openConversationSettings} from './debug-fixture';
import {chooseStore} from './store-fixture';

type DebugVoice = {
  starts: number;
  stops: number;
  spoken: string[];
  emit?: (text: string, final: boolean) => void;
};

declare global {
  interface Window { debugVoice: DebugVoice }
}

async function installVoiceFixture(browser: Browser) {
  await browser.addInitScript(() => {
    const voice: DebugVoice = window.debugVoice = {starts: 0, stops: 0, spoken: []};
    class Recognition {
      onresult?: (event: {results: {isFinal: boolean; 0: {transcript: string}}[]}) => void;
      onaudiostart?: () => void;

      start() {
        voice.starts++;
        voice.emit = (transcript, isFinal) => this.onresult?.({results: [{isFinal, 0: {transcript}}]});
        this.onaudiostart?.();
      }

      abort() { voice.stops++; }
      stop() { voice.stops++; }
    }
    Object.defineProperty(window, 'SpeechRecognition', {configurable: true, value: Recognition});
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {configurable: true, value: class {
      constructor(public text: string) {}
    }});
    Object.defineProperty(window, 'speechSynthesis', {configurable: true, value: {
      speak({text}: {text: string}) { voice.spoken.push(text); },
      cancel() {},
    }});
  });
  await browser.route('**/api/config', route => route.fulfill({json: {liveAvailable: true, pricing: {available: false}}}));
}

function say(browser: Browser, text: string, final = true) {
  return browser.evaluate(({text, final}) => {
    window.debugVoice.emit!(text, final);
    return null;
  }, {text, final});
}

test('debug mode reveals and hides transcripts without interrupting the order or microphone', async ({app, browser, screen}) => {
  await installVoiceFixture(browser);
  const requests: string[] = [];
  await browser.route('**/api/turn', route => {
    const {turnId, baseRevision, text}: TurnRequest = JSON.parse(route.request.postData ?? '{}');
    requests.push(text);
    return route.fulfill({json: {
      turnId, baseRevision,
      commands: [{type: 'add-menu', identity: '407:Hot', instructions: [text]}],
      pending: null, clarification: null,
    }});
  });

  await app.open('/');
  await chooseStore(screen, {browse: false, typing: false});
  await openConversationSettings(screen);
  const debug = screen.getByRole('checkbox', {name: 'Debug mode', exact: true});
  await screen.getByRole('checkbox', {name: 'Spoken replies', exact: true}).uncheck();
  const log = screen.getByRole('log', {name: 'Order messages', exact: true});
  const preview = screen.getByRole('complementary', {name: 'Voice order preview', exact: true});
  const cart = screen.getByRole('complementary', {name: 'Your order', exact: true});
  const listening = screen.getByText('Listening. What can I get you?', {exact: true});
  const history = browser.locator('.conversation-history');
  const cartRequest = browser.locator('.request-summary');
  const timing = screen.getByLabel('Local voice timing');
  const acknowledgement = 'Got it. Anything else?';

  await expect(log).toHaveCount(0);
  await expect(history).toHaveCount(0);
  await screen.getByRole('button', {name: 'Talk to barista'}).click();
  await expect(listening).toBeVisible();
  await say(browser, 'one latte');
  await expect(cart.getByRole('heading', {name: 'Caffè Latte', exact: true})).toBeVisible();
  await expect.poll(() => browser.evaluate(() => window.debugVoice.starts)).toBe(2);
  await say(browser, 'and', false);
  await expect(preview).toHaveCount(0);
  await expect(screen.getByText(/one latte/i)).toHaveCount(0);
  await expect(screen.getByText(acknowledgement, {exact: true})).toHaveCount(0);
  await expect(timing).toHaveCount(0);

  const microphoneState = () => browser.evaluate(() => ({starts: window.debugVoice.starts, stops: window.debugVoice.stops}));
  const before = await microphoneState();
  await debug.check();
  await expect(log.getByText(/one latte/i)).toBeVisible();
  await expect(cartRequest).toHaveText('one latte');
  await expect(log.getByText(acknowledgement, {exact: true})).toBeVisible();
  await expect(history).toBeVisible();
  await expect(preview.getByText('and', {exact: true})).toBeVisible();
  await expect(timing).toBeVisible();

  await debug.uncheck();
  await expect(cartRequest).toHaveCount(0);
  await expect(log).toHaveCount(0);
  await expect(preview).toHaveCount(0);
  await expect(history).toHaveCount(0);
  await expect(timing).toHaveCount(0);
  await expect(listening).toBeVisible();
  await expect(cart.getByRole('heading', {name: 'Caffè Latte', exact: true})).toBeVisible();
  expect(await microphoneState()).toEqual(before);
  expect(requests).toEqual(['one latte']);
});

test('muted conversation keeps clarifications and checkout prices visible with debug off', async ({app, browser, screen}) => {
  await installVoiceFixture(browser);
  const question = 'Would you like a latte or an Americano?';
  await browser.route('**/api/turn', route => {
    const {turnId, baseRevision, text}: TurnRequest = JSON.parse(route.request.postData ?? '{}');
    const needsClarification = text === 'a coffee';
    return route.fulfill({json: {
      turnId, baseRevision, commands: needsClarification ? [] : [{type: 'add', productId: 'latte'}],
      pending: null, clarification: needsClarification ? question : null,
    }});
  });

  await app.open('/');
  await chooseStore(screen, {browse: false, typing: false});
  await openConversationSettings(screen);
  await screen.getByRole('checkbox', {name: 'Spoken replies', exact: true}).uncheck();
  await screen.getByRole('button', {name: 'Talk to barista'}).click();
  await expect.poll(() => browser.evaluate(() => window.debugVoice.starts)).toBe(1);

  const conversation = screen.getByRole('region', {name: 'Order conversation', exact: true});
  await say(browser, 'a coffee');
  await expect(conversation.getByText(question, {exact: true})).toBeVisible();
  await expect.poll(() => browser.evaluate(() => window.debugVoice.starts)).toBe(2);

  await say(browser, 'one latte');
  await expect(conversation.getByText(question, {exact: true})).toHaveCount(0);
  await expect(conversation.getByText('Your estimated subtotal is $5.25 before tax. Your demo checkout is ready.', {exact: true})).toBeVisible({timeout: 8000});
  await expect(conversation.getByRole('log', {name: 'Order messages'})).toHaveCount(0);
  expect(await browser.evaluate(() => window.debugVoice.spoken)).toEqual([]);
});
