const shotNumbers = { a: 1, an: 1, one: 1, single: 1, two: 2, double: 2, three: 3, triple: 3, four: 4, quad: 4 };
const shotNumber = '(a|an|one|single|two|double|three|triple|four|quad|[0-9]+)';
const extraShots = new RegExp(`^(?:${shotNumber}\\s*)?extra (shot|shots)(?: of espresso)?$`);
const totalShots = new RegExp(`^${shotNumber} (?:espresso )?shots?(?: of espresso)?(?: (?:in )?total)?$`);
const amounts = /^(?:(no) )?(extra|more|light|less|half|regular|normal|standard)?\s*(milk|(?:cold |milk |hot )?foam|cold-foam|coldfoam|ice)$/;
const noteContext = /\?|\b(?:if|whether|quote|quoted|say|says|said|mention|note|notes|wrote|write|hypothetical)\b/;
const negativeOperation = /\b(?:do not|don't|dont|never|not (?:add|make|use|give|put|include)|not with|no need to)\b/;
const orderStart = /^(?:(?:i(?:'d| would) like|i(?:'ll| will) have|give me|get me|add|make(?: it| me)?|please)\s+|(?:a|an|one|two|three|[0-9]+|the|another|my|our)\s+|(?:short|tall|grande|venti|trenta|hot|iced)\s+)/;
const beverageEnd = /\b(?:lattes?|cappuccinos?|macchiatos?|americanos?|espressos?|mochas?|flat whites?|cold brews?|coffees?|teas?|chais?|matchas?|frappuccinos?|refreshers?|hot chocolates?|it|them)$/;

function projectPhrase(requests, phrase) {
  phrase = phrase.replace(/^(?:remove|omit|skip|without)(?: the)? (milk|(?:cold |milk |hot )?foam|cold-foam|coldfoam|ice|espresso|(?:extra )?shots?(?: of espresso)?)$/, 'no $1');
  if (/^no extra (?:espresso|shots?(?: of espresso)?)$/.test(phrase) || /^(?:regular|standard|normal) shots?$/.test(phrase)) {
    delete requests.shots;
    return;
  }
  if (/^(?:no (?:espresso|shots?)|zero shots?)$/.test(phrase)) {
    requests.shots = { total: 0 };
    return;
  }
  if (/^(?:more|extra|less) espresso$/.test(phrase)) {
    requests.shots = { delta: phrase === 'less espresso' ? -1 : 1 };
    return;
  }
  const extra = extraShots.exec(phrase);
  if (extra && (extra[1] || extra[2] === 'shot')) {
    requests.shots = { delta: extra[1] ? shotNumbers[extra[1]] ?? Number(extra[1]) : 1 };
    return;
  }
  const total = totalShots.exec(phrase);
  if (total) {
    requests.shots = { total: shotNumbers[total[1]] ?? Number(total[1]) };
    return;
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
}

export function drinkVisualRequests(instructions = []) {
  const requests = {};
  for (const instruction of instructions) {
    const note = instruction.toLowerCase().replaceAll('’', "'").replace(/"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\w)'[^']*'(?!\w)/g, ' [quoted] ');
    if (noteContext.test(note)) continue;
    const phrases = note.split(/[,;!]|(?<!\d)\.|\.(?!\d)/)
      .filter(segment => !negativeOperation.test(segment))
      .flatMap(segment => segment.split(/\s+(?:and|but|actually|instead)\s+/));
    for (const clause of phrases) {
      let phrase = clause.trim().replace(/\s+/g, ' ')
        .replace(/^(?:(?:actually|please|then|instead)\s+)+/, '')
        .replace(/\s+(?:please|instead)$/, '');
      const withIndex = phrase.indexOf(' with ');
      if (withIndex !== -1) {
        const head = phrase.slice(0, withIndex);
        if (beverageEnd.test(head) && (orderStart.test(head) || beverageEnd.exec(head)?.[0] === head)) {
          phrase = phrase.slice(withIndex + ' with '.length);
        }
      }
      phrase = phrase.replace(/^(?:i(?:'d| would) like|i want|make (?:it|them)|change (?:it|them) to|give (?:it|them)|add|with)\s+/, '');
      projectPhrase(requests, phrase);
    }
  }
  return requests;
}
