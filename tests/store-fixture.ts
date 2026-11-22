import type {Browser} from '@e2e-dev/web';
import type {Screen} from 'e2e';
export {fixtureStores} from './store-fixture-data.mjs';
import {fixtureStores} from './store-fixture-data.mjs';
export async function installStoreFixture(browser:Browser){await browser.route('**/api/stores?*',route=>route.fulfill({json:{stores:fixtureStores}}));}
export async function chooseStore(screen:Screen,{browse=true,typing=true}:{browse?:boolean;typing?:boolean}={}){await screen.getByRole('button',{name:'Search stores',exact:true}).click();await screen.getByRole('radio').first().click();await screen.getByRole('button',{name:'Use this store',exact:true}).click();if(browse)await screen.getByRole('button',{name:'Browse menu',exact:true}).click();if(typing)await screen.getByRole('button',{name:'Type instead',exact:true}).click();}
