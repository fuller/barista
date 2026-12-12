const numbers={a:1,an:1,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
const normalize=value=>value.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[®™]/g,'').replace(/\s+/g,' ').trim();

function isPlainOrder(text,shape,product){
 if(!product)return false;
 let value=normalize(text).replace(/[.!?]+$/,'').trim();
 value=value.replace(/^(?:can i (?:get|have)|could i (?:get|have)|i would like|i'd like|i want|add|order) /,'');
 value=value.replace(/^please /,'').replace(/ please$/,'');
 const count=value.match(/^(a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) /);
 if(count){
  if((numbers[count[1]]??Number(count[1]))!==shape.quantity)return false;
  value=value.slice(count[0].length);
 }else if(shape.quantity!==1)return false;

 const sizes=product.sizes.map(size=>normalize(size.sizeCode));
 const size=sizes.find(size=>value.startsWith(size+' '));
 const defaultSize=normalize(product.defaultSize?.displayName??'');
 if(size){
  if((shape.size===null?defaultSize:normalize(shape.size))!==size)return false;
  value=value.slice(size.length+1);
 }else if(shape.size!==null&&normalize(shape.size)!==defaultSize)return false;

 const names=[normalize(product.name)];
 if(product.identity==='407:Hot')names.push('latte','hot latte','hot caffe latte');
 if(product.identity==='407:Iced')names.push('iced latte');
 return names.some(name=>value===name||shape.quantity>1&&value===name+'s');
}

export function unverifiedMenuInstructions(item,findProduct){
 return item.instructions.filter((text,index)=>{
  const shape=item.instructionOrigins?.[index]??item;
  return shape.identity!==item.identity||!isPlainOrder(text,shape,findProduct(item.identity));
 });
}
