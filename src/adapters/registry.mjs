import {createStructuredDecisionAdapter} from './structured-decision.mjs';
import {createMenuDeciderAdapter} from './menu-decider.mjs';

const decider={
 configure(env){return env.OPENROUTER_API_KEY?{apiKey:env.OPENROUTER_API_KEY}:null;},
 create:createMenuDeciderAdapter
};

export function createRegistry(factories={}){
 const providers={decider,structured:{configure:decider.configure,create:createStructuredDecisionAdapter},...factories};
 const has=provider=>Object.hasOwn(providers,provider);
 return {
  has,
  configure(provider,env){
   if(!has(provider))return null;
   const entry=providers[provider];
   return typeof entry==='function'?{}:entry.configure(env);
  },
  resolve(provider,config){
   if(!has(provider))throw new Error('Unknown decision provider');
   const entry=providers[provider];
   const adapter=typeof entry==='function'?entry(config):entry.create(config);
   if(typeof adapter?.interpretTurn!=='function')throw new Error('Invalid decision adapter');
   return adapter;
  }
 };
}
