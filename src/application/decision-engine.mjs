import {DEFAULT_MODEL,DEFAULT_MENU_PROFILE} from '../adapters/config.mjs';
import {createDecisionCache} from '../adapters/decision-cache.mjs';
import {applyCommands} from '../domain/order.mjs';
import {interpretInput} from './turns.mjs';

function configuration(env,registry){
 const provider=env.DECISION_PROVIDER||'decider';
 const model=env.DECISION_MODEL||DEFAULT_MODEL;
 const scheduling=env.DECISION_SCHEDULING??'guarded-overlap';
 const questionProfile=env.MENU_QUESTION_PROFILE??DEFAULT_MENU_PROFILE;
 const config=registry.configure(provider,env);
 const validSchedule=['sequential','guarded-overlap'].includes(scheduling);
 const validProfile=['lean-v8','lean-v9','lean-v10'].includes(questionProfile);
 const error=!validSchedule?'The server decision scheduling is not configured correctly.'
  :!validProfile?'The server menu question profile is not configured correctly.'
  :config===null?'Live decision provider is not configured. '+(provider==='decider'?'Configure the server-only OPENROUTER_API_KEY.':'Check the server provider configuration.'):'';
 return {config,error,info:{provider,model,scheduling:validSchedule?scheduling:null,questionProfile:validProfile?questionProfile:null,
  localDecisions:validSchedule&&validProfile&&env.DECISION_LOCAL_ENABLED!=='false'&&provider==='decider',liveAvailable:!error}};
}

function withMetrics(result,route,prior,started){
 if(!result.metrics)return result;
 const metrics={...result.metrics,route,totalMs:performance.now()-started};
 if(prior){
  if(Number.isFinite(metrics.costUsd)&&Number.isFinite(prior.costUsd))metrics.costUsd+=prior.costUsd;
  for(const name of ['decisionRequests','extractionRequests','totalRequests','decisionMs','extractionMs'])metrics[name]+=prior[name]??0;
 }
 return {...result,metrics};
}

export function createDecisionEngine({registry,now=Date.now}){
 const cache=createDecisionCache();
 const cooldowns=new Map();
 async function decide(input,env,signal){
  const {info,config,error}=configuration(env,registry);
  if(error)throw Object.assign(new Error(error),{status:503,configurationError:true});
  const {provider,model,questionProfile,scheduling}=info;
  const backupModel=env.DECISION_FALLBACK_MODEL?.trim();
  const backup=backupModel&&provider!=='structured'&&!input.pending
   ?registry.configure('structured',env):null;
  const started=performance.now();
  async function run(name,options,route,primaryError){
   signal.throwIfAborted();
   const key=JSON.stringify([name,options.model]);
   const remaining=(cooldowns.get(key)??0)-now();
   if(remaining>0)throw new Error('Cooling down',{cause:{source:'decision',status:429,retryAfter:Math.ceil(remaining/1000)}});
   cooldowns.delete(key);
   const adapter=registry.resolve(name,options);
   const deadline=route==='fallback'?5000:backup?8000:0;
   const active=deadline?AbortSignal.any([signal,AbortSignal.timeout(deadline)]):signal;
   try{
    const result=await interpretInput(input,adapter,{signal:active},{replayLegacySlots:false});
    active.throwIfAborted();
    if(primaryError&&result.metrics?.totalRequests===0&&result.clarification)throw primaryError;
    if(result.commands.length)applyCommands(input.order,result.commands);
    return withMetrics(result,route,primaryError?.metrics,started);
   }catch(error){
    signal.throwIfAborted();
    if(error===primaryError)throw error;
    if(error.cause?.source==='decision'&&error.cause.status===429){
     const delay=error.cause.retryAfter??15;
     cooldowns.set(key,Math.max(now()+delay*1000,cooldowns.get(key)??0));
    }
    throw error;
   }
  }
  try{
   return await run(provider,{...config,model,questionProfile,scheduling,cache},'primary');
  }catch(error){
   signal.throwIfAborted();
   const cause=error.cause;
   const transient=error.name==='TimeoutError'||cause?.source==='decision'&&(
    cause.status===429||cause.status===503&&(cause.upstreamStatus??503)>=500
   );
   if(!backup||!transient)throw error;
   if(input.preview){
    if(cause?.status===429)error.retryFinal=true;
    throw error;
   }
   return run('structured',{...backup,model:backupModel},'fallback',error);
  }
 }
 return {describe:env=>configuration(env,registry).info,decide};
}
