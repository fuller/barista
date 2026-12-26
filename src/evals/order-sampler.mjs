const milk = [
  ['oatmilk', 'oat milk', 'oatmilk'],
  ['almondmilk', 'almond milk', 'almondmilk'],
  ['soymilk', 'soy milk', 'soymilk'],
  ['nonfat milk', 'nonfat milk', 'skim milk'],
  ['whole milk', 'whole milk'],
];
const ice = [['light ice', 'light ice', 'just a little ice'], ['extra ice', 'extra ice'], ['no ice', 'no ice']];
const shot = ['extra shot', 'an extra shot', 'one more shot of espresso'];
const syrup = [
  ['2 pumps vanilla syrup', 'two pumps of vanilla', '2 pumps of vanilla syrup'],
  ['1 pump hazelnut syrup', 'a pump of hazelnut syrup', 'one pump of hazelnut'],
  ['3 pumps caramel syrup', 'three pumps of caramel syrup'],
];
const foam = ['vanilla sweet cream cold foam', 'vanilla sweet cream cold foam'];
const whipped = ['no whipped cream', 'no whip', 'no whipped cream'];
const espresso = [shot, ...syrup];
const drinks = [
  ['407:Hot', 'hot latte', milk, [...espresso, ['no foam', 'no foam']]],
  ['407:Iced', 'iced latte', milk, [...espresso, ...ice]],
  ['408:Hot', 'hot mocha', milk, [shot, whipped]],
  ['408:Iced', 'iced mocha', milk, [shot, whipped, ...ice]],
  ['420:Iced', 'iced white chocolate mocha', milk, [whipped, ...ice]],
  ['413:Hot', 'hot caramel macchiato', milk, [shot, ['extra caramel drizzle', 'extra caramel drizzle']]],
  ['413:Iced', 'iced caramel macchiato', milk, [...ice, shot]],
  ['409:Hot', 'cappuccino', milk, [...espresso, ['extra foam', 'extra foam']]],
  ['565:Hot', 'flat white', milk.slice(0, 4), espresso],
  ['406:Hot', 'hot americano', espresso],
  ['406:Iced', 'iced americano', ice, espresso],
  ['466:Hot', 'hot chai latte', milk, [shot, syrup[0]]],
  ['466:Iced', 'iced chai latte', milk, [...ice, shot]],
  ['468:Iced', 'iced matcha latte', milk, [...ice, syrup[0]]],
  ['2121255:Iced', 'cold brew', ice, [...syrup, foam]],
  ['2121859:Iced', 'vanilla sweet cream cold brew', ice],
  ['457:Iced', 'iced black tea', ice, [['2 pumps classic syrup', 'two pumps of classic syrup']]],
  ['2122275:Iced', 'pink drink', ice],
];
const food = [
  ['1033:Single', 'butter croissant'], ['1028:Single', 'chocolate croissant'],
  ['321:Single', 'plain bagel'], ['324:Single', 'everything bagel'],
  ['784:Single', 'birthday cake pop'], ['1015:Single', 'chocolate cake pop'],
  ['1254:Single', 'iced lemon loaf'], ['1130:Single', 'double chocolate brownie'],
];
const sizes = [['Tall', 'small'], ['Grande', 'medium'], ['Venti', 'large']];

export function sampleOrders(seed, count) {
  if (!Number.isSafeInteger(count) || count < 0 || count > 10000) throw RangeError('Invalid sample count');
  let state = seed >>> 0;
  const pick = choices => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return choices[Math.floor(state / 2 ** 32 * choices.length)];
  };
  const spokenSize = ([size, alias]) => pick([size.toLowerCase(), alias]);
  function drink([identity, name, first, second]) {
    const size = pick(sizes);
    const mods = [pick(first)];
    if (second && pick([true, true, false])) mods.push(pick(second));
    if (pick([true, false])) mods.reverse();
    const requests = mods.map(([, ...words]) => pick(words));
    const order = `${spokenSize(size)} ${name}`;
    const text = pick([`${order} with ${requests.join(' and ')}`, `${order}, ${requests.join(', ')}`]);
    const command = {type: 'add-menu', identity, size: size[0], instructions: mods.map(([label]) => label)};
    return {name, text, command};
  }

  const dialogs = [];
  const seen = new Set();
  while (dialogs.length < count) {
    const main = drink(pick(drinks));
    const items = [main];
    if (pick([true, false, false])) items.push(drink(pick(drinks.filter(([, name]) => name !== main.name))));
    const [identity, name] = pick(food);
    const snack = {name, text: name, command: {type: 'add-menu', identity}};
    if (pick([true, false, false])) items.push(snack);
    const request = items.map(item => (/^[aeiou]/.test(item.text) ? 'an ' : 'a ') + item.text).join(pick([' and ', ', plus ']));
    const opening = pick([`Could I get ${request}?`, `I'll have ${request}.`, `${request}, please`, `Can we do ${request}?`, `I'd like ${request}.`]);
    if (seen.has(opening)) continue;
    seen.add(opening);
    const turns = [[opening, items.map(item => item.command)]];
    const follow = pick(['size', 'size', 'add', 'remove', 'confirm', 'defer', null, null, null, null, null, null]);
    if (follow === 'size') {
      const size = pick(sizes.filter(([code]) => code !== main.command.size));
      const target = items.length === 1 ? 'that' : 'the ' + main.name;
      turns.push([pick([`Actually, make ${target} a ${spokenSize(size)}.`, `Can you change ${target} to a ${spokenSize(size)}?`]),
        [{type: 'update-menu', itemId: 'menu-1', changes: {size: size[0]}}]]);
    } else if (follow === 'remove' && items.length > 1) {
      const last = items.at(-1);
      turns.push([pick([`Scratch the ${last.name}.`, `Can you take off the ${last.name}?`]),
        [{type: 'remove', itemId: 'menu-' + items.length}]]);
    } else if (follow === 'add' || follow === 'remove') {
      const extra = items.includes(snack) ? drink(pick(drinks.filter(([, label]) => !items.some(item => item.name === label)))) : snack;
      turns.push([pick([`Oh, and a ${extra.text}, please.`, `Could you add a ${extra.text} too?`]), [extra.command]]);
    } else if (follow === 'confirm') {
      turns.push([pick(['Yes, confirm my order.', 'That’s everything. Go ahead and confirm it.', 'Looks good, confirm it.']), [{type: 'confirm'}]]);
    } else if (follow === 'defer') {
      turns.push([pick(['Can I add either a muffin or a cookie?', 'Could I also get a tea?', 'How much would another drink cost?']), null]);
    }
    dialogs.push({id: 'sample-' + String(dialogs.length + 1).padStart(4, '0'), turns});
  }
  return dialogs;
}
