import {receiveSpeechSample} from './speech-intake.mjs';
import {voiceCooldownMs,workerVoiceUpgrade} from './voice-relay.mjs';
import {readLimitedJson} from '../limited-json.mjs';
import {validateOrder} from '../domain/order.mjs';
import {createRegistry} from '../adapters/registry.mjs';
import {createDecisionEngine} from '../application/decision-engine.mjs';
import {sanitizeMetrics,sanitizeDiagnostics} from './metrics.mjs';
import {catalogResponse} from './catalog-api.mjs';
import previousSnapshot from '../catalog/data/previous.snapshot.json' with {type:'json'};
import {registerCatalogSnapshot} from '../catalog/service.mjs';
import menuDirectory from '../catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {menuDirectoryEtag} from '../catalog/menu-directory.mjs';
import {handleQuoteApi} from './quote-api.mjs';
import {readExistingQuoteSession,quoteCacheScope} from './pricing-session.mjs';
import {handleStoresApi} from './stores-api.mjs';
import {pricingServiceConfigured} from '../adapters/starbucks-pricing-source.mjs';
registerCatalogSnapshot(previousSnapshot);
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const admissionConfigured=env=>env.REQUIRE_TURN_RATE_LIMIT!=='true'||typeof env.TURN_RATE_LIMITER?.limit==='function';
async function admitTurn(request,env,kind='turn'){
 const limiter=env.TURN_RATE_LIMITER;
 if(!admissionConfigured(env))return json({error:'Ordering is temporarily unavailable.'},503);
 if(!limiter)return null;

 const address=request.headers.get('CF-Connecting-IP');
 if(!address)return json({error:'Ordering is temporarily unavailable.'},503);
 try{
  const result=await limiter.limit({key:`${kind}:${address}`});
  if(result.success===true)return null;
  const response=json({error:'Too many ordering requests. Please wait a minute and try again.'},429);
  response.headers.set('Retry-After','60');return response;
 }catch{return json({error:'Ordering is temporarily unavailable.'},503);}
}
export function validateTurnInput(body){
 if(!body||typeof body!=='object'||typeof body.turnId!=='string'||!body.turnId||body.turnId.length>100||typeof body.text!=='string'||!body.text.trim()||body.text.length>600||(body.mode!==undefined&&body.mode!=='live'))throw new Error('Invalid ordering request');
 validateOrder(body.order);
 if(body.order.history.length>120||body.baseRevision!==body.order.revision)throw new Error('Invalid order revision or history');
 if(body.activeItemId!==undefined&&(typeof body.activeItemId!=='string'||![...body.order.items,...(body.order.menuItems??[])].some(i=>i.id===body.activeItemId)))throw new Error('Invalid selected drink');
 const p=body.pending;
 if(p!==null&&p!==undefined){if(typeof p.originalText!=='string'||p.originalText.length>600||typeof p.question!=='string'||p.question.length>1000||!Number.isSafeInteger(p.revision)||!Array.isArray(p.answers)||p.answers.length>8||p.answers.some(a=>typeof a!=='string'||a.length>600)||!Array.isArray(p.targetIds)||p.targetIds.length>100||p.targetIds.some(id=>typeof id!=='string'))throw new Error('Invalid clarification');}
 if(p?.kind!==undefined&&(p.kind!=='menu-target'||!p.originalText.trim()||p.revision<0||p.answers.length||p.targetIds.length<2||new Set(p.targetIds).size!==p.targetIds.length||p.targetIds.some(id=>!/^menu-[1-9]\d{0,15}$/.test(id))))throw new Error('Invalid target clarification');
 return {preview:body.preview===true,turnId:body.turnId,baseRevision:body.baseRevision,text:body.text,order:body.order,pending:p??null,mode:body.mode,activeItemId:body.activeItemId};
}
export function createApiHandler({registry=createRegistry(),now}={}){
 const engine=createDecisionEngine({registry,now});
 return (request,env={})=>routeApi(request,env,engine);
}
export const handleApi=createApiHandler();

