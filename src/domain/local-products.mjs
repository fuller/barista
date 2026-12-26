import {menuProductNames} from './menu-addition.mjs';

const sizes=new Map(['Kids','Short','Tall','Grande','Venti','Trenta','Single','Double','Triple','Quad','Traveler']
  .map(size=>[size.toLowerCase(),size]));
sizes.set('doppio','Double');
sizes.set('solo','Single');
sizes.set('small','Tall');
sizes.set('medium','Grande');
sizes.set('large','Venti');

export function localSize(word){
  return sizes.get(word);
}

const aliases=new Map([
  ['873068625:Hot',['blonde roast','blonde roast coffee','blonde coffee']],
  ['479:Hot',['dark roast','featured dark roast']],
  ['480:Hot',['pike','regular pike','regular pike place','pike place','pike place coffee','pike place roast coffee',
    'drip','drip coffee','medium roast']],
  ['481:Hot',['decaf pike','decaf pike place','decaf pike place coffee','decaf coffee','decaf roast','decaf drip']],
  ['41050:Hot',['half caff pike place','half caf pike place']],
  ['478:Hot',['misto','coffee misto']],
  ['2121912:Iced',['nitro']],
  ['2123425:Iced',['shaken espresso']],
  ['2123431:Iced',['brown sugar oatmilk shaken espresso','brown sugar shaken espresso']],
  ['2123805:Iced',['hazelnut oatmilk shaken espresso','hazelnut shaken espresso']],
  ['2121859:Iced',['sweet cream cold brew','cold brew with vanilla sweet cream']],
  ['450:Hot',['earl grey']],
  ['2123077:Iced',['peach green tea']],
  ['2123074:Iced',['peach green lemonade']],
  ['461:Iced',['passion tango iced tea','passion iced tea']],
  ['462:Iced',['passion tango iced tea lemonade','iced passion tea lemonade']],
  ['477:Hot',['london fog','london fog tea latte']],
  ['477:Iced',['iced london fog','iced london fog tea latte']],
  ['471:Hot',['hot cocoa']],
  ['1044:Iced',['caramel ribbon crunch']],
  ['956:Iced',['mocha cookie crumble']],
  ['440:Iced',['vanilla bean frappuccino']],
  ['439:Iced',['matcha frappuccino']],
  ['2122724:Iced',['strawberry cream frappuccino','strawberry frappuccino']],
  ['2123597:Packaged',['dasani']],
  ['873068636:Packaged',['ethos']],
  ['34920:Packaged',['waiakea','waiakea water']],
  ['2123858:Packaged',['lemon spindrift','spindrift lemon','lemon sparkling water']],
  ['2122638:Packaged',['raspberry lime spindrift','spindrift raspberry lime','raspberry lime sparkling water']],
  ['2121286:Packaged',['horizon chocolate milk','horizon organic chocolate milk']],
  ['2121281:Packaged',['horizon milk','horizon organic milk']],
  ['2122701:Packaged',['orange juice','evolution fresh orange juice']],
  ['28822:Packaged',['apple juice','tree top apple juice']],
  ['2121219:Single',['double smoked bacon','double smoked bacon sandwich','double smoked bacon cheddar sandwich']],
  ['369:Single',['bacon egg gouda','bacon gouda','bacon gouda sandwich']],
  ['367:Single',['sausage sandwich','sausage cheddar sandwich','sausage egg sandwich','sausage egg cheddar','sausage egg cheddar sandwich']],
  ['368:Single',['turkey bacon egg white sandwich','turkey bacon sandwich','turkey bacon egg white sandwich']],
  ['2123885:Single',['egg pesto sandwich']],
  ['2122132:Single',['ham cheese croissant']],
  ['2123236:Single',['impossible sandwich']],
  ['2123181:Single',['bacon sausage wrap']],
  ['371:Single',['spinach feta wrap','spinach egg white wrap']],
  ['2122116:Single',['bacon egg bites','bacon gruyere bites','egg bites with bacon','egg bites with the bacon']],
  ['2122117:Single',['egg white roasted red pepper bites','egg white red pepper bites','egg white bites','egg white egg bites','red pepper egg bites']],
  ['301:Single',['oatmeal','steel cut oatmeal']],
  ['2123882:Single',['blueberry muffin']],
  ['1254:Single',['lemon loaf']],
  ['1255:Single',['pumpkin loaf','pumpkin bread']],
  ['1256:Single',['banana walnut loaf','banana loaf','banana bread','banana nut loaf','banana nut bread']],
  ['1021:Single',['coffee cake']],
  ['317:Single',['little vanilla bean scone','vanilla bean scone','vanilla scone']],
  ['784:Single',['birthday pop']],
  ['1130:Single',['brownie','chocolate brownie']],
  ['2123039:Single',['grilled cheese','crispy grilled cheese','grilled cheese on sourdough','grilled cheeses on sourdough']],
  ['574:Single',['ham swiss sandwich','ham swiss baguette']],
  ['573:Single',['tomato mozzarella sandwich','tomato mozzarella','tomato mozzarella focaccia']],
]);

