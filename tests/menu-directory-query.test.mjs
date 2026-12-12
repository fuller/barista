import test from 'node:test';
import assert from 'node:assert/strict';
import {QueryClient} from '@tanstack/react-query';
import directory from '../src/catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {menuDirectoryEtag,normalizeMenuDirectory} from '../src/catalog/menu-directory.mjs';
import {fetchMenuDirectory,menuDirectoryQueryOptions} from '../src/ui/menu-directory-cache.mjs';
const otherDirectory=normalizeMenuDirectory({fetchedAt:directory.provenance.fetchedAt,menu:{menus:[{
 id:'coffee',name:'Coffee',children:[],products:[{productNumber:407,formCode:'Hot',name:'Caffè Latte',productType:'Beverage',sizes:[{sizeCode:'Tall'}]}],
}]}});
test('full menu fetch validates every listing, uses abort signal and cacheable GET',async()=>{
 const controller=new AbortController();
 const result=await fetchMenuDirectory({signal:controller.signal,fetchImpl:async(url,options)=>{
  assert.equal(url,'/api/menu-directory');assert.equal(options.signal,controller.signal);
  assert.equal(options.headers.Accept,'application/json');
  return Response.json(directory);
 }});
 assert.equal(result.products.length,313);
});
test('menu startup sends the bundled ETag and reuses validated data on 304',async()=>{
 const etag=menuDirectoryEtag(directory);let calls=0;
 const result=await fetchMenuDirectory({cached:directory,fetchImpl:async(_url,{headers})=>{calls++;assert.equal(headers['If-None-Match'],etag);return new Response(null,{status:304,headers:{ETag:etag}});}});
 assert.equal(result,directory);assert.equal(calls,1);
});
test('direct menu 304 cache input is still validated',async()=>{
 const invalid={...directory,products:[]},etag=menuDirectoryEtag(directory);
 await assert.rejects(fetchMenuDirectory({cached:invalid,fetchImpl:async()=>new Response(null,{status:304,headers:{ETag:etag}})}),/Invalid menu directory/);
});
test('same-content menu reacquisition refreshes metadata and later revalidation reuses it',async()=>{
 for(const provenance of [
  {...directory.provenance,fetchedAt:'2026-12-06T00:00:00Z'},
  {...directory.provenance,acquisition:directory.provenance.acquisition==='live'?'fixture':'live'},
 ]){
  const refreshed={...directory,provenance},etag=menuDirectoryEtag(refreshed);
  assert.notEqual(etag,menuDirectoryEtag(directory));
  const fetchImpl=async(_url,{headers})=>headers['If-None-Match']===etag?new Response(null,{status:304,headers:{ETag:etag}}):Response.json(refreshed,{headers:{ETag:etag}});
  const result=await fetchMenuDirectory({cached:directory,fetchImpl});
  assert.deepEqual(result.provenance,provenance);
  assert.equal(await fetchMenuDirectory({cached:result,fetchImpl}),result);
 }
});
test('invalid menu never replaces last good query value',async()=>{
 await assert.rejects(fetchMenuDirectory({fetchImpl:async()=>Response.json({...directory,products:[]})}),/Invalid menu directory/);
});
test('an older tab keeps its bundled menu when the server sends valid changed content',async t=>{
 assert.notEqual(otherDirectory.version,directory.version);
 const options=menuDirectoryQueryOptions(async()=>Response.json(otherDirectory,{headers:{ETag:menuDirectoryEtag(otherDirectory)}}));
 const client=new QueryClient();
 t.after(()=>client.clear());
 client.setQueryData(options.queryKey,directory);
 await assert.rejects(client.fetchQuery({...options,staleTime:0}),{name:'MenuDirectoryVersionError'});
 assert.equal(client.getQueryData(options.queryKey),directory);
});
test('a 304 cannot adopt an out-of-version cache even when the ETag matches',async()=>{
 const etag=menuDirectoryEtag(otherDirectory);
 await assert.rejects(fetchMenuDirectory({cached:otherDirectory,trustedCache:true,fetchImpl:async()=>new Response(null,{status:304,headers:{ETag:etag}})}),{name:'MenuDirectoryVersionError'});
});
test('menu retries transient failures only, deduplicates for five minutes, retains for one day',async()=>{
 const options=menuDirectoryQueryOptions();
 assert.equal(options.staleTime,300000);assert.equal(options.gcTime,86400000);
 assert.equal(options.refetchOnWindowFocus,false);
 assert.equal(options.retry(0,new TypeError('Network')),true);
 assert.equal(options.retry(1,new TypeError('Network')),false);
 assert.equal(options.retry(0,new Error('Invalid menu directory')),false);
 let error;try{await fetchMenuDirectory({fetchImpl:async()=>new Response('',{status:503})});}catch(e){error=e;}
 assert.equal(options.retry(0,error),true);
});