async function routeApi(request,env,engine){
 const path=new URL(request.url).pathname;if(!path.startsWith('/api/'))return null;
 const speechSharing=typeof env.SPEECH_SAMPLES?.put==='function'&&admissionConfigured(env);
 if(path==='/api/speech-samples'&&speechSharing)return receiveSpeechSample(request,env,admitTurn,json);
 const upgradeVoice=env.voiceRuntime?.upgrade??(typeof WebSocketPair==='function'?workerVoiceUpgrade:null);
 const voiceStreaming=Boolean(env.VOICE_STREAMING==='true'&&env.OPENROUTER_API_KEY?.trim()&&upgradeVoice&&admissionConfigured(env));
 if(path==='/api/voice'){
  if(request.method!=='GET'||request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return json({error:'WebSocket upgrade required'},426);
  if(request.headers.get('Origin')!==new URL(request.url).origin||request.headers.get('Sec-Fetch-Site')==='cross-site')return json({error:'Origin not allowed'},403);
  if(!voiceStreaming)return json({error:'Voice unavailable'},503);
  const denied=await admitTurn(request,env,'voice');if(denied)return denied;
  return upgradeVoice(env.OPENROUTER_API_KEY);
 }
 if(path==='/api/menu-directory'){
  if(request.method!=='GET')return json({error:'Method not allowed'},405);
  const etag=menuDirectoryEtag(menuDirectory),headers={'Cache-Control':'public, max-age=300','ETag':etag,'X-Content-Type-Options':'nosniff'};
  if(request.headers.get('If-None-Match')===etag)return new Response(null,{status:304,headers});
  return Response.json(menuDirectory,{headers});
 }
 if(path==='/api/catalog'){
  if(request.method!=='GET')return json({error:'Method not allowed'},405);
  const result=catalogResponse(request);return new Response(result.body===null?null:JSON.stringify(result.body),{status:result.status,headers:result.headers});
 }
 if(path==='/api/config'&&request.method==='GET'){
  const available=pricingServiceConfigured(env),session=available?readExistingQuoteSession(request):null;
  const cacheScope=session?await quoteCacheScope(session):null;
  const info=engine.describe(env);
  const cooldown=voiceStreaming&&(env.voiceRuntime?.voiceCooldownMs??voiceCooldownMs)();
  const response=json({...info,voiceStreaming,...(cooldown?{voiceCooldownMs:cooldown}:{}),...(speechSharing?{speechSharing}:{}),liveAvailable:admissionConfigured(env)&&info.liveAvailable,pricing:{estimated:false,taxCalculated:true,available,cacheScope}});
  return response;
 }
 if(path==='/api/stores'){const denied=await admitTurn(request,env,'stores');if(denied)return denied;return handleStoresApi(request,env);}
 if(path==='/api/quote'){
  if(request.method!=='POST')return json({error:'Method not allowed'},405);
  const origin=request.headers.get('Origin');if(origin&&origin!==new URL(request.url).origin||request.headers.get('Sec-Fetch-Site')==='cross-site')return json({error:'Origin not allowed'},403);
  const denied=await admitTurn(request,env,'quote');if(denied)return denied;
  return handleQuoteApi(request,env);
 }
 if(path!=='/api/turn')return json({error:'Not found'},404);
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 const origin=request.headers.get('Origin');if(origin&&origin!==new URL(request.url).origin)return json({error:'Origin not allowed'},403);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'Use application/json'},415);
 const denied=await admitTurn(request,env);if(denied)return denied;
 try{
  const input=validateTurnInput(await readLimitedJson(request));
  const result=await engine.decide(input,env,request.signal);
  return json({turnId:input.turnId,baseRevision:input.baseRevision,...result,diagnostics:sanitizeDiagnostics(result.diagnostics),metrics:sanitizeMetrics(result.metrics)});
 }catch(e){
  if(e.cause?.source==='decision'){
   const {status,retryAfter}=e.cause;
   const error=status===429?'Your barista is busy. Your order is unchanged. Please try again later.':'The decision service is unavailable. Your order is unchanged. Try again or use the menu.';
   const response=json({error,retryFinal:e.retryFinal===true||undefined,metrics:sanitizeMetrics(e.metrics)},status);
   if(retryAfter)response.headers.set('Retry-After',String(retryAfter));
   return response;
  }
  const status=e.status??(e.message?.startsWith('Catalog version unavailable')?409:e.name==='AbortError'||e.name==='TimeoutError'?504:400);

  return json({error:status===409||e.configurationError?e.message:status===413?'Request is too large':status===504?'The decision service took too long. Your order has not changed.':e.message?.includes('Decision service unavailable')?e.message:'Could not interpret that request. Your order has not changed; try a simpler request or edit a drink.',diagnostics:sanitizeDiagnostics(e.diagnostics),metrics:sanitizeMetrics(e.metrics)},status);
 }
}
