import {menuProductNames} from './menu-addition.mjs';
const numberWords = {
  a:1, an:1, one:1, two:2, three:3, four:4, five:5, six:6,
  seven:7, eight:8, nine:9, ten:10, eleven:11, twelve:12,
};
const countToken = `(?:${Object.keys(numberWords).join('|')}|\\d+)`;
const leadingCount = new RegExp(`^(${countToken}) `);
const absoluteCount = new RegExp(`^(${countToken})(?: copies)?$`);
const countValue = token => numberWords[token] ?? Number(token);

const aliases = {
  '406:Hot':['americano', 'hot americano', 'hot caffe americano'],
  '406:Iced':['iced americano'],
  '407:Hot':['latte', 'hot latte', 'hot caffe latte'],
  '407:Iced':['iced latte'],
};
const normalize = value => value.normalize('NFKD').replace(/\p{M}|[®™]/gu, '')
  .replaceAll('’', "'").toLowerCase().replace(/\s+/g, ' ').trim();
const requesting = /^(?:(?:can|could|may) i (?:please )?(?:get|have|order)|(?:can|could|would) you|i(?:'d| would) like|i(?:'ll| will) have|i want) /;
const please = /^please,? /;
const adding = /^(?:add|order|get me|give me) /;
const position = '(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|[1-9]\\d?(?:st|nd|rd|th)|100th)';
const target = `(?:it|(?:that|this)(?: (?:one|item|drink))?|(?:the )?${position}(?: (?:one|item|drink))?)`;
const targetedEdit = new RegExp(`^(?:make ${target}|(?:change|switch) ${target} to) (.+)$`);
const fieldEdit = new RegExp(`^(?:set|change) (?:the )?(size|quantity|count)(?: of ${target})? to (.+)$`);

export function effectiveMenuSize(item, product) {
  return item.size ?? product?.defaultSize?.displayName ?? null;
}

function requestBody(text) {
  return normalize(text).replace(/^,?\s*(?:(?:and(?: also)?|also) )?/, '')
    .replace(/[,.!?]+$/, '').replace(/,? (?:please|thanks|thank you)$/, '').trim()
    .replace(please, '').replace(requesting, '').replace(please, '');
}

const sizeAliases=new Map([['tall','small'],['grande','medium'],['venti','large'],['trenta','trenti']]);

const languages=new WeakMap();
function productLanguage(product) {
  const cached=languages.get(product);
  if(cached)return cached;
  const names = [...menuProductNames(product), ...(aliases[product.identity] ?? [])];
  const sizes = product.sizes.flatMap(({sizeCode}) => {
    const size = normalize(sizeCode);
    const alias = sizeAliases.get(size);
    return alias ? [[size, sizeCode], [alias, sizeCode]] : [[size, sizeCode]];
  });
  const language={names,sizes};
  languages.set(product,language);
  return language;
}

function namedOrder(value, sizes) {
  const count = sizes.some(([name]) => value.startsWith(name + ' ')) ? null : leadingCount.exec(value);
  const afterCount = count ? value.slice(count[0].length) : value;
  const entry = sizes.find(([name]) => afterCount.startsWith(name + ' '));
  return {
    quantity: count ? countValue(count[1]) : undefined,
    size: entry?.[1],
    name: entry ? afterCount.slice(entry[0].length + 1) : afterCount,
  };
}

function matchesName(name, names, quantity) {
  return names.some(candidate => name === candidate || quantity > 1 && name === candidate + 's');
}

function matchesStructuredEdit(value, shape, product, language) {
  const field = fieldEdit.exec(value);
  const payload = field?.[2] ?? targetedEdit.exec(value)?.[1];
  if (!payload) return false;

  const size = effectiveMenuSize(shape, product);
  if (field?.[1] === 'size' || !field) {
    const requested = payload.replace(/^(?:a|an|the) /, '');
    const isDefault = requested === 'default size' || field && requested === 'default';
    if (isDefault) return size !== null && size === product.defaultSize?.displayName;
    const explicitSize = language.sizes.find(([name]) => name === requested)?.[1];
    if (explicitSize !== undefined || field) return explicitSize === size;
  }

  const count = absoluteCount.exec(payload);
  if (count || field) return !!count && !['a', 'an'].includes(count[1]) && countValue(count[1]) === shape.quantity;

  const order = namedOrder(payload, language.sizes);
  return (order.size !== undefined || order.quantity !== undefined) &&
    (order.size === undefined || order.size === size) &&
    (order.quantity === undefined || order.quantity === shape.quantity) &&
    matchesName(order.name, language.names, shape.quantity);
}

export const blackCoffee = product => ['480:Hot','481:Hot','479:Hot','873068625:Hot','2121912:Iced','406:Hot','406:Iced','2123863:Iced','2121255:Iced'].includes(product.identity);

function matchesPlainOrder(value, shape, product, language) {
  if(blackCoffee(product))value=value.replace(/,? black$/,'').replace(/\bblack americano$/,'americano');
  const order = namedOrder(value.replace(adding, '').replace(please, '').replace(/,? to go$/, ''), language.sizes);
  return (order.quantity ?? 1) === shape.quantity &&
    (order.size ?? product.defaultSize?.displayName ?? null) === effectiveMenuSize(shape, product) &&
    matchesName(order.name, language.names, shape.quantity);
}

export function unverifiedMenuInstructions(item, product, from = 0) {
  if (!product || !item.instructions.length) return item.instructions;
  const language = productLanguage(product);
  return item.instructions.filter((text, index) => {
    if (index < from) return false;
    const shape = item.instructionOrigins?.[index] ?? item;
    if (shape.identity !== product.identity) return true;
    const value = requestBody(text);
    return !matchesPlainOrder(value, shape, product, language) &&
      !matchesStructuredEdit(value, shape, product, language);
  });
}
