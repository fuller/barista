import type {Browser,WebRoute} from '@e2e-dev/web';
import {expect,type Screen} from 'e2e';
export {fixtureStores} from './store-fixture-data.mjs';
import {fixtureStores} from './store-fixture-data.mjs';
export const storeLookupRoute='**/api/stores*';
export function storeSearchQuery(request:WebRoute['request']):string|{latitude:number;longitude:number}|null{
 const url=new URL(request.url);
 if(request.method==='GET')return url.searchParams.get('q');
 expect(request.method).toBe('POST');
 expect(url.search).toBe('');
 return JSON.parse(request.postData??'{}').query;
}
export async function installStoreFixture(browser:Browser){await browser.route(storeLookupRoute,route=>route.fulfill({json:{stores:fixtureStores}}));}
export async function chooseStore(screen:Screen,{browse=true,typing=true}:{browse?:boolean;typing?:boolean}={}){await expect(screen.getByRole('region',{name:'Order conversation',exact:true})).toBeVisible();if(browse)await screen.getByRole('button',{name:'Browse menu',exact:true}).click();if(typing)await screen.getByRole('button',{name:'Type instead',exact:true}).click();}
