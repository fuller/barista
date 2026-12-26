import {localSize} from './local-products.mjs';

const closeout=/^(?:(?:no|nope|yeah|yep|yes|perfect|great|okay)(?: thanks)?,? )?(?:(?:looks good[,.] )?(?:go ahead and )?(?:confirm (?:my|the) order|place (?:the|my) order|go ahead and confirm)|that's (?:right|correct|it|the lot|my (?:whole )?order|all(?: i (?:need|wanted))?|everything|the whole order)(?: for (?:me|us|today|now))?|looks (?:right|good)|(?:i'm|we're) good|nothing else|all done|all set(?:,? go ahead and place the order)?|(?:i'm|we're) all set|that'll do it|that'll be (?:it|all|everything)|that (?:will|should) be all)$/;
export function completeOrder(body){
  const phrase=body.replace(/^(looks good|that's (?:it|all|everything))[,.] (?:go ahead and )?confirm (?:it|that)$/,'confirm my order')
    .replace(/^(?:thanks|thank you) (?=that's )/,'').replace(/^yup\b/,'yep').replace(/^yes, (?:thanks|thank you)\. /,'')
    .replace(/^that's gonna be /,"that'll be ")
    .replace(/^(?:thanks|thank you|we're good|i'm good), /,'')
    .replace(/,? (?:have a good one|appreciate it)$/,'');
  return closeout.test(phrase.replace(/, (?:yes|yep|thanks|thank you)$/,'').replace(/(?<! for) today$/,''))
    || /^(?:(?:yes|yeah|yep),? )?(?:that does it|all good|correct|you got it|that's perfect)$/.test(phrase);
}

const polite=/^(?:can|could|may) (?:i|we) (?:(?:please|also|just) )?(?:(?:get|have|do|order|grab|start with) |(?=(?:add|switch|make|change|remove) ))/;
const correction=/^(?:no, )?(?:actually|wait|sorry|oops|hang on|on second thought|i meant),? /;
export const count=/^(one|two|three|four|five|six|seven|eight|nine|ten|[1-9]\d?)(?: of (?:those|them)| copies| slices)?$/;

function stripGreeting(text){
  return text.normalize('NFD').replace(/[®™]|\p{M}/gu,'').replaceAll('’',"'").toLowerCase().trim()
    .replace(/\s+/g,' ').replace(/[.!]+$/,'')
    .replace(/^(?:hi(?: there)?|hey(?: there)?|hello|uh|um|morning|good morning|good afternoon|oh|you know what)[!,.]? /,'')
    .replace(/^(?:and(?: also| then)?|then|also|plus|please),? /,'')
    .replace(/^(?:uh|um|oh|well|yeah|okay),? /,'')
    .replace(/^(?:good morning|good afternoon|morning|good evening|hey there|hello)[.,!]? /,'')
    .replace(/^i'm sorry,? /,'sorry, ')
    .replace(/^(?:for a drink|for food),? /,'')
    .replace(/^(?:one more thing|for here|to go),? /,'')
    .replace(/^(?:i'm|we're) (?:just )?getting /,'')
    .replace(/^let's (?=make |change |skip |remove |switch |add )/,'')
    .replace(/^(?:i was gonna get|i'm looking for|(?:he|she) wants) /,'')
    .replace(/^better make /,'make ')
    .replace(/^i just want /,'i want ')
    .replace(/^i think (?=i'll )/,'');
}

export function request(text){
  let body=stripGreeting(text);
  const adding=/^(?:and|also|plus|then) /i.test(text.trim());
  const correcting=correction.test(body) || /,? actually$/.test(body);
  if(!correcting && !body.includes(' ')){
    if(localSize(body) || /^(?:hot|iced)$/.test(body))body='make it '+body;
    return {body,correcting,adding};
  }
  body=stripRequest(body,adding);
  body=normalizeEdit(body,correcting);
  return {body:normalizeClauses(body),correcting,adding};
}

function stripRequest(body,adding){
  body=body.replace(/^can (?:it|that) have (.+)\?$/,'make it $1')
    .replace(/^just (one|two|three|four)$/,'make that $1')
    .replace(/^can (the .+?) be (.+)\?$/,'make $1 $2')
    .replace(/^how about (.+)\?$/,'$1').replace(/^oh yeah,? |^yeah, /,'')
    .replace(/,? please(?:[.] also |, and )/,' and ').replace(/,? please, /,', ').replace(/^i (?:wanted|want) (?:that|it) /,'make it ')
    .replace(/^i just need (\w+)$/,'make that $1');
  if(adding)body=body.replace(/\?$/,'');
  body=body.replace(correction,'').replace(/^i meant /,'').replace(/^i wanted (?:that|it) /,'make it ');
  if(/^(?:can|could|would|may) (?:you|i|we) /.test(body) || /^(?:mind|i'll (?:take|do|have|go with|get)|let me (?:get|have)) /.test(body))body=body.replace(/\?$/,'');
  body=body.replace(/^(?:can|could|would) you (?:please )?(?:do (?:me )?)?/,'').replace(polite,'')
    .replace(/^(?:(?:do|would) you )?mind (?:doing|making|getting) (?:me )?(.+?)\??$/,'$1').replace(/^(?:start (?:me |us )?(?:off )?with|do) /,'')
    .replace(/^(?:i'll|i will|we'll|we will) just /,"i'll ")
    .replace(/^(?:that should be|that's gonna be|that'll be) (?:an? )?(?!(?:all|it|everything)$)(?=\w+$)/,'make it ')
    .replace(/^(?:let's (?:just )?(?:do|go with)|go) (?=\w+ (?:pumps?|shots?)\b)/,'')
    .replace(/^(?:let's go |bump (?:it|that) up to )(?:an? )?(?=\w+$)/,'make it ')
    .replace(/^go (?:up|down) to (?:an? )?/,'make it ')
    .replace(/^go (\w+) on (?:that|it)$/,'make it $1')
    .replace(/^(\w+) (?:would be great|would be good|is fine)$/,'$1')
    .replace(/^(?:that|it) without /,'without ')
    .replace(/^leave (?:the )?(whip|whipped cream|foam) off (?:of )?/,'no $1 on ')
    .replace(/^add (light|extra|regular) (ice|whip|foam)\b/,'$1 $2')
    .replace(/^(?:never mind on|i'll pass on) /,'remove ')
    .replace(/^(?:let's )?(?:just )?do (\w+) orders? of (?:those|them)(?: actually)?$/,'make that $1')
    .replace(/^(\w+) please and /,'$1 and ')
    .replace(/,? (?:please|thanks|thank you|to go|sorry|yeah)$/,'').replace(/^just /,'');
  body=body.replace(/,? (?:too|either|as well|for me|for later|for here|for the road|with that|with it|if you can|if you could)$/,'')
    .replace(/^for me,? /,'').replace(/,? actually$/,'').replace(/^my (?:wife|husband|friend|partner|son|daughter|brother|sister) wants /,'')
    .replace(/^(?:let's go with|make mine) (?=an? \w+$)/,"make it ")
    .replace(/^mind (?:adding|throwing) /,'add ').replace(/ in there$/,'')
    .replace(/^never mind the /,'remove the ')
    .replace(/^(?:go )?easy on (?:the )?(ice|foam|whip)\b/,'light $1');
  return body;
}

function normalizeEdit(body,correcting){
  body=body.replace(/^(?:let's (?:do|go with) |(?:make )?(?:that|it) )(?:an? )?((?:small|medium|large|short|tall|grande|venti|trenta|hot|iced))(?: instead)?$/,'make it $1')
    .replace(/^(light ice|no ice|no foam|no whip|extra ice) (?:is (?:good|fine)|would be great)$/,'$1');
  body=body.replace(/^(?:light|easy) on (?:the )?(ice|whip|foam)\b/,'light $1')
    .replace(/^(?:that|it) with /,'make it with ')
    .replace(/^(?:i'll (?:have|take) )?(?:that|it) in (?:an? )?/,'make it ');
  body=body.replace(/^i just need /,correcting?'make that ':'i need ')
    .replace(/^let's (?:go with|do) (\w+) on (?:that|it)$/,'make it $1')
    .replace(/^(\w+) please, /,'$1, ');
  body=body.replace(/^(make (?:it|that|this)) with /,'$1 ')
    .replace(/^(add .+?) to that$/,'$1')
    .replace(/^that should be (an? .+)$/,'make it $1')
    .replace(/^(make (?:that|it) )?((?:one|two|three|four|five|six|[1-9]) .+) total$/,'make that $2')
    .replace(/^(?:make it |make that )?(?:just )?(\w+) of (?:those|them)$/,'make that $1');
  const shortSize=/^(?:an? |the )?(\w+)(?: one)?(?:(?:'s| is| would be) (?:good|fine|great|perfect))?$/.exec(body);
  if(shortSize && localSize(shortSize[1]))body='make it '+shortSize[1];
  body=body.replace(/^make that (?!one )(.+) (an? \w+)$/,(_,name,size)=>localSize(size.split(' ')[1])?'make the '+name+' '+size:_)
    .replace(/^(?:i'll have |i'll take |let me get )?(?:only |just )?(.+?) (?:in that|in it)$/,'$1')
    .replace(/^leave (?:the )?(whip|foam|whipped cream) off$/,'no $1')
    .replace(/^(.*?(?:drizzle|cold foam|whip|whipped cream)) on top$/,'$1')
    .replace(/^(?:with |make it )(?:the )?lemonade(?: refresher)?(?:, same size)?$/,'make it the lemonade version')
    .replace(/^(?:we|i) (?:only |just )?need (?:just )?(\w+)$/,(_,n)=>count.test(n)?'make that '+n:_)
    .replace(/^(\w+) of those (.+)$/,(_,n,noun)=>correcting && count.test(n)?'make that '+n+' '+noun:_)
    .replace(/^make just (the |my )/,'make $1')
    .replace(/^take that (.+?) off$/,'remove the $1')
    .replace(/^leave off (?:the )?/,'no ')
    .replace(/^only (?=\w+ pumps? )/,'')
    .replace(/^(?:an? |one )?little (?=\w+ milk$)/,'a splash of ')
    .replace(/^(\w+), and /,'$1 and ')
    .replace(/^(?:better |let me )?get (\w+) of (those|them)$/,'make that $1')
    .replace(/^(?:an? )?(\w+) (?:orders? of )?(?:the )?(egg bites|sandwiches|croissants|cookies|lattes|bagels)$/,(_,n,noun)=>correcting && count.test(n)?'make that '+n+' '+noun:_)
    .replace(/^(?:the )?(hot|iced|first|second|third|last) one's (?:with )?(.+)$/,'$2 on the $1 one');
  if(correcting)body=body.replace(/^(?:i need )?(?:an? )?(\w+)$/,(_,word)=>localSize(word)||count.test(word)?'make that '+word:_);
  if(/^(?:iced|hot)$/.test(body))body='make it '+body;
  body=body.replace(/^take (.+) (?:off|out)$/,'remove $1').replace(/^get rid of /,'remove ');
  return body;
}

function normalizeClauses(body){
  body=body.replace(/^(?:the )?(?:big|biggest|little|small) one, (\w+)$/,(_,n)=>localSize(n)?'make it '+n:_)
    .replace(/^(?:sorry,? )?i said (\w+) but make (it|that) (?:an? )?(\w+)$/,(_,from,it,to)=>localSize(from)&&localSize(to)?'make it '+to:_)
    .replace(/^((?:hot|iced)), (\w+)(?:, with )(.+)$/,'$2 and $1 and $3')
    .replace(/^(?:the )?(.+?)'s (?:an? )?(\w+), with (.+)$/,'make the $1 $2 and $3')
    .replace(/^(.*?) just (on|in) the /,'$1 $2 the ')
    .replace(/^(?!(?:two|2) )(.+) (?:on|in|for) (?:both|each)(?: of them)?$/,'both $1')
    .replace(/,? (?:that's what i'll have|to split|for them to split)$/,'')
    .replace(/^(?:i think )?(.+) sounds good$/,'$1')
    .replace(/^(.+?refresher|.+?acai|.+?dragonfruit), just the regular refresher$/,'$1')
    .replace(/^that's perfect, (all done|that's it|that's all)$/,'$1')
    .replace(/\. (?:oh )?and /g,' and ')
    .replace(/^(.*)\. an? (\w+)$/,(_,name,size)=>localSize(size)?name+', '+size:_)
    .replace(/^(\w+)\. (.+)$/,(_,size,change)=>localSize(size)?size+' and '+change:_)
    .replace(/(?:,? and then |\. (?:and then |also ))/g,' and ')
    .replace(/^(\w+), (?:go )?easy on (?:the )?(ice|whip|foam)$/,'$1 and light $2');
  return body;
}
