import directory from './data/starbucks-menu-directory.json' with {type:'json'};

const modifiers=['oat milk','almond milk','soy milk','decaf','caramel drizzle','vanilla','cold foam','halve the milk','half the syrup','extra shot','ristretto','light ice','no foam'];
const commonDrinks=['Americano','latte','cold brew','macchiato','mocha','cappuccino','espresso','shaken espresso','matcha','chai','Caramel Macchiato','Pike Place','Frappuccino'];

export function buildVoicePrompts(products){
 const drinks=products.filter(p=>p.productType==='Beverage');
 const names=drinks.map(p=>p.name.replace(/[®™]/gu,'').replace(/^Iced /iu,'').trim());
 const sizes=drinks.flatMap(p=>p.sizes.map(s=>s.sizeCode)).filter(size=>/^[a-z]+$/i.test(size));
 const terms=new Map();
 const offered=names.join(' ').toLowerCase();
 const common=commonDrinks.filter(name=>offered.includes(name.toLowerCase()));
 for(const term of [...modifiers,...common,...sizes,...names.sort((a,b)=>a.length-b.length)]){
  if(!term||term.length>48||terms.size>=100)continue;
  const key=term.toLowerCase();
  if(terms.has(key))continue;
  if(JSON.stringify([...terms.values(),term]).length>2000)break;
  terms.set(key,term);
 }
 return [...terms.values()];
}
export const voicePrompts=buildVoicePrompts(directory.products);
