import test from 'node:test';
import assert from 'node:assert/strict';
import directory from '../src/catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {createOrder,applyCommands} from '../src/domain/order.mjs';
import {quoteOrder} from '../src/domain/pricing.mjs';
import {DEMO_PRICE_BOOK,getDemoMenuPrice,quoteDemoOrder,validateDemoPriceBook} from '../src/domain/demo-pricing.mjs';
import {getMenuRecipe} from '../src/catalog/menu-recipes.mjs';

const product=directory.products.find(p=>p.identity==='407:Hot');
const menu=(size=null,quantity=1,instructions=[])=>applyCommands(createOrder(),[{type:'add-menu',identity:product.identity,size,quantity,instructions}]);

test('stored demo book covers every recorded item and every offered size',()=>{
 assert.equal(directory.products.length,313);assert.equal(Object.keys(DEMO_PRICE_BOOK.products).length,313);
 assert.equal(directory.products.reduce((count,p)=>count+p.sizes.length,0),789);
 assert.equal(DEMO_PRICE_BOOK.menuVersion,directory.version);assert.equal(validateDemoPriceBook(DEMO_PRICE_BOOK),DEMO_PRICE_BOOK);
 for(const p of directory.products){assert.ok(Number.isSafeInteger(getDemoMenuPrice(p)));assert.ok(getDemoMenuPrice(p)>=0);assert.equal(getDemoMenuPrice(p),getDemoMenuPrice(p.identity));for(const size of p.sizes)assert.ok(Number.isSafeInteger(getDemoMenuPrice(p,size.sizeCode)),p.identity+' '+size.sizeCode);}
});
test('demo menu size and quantity produce immediate integer-cent line and subtotal',()=>{
 const order=menu('Tall',3),quote=quoteDemoOrder(order),unit=getDemoMenuPrice(product,'Tall');
 assert.equal(quote.items[0].unitCents,unit);assert.equal(quote.items[0].totalCents,unit*3);assert.equal(quote.subtotalCents,unit*3);assert.equal(quote.items[0].lines.reduce((n,l)=>n+l.amountCents,0),unit);
 assert.equal(quote.source,'demo');assert.equal(quote.estimated,true);assert.equal(quote.currency,'USD');assert.equal(quote.taxCents,null);assert.equal(quote.totalCents,null);assert.match(quote.provenance,/not verified store prices/);
});
test('default and explicit source sizes use stored values rather than a live request',()=>{
 assert.equal(quoteDemoOrder(menu()).items[0].unitCents,DEMO_PRICE_BOOK.products[product.identity].defaultCents);
 assert.equal(quoteDemoOrder(menu('Tall')).items[0].unitCents,DEMO_PRICE_BOOK.products[product.identity].sizes.Tall);
});
test('stored default prices agree with the source size, including espresso aliases and single-size items',()=>{
 for(const p of directory.products){
  const size=getMenuRecipe(p.identity,null)?.sizeCode??p.sizes.find(size=>size.sizeCode===p.defaultSize?.displayName)?.sizeCode??p.sizes[0].sizeCode;
  assert.equal(getDemoMenuPrice(p),getDemoMenuPrice(p,size),p.identity);
 }
 for(const identity of ['407:Hot','410:Hot','41392:Iced','367:Single']){
  const inconsistent=structuredClone(DEMO_PRICE_BOOK);
  inconsistent.products[identity].defaultCents++;
  assert.throws(()=>validateDemoPriceBook(inconsistent),/Invalid demo price book/,identity);
 }
});
test('a directory with a different known default uses that size for both base price and included extras',()=>{
 const alternate=structuredClone(directory);
 alternate.products.find(p=>p.identity===product.identity).defaultSize={sku:getMenuRecipe(product.identity,'Tall').sku,displayName:'Tall'};
 const implicit=menu(null,2,['three shots']);
 const explicit=menu('Tall',2,['three shots']);
 assert.deepEqual(quoteDemoOrder(implicit,{directory:alternate}),quoteDemoOrder(explicit,{directory:alternate}));
 const missing=structuredClone(alternate);
 missing.products.find(p=>p.identity===product.identity).defaultSize=null;
 assert.equal(quoteDemoOrder(implicit,{directory:missing}).subtotalCents,null);
 assert.equal(quoteDemoOrder(explicit,{directory:missing}).subtotalCents,1450);
});
test('confirming a source-only cart preserves its demo estimate',()=>{
 const order=menu(),before=quoteDemoOrder(order),confirmed=applyCommands(order,[{type:'confirm'}]);
 assert.deepEqual(quoteDemoOrder(confirmed),before);
});
test('legacy modifier estimates and generic menu prices combine without changing legacy pricing',()=>{
 const legacy=applyCommands(createOrder(),[{type:'add',productId:'latte',changes:{shots:3}}]);const before=quoteOrder(legacy);
 const mixed=applyCommands(legacy,[{type:'add-menu',identity:product.identity,size:'Venti',quantity:2}]),quote=quoteDemoOrder(mixed);
 assert.equal(quote.items[0].unitCents,before.items[0].unitCents);assert.equal(quote.subtotalCents,before.subtotalCents+2*getDemoMenuPrice(product,'Venti'));assert.equal(quote.totalCents,null);assert.deepEqual(quoteOrder(legacy),before);
});
test('recognized shot instructions add an estimate while preserving customization caution',()=>{
 const quote=quoteDemoOrder(menu(null,1,['oat milk and three shots']));assert.equal(quote.items[0].unitCents,getDemoMenuPrice(product)+125);assert.match(quote.provenance,/Customizations may change price/);assert.match(quote.items[0].lines[0].label,/Customizations may change price/);
});
test('unknown identities and sizes never inherit an unrelated demo amount',()=>{
 for(const change of [{identity:'unknown:Hot'},{size:'not-a-size'}]){const order=menu();Object.assign(order.menuItems[0],change);const quote=quoteDemoOrder(order);assert.equal(quote.items[0].unitCents,null);assert.equal(quote.subtotalCents,null);assert.equal(quote.totalCents,null);assert.equal(quote.unpricedItemCount,1);}
 assert.equal(getDemoMenuPrice('unknown:Hot'),null);assert.equal(getDemoMenuPrice(product,'not-a-size'),null);assert.equal(getDemoMenuPrice('__proto__'),null);
});
test('mixed known and unknown lines preserve known estimated subtotal but suppress full totals',()=>{
 const order=menu();order.menuItems.push({...order.menuItems[0],id:'menu-2',identity:'new:Single',quantity:2});order.nextId=3;const quote=quoteDemoOrder(order);
 assert.equal(quote.pricedSubtotalCents,getDemoMenuPrice(product));assert.equal(quote.unpricedItemCount,2);assert.equal(quote.subtotalCents,null);assert.equal(quote.taxCents,null);assert.equal(quote.totalCents,null);
});
test('demo calculations never mutate the cart, directory or price book',()=>{
 const order=menu('Tall',2,['extra foam']),saved=structuredClone(order),book=structuredClone(DEMO_PRICE_BOOK),snapshot=structuredClone(directory);quoteDemoOrder(order);assert.deepEqual(order,saved);assert.deepEqual(DEMO_PRICE_BOOK,book);assert.deepEqual(directory,snapshot);
});
test('invalid price books reject missing entries, invalid cents and inconsistent menu metadata',()=>{
 for(const mutate of [b=>{delete b.products[product.identity]},b=>{b.products[product.identity].defaultCents=-1},b=>{b.products[product.identity].sizes.Tall=1.5},b=>{b.currency='CAD'},b=>{b.menuVersion='other'}]){const book=structuredClone(DEMO_PRICE_BOOK);mutate(book);assert.throws(()=>validateDemoPriceBook(book));}
});
test('malformed quantities and duplicate IDs fail rather than displaying misleading prices',()=>{
 for(const value of [0,1.5,101,NaN]){const order=menu();order.menuItems[0].quantity=value;assert.throws(()=>quoteDemoOrder(order));}
 const order=menu();order.menuItems.push({...order.menuItems[0]});assert.throws(()=>quoteDemoOrder(order));assert.throws(()=>quoteDemoOrder({}));
});
test('empty demo cart has a zero estimated subtotal and no fabricated tax or total',()=>{const quote=quoteDemoOrder(createOrder());assert.equal(quote.subtotalCents,0);assert.equal(quote.taxCents,null);assert.equal(quote.totalCents,null);assert.equal(quote.estimated,true);});

