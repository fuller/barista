const numbers = { a: 1, an: 1, one: 1, single: 1, two: 2, double: 2, three: 3, triple: 3, four: 4, quad: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, zero: 0 };
export const countPattern = '(' + [...Object.keys(numbers), '[0-9]+'].join('|') + ')';
export const readCount = value => numbers[value] ?? Number(value);
const shotNumber = countPattern;
const shots = '(?:espresso )?shots?(?: of espresso)?';
const extraShots = new RegExp(`^(?:${shotNumber}\\s*)?extra (?:espresso )?(shot|shots)(?: of espresso)?$`);
const totalShots = new RegExp(`^${shotNumber} ${shots}(?: (?:in )?total)?$`);
const amounts = /^(?:(no) )?(extra|more|light|less|half|regular|normal|standard)?\s*(milk|(?:cold |milk |hot )?foam|cold-foam|coldfoam|ice)$/;
const noteContext = /\?|\b(?:if|whether|quote|quoted|say|says|said|mention|note|notes|wrote|write|hypothetical)\b/;
const negativeOperation = /\b(?:do not|don't|dont|never|not (?:add|make|use|give|put|include)|not with|no need to)\b/;
export const drinkRequestLead = /^(?:i(?:'d| would) like|i want|make (?:it|that|them)(?: with)?|change (?:it|that|them) to|give (?:it|them))\s+/;
const amountAction = /^(?:add|use|with)\s+/;
const orderStart = /^(?:(?:i(?:'d| would) like|i(?:'ll| will) have|give me|get me|add|make(?: it| me)?|please)\s+|(?:a|an|one|two|three|[0-9]+|the|another|my|our)\s+|(?:short|tall|grande|venti|trenta|hot|iced)\s+)/;
const beverageEnd = /\b(?:lattes?|cappuccinos?|macchiatos?|americanos?|espressos?|mochas?|flat whites?|cold brews?|drinks?|beverages?|coffees?|teas?|chais?|matchas?|frappuccinos?|refreshers?|hot chocolates?|it|them)$/;

const shotAdjustment = new RegExp(`^(add|remove|take out) (?:${shotNumber} )?${shots}$`);
const removedIngredient = new RegExp(`^(?:remove|omit|skip|without)(?: the)? (milk|(?:cold |milk |hot )?foam|cold-foam|coldfoam|ice|espresso|(?:extra )?${shots})$`);
const baselineShots = new RegExp(`^(?:no extra (?:espresso|${shots})|(?:regular|standard|normal) ${shots})$`);
const zeroShots = new RegExp(`^(?:no (?:espresso|${shots})|zero ${shots})$`);
const targetSuffix = /\s+(?:to|from|on|in|for) (?:it|them|(?:the|my|our|this|that|both) [\wà-ž .®-]+)$/;
export const withoutDrinkTarget = phrase => phrase.replace(targetSuffix, '');

function shiftShots(requests, delta) {
  const previous = requests.shots;
  const next = (previous?.total ?? previous?.delta ?? 0) + delta;
  if (!Number.isSafeInteger(next)) return false;
  requests.shots = previous?.total === undefined ? { delta: next } : { total: Math.max(0, next) };
  return true;
}

function projectPhrase(requests, phrase) {
  const adjustment = shotAdjustment.exec(phrase);
  if (adjustment) {
    const count = readCount(adjustment[2] ?? 'one');
    return shiftShots(requests, adjustment[1] === 'add' ? count : -count) ? 'shots' : undefined;
  }
  phrase = phrase.replace(drinkRequestLead, '').replace(amountAction, '');

  phrase = phrase.replace(removedIngredient, 'no $1');
  if (baselineShots.test(phrase)) {
    delete requests.shots;
    return 'shots';
  }
  if (zeroShots.test(phrase)) {
    requests.shots = { total: 0 };
    return 'shots';
  }
  if (/^(?:more|extra|less) espresso$/.test(phrase)) {
    if (phrase !== 'less espresso') return shiftShots(requests, 1) ? 'shots' : undefined;
    requests.shots = { delta: -1 };
    return 'shots';
  }
  const extra = extraShots.exec(phrase);
  if (extra && (extra[1] || extra[2] === 'shot')) {
    return shiftShots(requests, extra[1] ? readCount(extra[1]) : 1) ? 'shots' : undefined;
  }
  const total = totalShots.exec(phrase);
  if (total) {
    const count = readCount(total[1]);
    if (!Number.isSafeInteger(count)) return;
    requests.shots = { total: count };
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

function orderModifiers(phrase) {
  const clean = phrase.trim().replace(/\s+/g, ' ')
    .replace(/^(?:(?:actually|please|then|instead)\s+)+/, '')
    .replace(/\s+(?:please|instead)$/, '');
  const suffix = /\s+(with|without)\s+/.exec(clean);
  if (!suffix) return clean;
  const head = clean.slice(0, suffix.index);
  if (!beverageEnd.test(head) || !(orderStart.test(head) || beverageEnd.exec(head)?.[0] === head)) return clean;
  return (suffix[1] === 'without' ? 'without ' : '') + clean.slice(suffix.index + suffix[0].length);
}

export function* drinkRequestPhrases(instructions = [], onUnresolved = () => {}) {
  for (const instruction of instructions) {
    const note = instruction.toLowerCase().replaceAll('’', "'").replace(/"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\w)'[^']*'(?!\w)/g, ' [quoted] ');
    if (noteContext.test(note)) {
      onUnresolved(instruction);
      continue;
    }
    const segments = note.split(/[,;!]|(?<!\d)\.|\.(?!\d)/)
      .flatMap(segment => segment.split(/\s+(?:but|actually|then)\s+/));
    for (const segment of segments) {
      if (negativeOperation.test(segment)) {
        onUnresolved(segment.trim());
        continue;
      }
      const [first, ...rest] = orderModifiers(segment).split(/\s+(?:and|or)\s+/);
      const removing = /^(?:no|without|remove|omit|skip|take out)\s+/.test(first);
      if (!removing && /\s+or\s+/.test(segment)) {
        onUnresolved(segment.trim());
        continue;
      }
      const clauses = [first, ...rest.map(part => removing
        && !/^(?:add|with|no|without|remove|omit|skip|take out|half|less|light|extra|regular|normal|standard)\b/.test(part)
          ? `without ${part}` : part)];
      for (const clause of clauses) {
        const phrase = orderModifiers(clause);
        if (phrase.includes('[quoted]')) onUnresolved(phrase);
        else if (phrase) yield phrase;
      }
    }
  }
}

const milkChoice = /^(?:(extra|more|light|less|half|regular|normal|standard) )?(?:the )?(oat|almond|soy|coconut|whole|skim|nonfat|2\s*%)\s*-?\s*milk$/;
const milkLabels = {
  oat: 'Oatmilk', almond: 'Almondmilk', soy: 'Soy Milk', coconut: 'Coconutmilk',
  whole: 'Whole Milk', skim: 'Nonfat Milk', nonfat: 'Nonfat Milk', '2%': '2% Milk',
};

export function projectDrinkCompositionRequest(requests, phrase) {
  phrase = withoutDrinkTarget(phrase);
  const stripped = phrase.replace(drinkRequestLead, '').replace(amountAction, '');
  const cleaned = stripped.replace(/^(?:halve|half as much) /, 'half ');
  const namedMilk = milkChoice.exec(cleaned);
  if (namedMilk) {
    requests.milkLabel = milkLabels[namedMilk[2].replace(/\s/g, '')];
    if (namedMilk[1]) projectPhrase(requests, `${namedMilk[1]} milk`);
    if (!requests.milk || requests.milk === 'none') requests.milk = 'regular';
    return 'milk';
  }
  if (/^(?:the )?milk$/.test(cleaned)) {
    requests.milk = 'regular';
    return 'milk';
  }
  if (/^(?:regular|normal|standard) (?:the )?milk$/.test(cleaned)) delete requests.milkLabel;
  return projectPhrase(requests, stripped === cleaned ? phrase : cleaned);
}

export function drinkCompositionRequests(instructions = []) {
  const requests = {};
  for (const phrase of drinkRequestPhrases(instructions)) projectDrinkCompositionRequest(requests, phrase);
  return requests;
}

export function drinkVisualRequests(instructions = []) {
  const requests = {};
  for (const phrase of drinkRequestPhrases(instructions)) projectPhrase(requests, withoutDrinkTarget(phrase));
  return requests;
}
