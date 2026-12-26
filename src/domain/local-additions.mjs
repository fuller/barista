import {canWarm} from './food-preparation.mjs';
import {readCount} from './drink-requests.mjs';
import {blackCoffee,unverifiedMenuInstructions} from './menu-order-instructions.mjs';
import {findLocalProduct, localSize, productById} from './local-products.mjs';
import {localInstructions} from './local-modifiers.mjs';

const portion = /^(slice|order|bottle|piece)s? of (?:(?:the|that) )?/;
const milkPrefix = /^((?:iced |hot )?)((?:oat|soy|almond|coconut|whole|nonfat|skim) ?milk) (.+)$/;
const separator = /, (?:and )?| and | plus /g;
const lead = /^(?:(?:i|we)(?:'ll| will) (?:take|do|have|get|grab|try|go with|start with)|we're getting|i(?:'d| would) (?:like|love)|(?:let me|lemme) (?:get|have|do|grab)|let's (?:do|go with)|(?:i'm|we're) (?:gonna|going to) (?:have|get|do|take|go with)|need|make me|i (?:need|want)|add|throw in|get me|give me|gimme|order) /;

function productHead(head,menu,quantity) {
  const exact=findLocalProduct(menu,head,quantity);
  if(exact)return {product:exact};
  const flavored=/^((?:iced |hot )?)(vanilla|hazelnut|caramel|oat|soy|almond|coconut|nonfat|skim) ((?:caffe )?(?:latte|cappuccino|mocha|flat white|chai|matcha)s?)$/.exec(head);
  if(flavored){
    const name=flavored[2];
    const extra=name+(/^(vanilla|hazelnut|caramel)$/.test(name)?' syrup':' milk');
    return {product:findLocalProduct(menu,flavored[1]+flavored[3],quantity),extra};
  }
  const prefix=milkPrefix.exec(head);
  if(prefix)return {product:findLocalProduct(menu,prefix[1]+prefix[3],quantity),extra:prefix[2]};
}

function single(phrase,text,menu) {
  let body=phrase.replace(lead,'').replace(/^please /,'').replace(/,? (?:please|thanks|thank you|to go)$/,'');
  body=body.replace(/, please, /,', ').replace(/,? today$/,'');
  body=body.replace(/^(?:some |a glass of )/,'')
    .replace(/^(.*)espresso over ice$/,'$1iced espresso')
    .replace(/^(two .+), both black$/,'$1 black')
    .replace(/, black, (no|light|extra) ice$/,', $1 ice, black')
    .replace(/^(?:a )?couple (?:of )?/,'two ')
    .replace(/, (?:the )?(\w+) size$/,', $1')
    .replace(/\b(green|black|passion tango) iced tea\b/,'iced $1 tea')
    .replace(/\bregular (americano|latte|cappuccino)$/,'$1')
    .replace(/, just black$/,', black')
    .replace(/^another /,'a ').replace(/ for (?:her|him|them)$/,'')
    .replace(/^two (.+), both (small|medium|large|tall|grande|venti)( with .+)$/,'two $2 $1$3')
    .replace(/^(.+?), (small|medium|large|tall|grande|venti|trenta), (.+)$/,'$1, $2 with $3')
    .replace(/ for my (?:son|daughter|kid|wife|husband|partner|friend|brother|sister)$/,'')
    .replace(/^(.+?), (hot|iced), (with .+)$/,'$1 $3, $2')
    .replace(/^(.+?)(?: in an? |, )(small|medium|large|tall|grande|venti|trenta)(?: size)?(,? with .+)?$/,(_,name,size,tail='')=>{
      const main=name.replace(/^(?:an?|one|the) /,'');
      return size+' '+main+tail;
    });
  const roast=/^((?:(?:a|one) )?(?:(?:small|medium|large|tall|grande|venti|short) )?(?:hot )?(?:black )?coffee), ((?:decaf )?pike(?: place)?(?: roast)?(?: coffee)?)$/.exec(body);
  if(roast){
    if(roast[2].startsWith('decaf'))return;
    body=roast[1];
  }
  body=body.replace(/^(two|three|four|five|six|[2-9]) of (?:the|those) /,'$1 ')
    .replace(/^((?:two|2) .+?) (?:on|in|for) (?:both|each|either)$/,'$1')
    .replace(/^(.* refresher)(?:, the regular one)? with water$/,'$1')
    .replace(/^([^,]+) (hot|iced)( with .+)?$/,(_,name,form,tail='')=>name+tail+', '+form)
    .replace(/^one of those /,'one of the ');
  const plural=body.startsWith('one of the ');
  if(plural)body=body.slice('one of the '.length);
  const pair=/^two (.+), both (hot|iced)( with .+)?$/.exec(body);
  if(pair)body='two '+pair[1]+(pair[3]??'')+', '+pair[2];
  const form=/, (hot|iced)$/.exec(body);
  if(form)body=body.slice(0,form.index);
  const warm=/,? (?:warmed|heated)(?: up)?$/.test(body);
  if(warm)body=body.replace(/,? (?:warmed|heated)(?: up)?$/,'');
  const black=/,? black$/.test(body);
  if(black)body=body.replace(/,? black$/,'');
  const count=/^(a|an|one|two|three|four|five|six|seven|eight|nine|ten|[1-9]\d?|100) /.exec(body);
  if(plural && count)return;
  const quantity=count?readCount(count[1]):1;
  if(count)body=body.slice(count[0].length);
  body=body.replace(/^the /,'').replace(/^grand day (?=(?:ice[d]? )?(?:oat (?:meal|milk) )?(?:latte|mocha|americano)\b)/,'grande ');
  const unit=portion.exec(body);
  if(unit)body=body.slice(unit[0].length);
  body=body.replace(/^(.*egg bites) order$/,'$1');
  body=body.replace(/^(hot|iced) (small|medium|large|short|tall|grande|venti|trenta|solo|doppio|single|double|triple|quad) /,'$2 $1 ');
  if(/(?:,| (?:and|plus))$/.test(body))return;
  body=body.replace(/^([^,]+), (small|medium|large|tall|grande|venti|trenta)(?=, |$)/,'$2 $1');
  const requested=localSize(body.split(' ')[0]);
  const size=requested && !findLocalProduct(menu,body,quantity)?requested:undefined;
  if(size)body=body.slice(body.indexOf(' ')+1);
  if(size)body=body.replace(/^pike place roast$/,'pike place');
  body=body.replace(/^(hot |iced )?black (?=americano$|pike(?: place)?$|cold brew$)/,'$1');
  if(!count && !size && /^americana?$/.test(body))return;
  body=body.replace(/^ice (?=(?:oat (?:meal|milk) )?(?:latte|mocha|americano|coffee|chai|matcha|caramel macchiato)\b)/,'iced ')
    .replace(/^(iced |hot )?oat meal (?=latte\b)/,'$1oat milk ')
    .replace(/^(iced |hot )?americana?$/,'$1americano');
  if(form && !/^(iced|hot) /.test(body))body=form[1]+' '+body;
  const copies=plural?2:quantity;
  let head=productHead(body,menu,copies);
  const notes=[];
  if(!head?.product){
    const lemonade=/^(.+ with (?:lemonade|vanilla sweet cream))( and | with |, (?:with )?)(.+)$/.exec(body);
    const split=lemonade?{index:lemonade[1].length,0:lemonade[2]}:/, (?:with )?| with | (?=without )/.exec(body);
    if(!split)return;
    head=productHead(body.slice(0,split.index),menu,copies);
    let tail=body.slice(split.index+split[0].length);
    if(quantity===2)tail=tail.replace(/^both (?:with )?/,'');
    notes.push(...tail.split(separator).map(note=>note.replace(/^with /,'')));
  }
  const {product,extra}=head??{};
  if(!product || (size && !product.sizes.some(s=>s.sizeCode===size)))return;
  if(form && product.formCode.toLowerCase()!==form[1])return;
  if(warm && !canWarm(product))return;
  if(black && (!blackCoffee(product) || notes.some(note=>!/^(?:light|no|extra) ice$/.test(note))))return;
  if(unit?.[1]==='bottle' && product.formCode!=='Packaged')return;
  if((unit?.[1]==='slice'||unit?.[1]==='piece') && !/loaf|cake|bread/i.test(product.name))return;
  if(extra)notes.unshift(extra);
  for(const [i,note] of notes.entries()){
    if(/^(?:vanilla|hazelnut|sugar free vanilla|sugar-free vanilla)$/.test(note))notes[i]=note+' syrup';
    if(note==='dry' && product.identity==='409:Hot')notes[i]='extra foam';
  }
  if(product.identity.startsWith('413:')){
    for(const [i,note] of notes.entries())if(/^(?:extra|no|light) drizzle$/.test(note))notes[i]=note.replace('drizzle','caramel drizzle');
  }
  if(notes.length && product.productType!=='Beverage')return;
  const item={identity:product.identity,name:product.name,size:size??null,quantity};
  let instructions=[];
  if(notes.length){
    const spoken=/\bwith\b/i.test(text)?text:undefined;
    instructions=localInstructions(item,notes,undefined,spoken);
  }else if(warm)instructions=['warmed'];
  else if(!unverifiedMenuInstructions({...item,instructions:[text]},product).length)instructions=[text];
  if(!instructions)return;
  return {command:{type:'add-menu',identity:item.identity,...(size?{size}:{}),quantity,instructions},
    drink:product.productType==='Beverage',modified:notes.length>0};
}

export function localAdditions(phrase,text,menu) {
  if(/(?:,| (?:and|plus))$/.test(phrase))return null;
  const repair=/^(.*?)(?:, | [—-] | )(?:actually|(?:no )?wait|sorry|i mean),? (?:just )?(?:make (?:it|that) )?(?:an? )?(\w+)(?: instead)?$/.exec(phrase);
  if(repair){
    const size=localSize(repair[2]);
    if(!size)return null;
    const original=single(repair[1],repair[1],menu);
    if(!original?.drink || original.command.quantity!==1)return null;
    const resized=repair[1].replace(lead,'').replace(/^(?:(?:a|an|one) )?(?:(?:short|small|tall|medium|grande|large|venti|trenta) )?/,repair[2]+' ');
    const next=single(resized,resized,menu);
    if(next?.command.identity!==original.command.identity || next.command.size!==size)return null;
    return [next.command];
  }
  const pair=/^two (.+), one (hot|iced) and one (hot|iced)$/.exec(phrase);
  if(pair){
    const group=single('two '+pair[1],phrase,menu);
    if(!group?.drink || group.modified || /^(?:\w+ )?(?:hot|iced) /.test(pair[1]))return null;
    const [id]=group.command.identity.split(':');
    const both=pair.slice(2).map(form=>{
      const identity=id+(form==='hot'?':Hot':':Iced');
      if(!menu.products.some(p=>p.identity===identity && (!group.command.size || p.sizes.some(s=>s.sizeCode===group.command.size))))return null;
      return {...group.command,identity,quantity:1,instructions:[]};
    });
    return both.every(Boolean)?both:null;
  }
  const sharedSize=/,? both (small|medium|large|tall|grande|venti|trenta)$/.exec(phrase);
  if(sharedSize){
    const clauses=phrase.slice(0,sharedSize.index);
    if(/\bboth\b/.test(clauses))return null;
    const commands=localAdditions(clauses,clauses,menu);
    const size=localSize(sharedSize[1]);
    if(!commands || commands.reduce((count,c)=>count+c.quantity,0)!==2)return null;
    if(commands.some(c=>c.size || unverifiedMenuInstructions({...c,size:null},productById(menu,c.identity)).length
      || !productById(menu,c.identity)?.sizes.some(s=>s.sizeCode===size)))return null;
    return commands.map(c=>({...c,size,instructions:[]}));
  }
  const boundary=/(?:,? (?:and|plus) )(?=an? (?:short|tall|grande|venti|trenta|small|medium|large) )/;
  const identical=!boundary.test(phrase) && single(phrase,text,menu);
  if(identical)return [identical.command];
  const shared=/,? both (hot|iced)$/.exec(phrase);
  if(shared)phrase=phrase.slice(0,shared.index);
  if(/\bcoffee, (?:the )?(?:decaf )?pike\b/.test(phrase)){
    if(/\bcoffee, (?:the )?decaf pike\b/.test(phrase))return null;
    phrase=phrase.replace(/\bcoffee, (?:the )?pike(?: place)?(?: roast)?(?: coffee)?(?=,| and |$)/g,'coffee');
  }
  const breaks=[...phrase.matchAll(/, (?:(?:and|plus) )?| and | plus | with (?=(?:an?|one|two) (?:small|medium|large|tall|grande|venti) )/g)];
  if(!breaks.length || breaks.length>8)return null;
  const lines=[];
  let start=0;
  while(start<phrase.length && lines.length<4){
    let line;
    const rest=phrase.slice(start);
    const next=boundary.exec(rest);
    const limit=next?start+next.index:phrase.length;
    const ends=breaks.filter(b=>b.index<=limit).map(b=>b.index).reverse();
    if(start && !next)ends.unshift(phrase.length);
    for(const end of ends){
      if(end<=start)break;
      const part=phrase.slice(start,end);
      line=single(part,part,menu);
      if(line && breaks.some(b=>b.index===end && b[0]===' with ') && line.drink)line=null;
      if(line){
        lines.push(line);
        start=end+(breaks.find(b=>b.index===end)?.[0].length??0);
        break;
      }
    }
    if(!line)return null;
  }
  if(start!==phrase.length || lines.length<2)return null;
  const drinks=lines.filter(line=>line.drink);
  if(shared && (lines.length!==2 || drinks.length!==2 || drinks.some(line=>!line.command.identity.toLowerCase().endsWith(':'+shared[1]))))return null;
  if(drinks.length>1 && drinks.some(line=>line.modified) && !drinks.every(line=>line.modified)){
    if(!drinks.every(line=>line.command.size) || drinks.at(-1).modified)return null;
  }
  return lines.map(line=>line.command);
}