test('voice latte corrections price the resolved extra shot without charging for less milk or no foam',()=>{
 let order=menu(null,1,['one latte']);
 for(const [instruction,expected] of [['add an extra shot',650],['halve the milk',650],['remove the foam',650],['remove the extra shot',525]]){
  order=applyCommands(order,[{type:'update-menu',itemId:order.menuItems[0].id,changes:{instructions:[...order.menuItems[0].instructions,instruction]}}]);
  const quote=quoteDemoOrder(order);
  assert.equal(quote.items[0].unitCents,expected,instruction);
  assert.equal(quote.subtotalCents,expected);
  assert.equal(quote.items[0].lines.reduce((sum,line)=>sum+line.amountCents,0),expected);
  assert.equal(quote.estimated,true);assert.equal(quote.totalCents,null);
 }
});
test('absolute shot counts use each size recipe and apply the surcharge per drink',()=>{
 for(const [identity,size,total,expectedExtra] of [['407:Hot','Tall',3,2],['407:Hot','Grande',3,1],['407:Iced','Venti',3,0]]){
  const order=applyCommands(createOrder(),[{type:'add-menu',identity,size,quantity:2,instructions:[`${total} shots`]}]);
  const quote=quoteDemoOrder(order),unit=getDemoMenuPrice(identity,size)+expectedExtra*125;
  assert.equal(quote.items[0].unitCents,unit);assert.equal(quote.subtotalCents,unit*2);
 }
});
test('extra shots and added cold foam use demo modifier rates and corrections replace earlier requests',()=>{
 for(const [instructions,surcharge] of [[['two extra shots'],250],[['9 extra shots'],1125],[['add cold foam'],125],[['add cold foam','remove cold foam'],0],[['two extra shots','three shots'],125],[['add an extra shot','normal shots'],0],[['do not add an extra shot'],0],[['say "add an extra shot"'],0],[['extra foam','half milk'],0],[['add an extra shot','without the extra shot'],0],[['add cold foam','without cold foam'],0],[['extra cold foam','regular cold foam'],125]]){
  assert.equal(quoteDemoOrder(menu(null,1,instructions)).items[0].unitCents,525+surcharge,JSON.stringify(instructions));
 }
});
test('food and packaged items keep their base estimate for unresolved drink-only requests',()=>{
 for(const product of directory.products.filter(product=>product.productType!=='Beverage'||product.formCode==='Packaged')){
  const order=applyCommands(createOrder(),[{type:'add-menu',identity:product.identity,instructions:['add an extra shot','add cold foam']}]);
  const quote=quoteDemoOrder(order);assert.equal(quote.items[0].unitCents,getDemoMenuPrice(product));assert.match(quote.provenance,/Customizations may change price/);
 }
});
test('unsupported numeric shot requests do not introduce unsafe money or discounts',()=>{
 for(const text of ['999999999999999999999 extra shots','no shots','one shot','extra shots']){
  const quote=quoteDemoOrder(menu(null,1,[text]));assert.equal(quote.items[0].unitCents,525);assert.equal(quote.totalCents,null);
 }
});

