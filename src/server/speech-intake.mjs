import {validSample} from '../domain/speech-sample.mjs';
import {readLimitedJson} from '../limited-json.mjs';

export async function receiveSpeechSample(request,env,admit,json){
  if(request.method!=='POST')return json({error:'Method not allowed'},405);
  const site=request.headers.get('Sec-Fetch-Site');
  if(request.headers.get('Origin')!==new URL(request.url).origin || site && site!=='same-origin')return json({error:'Origin not allowed'},403);
  if(request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!=='application/json')return json({error:'Use application/json'},415);
  const denied=await admit(request,env,'speech');
  if(denied)return denied;
  let sample;
  try{
    sample=await readLimitedJson(request,8192);
  }catch(error){
    return json({error:'Invalid example'},error.status===413?413:400);
  }
  if(!validSample(sample))return json({error:'Invalid example'},400);
  try{
    const receipt=crypto.randomUUID();
    await env.SPEECH_SAMPLES.put('speech:v1:'+receipt,JSON.stringify(sample),{expirationTtl:30*86400});
    return json({accepted:true,receipt},201);
  }catch{
    return json({error:'Sharing unavailable'},503);
  }
}