function spokenName(name){
  return name.replace(/[®™,'’]/g,'').replace(/[-–]/g,' ').replace(/&|\band\b/g,' ')
    .replace(/\boat milk\b/g,'oatmilk').replace(/\s+/g,' ').trim();
}

function productNames(product){
  const form=product.formCode?.toLowerCase();
  const names=new Set([...menuProductNames(product),...(aliases.get(product.identity)??[])].map(spokenName));
  for(const name of [...names]){
    const frappuccino=name.replace(/ blended beverage$/,'');
    if(frappuccino.endsWith(' frappuccino')){
      names.add(frappuccino);
      for(const short of ['frap','frapp','frappe'])names.add(frappuccino.replace(/frappuccino$/,short));
    }
    if(name.startsWith('iced ') && name.endsWith(' tea lemonade')){
      const tea=name.slice('iced '.length,-' lemonade'.length);
      names.add(tea+' lemonade');
      names.add(tea+' with lemonade');
    }
    if(name.endsWith(' sandwich'))names.add(name.replace(/ sandwich$/,' breakfast sandwich'));
    if(name.endsWith(' refresher')){
      names.add(name.slice(0,-' refresher'.length));
      if(name.endsWith(' lemonade refresher')){
        const fruit=name.slice(0,-' lemonade refresher'.length);
        names.add(fruit+' refresher with lemonade');
        names.add(fruit+' with lemonade');
      }
    }
    if(name.endsWith('white chocolate mocha'))names.add(name.replace('white chocolate mocha','white mocha'));
    if(name.endsWith('chai latte')){
      names.add(name.replace('chai latte','chai'));
      names.add(name.replace('chai latte','chai tea latte'));
    }
    if(name.endsWith('matcha latte'))names.add(name.replace('matcha latte','matcha'));
    names.add(name.replace(/^(iced )?starbucks (?:via )?/,'$1'));
  }
  if(form==='hot'||form==='iced'){
    for(const name of [...names])if(!name.startsWith(form+' '))names.add(form+' '+name);
  }
  return names;
}

function plural(name){
  if(name.endsWith('s'))return name;
  if(name.endsWith('loaf'))return name.slice(0,-1)+'ves';
  if(/(?:ch|sh|x)$/.test(name))return name+'es';
  if(/[^aeiou]y$/.test(name))return name.slice(0,-1)+'ies';
  return name+'s';
}

const indexes=new WeakMap();

function indexProducts(menu){
  const names=new Map(),multiple=new Map();
  function register(index,name,product){
    if(index.has(name)&&index.get(name)!==product)index.set(name,undefined);
    else index.set(name,product);
  }
  for(const product of menu.products){
    for(const name of productNames(product)){
      register(names,name,product);
      register(multiple,name,product);
      register(multiple,plural(name),product);
    }
  }
  return {names,multiple,products:new Map(menu.products.map(product=>[product.identity,product]))};
}

function index(menu){
  if(!indexes.has(menu))indexes.set(menu,indexProducts(menu));
  return indexes.get(menu);
}

export function productById(menu,identity){
  return index(menu).products.get(identity);
}

export function findLocalProduct(menu,name,quantity=1){
  const {names,multiple}=index(menu);
  return (quantity>1?multiple:names).get(spokenName(name));
}