test('catalog ingredient names and requested portions add distinct per-drink estimates',()=>{
 const order=menu(null,2,['add two pumps of vanilla syrup to the latte and one pump of white chocolate mocha sauce', 'add two scoops of matcha powder and caramel drizzle','add vanilla sweet cream cold foam and three packets of stevia']);
 const quote=quoteDemoOrder(order);
 assert.equal(quote.items[0].unitCents,875);
 assert.equal(quote.subtotalCents,1750);
 assert.deepEqual(quote.items[0].lines.slice(1).map(line=>line.amountCents).sort((a,b)=>a-b),[25,40,60,100,125]);
});

test('ingredient corrections update prior quantities and keep included recipe portions in the base',()=>{
 const quote=(instructions)=>{
  const order=applyCommands(createOrder(),[{type:'add-menu',identity:'408:Hot',size:'Grande',instructions}]);
  return quoteDemoOrder(order).items[0].unitCents-getDemoMenuPrice('408:Hot','Grande');
 };
 assert.equal(quote(['four pumps of mocha sauce','whipped cream']),0);
 assert.equal(quote(['add two pumps of mocha sauce','remove one pump of mocha sauce']),25);
 assert.equal(quote(['no mocha sauce or whipped cream']),0);
 assert.equal(quote(['replace mocha sauce with two pumps of caramel sauce','no caramel sauce','regular mocha sauce']),0);
 assert.equal(quote(['swap mocha sauce for two pumps of caramel sauce']),50);
 assert.equal(quote(['extra whipped cream','regular whipped cream']),0);
});

