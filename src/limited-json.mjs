export const MAX_CART_BYTES=65536;

export async function readLimitedJson(message,limit=MAX_CART_BYTES){
 const reader=message.body?.getReader();
 if(!reader)throw new Error('Missing JSON body');
 let size=0;
 const decoder=new TextDecoder('utf-8',{fatal:true});
 let text='';
 for(;;){
  const {done,value}=await reader.read();
  if(done)break;
  size+=value.byteLength;
  if(size>limit){
   await reader.cancel();
   throw Object.assign(new Error('Request is too large'),{status:413});
  }
  text+=decoder.decode(value,{stream:true});
 }
 return JSON.parse(text+decoder.decode());
}
