import assert from 'node:assert/strict';
import test from 'node:test';
import menu from '../src/catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {findLocalProduct} from '../src/domain/local-products.mjs';
import {interpretLocal} from '../src/domain/local-interpreter.mjs';
import {createOrder} from '../src/domain/order.mjs';

test('spoken roast names select brewed coffee and preserve packaged bean names',()=>{
  for(const [name,id] of [
    ['blonde roast','873068625:Hot'],['hot dark roast','479:Hot'],['featured dark roast','479:Hot'],
    ['drip','480:Hot'],['regular pike','480:Hot'],['decaf roast','481:Hot'],
    ['pike place roast','24:Whole-Bean'],['decaf pike place roast','25:Whole-Bean'],
  ])assert.equal(findLocalProduct(menu,name)?.identity,id,name);
});

test('frapp abbreviations keep coffee and creme variants distinct',()=>{
  for(const [name,id] of [
    ['caramel ribbon crunch','1044:Iced'],['mocha cookie crumble','956:Iced'],
    ['vanilla bean frapp','440:Iced'],['matcha frappe','439:Iced'],['strawberry frap','2122724:Iced'],
    ['pistachio frapp','2123364:Iced'],['pistachio creme frapp','2123365:Iced'],
  ])assert.equal(findLocalProduct(menu,name)?.identity,id,name);
});

test('drink and packaged names retain defining flavors and form',()=>{
  for(const [name,id] of [
    ['green tea lemonade','460:Iced'],['peach green tea with lemonade','2123074:Iced'],
    ['strawberry acai refresher with lemonade','2122677:Iced'],['iced london fog tea latte','477:Iced'],
    ['cold brew with vanilla sweet cream','2121859:Iced'],['chai tea latte','466:Hot'],
    ['waiakea water','34920:Packaged'],['raspberry lime sparkling water','2122638:Packaged'],
    ['tree top apple juice','28822:Packaged'],['horizon chocolate milk','2121286:Packaged'],
  ])assert.equal(findLocalProduct(menu,name)?.identity,id,name);
});

test('food nicknames work in mixed orders without splitting ingredient lists',()=>{
  for(const [name,id] of [
    ['double smoked bacon','2121219:Single'],['sausage egg and cheddar','367:Single'],
    ['ham and cheese croissant','2122132:Single'],['egg bites with the bacon','2122116:Single'],
    ['bacon and gruyere bites','2122116:Single'],['banana loaf','1256:Single'],
  ]){
    const commands=interpretLocal({text:'A cold brew and the '+name,order:createOrder()},menu);
    assert.deepEqual(commands?.map(command=>command.identity),['2121255:Iced',id],name);
  }
  assert.equal(findLocalProduct(menu,'lemon loaves',2)?.identity,'1254:Single');
});

test('generic names and partial customizations still require clarification',()=>{
  for(const name of ['frapp','vanilla bean','egg bites','bacon','ham and cheese','spindrift','sparkling water',
    'cold brew with vanilla','iced dark roast','hot green tea lemonade','lemon loaves']){
    assert.equal(findLocalProduct(menu,name),undefined,name);
  }
});
