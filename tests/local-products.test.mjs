import assert from 'node:assert/strict';
import test from 'node:test';
import menu from '../src/catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {findLocalProduct,localSize} from '../src/domain/local-products.mjs';

test('every catalog name resolves to its original product',()=>{
  for(const product of menu.products){
    const name=product.name.normalize('NFD').replace(/\p{M}|[®™]/gu,'').toLowerCase();
    assert.equal(findLocalProduct(menu,name),product,name);
  }
});

test('spoken menu names preserve form and product identity',()=>{
  for(const [phrase,identity] of [
    ['latte','407:Hot'],['iced latte','407:Iced'],['hot mocha','408:Hot'],
    ['iced white mocha','420:Iced'],['decaf pike place','481:Hot'],
    ['iced coffee','2123863:Iced'],['brown sugar oat milk shaken espresso','2123431:Iced'],
    ['passion tango iced tea','461:Iced'],['strawberry acai lemonade','2122677:Iced'],
    ['caramel frappe','424:Iced'],['vanilla bean creme frappuccino','440:Iced'],
    ['spinach feta wrap','371:Single'],['bacon gouda sandwich','369:Single'],
    ['bacon and gruyere egg bites','2122116:Single'],['tomato mozzarella on focaccia','573:Single'],
    ['grilled cheese','2123039:Single'],['blueberry muffin','2123882:Single'],
    ['dasani','2123597:Packaged'],['ethos water','873068636:Packaged'],
    ['pike place roast','24:Whole-Bean'],['instant veranda blend','860:VIA'],
  ])assert.equal(findLocalProduct(menu,phrase)?.identity,identity,phrase);
});

test('quantities allow pluralized names',()=>{
  for(const [phrase,identity] of [
    ['pike place coffees','480:Hot'],['birthday cake pops','784:Single'],
    ['iced chais','466:Iced'],['hot chocolates','471:Hot'],['cheese danishes','1040:Single'],
    ['bacon gouda sandwiches','369:Single'],['egg white bites','2122117:Single'],
  ])assert.equal(findLocalProduct(menu,phrase,2)?.identity,identity,phrase);
  assert.equal(findLocalProduct(menu,'lattes'),undefined);
});

test('ambiguous aliases, missing products and trailing customizations decline',()=>{
  for(const phrase of ['tea','cake pop','water','frappe','cold brew with vanilla','hot pink drink','grande latte']){
    assert.equal(findLocalProduct(menu,phrase),undefined,phrase);
  }
  const mocha=menu.products.find(product=>product.identity==='408:Hot');
  const other={...mocha,name:'Mocha',identity:'other:Hot'};
  assert.equal(findLocalProduct({products:[mocha,other]},'mocha'),undefined);
  assert.equal(findLocalProduct({products:[other]},'mocha'),other);
  assert.equal(findLocalProduct({products:[other]},'latte'),undefined);
  const berries={...other,name:'Berries',identity:'berries:Hot'};
  const berry={...other,name:'Berry',identity:'berry:Hot'};
  assert.equal(findLocalProduct({products:[berry,berries]},'berries',2),undefined);
});

test('spoken size words map to menu codes',()=>{
  for(const [word,size] of [['small','Tall'],['medium','Grande'],['large','Venti'],['trenta','Trenta'],['kids','Kids'],['double','Double'],['regular',undefined]]){
    assert.equal(localSize(word),size,word);
  }
});