test('removals are scoped to the requested ingredient and quoted or negated text does not add a charge',()=>{
 const lines=quoteDemoOrder(menu(null,1,[
  'add vanilla syrup and salted caramel cold foam',
  'remove the vanilla syrup from the latte',
  'do not add caramel syrup or cinnamon powder',
  'say "add two scoops of vanilla bean powder"',
  'I wonder if I should add cookie crumble topping',
  'add magic sprinkles',
 ])).items[0].lines;
 assert.equal(lines.length,2);
 assert.equal(lines[1].amountCents,125);
 assert.match(lines[1].label,/salted caramel/i);
});

test('a named cold foam correction charges only the final foam',()=>{
 const lines=quoteDemoOrder(menu(null,1,[
  'add vanilla sweet cream cold foam', 'replace the vanilla sweet cream cold foam with extra chocolate cold foam',
 ])).items[0].lines;
 assert.equal(lines.length,2);
 assert.equal(lines[1].amountCents,250);
 assert.match(lines[1].label,/chocolate/i);
});

test('ordered absolute and relative shot instructions combine against the size recipe',()=>{
 const quote=quoteDemoOrder(menu('Tall',1,['three shots','add an extra shot to the latte','remove two shots']));
 assert.equal(quote.items[0].unitCents,getDemoMenuPrice(product,'Tall')+125);
});

test('unavailable recipe quantities leave absolute and alternative requests unpriced',()=>{
 const item=directory.products.find(product=>product.name==='Peppermint Mocha'&&product.formCode==='Hot');
 const order=applyCommands(createOrder(),[{type:'add-menu',identity:item.identity,instructions:[
  'four pumps of mocha sauce','extra peppermint syrup','add vanilla syrup or hazelnut syrup','add two pumps of caramel sauce','add three extra espresso shots',
 ]}]);
 const quote=quoteDemoOrder(order);
 assert.equal(quote.items[0].unitCents,getDemoMenuPrice(item)+445);
 assert.match(quote.provenance,/Customizations may change price/);
});

test('explicit totals override earlier additives even when phrased with add',()=>{
 const order=applyCommands(createOrder(),[{type:'add-menu',identity:'408:Hot',size:'Grande',instructions:[
  'add two pumps of mocha sauce','add three pumps of mocha sauce total',
 ]}]);
 assert.equal(quoteDemoOrder(order).items[0].unitCents,getDemoMenuPrice('408:Hot','Grande'));
});

test('espresso shot removals recognize the same nouns as additions',()=>{
 for(const removal of ['no espresso shots','without espresso shots','without the extra espresso shot','regular espresso shots']){
  const quote=quoteDemoOrder(menu(null,1,['add one espresso shot',removal]));
  assert.equal(quote.items[0].unitCents,getDemoMenuPrice(product),removal);
 }
});

test('full-menu defaults credit the included syrup and topping in the exact ordered size', () => {
  for (const [size, extra] of [['Tall', 20], ['Grande', 0]]) {
    const order = applyCommands(createOrder(), [{
      type: 'add-menu', identity: '2121215:Hot', size,
      instructions: ['4 pumps of vanilla syrup', 'regular velvet mascarpone cold foam', 'regular cocoa cookie dusting'],
    }]);
    assert.equal(quoteDemoOrder(order).items[0].unitCents, getDemoMenuPrice('2121215:Hot', size) + extra);
  }
});

test('an earlier unrecognized named order cannot establish a charge after changing the product',()=>{
 const initial=menu('Grande',1,['one mocha with an extra shot']);
 assert.equal(quoteDemoOrder(initial).subtotalCents,getDemoMenuPrice(product,'Grande'));
 const replaced=applyCommands(initial,[{type:'update-menu',itemId:initial.menuItems[0].id,changes:{identity:'408:Hot'}}]);
 const quote=quoteDemoOrder(replaced);
 assert.equal(quote.subtotalCents,getDemoMenuPrice('408:Hot','Grande'));
 assert.match(quote.provenance,/Customizations may change price/);
});
