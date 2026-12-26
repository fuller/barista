const numbers = { a: 1, an: 1, one: 1, single: 1, two: 2, double: 2, three: 3, triple: 3, four: 4, quad: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, zero: 0 };
export const countPattern = '(' + [...Object.keys(numbers), '[0-9]+'].join('|') + ')';
export const readCount = value => numbers[value] ?? Number(value);
const shotNumber = countPattern;
const shots = '(?:espresso )?shots?(?: of espresso)?';
const extraShots = new RegExp(`^(?:${shotNumber}\\s*)?extra (?:espresso )?(shot|shots)(?: of espresso)?$`);
const totalShots = new RegExp(`^(?:a (?=(?:single|double|triple|quad) ))?${shotNumber} ${shots}(?: (?:in )?total)?$`);
const maxShots = 12;
const amounts = /^(?:(no) )?(extra|more|light|less|half|regular|normal|standard)?\s*(milk|(?:cold |milk |hot )?foam|cold-foam|coldfoam|ice)$/;
const noteContext = /\b(?:if|whether|quote|quoted|say|says|said|mention|note|notes|wrote|write|hypothetical)\b/;
const negativeOperation = /\b(?:do not|don't|dont|never|not (?:add|make|use|give|put|include|a|an|the|with)|no need to)\b/;
export const drinkRequestLead = /^(?:i(?:'d| would) like|i want|make (?:it|that|them)(?: with)?|change (?:it|that|them) to|give (?:it|them))\s+/;
const amountAction = /^(?:add|use|with)\s+/;
const politeOrder = /^(?:can|could|may) i (?:please )?(?:get|have|order)\s+/;
const followUpQuestion = /(?:^|[,;]\s*|\b(?:and|or|but)\s+)(?:would|does|do|will|how|what|is|can|could|should)\b/;
const priceQuestion = /^(?:the )?(?:price|cost|information|details)\b/;
const segmentAlternative = /[,;]\s*or\b/;
const affirmativeAlternative = /\s+or\s+(?:add|with|use|include|put|extra|more|light|half|regular|normal|standard)\b/;
const orderLead = /^(?:i(?:'d| would) like|i(?:'ll| will) have|i want|give me|get me|add|order|make me)\s+/;
const orderCount = new RegExp(`^(?:${countPattern}|the|another|my|our) `);
const orderSize = /^(?:short|tall|grande|venti|trenta|trenti|small|medium|large|solo|doppio|kids) /;
const formLead = /^(?:hot(?! chocolate\b)|iced|blended) /;
const beverageEnd = /\b(?:lattes?|cappuccinos?|macchiatos?|americanos?|espressos?|mochas?|flat whites?|cold brews?|coffees?|teas?|chais?|matchas?|frappuccinos?|refreshers?|hot chocolates?)$/;

const shotAdjustment = new RegExp(`^(add|remove|take out) (?:${shotNumber} )?${shots}$`);
const removedIngredient = new RegExp(`^(?:remove|omit|skip|without)(?: the)? (milk|(?:cold |milk |hot )?foam|cold-foam|coldfoam|ice|espresso|(?:extra )?${shots})$`);
const resetShotPattern = new RegExp(`^(?:no extra (?:espresso|${shots})|(?:regular|standard|normal) ${shots})$`);
const zeroShots = new RegExp(`^(?:no (?:espresso|${shots})|zero ${shots})$`);
const targetSuffix = /\s+(?:to|from|on|in|for) (?:it|them|(?:the|my|our|this|that|both) [\wà-ž .®-]+)$/;
export const withoutDrinkTarget = phrase => phrase.replace(targetSuffix, '');

function shiftShots(requests, delta, baselineShots) {
  if (!Number.isSafeInteger(delta) || Math.abs(delta) > maxShots) return;
  const previous = requests.shots;
  const total = Math.max(0, (previous?.total ?? baselineShots ?? 0) + delta);
  if (total > maxShots) return;
  requests.shots = { total, estimatedExtra: baselineShots == null
    ? Math.max(0, (previous?.estimatedExtra ?? 0) + total - (previous?.total ?? 0))
    : Math.max(0, total - baselineShots) };
  return 'shots';
}

function projectPhrase(requests, phrase, baselineShots) {
  phrase = phrase.replace(drinkRequestLead, '').replace(/^(?:with|use) /, '');
  const adjustment = shotAdjustment.exec(phrase);
  if (adjustment) {
    const count = readCount(adjustment[2] ?? 'one');
    return shiftShots(requests, adjustment[1] === 'add' ? count : -count, baselineShots);
  }
  phrase = phrase.replace(amountAction, '');

  phrase = phrase.replace(removedIngredient, 'no $1');
  if (resetShotPattern.test(phrase)) {
    delete requests.shots;
    return 'shots';
  }
  if (zeroShots.test(phrase)) {
    requests.shots = { total: 0, estimatedExtra: 0 };
    return 'shots';
  }
  if (/^(?:more|extra|less) espresso$/.test(phrase)) {
    return shiftShots(requests, phrase === 'less espresso' ? -1 : 1, baselineShots);
  }
  const extra = extraShots.exec(phrase);
  if (extra && (extra[1] || extra[2] === 'shot')) {
    return shiftShots(requests, extra[1] ? readCount(extra[1]) : 1, baselineShots);
  }
  const total = totalShots.exec(phrase);
  if (total) {
    const count = readCount(total[1]);
    if (!Number.isSafeInteger(count) || count > maxShots) return;
    requests.shots = { total: count, estimatedExtra: baselineShots == null ? 0 : Math.max(0, count - baselineShots) };
    return 'shots';
  }
  const amount = amounts.exec(phrase.replace(/^half as much milk$/, 'half milk').replace(/^(half|less) the /, '$1 '));
  if (!amount) return;
  const [, no, level, ingredient] = amount;
  const kind = ingredient.startsWith('cold') ? 'coldFoam' : ingredient.endsWith('foam') ? 'foam' : ingredient;
  if (!no && kind === 'coldFoam' && ['regular', 'normal', 'standard'].includes(level)) requests[kind] = 'regular';
  else if (['regular', 'normal', 'standard'].includes(level) || (no && level === 'extra')) delete requests[kind];
  else if (no && !level) requests[kind] = 'none';
  else if (!no && (level === 'extra' || (level === 'more' && ['milk', 'foam'].includes(kind)))) requests[kind] = 'extra';
  else if (!no && (level === 'light' || level === 'less' || (kind === 'milk' && level === 'half'))) requests[kind] = 'light';
  else if (!no && !level && kind === 'coldFoam') requests[kind] = 'regular';
  else return;
  return kind;
}

const cleanClause = phrase => phrase.trim().replace(/\s+/g, ' ')
  .replace(/^(?:(?:actually|please|then|instead)\s+)+/, '')
  .replace(/\s+(?:please|instead)$/, '');
const normalizeProduct = phrase => phrase.normalize('NFD').replace(/\p{M}|[®™]/gu, '').replace(/\band\b/g, '&').trim();

function orderParts(phrase, product) {
  if (withoutDrinkTarget(phrase) !== phrase
    || /^(?:with|without|no|remove|omit|skip|take out|use|change|restore|reset|(?:extra|more|less) espresso)\b/.test(phrase)) return;
  const order = phrase.replace(/^and /, '').replace(politeOrder, '').replace(orderLead, '').replace(/^please /, '')
    .replace(orderCount, '').replace(orderSize, '');
  const form = formLead.exec(order)?.[0].trim();
  if (form && product?.form && form !== product.form.toLowerCase()) return;
  const terms = order.replace(formLead, '');
  const boundaries = [...terms.matchAll(/\s+(with|without)\s+/g)];
  for (const boundary of [...boundaries, null].reverse()) {
    const head = normalizeProduct(boundary ? terms.slice(0, boundary.index) : terms);
    const name = product?.names.find(name => head === name || head === name + 's'
      || head.endsWith(' ' + name) || head.endsWith(' ' + name + 's'))
      ?? (!product?.names.length ? beverageEnd.exec(head)?.[0] : undefined);
    if (!name) continue;
    const prefix = head.endsWith(' ' + name + 's') || head === name + 's'
      ? head.slice(0, -(name.length + 1)).trim() : head.slice(0, -name.length).trim();
    if (/\[quoted\]|\b(?:or|not)\b/.test(prefix)) return;
    const suffix = boundary ? (boundary[1] === 'without' ? 'without ' : '') + terms.slice(boundary.index + boundary[0].length) : '';
    return { prefix, suffix };
  }
}

export function* drinkRequestPhrases(instructions = [], onUnresolved = () => {}, { productName = '', form, legacy = false } = {}) {
  const name = normalizeProduct(productName.toLowerCase()).replace(formLead, '');
  const names = [...new Set([name, name.replace(/^caffe /, '')])].filter(Boolean);
  const product = { names, form };
  for (const instruction of instructions) {
    let note = instruction.toLowerCase().replaceAll('’', "'").replace(/"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\w)'[^']*'(?!\w)/g, ' [quoted] ');
    if (/^(?:(?:can|could|would) you (?:please )?|(?:actually|please),? )?halve the milk(?: for me)?(?:,? please)?[.!?]?$/.test(note)
      && (!note.includes('?') || /^(?:can|could|would) you /.test(note))) {
      yield 'halve the milk';
      continue;
    }
    const cleanNote = cleanClause(note);
    const polite = politeOrder.exec(cleanNote);
    const orderBody = polite && cleanNote.slice(polite[0].length);
    if (noteContext.test(note) || segmentAlternative.test(note)
      || (note.includes('?') && (!polite || !/^[^?]*\?\s*$/.test(note)))
      || (orderBody && (followUpQuestion.test(orderBody) || priceQuestion.test(orderBody)))) {
      onUnresolved(instruction);
      continue;
    }
    note = note.replace(/\?\s*$/, '');
    const segments = note.split(/[,;!]|(?<!\d)\.|\.(?!\d)/)
      .flatMap(segment => segment.split(/\s+(?:but|actually|then)\s+/));
    for (const segment of segments) {
      const clean = cleanClause(segment);
      if (!clean) continue;
      if (negativeOperation.test(clean)) {
        onUnresolved(segment.trim());
        continue;
      }
      const order = (names.length || legacy) && orderParts(clean, product);
      if (politeOrder.test(clean) && !order) {
        onUnresolved(segment.trim());
        continue;
      }
      const shared = clean.replace(/^(?:make )?(?:both|all)(?: (?:drinks|items|of them))? (?=with(?:out)? )/, '');
      const scoped = Boolean(order) || shared !== clean;
      const edits = order ? [order.prefix, order.suffix] : [scoped ? shared.replace(/^with /, '') : shared];
      const removalList = /^(?:no|without|remove|omit|skip|take out)\s+/.test(edits.find(Boolean) ?? '');
      if (/\s+or\s+/.test(clean) && (!removalList || affirmativeAlternative.test(clean))) {
        onUnresolved(segment.trim());
        continue;
      }
      for (const edit of edits.filter(Boolean)) {
        const [first, ...rest] = edit.split(/\s+(?:and|or)\s+/);
        const removing = /^(?:no|without|remove|omit|skip|take out)\s+/.test(first);
        const clauses = [first, ...rest.map(part => removing
          && !/^(?:add|with|no|without|remove|omit|skip|take out|half|less|light|extra|regular|normal|standard)\b/.test(part)
            ? `without ${part}` : part)];
        for (const clause of clauses) {
          const phrase = cleanClause(clause);
          if (phrase.includes('[quoted]')) onUnresolved(phrase);
          else if (phrase) yield scoped && !/^(?:add|use|with|no|without|remove|omit|skip|take out|include|put|restore|reset|set|reduce|increase|swap|replace|substitute)\b/.test(phrase)
            ? `with ${phrase}` : phrase;
        }
      }
    }
  }
}

const milkChoice = /^(?:(extra|more|light|less|half|regular|normal|standard) )?(?:the )?(oat|almond|soy|coconut|whole|skim|nonfat|2\s*%)\s*-?\s*milk$/;
const milkLabels = {
  oat: 'Oatmilk', almond: 'Almondmilk', soy: 'Soy Milk', coconut: 'Coconutmilk',
  whole: 'Whole Milk', skim: 'Nonfat Milk', nonfat: 'Nonfat Milk', '2%': '2% Milk',
};

export function projectDrinkCompositionRequest(requests, phrase, baselineShots) {
  phrase = withoutDrinkTarget(phrase);
  const stripped = phrase.replace(drinkRequestLead, '').replace(amountAction, '');
  const cleaned = stripped.replace(/^(?:halve|half as much) /, 'half ');
  const namedMilk = milkChoice.exec(cleaned);
  if (namedMilk) {
    requests.milkLabel = milkLabels[namedMilk[2].replace(/\s/g, '')];
    if (namedMilk[1]) projectPhrase(requests, `${namedMilk[1]} milk`, baselineShots);
    if (!requests.milk || requests.milk === 'none') requests.milk = 'regular';
    return 'milk';
  }
  if (/^(?:the )?milk$/.test(cleaned)) {
    requests.milk = 'regular';
    return 'milk';
  }
  if (/^(?:regular|normal|standard) (?:the )?milk$/.test(cleaned)) delete requests.milkLabel;
  return projectPhrase(requests, stripped === cleaned ? phrase : cleaned, baselineShots);
}

export function drinkVisualRequests(instructions = [], baselineShots, context) {
  const requests = {};
  for (const phrase of drinkRequestPhrases(instructions, undefined, context)) {
    projectPhrase(requests, withoutDrinkTarget(phrase), baselineShots);
  }
  return requests;
}
