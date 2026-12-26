import directory from '../catalog/data/starbucks-menu-directory.json' with {type:'json'};

const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('’', "'");
const products = new Set(directory.products.flatMap(product =>
  fold(product.name).match(/[a-z]{2,}(?:'[a-z]+)?/g)
));
const quantities = new Set('1 2 3 4 5 6 7 8 9 one two three four five six seven eight nine'.split(' '));
const modifiers = `
  tall grande venti trenta large regular size extra light less more little bit splash
  shot shots pump pumps syrup syrups sauce drizzle whip whipped topping toppings powder
  bagels teas lemonades chais brewed skinny warmed doppio
  oat soy almondmilk coconutmilk whole nonfat skim dairy breve heavy cream percent
  half halve double triple single quad caf caff ristretto lungo upside down dry wet
  ice warm hotter iced decaffeinated unsweetened sweetener sugarless side cups cup
  lattes americanos cappuccinos macchiatos mochas espressos coffees brews drinks
  frappe frap frapp american grand day de trent trend trenti marshyato hard
  slice slices croissants sandwiches pops cookies muffins chocolates scones
  caffeine gluten classic easy drip
`.trim().split(/\s+/);
const vocabulary = new Set([...products, ...quantities, ...modifiers, ...`
  a an the this that these those it its that's thats all done yes yeah yep okay ok
  no nope thanks thank please hey hi hello um uh hmm so like just actually sorry
  wait never mind instead only also then now first second third last both each
  i i'd id i'll would could can may you want get have take do give me my order
  and or but not don't with without on in of to go for here from out as much
  make change switch swap replace add another plus remove cancel delete
  hold skip omit leave keep put back same different other right good enough
  too need oh we there let let's morning set off what undo today be what's
  gonna throw that'll think meant grab scratch we're something know how guys
  thing still which anything use any us if correct love either got difference
  between your does mine drop forget some usual was them start great fine
  wanted looks sell ahead nothing else we'll doing well biggest already lemme sizes
  comes popular whatever yup getting try couple piece bottle
`.trim().split(/\s+/)]);

function safeWords(words) {
  return words.every((word, index) => {
    const next = words[index + 1];
    if (!vocabulary.has(word)) return false;
    if (word === 'for') return ['me', 'here', 'my', 'the', 'both', 'each'].includes(next);
    if (word === 'peter' || word === 'shirley') return false;
    if (word === 'earl') return next === 'grey';
    if (word === 'london') return next === 'fog';
    if (quantities.has(word)) {
      if (quantities.has(next)) return false;
      if (word === 'one' && ['first', 'second', 'third', 'last', 'that', 'this'].includes(words[index - 1])) return true;
      return products.has(next) || modifiers.includes(next) || next === 'of';
    }
    return true;
  });
}

export function cleanUtterance(text) {
  if (typeof text !== 'string' || text.length > 300 || /[^a-zA-Z0-9èéçíāñ’' ,.!?–—\t\n\r-]/u.test(text)) return null;
  if (/[a-z0-9]\.[a-z0-9]|\d[.,-]\s*\d/i.test(text)) return null;
  const words = fold(text).split(/[\s,.!?–—-]+/).filter(Boolean);
  if (!words.length || !safeWords(words)) return null;
  const canonical=fold(text).trim().replace(/[.!]+$/,'').replace(/[\s–—-]+/g,' ')
    .replace(/\s*([,.!?])\s*/g,'$1 ').trim();
  if(/[,.!?] [,.!?]|^[,.!?]/.test(canonical)||canonical.length>300)return null;
  return canonical;
}

export function validSample(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (Reflect.ownKeys(value).length !== 3 || !['version', 'consent', 'turns'].every(key => Object.hasOwn(value, key))) return false;
  const {version, consent, turns} = value;
  if (version !== 1 || consent !== true || !Array.isArray(turns) || turns.length < 1 || turns.length > 12) return false;
  return Reflect.ownKeys(turns).length === turns.length + 1 &&
    Array.from(turns).every(turn => typeof turn === 'string' && turn === cleanUtterance(turn));
}
